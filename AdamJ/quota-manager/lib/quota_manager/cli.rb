# frozen_string_literal: true

require "dry/cli"
require "etc"
require "fileutils"
require "json"
require "time"

require_relative "version"
require_relative "reader"
require_relative "subjects"

module QuotaManager
  module CLI
    # Commands callable in the executable — dry-cli style, sacct-gem conventions.
    module Commands
      extend Dry::CLI::Registry

      DEFAULT_MOUNT = "/mnt/lustre"
      DEFAULT_SUBJECT = "almalinux"
      SAMPLE_PATH = File.expand_path("../../lab/samples/samples.jsonl", __dir__)

      # Shared plumbing for all commands.
      module Helpers
        BAR_WIDTH = 12

        def pressure_bar(pct)
          filled = (pct * BAR_WIDTH / 100.0).round.clamp(0, BAR_WIDTH)
          color = if pct >= 90.0 then "\e[1;31m"
                  elsif pct >= 60.0 then "\e[1;33m"
                  else "\e[1;32m"
                  end
          bar = "#{"█" * filled}#{"░" * (BAR_WIDTH - filled)}"
          "#{color}#{bar}\e[0m #{pct.round(1)}%"
        end

        def name_map(ids)
          ids.each_with_object({}) do |id, h|
            next if h.key?(id)
            name = reader_once.run("getent passwd #{id} | cut -d: -f1").strip
            h[id] = name unless name.empty?
          rescue StandardError
            nil
          end
        end

        def reader_once
          @reader_once ||= QuotaReader.new
        end
        module_function
        def reader(opts)
          forced = if opts[:onbox] then :onbox
                   elsif opts[:twohop] then :twohop
                   elsif opts[:proxyjump] then :proxyjump
                   end
          opts.delete(:onbox); opts.delete(:twohop); opts.delete(:proxyjump)
          QuotaReader.new(mode: forced)
        end

        def current_user_name
          Etc.getlogin || ENV["USER"] || ENV["LOGNAME"] || Etc.getpwuid(Process.uid)&.name
        rescue StandardError
          ENV["USER"]
        end

        def resolve_subject(opts, r)
          kind = opts[:group] ? :group : :user
          name = opts[:group] ||
                 opts[:user] ||
                 default_subject(r)
          [kind, name]
        end

        # On-box: the invoking account. Remote (local tool driving the lab):
        # the lab user — the local user rarely exists on the VM.
        def default_subject(r)
          r.mode == :onbox ? current_user_name : DEFAULT_SUBJECT
        end

        def render_quota(q)
          puts "Quota for #{q.kind || 'user'} #{q.subject} (#{q.id}) on #{q.mount}"
          puts format("  blocks: used %-12d soft %-12s hard %-12s %s",
                      q.used_kb, fmt_limit(q.soft_kb), fmt_limit(q.hard_kb), fmt_grace(q.block_grace))
          puts format("  files : used %-12d soft %-12s hard %-12s %s",
                      q.used_files, fmt_limit(q.soft_files), fmt_limit(q.hard_files), fmt_grace(q.file_grace))
          if q.targets && !q.targets.empty?
            puts "  targets:"
            q.targets.each do |t|
              puts format("    %-28s blocks used %-8s soft %-8s hard %-8s %s",
                          t[:target], t[:used_kb], fmt_limit(t[:soft_kb]), fmt_limit(t[:hard_kb]), fmt_grace(t[:block_grace]))
            end
          else
            puts "  targets: (none visible — quotas disabled, or enablement pending)"
          end
        end

        def fmt_limit(v) = v.to_i.positive? ? v.to_i.to_s : "none"
        def fmt_grace(g) = g.to_s.start_with?("[") ? g : "-"
      end

      # Show one subject's quota (blocks + files + per-target rows).
      class Show < Dry::CLI::Command
        include Helpers

        desc "Show quota usage for a user or group"

        option :user,    aliases: ["-u"], type: :string,  desc: "User name (default: current user)"
        option :group,   aliases: ["-g"], type: :string,  desc: "Group name"
        option :mount,   aliases: ["-m"], type: :string,  desc: "Mount path", default: DEFAULT_MOUNT
        option :json,    aliases: ["-j"], type: :boolean, desc: "Emit JSON"
        option :onbox,   type: :boolean, desc: "Run lfs locally (the deployed mode)"
        option :twohop,  type: :boolean, desc: "Run via rnd@ravage hop"
        option :proxyjump, type: :boolean, desc: "Run via ProxyJump"

        def call(**opts)
          r = reader(opts)
          kind, name = resolve_subject(opts, r)
          q = r.quota(kind, name, opts[:mount] || DEFAULT_MOUNT)
          opts[:json] ? puts(JSON.pretty_generate(q.to_h)) : render_quota(q)
        end
      end

      # List accounts available as quota subjects.
      class List < Dry::CLI::Command
        include Helpers

        desc "List lab accounts (candidate quota subjects)"

        option :group,  aliases: ["-g"], type: :boolean, desc: "List groups instead of users"
        option :limit,  aliases: ["-n"], type: :integer, desc: "Max rows", default: 25
        option :json,   aliases: ["-j"], type: :boolean, desc: "Emit JSON"
        option :onbox,  type: :boolean, desc: "Run getent locally"
        option :twohop, type: :boolean, desc: "Run via rnd@ravage hop"

        def call(**opts)
          kind = opts[:group] ? :group : :user
          subs = QuotaManager::Subjects.new(reader(opts)).list(kind, limit: opts[:limit])
          opts[:json] ? puts(JSON.pretty_generate(subs)) : (puts format("%-16s %s", "NAME", "ID"); subs.each { |s| puts format("%-16s %s", s[:name], s[:id]) })
        end
      end

      # Append a timestamped usage snapshot to the sampler JSONL.
      class Sample < Dry::CLI::Command
        include Helpers

        desc "Append current usage snapshot(s) to lab/samples/samples.jsonl"

        option :user,   aliases: ["-u"], type: :string, desc: "Sample one user (default: current user)"
        option :all,    aliases: ["-A"], type: :boolean, desc: "Sample every listed account"
        option :limit,  aliases: ["-n"], type: :integer, desc: "Max accounts with --all", default: 10
        option :out,    aliases: ["-o"], type: :string, desc: "Alternative JSONL output file"
        option :onbox,  type: :boolean, desc: "Run locally"
        option :twohop, type: :boolean, desc: "Run via rnd@ravage hop"

        def call(**opts)
          r = reader(opts)
          subjects = if opts[:all]
                       QuotaManager::Subjects.new(r).users(limit: opts[:limit]).map { |s| s[:name] }
                     else
                       [opts[:user] || default_subject(r)]
                     end
          out = opts[:out] || SAMPLE_PATH
          FileUtils.mkdir_p(File.dirname(out))
          ts = Time.now.utc.iso8601
          File.open(out, "a") do |f|
            subjects.each do |name|
              q = r.quota(:user, name)
              f.puts({ ts: ts, subject: name, id: q.id, used_kb: q.used_kb,
                       soft_kb: q.soft_kb, hard_kb: q.hard_kb,
                       used_files: q.used_files, block_grace: q.block_grace }.to_json)
            end
          end
          puts "sampled #{subjects.size} subject(s) -> #{out}"
        end
      end

      # Set a subject's quota via lfs setquota — blocks+files, soft+hard.
      class Set < Dry::CLI::Command
        include Helpers

        desc "Set soft/hard quota for a user or group (lfs setquota)"

        option :user,       aliases: ["-u"], type: :string,  desc: "User name (default: current)"
        option :group,      aliases: ["-g"], type: :string,  desc: "Group name"
        option :block_soft, aliases: ["-B"], type: :string,  desc: "Block soft limit, e.g. 64M", default: "64M"
        option :block_hard, aliases: ["-H"], type: :string,  desc: "Block hard limit, e.g. 256M", default: "256M"
        option :files_soft, aliases: ["-F"], type: :string,  desc: "Inode soft limit (qunit-bounded, min ~1024)", default: "1024"
        option :files_hard, aliases: ["-I"], type: :string,  desc: "Inode hard limit", default: "8192"
        option :mount,      aliases: ["-m"], type: :string,  desc: "Mount path"
        option :dry_run,    type: :boolean,  desc: "Print the command, do not run"
        option :onbox,      type: :boolean,  desc: "Run lfs locally"
        option :twohop,     type: :boolean,  desc: "Run via rnd@ravage hop"

        def call(**opts)
          r = reader(opts)
          kind, subject = resolve_subject(opts, r)
          cmd = QuotaManager::Admin.setquota_cmd(
            kind: kind, subject: subject,
            block_soft: opts[:block_soft], block_hard: opts[:block_hard],
            files_soft: opts[:files_soft], files_hard: opts[:files_hard],
            mount: opts[:mount] || DEFAULT_MOUNT
          )
          if opts[:dry_run]
            puts cmd
            return
          end
          puts "+ #{cmd}"
          r.run(cmd)
          puts "set OK for #{kind} #{subject}"
        rescue QuotaReader::CommandError => e
          abort "set FAILED: #{e.message}"
        end
      end

      # Seed throwaway users at staged fill levels: below-soft / in grace /
      # near-hard — the three states the dashboards have to tell apart.
      class Seed < Dry::CLI::Command
        include Helpers

        desc "Create demo users and fill quotas to staged levels"

        option :count,      aliases: ["-c"], type: :integer, desc: "Users to create", default: 3
        option :base,       type: :string,   desc: "Username prefix", default: "test"
        option :uid_start,  type: :integer,  desc: "First uid", default: 2001
        option :block_soft, type: :string,   desc: "Block soft limit per user", default: "64M"
        option :block_hard, type: :string,   desc: "Block hard limit per user", default: "256M"
        option :files_soft, type: :string,   desc: "Inode soft limit per user", default: "1024"
        option :files_hard, type: :string,   desc: "Inode hard limit per user", default: "8192"
        option :dry_run,    type: :boolean,  desc: "Print plan, do not run"
        option :onbox,      type: :boolean,  desc: "Run locally"
        option :twohop,     type: :boolean,  desc: "Run via rnd@ravage hop"

        def call(**opts)
          r = reader(opts)
          hard_mib = QuotaManager::Admin.to_mib(opts[:block_hard])
          plan = fill_plan(opts[:count].to_i, hard_mib)
          puts "seed plan: #{opts[:base]}_[1..#{opts[:count]}], hard #{opts[:block_hard]}, files hard #{opts[:files_hard]}"
          plan.each do |i, blocks_mib, files|
            puts format("  %s_%-2d -> %4d MiB, %d files (fraction of hard: %.0f%%)",
                        opts[:base], i, blocks_mib, files, (blocks_mib / hard_mib.to_f * 100).round)
            next if opts[:dry_run]
            seed_user(r, opts, i, blocks_mib, files)
          end
          puts opts[:dry_run] ? "(dry run)" : "seeded"
        end

        private

        def seed_user(r, opts, i, blocks_mib, files)
          base, user = opts[:base], "#{opts[:base]}_#{i}"
          dir = "#{QuotaManager::Admin::SEED_PARENT}/#{user}"
          r.run(QuotaManager::Admin.ensure_user_cmd(user, opts[:uid_start].to_i + i - 1))
          r.run(QuotaManager::Admin.setquota_cmd(
                  kind: :user, subject: user,
                  block_soft: opts[:block_soft], block_hard: opts[:block_hard],
                  files_soft: opts[:files_soft], files_hard: opts[:files_hard],
                  mount: DEFAULT_MOUNT))
          r.run(QuotaManager::Admin.write_cmds(user, dir, blocks_mib, files))
          q = r.quota(:user, user, DEFAULT_MOUNT)
          puts format("    %-8s used %6d KiB (%s of soft %s) files %d  grace %s",
                      user, q.used_kb, q.used_kb.zero? ? "-" : "#{(q.used_kb / 1024.0).round}M",
                      opts[:block_soft], q.used_files, fmt_grace(q.block_grace))
        rescue StandardError => e
          puts "    #{user}: SEED STEP FAILED (#{e.class}: #{e.message.lines.first&.strip})"
          puts "    (continuing with remaining users)"
        end

        # [user_index, blocks_mib, files] with deliberate drama:
        # below-soft, past-soft (grace), near-hard
        def fill_plan(count, hard_mib)
          fractions = { 1 => 0.12, 2 => 0.35, 3 => 0.90 }
          files = { 1 => 500, 2 => 2000, 3 => 3000 }
          (1..[count, 3].min).map { |i| [i, (hard_mib * fractions[i]).round, files[i]] }
        end
      end

      # Version, sacct-style.
      class Version < Dry::CLI::Command
        desc "Print the version"

        def call(*)
          puts "QuotaManager version #{QuotaManager::VERSION}"
        end
      end

      # Admin overview — every accounted subject, ranked by pressure.
      class Overview < Dry::CLI::Command
        include Helpers

        desc "Leaderboard of all accounted subjects (lfs quota -a)"

        option :kind,   aliases: ["-k"], type: :string, desc: "user|group", default: "user"
        option :json,   aliases: ["-j"], type: :boolean, desc: "Emit JSON"
        option :onbox,  type: :boolean,  desc: "Run lfs locally"
        option :twohop, type: :boolean,  desc: "Run via rnd@ravage hop"

        def call(**opts)
          r = reader(opts)
          rows = r.all(opts[:kind].to_sym, DEFAULT_MOUNT)
          ranked = rows.sort_by do |row|
            lim = (row[:hard_kb]).positive? ? row[:hard_kb] : row[:soft_kb]
            [lim.positive? ? -(row[:used_kb].to_f * 100 / lim).round(2) : -1e9]
          end
          if opts[:json]
            puts JSON.pretty_generate(ranked)
            return
          end
          names = name_map(ranked.map { |row| row[:subject] })
          puts format("%-10s %-10s %9s %8s  %-22s %12s %8s", "SUBJECT", "NAME", "USED_KB", "%LIM", "PRESSURE", "HARD_KB", "GRACE")
          ranked.each do |row|
            lim = row[:hard_kb].positive? ? row[:hard_kb] : row[:soft_kb]
            pct = lim.positive? ? row[:used_kb] * 100.0 / lim : nil
            puts format("%-10s %-10s %9d %8s  %-22s %12d %8s",
                        row[:subject], names[row[:subject]] || "-",
                        row[:used_kb], pct ? "#{pct.round(1)}%" : "-",
                        pct ? pressure_bar(pct) : "-",
                        row[:hard_kb], fmt_grace(row[:block_grace]))
          end
        end
      end

      # Per-target matrix for one subject (the per-target headroom view).
      class Targets < Dry::CLI::Command
        include Helpers

        desc "Per-target breakdown for a subject (lfs quota -o/-m)"

        option :user,   aliases: ["-u"], type: :string, desc: "User name (default: lab user)"
        option :group,  aliases: ["-g"], type: :string, desc: "Group name"
        option :json,   aliases: ["-j"], type: :boolean, desc: "Emit JSON"
        option :onbox,  type: :boolean,  desc: "Run lfs locally"
        option :twohop, type: :boolean,  desc: "Run via rnd@ravage hop"

        def call(**opts)
          r = reader(opts)
          kind, name = resolve_subject(opts, r)
          rows = r.targets_of(kind, name, DEFAULT_MOUNT)
          opts[:json] ? puts(JSON.pretty_generate(rows)) : (puts "Per-target for #{kind} #{name}"
          rows.each do |t|
            puts format("  %-6s blocks used %-8s soft %-8s hard %-8s files used %-6s hard %-6s",
                        t[:target], t[:used_kb].to_s, fmt_limit(t[:soft_kb]), fmt_limit(t[:hard_kb]),
                        t[:used_files].to_s, fmt_limit(t[:hard_files]))
          end)
        end
      end

      register "show", Show
      register "list", List
      register "sample", Sample
      register "overview", Overview
      register "targets", Targets
      register "set", Set
      register "seed", Seed
      register "version", Version, aliases: ["-v", "--version"]
    end
  end
end
