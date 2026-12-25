# Run using bin/ci

CI.run do
  step "Setup", "bin/setup --skip-server"

  step "Tests: Rails", "bin/rails test"

  # Tests of the pure modules pulled out of the controllers (frames, playback, scrubbing, the worker host…), on Node's
  # own runner. No bundler, no node_modules, in keeping with the buildless importmap (ADR-0073). See test/js/README.md.
  step "Tests: JavaScript", "node --import ./test/js/register.mjs --test 'test/js/**/*_test.mjs'"

  # Real-pointer transition telemetry on changed editor UI files (exits in <100ms when none changed;
  # set SKIP_TRANSITION_AUDIT=1 in headless environments without local Chromium).
  unless ENV["SKIP_TRANSITION_AUDIT"] == "1"
    step "Tests: Transition audit (changed UI)", "bin/transition-audit check --changed --boot-server --fail-on=high"
  end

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
