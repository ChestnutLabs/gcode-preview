---
'@chestnutlabs/toolpath-core': patch
'@chestnutlabs/gcode-parser': patch
'@chestnutlabs/gcode-renderer-three': patch
---

The geometry worker pool now reports a readable reason when a worker fails, and no longer leaks workers when one fails to start.

- A worker error Event used to show up as `pool→serial-tubes: [object Event]`. It now reads what the browser reported when the worker script throws (for example `Uncaught RangeError: … (blob:…:1)`), or `the browser gave no detail` when the event carries nothing, which is what Chromium reports for a CSP block or a missing worker file. The original event is kept as `error.cause`. The same wording helper now serves the parser's `E_WORKER_CRASHED` message (internal, not part of the supported API).
- If worker number k failed to start (for example a factory that throws on its k-th call, or a host that refuses more workers), the k-1 workers already created stayed running. They are now terminated, which also revokes their blob URLs, and the original error is rethrown.
