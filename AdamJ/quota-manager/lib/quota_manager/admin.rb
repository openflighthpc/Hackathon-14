# frozen_string_literal: true

# Admin — command builders for setting quotas and seeding demo data.
# Pure functions here (unit-tested); execution stays in the CLI commands.
module QuotaManager
  module Admin
    SEED_PARENT = "/mnt/lustre/.seed"

    module_function

    # lfs setquota command line for a subject (values pass through to lfs,
    # which understands suffixes: 64M, 1G, raw numbers...)
    def setquota_cmd(kind:, subject:, block_soft:, block_hard:, files_soft:, files_hard:, mount: "/mnt/lustre")
      flag = kind == :user ? "-u" : "-g"
      "sudo -n lfs setquota #{flag} #{subject} " \
        "--block-softlimit #{block_soft} --block-hardlimit #{block_hard} " \
        "--inode-softlimit #{files_soft} --inode-hardlimit #{files_hard} #{mount}"
    end

    # Ensure a throwaway account exists on the seeding VM (fixed uid for
    # reproducibility); no-op if present. No $-constructs: multi-hop safe.
    def ensure_user_cmd(user, uid)
      "id -u #{user} >/dev/null 2>&1 || sudo -n useradd -M -u #{uid} #{user}"
    end

    # The demo fill plan: [fraction of block-hard, file count]
    def fill_plan(count)
      case count
      when 1 then [[0.30, 2]]
      when 2 then [[0.30, 2], [1.40, { files: true }]]
      else [[0.30, 2], [1.40, 8], [0.90, 4]]
      end
    end

    # Commands to create `blocks_mib` MiB + `files` files owned by `user`.
    # Written as root then chowned: quota counts by inode owner, and root
    # writes are the only path that does not touch SELinux policy on the
    # lab VMs (which the operator controls, not this tool).
    def write_cmds(user, dir, blocks_mib, files)
      pre = ["sudo -n mkdir -p #{dir}"]
      data = blocks_mib.positive? ? ["sudo -n dd if=/dev/zero of=#{dir}/payload.bin bs=1M count=#{blocks_mib}"] : []
      paths = (1..files).map { |i| "#{dir}/file_#{i}" }
      touches = files.positive? ? ["sudo -n touch #{paths.join(" ")}"] : []
      (pre + data + touches + ["sudo -n chown -R #{user} #{dir}"]).join(" && ")
    end

    # Parse a "64M"/"1G"/"5120" style value into MiB for seed math.
    def to_mib(value)
      v = value.to_s.strip
      m = v.match(/\A(\d+(?:\.\d+)?)\s*([KMG]?)\z/i)
      return v.to_i / 1024.0 if m && m[2].upcase == "K" && m[2] != ""
      return v.to_f if m && m[2] == ""
      v.to_f * { "M" => 1, "G" => 1024 }[m[2].upcase]
    end
  end
end
