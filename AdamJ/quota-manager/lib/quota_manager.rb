# frozen_string_literal: true

require_relative "quota_manager/version"
require_relative "quota_manager/reader"
require_relative "quota_manager/subjects"
require_relative "quota_manager/admin"
require_relative "quota_manager/cli"

# QuotaManager — reads and tracks Lustre quota usage on the lab.
module QuotaManager
  class Error < StandardError; end
end
