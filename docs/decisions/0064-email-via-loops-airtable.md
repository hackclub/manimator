# ADR-0064: Outsource transactional email to Loops via an Airtable upsert; ActionMailer deliberately unused

- **Status:** evolving
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

π needs to send exactly one follow-up email to people who gave an email and left onboarding. The
codebase originally did this itself over SMTP (an `OnboardingMailer`, `config/initializers/mail.rb`,
a home-grown unsubscribe page). Hack Club has a standard delivery path (Loops) and an org rule that
**Airtable is the only sanctioned way to reach Loops — no direct Loops API**;
`hackclub/stardance`'s `Airtable::UserSyncJob` is the reference.

## Decision

**The app never sends email itself.** `OnboardingVisit::LoopsSync` upserts people (keyed by email)
into an Airtable `users` table with `Loops - manimator…` fields; Hack Club's Airtable→Loops sync
turns those into Loops contact properties; a **Loops workflow** fires on the `manimatorFollowupAt`
timestamp and sends the mail. Only the `sent` arm carries the followup fields, so holdouts and
duplicate-email visits never trigger a send ([ADR-0071](0071-experiment-one-bucketing-helper.md)). Loops owns
unsubscribe, so the app's unsubscribe page and SMTP config were deleted. The leftover `ApplicationMailer`
scaffold, mailer layouts, and `action_mailer/railtie` were later removed in Phase 4C because nothing delivers mail. The whole
path is gated on `loops_sync_configured`. Airtable access goes through the `norairrecord` gem.

## Alternatives considered

- **Send directly over SMTP with ActionMailer** — this existed first and was removed in commit
  `34e3778`.
- **Call the Loops API directly** — explicitly rejected ("no direct API"); Airtable is the only
  sanctioned path, which also offloads deliverability + unsubscribe to Loops.

## Consequences

manimator can't send mail without the external Airtable→Loops pipeline and the correct columns
existing. Delivery is asynchronous and out of the app's observability — the app only sets a
timestamp. The leftover `ApplicationMailer` scaffold, mailer layouts, and `action_mailer/railtie` were
removed in Phase 4C so nothing implies Rails mail is active. Status **evolving** — this replaced the SMTP
path recently.

## Evidence

- `app/models/onboarding_visit/loops_sync.rb` ("Airtable is the only sanctioned path to Loops; no direct API"; only `sent` arm gets the fields)
- `config/initializers/airtable.rb`; `app/jobs/onboarding_followup_job.rb`; `config/recurring.yml` (every 5 min); commit `34e3778` (replaced SMTP `OnboardingMailer` with Loops via Airtable); commit `ea3355a` (`app/mailers/application_mailer.rb`, `app/views/layouts/mailer.*`, and `action_mailer/railtie` removed in Phase 4C)
