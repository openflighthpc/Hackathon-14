# lab/ — ground truth captured from the live lab

Everything in `captures/` is **real output** from the `lustrelab-aj` VMs
(serverA `10.151.0.71`, serverB `10.151.0.143`, client `10.151.0.81`),
fetched over ssh only. Nothing here is invented: `test/fixtures/` holds the
offline parser fixtures (including predicted shapes), while `captures/` holds
what the lab actually said after each step.

Planned captures (roadmap):

- `000-quota-disabled-lfs-quota.txt` — baseline (see `test/fixtures/` copy)
- `010-quota-enabled-lfs-quota.txt` — same command after enabling on MDT+OSTs
- `020-lctl-get_param-quota-keys.txt` — the per-target keys that appear once enabled
- `030-seeded-users.txt` — throwaway users + their first `lfs setquota`
- `040-sampler-*.jsonl` — sample history (used_kb over time) per subject

Capture commands (run by ssh'ing the files/commands over, never editing on-box):

| # | VM | command |
|---|----|---------|
| baseline | serverA | lfs quota -u almalinux /mnt/lustre |
| enabled | serverA | lfs quota -u almalinux /mnt/lustre |
| keys | serverA/serverB | lctl list_param | grep -i quota; lctl get_param <key> |
