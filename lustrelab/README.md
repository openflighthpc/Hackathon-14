# Lustre Lab Environment

A script for creating a small test environment for Lustre out of VMs. Uses an index for subnets so multiple lab environments can exist on the one host.

![](./LustreVMSetup.svg)

## Launch

To create:
```
export LAB_SSH_KEY="ssh-ed25519 BLAHBLAHBLAH"
./session-create.sh lustrelab-INITIALS INDEX # e.g. lustrelab-sf1 12
```

## Configure Lustre

Setup /etc/hosts on **all 3 VMs** (using the internal IPs on the 10.66 network of ServerA, ServerB and Client)
```
10.66.X.11	serverA mgs mdt0 ost0
10.66.X.12	serverB ost1
10.66.X.13	client
```

On serverA
```bash
# Use Lustre Kernel
dnf install -y kernel-5.14.0-611.13.1_lustre.el9 kernel-core-5.14.0-611.13.1_lustre.el9 kernel-modules-5.14.0-611.13.1_lustre.el9
grubby --set-default /boot/vmlinuz-5.14.0-611.13.1_lustre.el9.x86_64
reboot

# Check that Lustre kernel now being used
uname -r

# Lustre tools
dnf install -y kmod-lustre kmod-lustre-osd-ldiskfs lustre lustre-osd-ldiskfs-mount lustre-iokit

# Add interface to lustre network
modprobe lustre
lnetctl net add --net tcp0 --if eth1
lnetctl net show
```

On serverB
```bash
# Use Lustre Kernel
dnf install -y kernel-5.14.0-611.13.1_lustre.el9 kernel-core-5.14.0-611.13.1_lustre.el9 kernel-modules-5.14.0-611.13.1_lustre.el9
grubby --set-default /boot/vmlinuz-5.14.0-611.13.1_lustre.el9.x86_64
reboot

# Check that Lustre kernel now being used
uname -r

# Lustre tools
dnf install -y kmod-lustre kmod-lustre-osd-ldiskfs lustre lustre-osd-ldiskfs-mount lustre-iokit

# Add interface to lustre network
modprobe lustre
lnetctl net del --net tcp0 # get rid of any assumed ifaces (eth0) in net
lnetctl net add --net tcp0 --if eth1
lnetctl net show
```

On ServerA
```bash
# Format disks
mkfs.lustre --mgs --fsname=lustre --servicenode=serverA@tcp /dev/vdb
mkfs.lustre --mdt --fsname=lustre --mgsnode=serverA@tcp --servicenode=serverA@tcp --servicenode=serverB@tcp --index=0 /dev/vdc
mkfs.lustre --ost --fsname=lustre --mgsnode=serverA@tcp --servicenode=serverA@tcp --servicenode=serverB@tcp --index=0 /dev/vdd

# Mount disks
mkdir -p /mnt/mgs /mnt/mdt /mnt/ost0 /mnt/lustre
mount -t lustre /dev/vdb /mnt/mgs
mount -t lustre /dev/vdc /mnt/mdt
mount -t lustre /dev/vdd /mnt/ost0
mount -t lustre serverA@tcp:/lustre /mnt/lustre

# View mount info
lfs df -h /mnt/lustre
```

On ServerB
```bash
# Format disk
mkdir -p /mnt/ost1
mkfs.lustre --ost --fsname=lustre --index=1 --mgsnode=serverA@tcp --servicenode=serverB@tcp /dev/vdb
mount -t lustre /dev/vdb /mnt/ost1
```

On Client
```bash
# Install Lustre tools
dnf install -y kmod-lustre-client lustre-client

# Add interface for lustre networking
modprobe lustre
lnetctl net del --net tcp0 # get rid of any assumed ifaces (eth0) in net
lnetctl net add --net tcp0 --if eth1
lnetctl net show

# Mount FS
mkdir -p /mnt/lustre
echo "serverA@tcp:/lustre /mnt/lustre lustre defaults,_netdev 0 0" >> /etc/fstab
mount /mnt/lustre

# Inspect the mount
lfs df -h /mnt/lustre
```
