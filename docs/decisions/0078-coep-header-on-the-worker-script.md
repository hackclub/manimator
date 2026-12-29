# ADR-0078: Send the Python worker's script with its own COEP header, for Safari

- **Status:** accepted
- **Date:** 2026-12-22
- **Deciders:** manimator maintainers

## Context

[ADR-0033](0033-blob-wrapper-worker.md) starts the Python worker from a `blob:` that imports the real script, on the
understanding that a blob worker inherits the page's COEP and so gets round the asset's missing header. That holds in
Chrome. **Safari also checks the script the blob imports**, and refuses it: "Refused to load `python_worker.js` worker
because of Cross-Origin-Embedder-Policy". Python then never started in Safari, on iPhones (where every browser is
Safari's engine) and Macs alike. The shroud lifted after its 30 seconds on an editor with no rows, no video and
`0.00 / 0.00s`, with nothing to say why.

## Decision

A small Rack middleware (`Middleware::WorkerEmbedderPolicy`) puts `Cross-Origin-Embedder-Policy: require-corp` on
`/assets/workers/*.js`. It goes first in the stack, so it covers both servers of assets: Propshaft in development and
`public/` in production.

`spawnPythonWorker` also reports a worker whose script never ran as Python failing to load (`id: -1`), so the editor,
the Style tab and the docs' examples show an error rather than wait.

The blob wrapper of ADR-0033 stays: this adds to it, and doesn't replace it.

## Alternatives considered

- **`public_file_server.headers`**: production only. Development's assets come from Propshaft, which has no setting for
  headers, so Safari would stay broken there and the difference would hide the next such bug.
- **Fetch the script and put its text in the blob**: no header needed, but starting a worker becomes asynchronous at all
  four callers.
- **Start the worker straight from its URL**, now that it has the header: probably works, and would retire the blob. Not
  done here, as a fix for Safari shouldn't change how Chrome starts it.

## Consequences

- Anything that serves assets in place of Rails (a CDN, an `asset_host`) must send this header too, or Safari breaks
  again.
- Assets are cached for a year by their digest, headers included. A change to this header alone doesn't reach a browser
  that has the script: the script has to change with it, as it did here.
- **Check worker changes in Safari's engine**: Chrome passing says nothing about it. Playwright's WebKit shows this bug.

## Evidence

- `lib/middleware/worker_embedder_policy.rb`, `config/application.rb`
- `app/javascript/editor/python_worker_host.js` (`onerror`)
- `test/integration/worker_embedder_policy_test.rb`, `test/js/python_worker_host_test.mjs`
