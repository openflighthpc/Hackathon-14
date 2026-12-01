# Quota Manager — Lustre Lab Hackathon Afternoon

Reads and tracks **Lustre quota usage** on the `lustrelab-aj` lab
(serverA `10.151.0.71`, serverB `10.151.0.143`, client `10.151.0.81`,
filesystem `10.66.3.0/24`, mounted at `/mnt/lustre`).

## Concept (from the brief)

Quota is a **state machine** — below soft limit → grace period → hard stop —
tracked as **two currencies** (blocks on each OST, inodes on the MDT) for
**users and groups**, enforced **per-target** (not per-filesystem).
This tool is the front-end: admin overview + user forecast.

## Layout

```
quota-manager/
├── README.md               ← you are here
├── bin/
│   └── quota_usage         ← CLI: read one subject's quota
├── lib/
│   └── quota_reader.rb     ← QuotaReader (ssh or on-box), Quota struct
├── test/
│   ├── test_quota_reader.rb   ← offline parser tests (fixtures, no ssh)
│   └── fixtures/
│       ├── lfs_quota_disabled.txt       (captured from aj, 2026-11-27)
│       ├── lfs_quota_enabled_predicted.txt   (PREDICTED shape, pre-enablement)
│       └── lfs_quota_grace_active.txt   (hand-built, grace bracket handling)
└── lab/
    ├── README.md           ← what goes here and why
    └── captures/           ← enabled-state output captured from the live lab
```

## Usage

Subcommands follow the `alces_sacct_cli_v2` (dry-cli) style:

```bash
quota_usage show        # one subject: blocks/files/grace + target rows (--user NAME, --group NAME, -m MOUNT, --json, --onbox, --twohop)
quota_usage list        # candidate subjects (getent): -g for groups, -n LIMIT, --json, --onbox, --twohop
quota_usage sample      # append usage snapshot(s) to lab/samples/samples.jsonl: -u NAME, -A (all), -n LIMIT, -o OUT, --onbox, --twohop
quota_usage version     # -v / --version
```

Examples:

```bash
# local (mac): parses the live lab over two-hop ssh (mac -> ravage -> client)
ruby -I lib bin/quota_usage show
ruby -I lib bin/quota_usage show --user tester --json
ruby -I lib bin/quota_usage list

# on-box (after deploy — needs ruby + gem install dry-cli on the VM)
ssh almalinux@10.151.0.81 ruby ~/quota-manager/bin/quota_usage show
ssh almalinux@10.151.0.81 ruby ~/quota-manager/bin/quota_usage sample -A

# offline tests only (never touch the lab)
ruby test/test_quota_reader.rb
```

Mode selection: auto-detects (`/usr/bin/lfs` present ⇒ on-box); force with
`show --onbox` / `show --twohop`. Execution defaults: on-box runs as the
invoking account; remote runs default to the lab's `almalinux` user.

## Deploy policy

Code is **developed only in this folder**. The lab gets it **only via ssh file
copy** (tar over two hops) — never by generating code on the VM. See
`bin/` deploy command in README history:

```bash
tar -C quota-manager -cf - . | \
  ssh rnd@ravage 'ssh almalinux@10.151.0.81 "mkdir -p ~/quota-manager && tar -xf - -C ~/quota-manager"'
```

## Roadmap

1. ✅ read one subject (`bin/quota_usage`)
2. enable quotas on MDT+OST0+OST1, capture real enabled shapes → `lab/captures/`
3. parse per-target rows (the per-target headroom matrix)
4. sampler: JSONL usage history → growth rates → "crosses grace in N days"
5. admin leaderboards (nearest to quota, fastest growing); user page ("me")
