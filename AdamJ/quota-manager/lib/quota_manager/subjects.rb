# frozen_string_literal: true

# Subjects — enumerates accounts that are candidates for quota accounting.
#
# Today: getent (system accounts with uid/gid >= 1000) on the lab VM.
# Tomorrow (post-enablement): the per-target accounting keys, which list
# every UID the targets are actually tracking.
module QuotaManager
  class Subjects
    MIN_SYSTEM_ID = 1000

    attr_reader :reader

    def initialize(reader)
      @reader = reader
    end

    # kind :user => getent passwd; :group => getent group
    # NOTE: no $-based awk/sed programs here — intermediate ssh hops would
    # eat the variables. Use hop-safe utilities and filter in Ruby.
    def list(kind, limit: nil)
      db = kind == :user ? "passwd" : "group"
      raw = @reader.run("getent #{db} | cut -d: -f1,3")
      parsed = raw.lines.filter_map do |l|
        name, id = l.strip.split(":", 2)
        next if name.nil? || name.empty? || id.nil?
        id = id[/\d+/].to_i
        next if id < MIN_SYSTEM_ID
        { name: name, id: id }
      end
      limit ? parsed.take(limit.to_i) : parsed
    end

    def users(**kw)   = list(:user, **kw)
    def groups(**kw)  = list(:group, **kw)
  end
end
