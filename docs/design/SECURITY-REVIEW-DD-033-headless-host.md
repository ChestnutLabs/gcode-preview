# Security Review Record — DD-033 §7 Headless Still-Render Host (Node)

**Scope:** the proposed `@chestnutlabs/gcode-preview-headless` v1 ([DD-033](DD-033-headless-still-render-node-host.md)),
issue #612 part (d)
**Status:** **DRAFT, not signed off.** This is the checklist the implementation must satisfy, and every row
needs evidence before the package publishes. It follows the DD-005 §7.3 and DD-011 §7 precedent.
**Prepared:** 2026-12-03 · **Preparer:** Chestnut Labs (builder G1) · **Signed off:** —

## Threat model

- **Attacker:** whoever supplies the file to render: an uploaded `.gcode`, `.gcode.3mf`, `.bgcode`, STL or 3MF. In
  AnyBridge's case that is any user who can upload a print file.
- **Asset:** the host process and container: its files, credentials and network reach (a sidecar often sits on
  an internal network). Also availability for other renders.
- **What the file controls:** only **data**. The bytes are parsed by our parsers and become vertex buffers for
  WebGL. They are never evaluated as script or inserted into HTML. So the routes from file to compromise are:
  1. **A parser bug** in our code: a crash, hang, or unbounded memory. These are already bounded by the DD-003,
     DD-005 and DD-011 limits and fuzzing. In the page they cost one render at most.
  2. **A browser bug reached through our WebGL calls** with attacker-shaped geometry (ANGLE, SwiftShader,
     driver). This is the **realistic escape path** and the reason for the sandbox default.
  3. **Resource exhaustion** of the host: a huge file, pathological geometry, many concurrent renders.
  4. **Exfiltration or SSRF**, if the page had any network or file reach.
- **Out of scope:** a malicious caller of the API (they already run code on the host), and the caller's own HTTP
  layer.

## Checklist

| # | Item | Planned implementation | Required evidence | Status |
|---|---|---|---|---|
| 1 | **Chromium sandbox on by default** | the launcher never passes `--no-sandbox`; launch fails with a fix hint where the sandbox is unavailable; `unsafeNoSandbox: true` is the only override, logged on every launch and reported in `renderer.environment` | browser CI job: default launch is sandboxed (`chrome://sandbox` state or the process tree), and the no-sandbox path refuses without the opt-in; **AnyBridge's probe** confirms whether the sandbox starts in their container (`USER 10001:10001`, Docker default profile), which is UNVERIFIED today | ☐ planned |
| 2 | **No network from the page** | `setContent` on an opaque `about:blank` document; CSP `default-src 'none'`, inline script only for our bundle, `blob:` workers, nothing for `connect-src`/`img-src` beyond `data:`/`blob:`; driver-level `route('**', abort)`; launcher black-hole proxy | test: page-side `fetch`, `WebSocket`, `<img src=http…>` and `navigator.sendBeacon` all fail; the CSP and the driver block are each tested with the other disabled | ☐ planned |
| 3 | **No file access** | never navigates to a file:// URL; no file chooser; no `--allow-file-access-from-files`; no persistent profile or storage (a fresh context per render) | test: `fetch('file:///etc/hostname')` and `XMLHttpRequest` to file:// fail; a launch-flags audit in a unit test | ☐ planned |
| 4 | **Input stays data** | the bytes cross as base64 chunks into a typed array and go only to our parsers; no option is a string that becomes HTML, script or a URL; options are validated and structured-clone only | unit test: options with functions, or with HTML/script strings, are rejected or inert; code review of the page bundle's entry | ☐ planned |
| 5 | **Page per render, isolated** | a fresh browser context and page per render, closed in a `finally`; no state carried between renders | test: a global set by render N is absent in render N+1; the process count returns to baseline after a burst | ☐ planned |
| 6 | **A timeout that stops the work** | on expiry close the page; if close hangs past a grace period, reset the browser generation | test: an infinite-geometry fixture (or a test hook) times out, and its renderer process exits within the grace period | ☐ planned |
| 7 | **Resource caps** | `maxInputBytes` before transfer; the parser limits in the page; a renderer heap cap via `--js-flags`; the DD-028 memory budget from `budgetFromCgroup`; `maxConcurrentPages` (default 1) | tests: over-cap input refused before transfer; an over-budget geometry build degrades as today (disclosed, never an OOM); concurrency is honoured | ☐ planned |
| 8 | **Hostile corpus** | all of `test-data/fixtures/**/adversarial` (containers, bgcode) plus parser fuzz regressions rendered through the host | browser CI job: every case resolves `{ ok: false }` with a #611 code, or a disclosed partial; never a crash, hang or uncaught error | ☐ planned |
| 9 | **Crash containment** | a renderer crash fails one render (`E_HEADLESS_CRASHED`); a browser crash resets the generation; the generation guard never closes a newer browser | unit tests against a fake `PageLike`; one real `chrome://crash` page in the browser job | ☐ planned |
| 10 | **Patch currency** | `renderer.environment.browserVersion`; opt-in `minBrowserMajor` refuses older builds; the docs state the caller's duty to keep Chromium current | unit test for the refusal; a docs line | ☐ planned |
| 11 | **No secrets or paths in output** | results carry no file names or host paths; refusal messages are one line, bounded and well-formed | unit test over every result kind | ☐ planned |
| 12 | **Supply chain** | no runtime dependency; `playwright-core` only as an optional peer (scoped allow-list, DD-033 Q2); the page bundle is built from this repo at release and its contents pinned by pack-check | `check-no-runtime-deps` with the scoped exception and its test; the pack snapshot | ☐ planned |

## Residual risks (to accept at sign-off)

- **A zero-day in Chromium's GPU or renderer code** reached through WebGL. The sandbox (row 1), no network
  (row 2) and patch currency (row 10) reduce the impact; they do not remove the risk. A deployment that turns
  the sandbox off (row 1's opt-out) accepts materially more risk, and `renderer.environment` makes that visible.
- **SwiftShader (software WebGL)** is what GPU-less containers use, and Chromium labels it "unsafe" (hence
  `--enable-unsafe-swiftshader`). It runs untrusted geometry in software; the sandbox is the boundary that
  matters there.
- **Bring-your-own pages** inherit the caller's launch flags. The package still applies the CSP and the
  page-level blocks it controls, and documents that rows 1, 3 and 7's process-level parts are then the
  caller's.

**Sign-off:** pending. It is requested together with DD-033's owner decisions, and granted only once rows 1–12
have evidence.
