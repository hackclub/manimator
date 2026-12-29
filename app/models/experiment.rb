# Deterministic, namespaced bucketing for holdouts and A/B arms (ADR-0057, ADR-0071). The one
# place that knows how a person is sorted into an experiment, so the rule can't drift between
# copies the way it had — four hand-written SHA256-modulo sites, one of them a per-call rand.
#
# One hash of "name-id" decides the bucket, which buys two things:
#   - reproducibility: the same id lands in the same bucket every time, so an arm can be
#     recomputed and audited from a stable id, and never moves on a retry; and
#   - independence: two experiments that share an id (say the same visitor_id) are uncorrelated
#     because the name is part of the hash — a second per-visitor arm can't silently mirror the
#     first and confound both readouts.
#
# NEVER use rand for a holdout — a per-call coin flip can't be reproduced or audited. And never
# change a name, a share, or the hashing of a LIVE experiment: it reshuffles everyone and
# invalidates that arm's history ("Measure causally", docs/engineering-principles.md). New experiments pick a fresh name.
module Experiment
  module_function

  # Which bucket a stable id falls in for a named experiment. `into` is the list of buckets
  # (returns one of them) or an Integer n (returns an index 0...n). Uniform over the hash.
  def bucket(name, id, into:)
    list = into.is_a?(Integer) ? (0...into).to_a : into
    list[digest(name, id) % list.size]
  end

  # Whether a stable id is in the held-out `share` (0.0..1.0) of a named experiment — the same
  # share every time, so the control group is stable across runs. Resolution is one percent.
  def holdout?(name, id, share:)
    digest(name, id) % 100 < share * 100
  end

  # The namespaced hash as a non-negative integer. The name is what keeps two experiments on the
  # same id independent; the full-width digest keeps the modulo close to uniform.
  def digest(name, id)
    Digest::SHA256.hexdigest("#{name}-#{id}").to_i(16)
  end
end
