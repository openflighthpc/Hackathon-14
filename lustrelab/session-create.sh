#!/usr/bin/env bash
# session-create.sh — the Lustre lab on a shared VM host, for a user who is NOT
# root and CANNOT create libvirt networks.
#
#   ./session-create.sh <label>             # auto-picks a free index (1..254)
#   ./session-create.sh <label> <index>     # force index → 10.66.<index-1>.0/24
#
# This is generate-vm's networking, kept as-is, but lab-shaped. The host already
# HAS the two networks the old generator used (no root, no net-*, no spoofing):
#
#   eth0 = "primary"    bridge 'ext' + DHCP: outbound internet for dnf, you ssh
#                       straight to the VM's DHCP address (no port forwards)
#   eth1 = "secondary"  the pre-existing 'secondary' network (virbr0): static
#                       per-lab LAN with MAC matching, like generate-vm's
#                       --internal-ip — except the INDEX picks the subnet:
#                         index 1 → 10.66.0.0/24   (serverA .11 / serverB .12 / client .13)
#                         index 2 → 10.66.1.0/24, index 13 → 10.66.12.0/24, ...
#                       i.e. the same lab LAN generate-vm labs already used,
#                       fanned out across 3rd octets. Labs on different indexes
#                       can't see each other (no cross-subnet route on eth1).
#
#   ! the lab bridge is shared infrastructure: pick an index nobody else on the
#     box is using — the registry below only knows YOUR labs. 10.66.0.x is
#     likely already taken by earlier hackathon labs.
#
# Root disks are 12G overlays on a pinned AlmaLinux 9.7 GenericCloud base
# (downloaded once into run/session/images). VMs boot EMPTY on purpose:
# README.md Part 2 is the manual.
set -euo pipefail
cd "$(dirname "$0")"

IMG_URL="https://repo.almalinux.org/vault/9.7/cloud/x86_64/images/AlmaLinux-9-GenericCloud-9.7-20251118.x86_64.qcow2"

RUN="$(pwd)/run/session"
IMAGES="$RUN/images"
SEEDS="$RUN/seeds"
STATE="$RUN/state"
IMG="$IMAGES/lustre-base.qcow2"

EXT_BRIDGE="${EXT_BRIDGE:-ext}"
INTERNAL_NET="${INTERNAL_NET:-secondary}"

# Your usual key; set LAB_SSH_KEY="" to go password-only, or override entirely.
SSH_KEY="${LAB_SSH_KEY:-ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIK2eKk1n0f582MX42ERUQgSvbtTR5WyKrwtBDYjF958I}"

usage() {
  echo "Usage: $0 <label> [index]"
  echo "  <label>  VM name prefix, e.g. lustrelab-sf1"
  echo "  [index]  1..254 — lab LAN 10.66.<index-1>.0/24 on the 'secondary' bridge. Auto-picked if omitted."
}

err() { echo "ERROR: $*" >&2; exit 1; }
hex() { printf '%02x' "$1"; }

if [ "$#" -eq 0 ]; then usage >&2; exit 1; fi
if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then usage; exit 0; fi
LABEL="$1"
FORCE_N="${2:-}"

# ---------------------------------------------------------------------------
# Prechecks — all user-space, no sudo anywhere
# ---------------------------------------------------------------------------
command -v qemu-img >/dev/null || err "qemu-img missing (dnf install qemu-kvm)"
command -v curl     >/dev/null || err "curl missing (dnf install curl)"
command -v virsh    >/dev/null || err "virsh missing (dnf install libvirt libvirt-client)"

ISO_TOOL=""
for t in mkisofs genisoimage xorrisofs; do
  if command -v "$t" >/dev/null; then ISO_TOOL="$t"; break; fi
done
[ -n "$ISO_TOOL" ] || err "need mkisofs/genisoimage/xorrisofs for the cloud-init seed ISO (dnf install genisoimage)"

# generate-vm connects to qemu:///session and resolves networks there; keep that,
# but tolerate hosts where the default URI is the one that knows the networks.
VIRSH_ARGS=(-c qemu:///session)
if ! virsh "${VIRSH_ARGS[@]}" uri >/dev/null 2>&1; then
  VIRSH_ARGS=()
  if ! virsh uri >/dev/null 2>&1; then
    err "no libvirt connection for your user — ask the admin: dnf install libvirt qemu-kvm"
  fi
fi
vsh() { virsh "${VIRSH_ARGS[@]}" "$@"; }
if ! vsh net-info "$INTERNAL_NET" >/dev/null 2>&1; then
  if [ "${#VIRSH_ARGS[@]}" -gt 0 ] && virsh net-info "$INTERNAL_NET" >/dev/null 2>&1; then
    VIRSH_ARGS=()
    echo ">> note: '$INTERNAL_NET' lives on the default libvirt URI — using plain virsh"
  else
    err "no '$INTERNAL_NET' network visible to your libvirt daemon (check: virsh net-list)"
  fi
fi
if ! vsh net-info "$EXT_BRIDGE" >/dev/null 2>&1; then
  echo ">> note: no '$EXT_BRIDGE' network under this daemon — generate-vm attaches eth0 to a"
  echo "         BRIDGE of that name, which may not be a network object; continuing optimistically"
fi

if ! { [ -r /dev/kvm ] && [ -w /dev/kvm ]; }; then
  err "/dev/kvm is not accessible to you — ask the admin to add you to the kvm group"
fi
if command -v getenforce >/dev/null && [ "$(getenforce)" = Enforcing ]; then
  echo ">> note: SELinux is Enforcing; session VMs in your home dir usually work,"
  echo "   but if a VM dies to permission denials at start, that's the suspect."
fi

# Machine type + emulator, from the session daemon's own capabilities
EMU=$( { vsh capabilities 2>/dev/null || true; } | { sed -n 's@.*<emulator>\([^<]*\)</emulator>.*@\1@p' || true; } | head -1)
MACHINE=$( { vsh domcapabilities 2>/dev/null || true; } | { grep -oE 'pc-q35-[0-9.]+' || true; } | sort -Vu | tail -1)
MACHINE="${MACHINE:-q35}"

[[ "$LABEL" =~ ^[a-zA-Z0-9._-]+$ ]] || err "invalid label '$LABEL' (use [a-zA-Z0-9._-])"

# ---------------------------------------------------------------------------
# Base image — the pinned AlmaLinux 9.7 GenericCloud (download once, per user)
# ---------------------------------------------------------------------------
mkdir -p "$IMAGES" "$SEEDS" "$STATE"
if [ ! -f "$IMG" ]; then
  echo ">> downloading pinned AlmaLinux 9.7 GenericCloud base (~600MB, once per user)"
  curl -fL --progress-bar -o "$IMG.tmp" "$IMG_URL"
  mv "$IMG.tmp" "$IMG"
fi
qemu-img info "$IMG" >/dev/null || err "base image corrupt — rm $IMG and re-run"
# (the "|| true" braces keep a no-match grep from tripping pipefail)
BASE_BYTES=$( { qemu-img info --output=json "$IMG" 2>/dev/null || true; } \
  | { grep -oE '"virtual-size"[[:space:]]*:[[:space:]]*[0-9]+' || true; } \
  | { grep -oE '[0-9]+$' || true; } | sort -n | tail -1)
if ! [[ "$BASE_BYTES" =~ ^[0-9]+$ ]]; then
  echo ">> note: couldn't read the base's virtual size — skipping the overlay-size sanity check"
  BASE_BYTES=""
fi

# ---------------------------------------------------------------------------
# Lab index allocation (markers under run/session/state; recycled automatically
# once a label's VMs are gone). Index picks the subnet: 10.66.<index-1>.0/24
# ---------------------------------------------------------------------------
prune_markers() {
  local m label n
  for m in "$STATE"/index-*; do
    [ -f "$m" ] || continue
    n="${m##*-}"; label="$(cat "$m")"
    if ! vsh dominfo "$label-serverA" >/dev/null 2>&1; then
      echo ">> recycling lab index $n (no VMs left for '$label')"
      rm -f "$m"
    fi
  done
}

if vsh dominfo "$LABEL-serverA" >/dev/null 2>&1; then
  echo "VMs for '$LABEL' already exist — nothing to do."
  echo "Wipe them with the block at the end of a fresh run, or:"
  echo "  for v in serverA serverB client; do virsh ${VIRSH_ARGS[*]} undefine $LABEL-\$v; done"
  echo "  rm -rf $RUN"
  exit 0
fi
prune_markers

if [ -n "$FORCE_N" ]; then
  N="$FORCE_N"
  { [[ "$N" =~ ^[0-9]+$ ]] && [ "$N" -ge 1 ] && [ "$N" -le 254 ]; } || err "index must be 1..254"
  for m in "$STATE"/index-*; do
    [ -f "$m" ] || continue
    if [ "$(cat "$m")" = "$LABEL" ]; then
      err "label '$LABEL' is registered under index ${m##*-} but its VMs are gone — delete $m or reuse that label"
    fi
  done
  if [ -f "$STATE/index-$N" ]; then
    err "lab index $N already taken by '$(cat "$STATE/index-$N")' — pick another"
  fi
else
  N=""
  for n in $(seq 1 254); do
    if [ ! -f "$STATE/index-$n" ]; then N="$n"; break; fi
  done
  [ -n "$N" ] || err "no free lab index in 1..254"
fi
echo "$LABEL" > "$STATE/index-$N"

LAN3=$((N - 1))           # 3rd octet of the lab LAN
P="10.66.$LAN3"           # subnet 10.66.$LAN3.0/24 (serverA .11 / serverB .12 / client .13)

echo ">> lab '$LABEL': index $N, lab LAN $P.0/24 on '$INTERNAL_NET' (eth0 = $EXT_BRIDGE bridge, DHCP)"

# ---------------------------------------------------------------------------
# Storage helpers
# ---------------------------------------------------------------------------
mk_qcow2() { # $1=path $2=size  (plain data disk)
  [[ "$2" =~ ^[0-9]+[KMGT]?$ ]] || err "mk_qcow2: bad size '$2' for $1"
  rm -f "$1"
  qemu-img create -f qcow2 "$1" "$2" >/dev/null
}
mk_overlay() { # $1=path  (12G overlay on the pinned base)
  # Guard: an overlay smaller than the backing's virtual size truncates the
  # guest GPT (backup header past end of disk) -> no partitions on boot ->
  # dracut emergency shell. 12G vs the base's 10 GiB keeps us safe.
  local bytes=$((12 * 1073741824))
  if [ -n "$BASE_BYTES" ] && [ "$BASE_BYTES" -gt "$bytes" ]; then
    rm -f "$STATE/index-$N"
    err "base image ($BASE_BYTES bytes) is too big to overlay with a 12G root — bump the overlay size in mk_overlay()"
  fi
  rm -f "$1"
  qemu-img create -f qcow2 -F qcow2 -b "$IMG" "$1" 12G >/dev/null
  qemu-img info "$1" >/dev/null || err "broken overlay $1"
}

# stale files from an earlier (wiped) run of this label
rm -f "$RUN/$LABEL"-*.xml "$RUN/images/$LABEL"-*.qcow2 2>/dev/null
rm -rf "$SEEDS/$LABEL"-* 2>/dev/null

# ---------------------------------------------------------------------------
# Per-VM: cloud-init seed + disks + domain XML + define + start
# ---------------------------------------------------------------------------
rand_mac() { printf '52:54:00:%02x:%02x:%02x' $((RANDOM % 256)) $((RANDOM % 256)) $((RANDOM % 256)); }

seed_and_launch() { # $1=role $2=ip_last $3=mem(MiB) $4=vcpus
  local role="$1" ipl="$2" mem="$3" vcpus="$4"
  local vmname="$LABEL-$role"
  local mac0="$(rand_mac)" mac1="$(rand_mac)"
  local root="$IMAGES/$vmname-root.qcow2"
  local iso="$SEEDS/$vmname-seed.iso"
  local xml="$RUN/$vmname.xml"

  # --- cloud-init seed (thin scaffold; the build is manual, README Part 2) ---
  local dir="$SEEDS/$vmname-dir"
  rm -rf "$dir"; mkdir -p "$dir"
  local ud="cloud/user-data-server"
  [ "$role" = client ] && ud="cloud/user-data-client"
  cp "$ud" "$dir/user-data"
  if [ -n "$SSH_KEY" ]; then
    printf '\nssh_authorized_keys:\n  - %s\n' "$SSH_KEY" >> "$dir/user-data"
  fi
  {
    echo "instance-id: lustrelab-$LABEL-$role-$(date +%s)"
    echo "local-hostname: $vmname"
  } > "$dir/meta-data"
  # generate-vm's two-profile netplan, MAC-matched; the lab LAN is static
  # (no routes on eth1 on purpose — different indexes stay isolated)
  {
    echo "version: 2"
    echo "ethernets:"
    echo "  primary:"
    echo "    match:"
    echo "      macaddress: \"$mac0\""
    echo "    dhcp4: true"
    echo "    dhcp6: false"
    echo "  secondary:"
    echo "    match:"
    echo "      macaddress: \"$mac1\""
    echo "    dhcp4: false"
    echo "    dhcp6: false"
    echo "    addresses: [$P.$ipl/24]"
  } > "$dir/network-config"
  if ! "$ISO_TOOL" -J -R -V cidata -o "$iso" "$dir" >/dev/null 2>&1; then
    rm -f "$STATE/index-$N"
    err "seed ISO build failed for $role"
  fi

  # --- disks ---
  local extra_disks=""
  case "$role" in
    # "disk size" pairs, ONE pair per line — the read loop below splits per line
    serverA) extra_disks=$'vdb 2G\nvdc 5G\nvdd 8G' ;;   # MGS / MDT0 / OST0
    serverB) extra_disks=$'vdb 8G\nvdc 5G' ;;           # OST1 / spare
    client)  extra_disks="" ;;
  esac
  mk_overlay "$root"
  local disks_xml="" dev size
  while read -r dev size; do
    [ -n "$dev" ] || continue
    [ -n "$size" ] || err "internal: disk '$dev' of $role has no size (extra_disks pairs broken)"
    mk_qcow2 "$IMAGES/$vmname-$dev.qcow2" "$size"
    disks_xml+="    <disk type='file' device='disk'>
      <driver name='qemu' type='qcow2'/>
      <source file='$IMAGES/$vmname-$dev.qcow2'/>
      <target dev='$dev' bus='virtio'/>
    </disk>
"
  done <<< "$extra_disks"

  # --- domain XML ---
  local emu_line=""
  if [ -n "$EMU" ]; then emu_line="    <emulator>$EMU</emulator>"; fi

  cat > "$xml" <<XEOF
<domain type='kvm'>
  <name>$vmname</name>
  <title>lustre lab $vmname (session)</title>
  <memory unit='MiB'>$mem</memory>
  <vcpu placement='static'>$vcpus</vcpu>
  <os>
    <type arch='x86_64' machine='$MACHINE'>hvm</type>
    <boot dev='hd'/>
  </os>
  <features><acpi/><apic/></features>
  <cpu mode='host-model'/>
  <clock offset='utc'/>
  <on_poweroff>destroy</on_poweroff>
  <on_reboot>restart</on_reboot>
  <on_crash>destroy</on_crash>
  <devices>
$emu_line
    <disk type='file' device='disk'>
      <driver name='qemu' type='qcow2'/>
      <source file='$root'/>
      <target dev='vda' bus='virtio'/>
    </disk>
$disks_xml    <disk type='file' device='cdrom'>
      <driver name='qemu' type='raw'/>
      <source file='$iso'/>
      <target dev='sda' bus='sata'/>
      <readonly/>
    </disk>
    <!-- primary: the external bridge, DHCP — internet + ssh straight to the VM -->
    <interface type='bridge'>
      <mac address='$mac0'/>
      <source bridge='$EXT_BRIDGE'/>
      <model type='virtio'/>
    </interface>
    <!-- secondary: the pre-existing lab network; static lab LAN per index -->
    <interface type='network'>
      <mac address='$mac1'/>
      <source network='$INTERNAL_NET'/>
      <model type='virtio'/>
    </interface>
    <rng model='virtio'>
      <backend model='random'>/dev/urandom</backend>
    </rng>
    <serial type='pty'>
      <target port='0'/>
    </serial>
    <console type='pty'>
      <target type='serial' port='0'/>
    </console>
    <memballoon model='virtio'/>
  </devices>
</domain>
XEOF

  local out
  if ! out=$(vsh define "$xml" 2>&1); then
    rm -f "$STATE/index-$N"
    vsh undefine "$vmname" >/dev/null 2>&1 || true   # no-op if nothing got defined
    echo "$out" >&2
    exit 1
  fi
  if ! out=$(vsh start "$vmname" 2>&1); then
    rm -f "$STATE/index-$N"
    vsh undefine "$vmname" >/dev/null 2>&1 || true   # start can leave a defined-but-dead domain — clean it
    echo "$out" >&2
    if grep -qiE "$INTERNAL_NET" <<< "$out"; then
      echo "HINT: the '$INTERNAL_NET' network didn't resolve for the session daemon — check with: virsh net-list" >&2
    fi
    exit 1
  fi
  echo ">> $vmname starting  (lab LAN $P.$ipl; will take its ext-bridge DHCP address in a minute)"
}

echo ">> lab '$LABEL': index $N, lab LAN $P.0/24 on '$INTERNAL_NET', ext = $EXT_BRIDGE (DHCP)"
seed_and_launch serverA 11 2048 2
seed_and_launch serverB 12 1536 1
seed_and_launch client  13 1536 1

cat <<EOF

==================== lab "$LABEL" (index $N) ====================
  lab LAN (secondary bridge):  $P.0/24
  serverA:   $P.11   vdb=2G MGS   vdc=5G MDT0   vdd=8G OST0
  serverB:   $P.12   vdb=8G OST1  vdc=5G spare
  client:    $P.13   mounts the filesystem via /etc/fstab
  password (all): lustrelab — almalinux user, passwordless sudo${SSH_KEY:+ + your ssh key}

  ssh: each VM takes a DHCP address on the '$EXT_BRIDGE' bridge — grab it from
  the login banner:
    virsh ${VIRSH_ARGS[*]} console $LABEL-serverA     # then press Enter and read the banner
  or after login, run 'ip a' and ssh almalinux@<eth0-ip> from wherever you usually do.

  The VMs boot EMPTY — build the filesystem by hand (README.md -> Part 2):
    export SRV1=$P.11 SRV2=$P.12 CLT=$P.13

  Wipe this lab when you're done:
    for v in serverA serverB client; do
      virsh ${VIRSH_ARGS[*]} destroy $LABEL-\$v 2>/dev/null
      virsh ${VIRSH_ARGS[*]} undefine $LABEL-\$v 2>/dev/null
    done
    rm -f $IMAGES/$LABEL-*.qcow2
    rm -rf $SEEDS/$LABEL-*
    rm -f $RUN/$LABEL-*.xml
    rm -f $STATE/index-$N
===========================================================================
EOF

