# ADR-0061: Talk to Slack over raw Net::HTTP — no SDK, token-optional, rate-limit-as-exception

- **Status:** accepted
- **Date:** 2026-12-21
- **Deciders:** manimator maintainers

## Context

The bot only needs to post DMs for tracked nudge messages. The team ported wrong-tool's SlackBot
and had to decide how much Slack tooling to pull in and how to handle auth and failures.

## Decision

Hand-roll `SlackBot` on **`Net::HTTP`** against `chat.postMessage`, with **no Slack Ruby gem**.
The bot needs only `chat:write` (posting to a Slack user id DMs them). The token is **optional**:
without it (credentials `slack.bot_token` or `SLACK_BOT_TOKEN`) nothing is sent and nothing is
logged beyond an info line; `Nudge` gates every path on `configured?`. A `429`/`ratelimited`
response is **raised** as `SlackBot::RateLimited` so the job retries later (`NudgeCheerJob
retry_on`, 5 attempts) rather than being swallowed. A failed image block is retried without the
image so the words still land. User text is escaped for Slack's three special chars.

## Alternatives considered

- **Use the official Slack SDK / `slack-ruby-client`** — adds a dependency, OAuth plumbing, and
  broader scopes.
- **Swallow rate-limits with in-band sleeping**, or **hard-require a token** so dev/test must
  configure Slack — rejected.

## Consequences

**Which error it was matters.** Only the few that are about the person (`SlackBot::UNREACHABLE`) come back as nil, which
stops π's messages to them (`slack_dm_failed_at`) until their Slack account changes. Everything else, an outage or a bad
token included, raises `SlackBot::Failed` (`RateLimited` is one), so it's reported and says nothing about the person.
Before 2026-12-23 any error but a rate limit stopped them for good.

Minimal dependency surface and trivial dev/test (no token = silent no-op). Rate-limit handling is
delegated to the job retry layer, not in-band backoff. The hand-rolled client must track Slack API
response shapes manually. (The connection itself, SSL and timeouts, is opened by `Http.run`,
shared with the PostHog proxy and `HackClubAuthBuild`; [ADR-0065](0065-port-from-sibling-repos.md) explains the port
origin.)

## Evidence

- `app/models/slack_bot.rb` (`Net::HTTP`; "over Net::HTTP rather than a Slack gem"; `RateLimited` "Raised rather than swallowed"; no-op when unconfigured; invalid_blocks retry; escape `&<>`); `app/models/http.rb` (`Http.run`)
- `config/initializers/slack.rb` (token from credentials/ENV, `slack_configured`); `app/jobs/nudge_cheer_job.rb` (`retry_on SlackBot::RateLimited` and `SlackBot::Failed`)
