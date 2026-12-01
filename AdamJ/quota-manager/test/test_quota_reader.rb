# frozen_string_literal: true

require "minitest/autorun"
require_relative "../lib/quota_manager/reader"

class QuotaReaderTest < Minitest::Test
  FIXTURES = File.expand_path("fixtures", __dir__)

  def fixture(name)
    File.read(File.join(FIXTURES, name))
  end

  def reader
    QuotaReader.new(mode: :onbox)
  end

  def test_parse_disabled_state
    q = reader.parse(fixture("lfs_quota_disabled.txt"))
    assert_equal "almalinux", q.subject
    assert_equal "1000", q.id
    assert_equal 0, q.used_kb
    assert_equal 0, q.soft_kb
    assert_equal 0, q.hard_kb
    assert_equal "-", q.block_grace
    assert_equal 0, q.used_files
    assert_equal "-", q.file_grace
    assert_empty q.targets
  end

  def test_parse_enabled_state_with_targets
    q = reader.parse(fixture("lfs_quota_enabled_predicted.txt"))
    assert_equal "almalinux", q.subject
    assert_equal 262_144, q.used_kb
    assert_equal 1_048_576, q.soft_kb
    assert_equal 2_621_440, q.hard_kb
    assert_equal "[ 7 days ]", q.block_grace
    assert_equal 17, q.used_files
    assert_equal 512, q.soft_files
    assert_equal 1024, q.hard_files
    assert_equal "-", q.file_grace
    assert_equal 2, q.targets.size
    t0 = q.targets.first
    assert_equal "lustre-OST0000_UUID", t0[:target]
    assert_equal 131_072, t0[:used_kb]
    assert_equal 524_288, t0[:soft_kb]
    assert_equal 1_310_720, t0[:hard_kb]
    assert_equal "-", t0[:block_grace]
  end

  def test_parse_both_graces_active
    q = reader.parse(fixture("lfs_quota_grace_active.txt"))
    assert_equal "tester", q.subject
    assert_equal "1005", q.id
    assert_equal "[ 7 days ]", q.block_grace
    assert_equal "[ 4 days ]", q.file_grace
    assert_equal 262_144, q.used_kb
    assert_equal 131_072, q.soft_kb
    assert_equal 524_288, q.hard_kb
    assert_empty q.targets
  end

  def test_pop_grace_forms
    r = reader
    assert_equal "-", r.pop_grace(%w[-])
    assert_equal "--", r.pop_grace(%w[--])
    assert_equal "[ 7 days ]", r.pop_grace(%w[[ 7 days ]])
  end

  def test_kb_units
    r = reader
    assert_equal 1024, r.send(:kb, "1k")
    assert_equal 15_728_640, r.send(:kb, "15M")
    assert_equal 7, r.send(:kb, "7")
  end
end
