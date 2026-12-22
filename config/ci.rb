# Run using bin/ci

CI.run do
  step "Setup", "bin/setup --skip-server"

  step "Tests: Rails", "bin/rails test"

  # Pure-ESM characterization tests for the editor's shared modules (FrameStore, renderPayload,
  # and — as they're extracted — the worker reply protocol and playback clock). No bundler, no
  # node_modules, consistent with the buildless importmap (ADR-0024). See test/js/README.md.
  step "Tests: JavaScript", "node --import ./test/js/register.mjs --test 'test/js/**/*_test.mjs'"

  step "Style: Ruby", "bin/rubocop"

  step "Security: Gem audit", "bin/bundler-audit"
  step "Security: Importmap vulnerability audit", "bin/importmap audit"
  step "Security: Brakeman code analysis", "bin/brakeman --quiet --no-pager --exit-on-warn --exit-on-error"


  # Optional: set a green GitHub commit status to unblock PR merge.
  # Requires the `gh` CLI and `gh extension install basecamp/gh-signoff`.
  # if success?
  #   step "Signoff: All systems go. Ready for merge and deploy.", "gh signoff"
  # else
  #   failure "Signoff: CI failed. Do not merge or deploy.", "Fix the issues and try again."
  # end
end
