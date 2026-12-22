require "test_helper"

class ExperimentTest < ActiveSupport::TestCase
  test "the same name and id always land in the same bucket" do
    into = %w[a b c d]
    first = Experiment.bucket("exp", 42, into:)
    assert_includes into, first
    10.times { assert_equal first, Experiment.bucket("exp", 42, into:) }
  end

  test "bucket with an Integer returns a stable index in 0...n" do
    idx = Experiment.bucket("exp", "someone", into: 7)
    assert_includes 0...7, idx
    assert_equal idx, Experiment.bucket("exp", "someone", into: 7)
  end

  test "buckets are spread roughly uniformly across ids" do
    tally = (1..4000).map { |id| Experiment.bucket("spread", id, into: 4) }.tally
    tally.each_value { |n| assert_in_delta 1000, n, 150, tally.inspect }
  end

  test "a holdout is stable and close to its share" do
    held = (1..4000).select { |id| Experiment.holdout?("exp", id, share: 0.1) }
    assert_in_delta 400, held.size, 120
    # Deterministic: the same ids are held out on a second pass.
    assert_equal held, (1..4000).select { |id| Experiment.holdout?("exp", id, share: 0.1) }
  end

  test "the name decorrelates two experiments on the same ids" do
    # Two experiments keyed by the same ids must not assign identically; the namespace is what
    # prevents a second per-visitor arm from mirroring the first (the confound this PORO kills).
    ids = (1..2000).to_a
    a = ids.map { |id| Experiment.bucket("exp-a", id, into: 2) }
    b = ids.map { |id| Experiment.bucket("exp-b", id, into: 2) }
    agreement = a.zip(b).count { |x, y| x == y }.to_f / ids.size
    assert_in_delta 0.5, agreement, 0.1, "arms should be independent, not correlated"
  end

  test "Nudge.holdout? assignment is preserved by the extraction" do
    # The nudge holdout is a live experiment: this keeps the exact seed and width it always had,
    # so nobody's holdout membership moves.
    user = User.new(id: 1234)
    expected = Digest::SHA256.hexdigest("manimator-holdout-1234").to_i(16) % 100 < Nudge::HOLDOUT_SHARE * 100
    assert_equal expected, Nudge.holdout?(user)
  end
end
