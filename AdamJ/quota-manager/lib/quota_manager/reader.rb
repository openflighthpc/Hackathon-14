#!/usr/bin/env ruby
# frozen_string_literal: true

# QuotaReader — reads Lustre quota output and parses it into Quota structs.
#
# Modes:
#   :onbox     — commands run locally (deployed on a lab VM with /usr/bin/lfs)
#   :twohop    — mac → rnd@ravage → almalinux@<client> → lab   (default here)
#   :proxyjump — ssh -J (only if the jumping key is baked into the VM)
#
# The parser is fixtures-tested (test/).

require "open3"

Quota = Struct.new(:kind, :subject, :id, :mount,
                   :used_kb, :soft_kb, :hard_kb, :block_grace,
                   :used_files, :soft_files, :hard_files, :file_grace,
                   :targets, keyword_init: true)

class QuotaReader
  class CommandError < StandardError; end
  HEADER = /Disk quotas for (usr|grp) (\S+) \((uid|gid) (\d+)\)/.freeze

  attr_reader :client, :jump, :mode

  def initialize(client: ENV.fetch("QM_CLIENT", "almalinux@10.151.0.81"),
                 jump: ENV.fetch("QM_JUMP", "rnd@ravage"),
                 mode: nil)
    @client = client
    @jump = jump
    @mode = mode || (File.executable?("/usr/bin/lfs") ? :onbox : :twohop)
  end

  # Runs an arbitrary command in the selected mode. Raises on failure.
  # Public so other readers (subjects enumeration, samplers) reuse the plumbing.
  def run(cmd)
    case @mode
    when :onbox
      remote = cmd
    when :twohop
      # The inner command must reach ravage as ONE quoted argument, or
      # ravage's shell interprets redirects/or-chains itself (e.g. running
      # `sudo` locally instead of on the client). Single-quote the whole
      # inner line; therefore no single quotes inside cmd (lab cmds obey).
      inner = %(ssh #{SSH_FLAGS} #{@client} "#{cmd}")
      remote = %(ssh -o BatchMode=yes -o ConnectTimeout=8 -o StrictHostKeyChecking=accept-new #{@jump} '#{inner}')
    when :proxyjump
      remote = %(ssh -J #{@jump} -o BatchMode=yes -o ConnectTimeout=8 ) +
               %(#{SSH_FLAGS} #{@client} "#{cmd}")
    else
      raise ArgumentError, "unknown mode #{@mode.inspect}"
    end
    out, _err, st = Open3.capture3(remote)
    raise "#{cmd} failed in #{mode} mode (#{st&.exitstatus}):\n#{out.strip}" unless st&.success?
    out
  end

  # Quota admin (setquota, quota for other users) is root-only, so lfs
  # runs under sudo by default. Set QM_SUDO=false for a root shell.
  def lfs(args)
    sudo = ENV.fetch("QM_SUDO", "true") == "true" ? "sudo -n " : ""
    run("#{sudo}lfs #{args} 2>&1")
  end

  # Grace tokens print as "-", "--" or "[ 7 days ]" — the bracketed form
  # splits into multiple whitespace tokens, so we reconstruct it on pop.
  def pop_grace(tokens)
    return tokens.pop unless tokens.last == "]"
    parts = [tokens.pop]
    parts.unshift(tokens.pop) until tokens.empty? || tokens.last.start_with?("[")
    parts.unshift(tokens.pop)
    parts.join(" ")
  end

  # Fetch the quota of `kind` (:user/:group) for `subject` on `mount`.
  def quota(kind, subject, mount = "/mnt/lustre")
    flag = kind == :user ? "-u" : "-g"
    parse(lfs("quota #{flag} #{subject} #{mount}"), mount).tap { |q| q.kind = kind }
  end

  # `lfs quota -a -u` — every accounted subject in one query.
  # Row format: mount quota_id kbytes bquota blimit bgrace files iquota ilimit igrace
  def all(kind = :user, mount = "/mnt/lustre")
    flag = kind == :user ? "-u" : "-g"
    text = lfs("quota -a #{flag} -n #{mount}")
    text.lines.reject { |l| l.lstrip.start_with?("#") }.filter_map do |line|
      t = line.strip.split(/\s+/)
      next unless t.size == 10 && t[0] == mount
      file_grace = pop_grace([t[9]])
      { subject: t[1], used_kb: t[2].to_i, soft_kb: t[3].to_i, hard_kb: t[4].to_i,
        block_grace: t[5], used_files: t[6].to_i, soft_files: t[7].to_i,
        hard_files: t[8].to_i, file_grace: file_grace }
    end
  end

  # Per-target queries for one subject. Targets discovered from lfs df
  # ([OST:n]/[MDT:n]); each queried with -o (OST index) / -m (MDT index).
  # NOTE: the per-target data row has NO leading label column — exactly 8
  # whitespace tokens: kbytes bquota blimit bgrace files iquota ilimit igrace.
  def targets_of(kind, subject, mount = "/mnt/lustre")
    flag = kind == :user ? "-u" : "-g"
    df = lfs("df -i #{mount}")
    df.lines.filter_map do |l|
      md = l.match(/\S+_UUID\s+\S+.*\[(MDT|OST):(\d+)\]/) or next
      type, idx = md[1], md[2]
      out = lfs("quota #{flag} #{subject} -#{type == "MDT" ? "m" : "o"} #{idx} #{mount}")
      row = out.lines.reverse.find { |line| line.strip.split(/\s+/).size == 8 }
      next {} unless row
      t = row.strip.split(/\s+/)
      next {} if t[0].to_i.zero? && t[4].to_i.zero? && idx != "0"
      { target: "#{type}:#{idx}", used_kb: t[0].to_i, soft_kb: t[1].to_i, hard_kb: t[2].to_i,
        block_grace: t[3], used_files: t[4].to_i, soft_files: t[5].to_i,
        hard_files: t[6].to_i, file_grace: t[7] }
    end
  end

  # Parse raw `lfs quota` text. Aggregate row = the line naming `mount`;
  # any `<target>_UUID` rows become the per-target breakdown.
  # Comment lines (fixture annotations) are ignored.
  def parse(text, mount = "/mnt/lustre", kind: :user)
    lines = text.lines.reject { |l| l.lstrip.start_with?("#") }
    header = lines.find { |l| l =~ HEADER } or raise "no quota header found"
    _full, _kind, sname, _idtype, sid = header.match(HEADER).to_a

    targets = lines.grep(/^\s*\S+_UUID\s+/).map { |line|
      v = consume_row(line)
      { target: v[:label], used_kb: v[:used_kb], soft_kb: v[:soft_kb],
        hard_kb: v[:hard_kb], block_grace: v[:grace1],
        used_files: v[:used_files], soft_files: v[:soft_files],
        hard_files: v[:hard_files], file_grace: v[:grace2] }
    }

    agg = lines.find { |l| l.include?(mount) } or raise "no row for #{mount}"
    v = consume_row(agg)
    Quota.new(subject: sname, id: sid, mount: mount, kind: kind,
              used_kb: v[:used_kb], soft_kb: v[:soft_kb],
              hard_kb: v[:hard_kb], block_grace: v[:grace1],
              used_files: v[:used_files], soft_files: v[:soft_files],
              hard_files: v[:hard_files], file_grace: v[:grace2],
              targets: targets)
  end

  private

  SSH_FLAGS = "-o ConnectTimeout=8 -o StrictHostKeyChecking=accept-new"

  def consume_row(line)
    t = line.strip.split(/\s+/)
    label = t.shift # mount path or target UUID
    file_grace = pop_grace(t)
    hard_files = t.pop.to_i
    soft_files = t.pop.to_i
    used_files = t.pop.to_i
    block_grace = pop_grace(t)
    hard_kb = kb(t.pop)
    soft_kb = kb(t.pop)
    used_kb = kb(t.pop)
    { label: label, used_files: used_files, soft_files: soft_files, hard_files: hard_files,
      grace2: file_grace, used_kb: used_kb, soft_kb: soft_kb,
      hard_kb: hard_kb, grace1: block_grace }
  end

  # kbytes column: raw 1KiB blocks (no -h); tolerate suffixed values if any
  def kb(value)
    v = value.to_s.strip
    return v.to_i * 1_048_576 if v =~ /[GM]\z/i && v !~ /k\z/i
    return v.to_i * 1024       if v =~ /k\z/i
    v.to_i
  end
end
