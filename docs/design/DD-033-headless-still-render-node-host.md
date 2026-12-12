# DD-033 — Headless still-render host for Node (`@chestnutlabs/gcode-preview-headless`)

**Status:** Draft. It needs owner sign-off before any code: it proposes a new published package and a new
attack surface. **Q1 and Q4 are decided** (AnyBridge Lead, 2026-12-03, relayed by the gcode-preview lead).
**Q2 and Q3 are decided** (owner, 2026-12-04: option (b) with the scoped `OPTIONAL_PEERS` gate change, and
sandbox on by default with an explicit `unsafeNoSandbox`). Acceptance of the DD as a whole is still pending.
**Authors/Owners:** Claude Code (builder G1), for the gcode-preview lead. Owner: Nathaniel Chestnut.
**Date:** 2026-12-03 · **Last revised:** 2026-12-03
**Owning issue:** [#612](https://github.com/ChestnutLabs/gcode-preview/issues/612) part (d), from AnyBridge
shared-needs ask 2
**Supersedes / Superseded by:** none
**Related:** DD-008 §4.8 (headless still render; Chromium-class only), DD-018 (model stills), DD-028 D3 and
Phase 4 (cgroup sizing, Node pool), #611 (stable error codes and `classifyError`), #612 (a)–(c) (in-thread parse,
encoded output, packaged geometry worker), [SECURITY-REVIEW-DD-033](SECURITY-REVIEW-DD-033-headless-host.md)

---

## 0. Decision summary (for the owner)

| # | Question | State | Recommendation / decision |
|---|---|---|---|
| Q1 | Ship a package, or a recipe only? | **Decided (conditional)** | **Ship a package**, `@chestnutlabs/gcode-preview-headless`, as the 15th lockstep package, **on condition that AnyBridge migrates its sidecar onto it** and deletes `browserLifecycle.mjs` and its own launch args. The one-step-further is adopted: the example sidecar has AnyBridge's shape. |
| Q2 | How does it drive the browser? | **Decided** (owner, 2026-12-04) | **Bring-your-own page** (a structural `PageLike`), plus a launcher for `playwright-core` declared as an **optional peer**. This needs an owner-approved change to the no-runtime-deps gate. AnyBridge: costs them nothing new. |
| Q3 | Chromium sandbox policy | **Decided** (owner, 2026-12-04) | **Sandbox on by default.** Starting without it needs an explicit, logged `unsafeNoSandbox: true`. AnyBridge agrees with this default and will keep the explicit opt-out until its probe passes. |
| Q4 | CI | **Decided** | **One new required job**, pinned to the same Playwright image digest AnyBridge uses (`mcr.microsoft.com/playwright:v1.65.2-noble`), that runs the host end to end. It also closes the DD-008 §4.8 CI check that never landed. |

Each question is worked through in §12 in the decision format (details, options, recommendation, one step
further, assessment).

## 1. Problem

Every integrator who wants **server-side thumbnails** rebuilds the same harness around `renderStill`. AnyBridge's
thumbnail sidecar is the evidence. The usage review is AnyBridge `origin/dev` `d3d27f9a`, read at gcode-preview
`v0.24.0`, §1.4, G3 and H2; the line numbers below were checked against that commit.

- **Harness size.** `sidecars/thumbnail-gcode/server.mjs` lines 33–239 hold the cgroup budget, browser lifecycle,
  timeout race and refusal → HTTP mapping. Around them: `browserLifecycle.mjs` (65 lines plus a test),
  `render/app.mjs` (page side), `build.mjs` (an esbuild IIFE bundle of our packages), and a Dockerfile on the
  Playwright base image.
- **It already lags the library.** The page parses on the main thread with 6 of our 11 dialects and **no
  containers**, so `.gcode.3mf` and `.bgcode` get no thumbnails (`thumbnail.py:88-91` `GCODE_FORMATS={"gcode"}`).
  The geometry pool is off because our worker URL 404s in their IIFE bundle (`app.mjs:129-153`).
  - #612 (a) and (c) fix the library side of both. Each integrator still has to rebuild the host.
- **Its security posture is the integrator's to get right, and the default is weak.**
  - Chromium runs with `--no-sandbox` (`server.mjs:126`) and software WebGL via `--enable-unsafe-swiftshader`
    (`:124-125`).
  - The render page is fetched from the sidecar's own HTTP server on loopback (`:139`), so the page has a live
    network path.
  - The timeout is a Node-side `Promise.race` (`:197`); a page still running at the timeout is not stopped by
    that race itself.
  - None of this is AnyBridge doing something wrong: these are the obvious defaults when you write the harness
    once. That is the argument for owning it once, well.
- **Refusals by error class name.** `app.mjs:57-88` keeps an allow-list of class names and invents
  `E_BUDGET_EXCEEDED`. #611 fixes the codes; a host package is where `classifyError` gets used for the caller.

Other consumers named in the review (farm managers, OctoPrint/Moonraker plugins, slicer bridges) have the same
need. That demand is inferred, not observed (review §6: UNVERIFIED).

## 2. Scope

- A Node-only package that renders toolpath stills (`renderStill`) and source-model stills (`renderModelStill`)
  in a **Chromium-class browser page** and returns **encoded image bytes or a refusal, as data**.
- Its shape:
  - one browser, a fresh isolated page per render;
  - a hard per-render timeout that actually stops the page;
  - generation-guarded browser reset after a crash;
  - opt-in cgroup budget discovery;
  - the security defaults in §7.
- It depends on #611 (codes), #612 (a) (in-thread parse with containers), (b) (encoded output) and (c)
  (geometry worker that bundles anywhere). It adds no rendering code of its own.

## 3. Non-goals

- **Pure-Node, GPU-less rendering** (headless-gl, a CPU rasteriser, a WebGL shim). DD-008 §4.8 keeps it out of
  scope, and this DD does not reopen it: rendering stays Chromium-class WebGL2.
- An HTTP server, queue, cache or storage. The caller owns transport, job identity and caching (DD-008 §4.8's
  ownership line). The package is a library, not a sidecar.
- Bundling or downloading a browser. The caller provides one (§4.3).
- Any change to the browser-side packages' behaviour.

## 4. Data contracts / API (sketch; final names at implementation)

### 4.1 Entry points

```ts
import { createStillRenderer, launchChromium, budgetFromCgroup } from '@chestnutlabs/gcode-preview-headless';

const renderer = await createStillRenderer({
  // Either a launcher (uses the optional peer playwright-core)…
  browser: launchChromium({ executablePath: process.env.CHROME_PATH }),
  // …or bring your own: anything that opens a PageLike (Playwright and Puppeteer pages both fit).
  // browser: { newPage: () => myContext.newPage() },
  timeoutMs: 60_000,
  budget: await budgetFromCgroup(), // { coreBudget?, geometryMemoryBudgetBytes? } or undefined off-container
  limits: { maxInputBytes: 256 * 1024 * 1024 } // placeholder: §8 sets the real default from a measurement
});

const r = await renderer.renderToolpath(bytes, {
  width: 512, height: 512,
  encode: { type: 'image/webp', quality: 0.9 },  // #612 (b)
  parseOptions: { plate: 1 },                     // containers via #612 (a)
  quality: 'auto', colorMode: 'by-tool'           // the neutral RenderStillOptions subset (data only)
});
// r = { ok: true,  image: Uint8Array, mime: 'image/webp', stats, disclosures }
//   | { ok: false, code: 'E_…', category: 'damaged' | 'too-large' | …, inputRefusal: boolean, message }
const m = await renderer.renderModel('3mf', modelBytes, { width: 512, height: 512, encode: { type: 'image/png' } });
renderer.version;        // the @chestnutlabs version bundled into the page (cache-key input)
await renderer.close();
```

### 4.2 The contract

- **Results are data.**
  - A refusal (bad or hostile input, over a limit) resolves `{ ok: false }` with the #611 code, category and
    `inputRefusal`.
  - A fault (browser crash, timeout, protocol error) also resolves `{ ok: false }`, with a host code:
    `E_HEADLESS_TIMEOUT`, `E_HEADLESS_CRASHED` or `E_HEADLESS_PAGE`. These join #611's code list.
  - Only a misuse of the API itself throws (bad options, a renderer used after `close()`). Callers stop pattern
    matching strings.
- **Options are data.** Only structured-cloneable options cross into the page. Callbacks such as
  `createRenderer` and `createWorker` are not accepted: the page wires its own (in-thread parse,
  inline geometry worker).
- **Determinism** is the DD-008 §4.8 promise, unchanged: same browser build and flags ⇒ same pixels.
  `renderer.version` plus the caller's browser version form the environment id for a cache key (DD-018).

### 4.3 Browser supply

- The package never downloads a browser.
- `launchChromium()` dynamic-imports `playwright-core`, an **optional peer** that npm does not auto-install. It
  launches either an `executablePath` or the browser in Playwright's cache. If the peer is missing it rejects
  with a clear install hint. Ways to get a browser: `npx playwright install chromium`, a system Chrome, or the
  `mcr.microsoft.com/playwright` image AnyBridge already uses.
- **Bring-your-own page:** `browser: { newPage(): Promise<PageLike> }`, where
  `PageLike = { setContent(html), evaluate(fn, arg), close() }`. Playwright and Puppeteer pages both satisfy
  it structurally, so a caller on either driver needs no adapter.

### 4.4 The page

- The package ships a **prebuilt, version-locked page bundle** (`dist/page.js`, an IIFE of core, parser
  `/in-thread`, renderer-three, model-renderer and three).
- The page is created with `setContent()` on an opaque `about:blank` document that carries a strict CSP
  (§7). It is never navigated to a URL, so there is no file:// and no loopback server.
- Input bytes are sent in bounded chunks (base64 over `evaluate`); the encoded image comes back the same way.
  The chunk size gets measured in Phase 1 against the CDP message limit: UNVERIFIED today.
- Bundle size impact: three plus our packages, not yet measured (Phase 1). It ships once inside this package,
  and the browser-side packages don't grow.

## 5. Lifecycle

- **Browser.**
  - One per renderer, launched lazily on the first render.
  - A **generation counter** guards resets: a render that saw the browser die drops only its own generation
    and never closes a newer launch. This is AnyBridge's pattern (`browserLifecycle.mjs`), kept on purpose.
  - The next render relaunches.
  - With bring-your-own, the package never launches or closes the browser; it only opens and closes pages.
- **Per render.**
  - New isolated context and page, then `setContent`, then a readiness check (`window.__gpReady === version`),
    then the chunked input.
  - Then render, then the chunked output, and always `close()` in a `finally`.
  - Concurrency is the caller's (`maxConcurrentPages`, default 1). The budget sizes the in-page geometry pool,
    not the page count.
- **Timeout.**
  - On expiry the page is closed, which kills its renderer process when it holds one alone. If `close()`
    itself doesn't finish within a grace period, the browser generation is reset.
  - So unlike a bare `Promise.race`, a timed-out render cannot keep burning CPU.
- **`close()`** settles every in-flight render as `E_HEADLESS_PAGE`, then closes the browser it launched.

## 6. Errors & failure behaviour

| Situation | Result |
|---|---|
| Hostile or damaged input | `{ ok: false }` with the library's own code (#611), `inputRefusal: true` |
| A limit hit with usable partial IR | Renders the partial and reports a disclosure (#611 keeps partial-result semantics; not a refusal) |
| Page crash or OOM (renderer process gone) | `E_HEADLESS_CRASHED`; the page is discarded; the browser stays up if alive |
| Browser gone | `E_HEADLESS_CRASHED`; generation reset; the next render relaunches |
| Timeout | `E_HEADLESS_TIMEOUT`; page closed; the generation is reset if close hangs |
| Bundle or readiness mismatch | `E_HEADLESS_PAGE` (a deployment fault, not an input refusal) |
| No browser, missing peer, or sandbox unavailable without opt-in | `createStillRenderer` / first render rejects with a typed error and an install or fix hint |

## 7. Security & resource limits

This is **new attack surface**: untrusted G-code and model files are processed inside a real browser process,
and they drive WebGL with attacker-shaped geometry. The full threat model, checklist and evidence plan are in
[SECURITY-REVIEW-DD-033](SECURITY-REVIEW-DD-033-headless-host.md), following the DD-005 and DD-011 precedent. That
review must be signed off before the package publishes. The defaults:

- **Sandbox on.**
  - The launcher never passes `--no-sandbox`. If Chromium cannot sandbox (a container without user namespaces or
    a seccomp profile), launch fails with a fix hint.
  - `unsafeNoSandbox: true` is the only way around this. It logs a warning on every launch and is reported in
    `renderer.environment`.
  - Q3 decides this. It is a change for AnyBridge, which runs `--no-sandbox` today (`server.mjs:122-128`: `--use-gl=angle
    --use-angle=swiftshader --enable-unsafe-swiftshader --no-sandbox`) as `USER 10001:10001` under Docker's
    default profile (no `cap_add`, seccomp profile, userns or privileged). Whether the sandbox starts there is
    UNVERIFIED; AnyBridge's probe (§14 Phase 1) settles it.
- **No network.**
  - The page has a CSP of `default-src 'none'`, with inline script only for our own bundle and `blob:` workers.
    `connect-src`, `img-src` and similar get nothing beyond `data:`/`blob:`.
  - The launcher adds a black-hole proxy (`--proxy-server` to a closed port) and blocks every request at the
    driver (`route('**', abort)`).
  - Input never becomes a URL.
- **No file access.** There is no file:// navigation and no file chooser. The page is an opaque origin with no
  storage.
- **Resource caps.** The parser's own limits apply in the page, plus:
  - `maxInputBytes`, checked before any transfer;
  - a per-render timeout;
  - a renderer-process heap cap (`--js-flags=--max-old-space-size`);
  - the DD-028 memory budget for geometry;
  - `maxConcurrentPages`.
  - A cgroup OOM can kill the whole container. The budget exists so that never happens.
- **The data path.** G-code and model bytes are only ever data: parsed by our parsers, never evaluated, never
  inserted into HTML. The only script in the page is our bundle.
- **Patch currency.** WebGL, ANGLE and SwiftShader bugs are the realistic escape path. The package records the
  browser version in `renderer.environment`. The docs set the caller's duty to keep Chromium current. An opt-in
  `minBrowserMajor` refuses old builds.

## 8. Performance

- There is no new rendering cost: the page runs the same `renderStill` path. The new overheads have **no
  measurement today**, on either side: AnyBridge has none for its own page-per-render. So this DD puts no number
  on them. They are measured in Phase 1, before any default is fixed:
  - page creation;
  - bundle evaluation per page (likely the main cost of page-per-render);
  - base64 transfer, both ways.
- The measurement is **AnyBridge's probe on their box**: sandbox on (pass/fail), and N warm renders reporting the
  median and p95. Our spike reproduces the same probe in the browser CI image.
- If bundle evaluation dominates, Phase 2 can reuse a **warm pool of pre-loaded pages**, each used for exactly
  one render and then discarded. That keeps the isolation property while hiding the load cost. It is not in v1
  unless the measurement asks for it.
- The `maxInputBytes` default comes from the same measurement. The 256 MiB above is a placeholder, below
  AnyBridge's current 512 MiB upload cap (`server.mjs:31`).

## 9. Testing

- **Unit tests (normal CI, no browser).** These run against a fake `PageLike`:
  - lifecycle: the generation guard, and a timeout closing the page;
  - result mapping (every #611 category and every host code);
  - chunking boundaries;
  - `budgetFromCgroup` on fixture cgroup v1 and v2 files (DD-028's sizing tests);
  - option validation.
- **Browser job (one new CI job).** It installs Chromium and renders end to end with **real `.gcode`,
  `.gcode.3mf`, `.bgcode`, STL and 3MF fixtures**. It checks:
  - determinism against committed baselines (the DD-008 §4.8 check);
  - the hostile corpus (`test-data/fixtures/**/adversarial`) comes back as refusals with no crash;
  - a forced timeout closes the page;
  - a page that tries `fetch` gets blocked, both by the CSP and at the driver;
  - launching without a sandbox fails unless opted in.
- **RED** per CLAUDE.local.md on every clause the host adds.

## 10. Migration

- Nothing changes for existing packages.
- **AnyBridge's sidecar** shrinks to its HTTP contract: the review's H2 deletions (`app.mjs`, most of
  `server.mjs`, `browserLifecycle.mjs`, `build.mjs`). `GCODE_FORMATS` can widen to `.gcode.3mf` and `.bgcode`.
- With sandbox-on (Q3) AnyBridge must either give the container what the sandbox needs or opt out explicitly.
  Their call; the docs show both.

## 11. Observability / diagnostics

- `renderer.environment`: browser version, sandbox on/off, GL backend (hardware or SwiftShader), the page
  bundle version.
- Per render: `stats` and `disclosures` from `renderStill`, plus `timings` (page, transfer, render, encode).
  These carry no file names or paths, and refusal messages are bounded the way AnyBridge bounds them (one line,
  capped).

## 12. Alternatives considered, and the owner decisions

### Q1. A package, or a recipe only?

**Details.** The harness is about 300 lines in AnyBridge plus a Docker image, and it already lags the library
(no containers, no pool, unsandboxed). The repo has 14 lockstep packages, and none is Node-only.

**Options.**
- (a) Recipe only: a docs page plus an example sidecar under `tools/`, with nothing published. Cost: none to the
  release line. But every consumer copies it, and fixes don't reach them.
- (b) **A published package** (this DD).
- (c) Fold the host into `gcode-preview-core`. Rejected: core is browser-side and must stay free of Node APIs
  (fs, child_process).

**Recommendation: (b).** The value is exactly the parts that rot when copied: security defaults, lifecycle edge
cases, the code map. It also gives the DD-008 §4.8 determinism check a real home.

**One step further.** Ship the example sidecar from (a) as well, as the package's integration test and
documentation (`tools/example-headless/`): a 50-line HTTP wrapper.

**Assessment: adopt now.** It is the browser CI job's harness anyway (§9), so it costs almost nothing extra
and shows integrators the intended shape.

**Decision (2026-12-03, AnyBridge Lead): (b), with the one step further adopted. Conditional:**
- **The condition.** The package ships only if AnyBridge migrates its thumbnail sidecar onto it, deleting
  `browserLifecycle.mjs` and its own Chromium launch args. A package with no consumer is not worth a 15th lockstep
  slot.
- **The one step further, as adopted.** The example sidecar (`tools/example-headless/`) has **AnyBridge's
  shape**: one browser, one page per render, and a dead browser dropped and relaunched. That makes their
  migration mechanical: swap their lifecycle for the package's and keep their HTTP contract.

### Q2. How does the package drive the browser?

**Details** (npm registry, 2026-12-03):

| Driver | Version | Licence | Unpacked | Runtime deps | Browser download |
|---|---|---|---|---|---|
| `playwright-core` | 1.65.2 | Apache-2.0 | 13.3 MiB | **none** | never (CLI install or `executablePath`) |
| `puppeteer-core` | 26.0.0 | Apache-2.0 | 6.3 MiB | 6 (`ws`, `chromium-bidi`, `devtools-protocol`, `@puppeteer/browsers`, …) | never |
| `puppeteer` | 26.0.0 | Apache-2.0 | 42 KiB + core | 6 | **yes, at install** (Chrome for Testing) |
| `chrome-remote-interface` (CDP only) | 0.34.0 | MIT | 1.9 MiB | 2 (`commander`, `ws` 7.x) | never |
| Own minimal CDP over `--remote-debugging-pipe` | — | ours | ~small | **none** (Node built-ins) | never |

`tools/check-no-runtime-deps.mjs` allows only sibling dependencies and the peers three, vue, react and svelte.
Any third-party driver needs a reviewed change to it.

**Options.**
- (a) Hard dependency on `playwright-core`. This breaks the no-third-party-runtime-deps rule outright.
- (b) **Bring-your-own `PageLike`, plus `launchChromium()` on `playwright-core` as an *optional* peer.** This is a
  one-line allow-list change, limited to this package and to optional peers. Isolation is identical to (a) when
  the launcher is used; with bring-your-own, the caller's launch flags apply and the docs say so.
- (c) `puppeteer-core` as the optional peer. It brings six transitive runtime packages into consumers who opt in,
  and AnyBridge already runs Playwright.
- (d) Our own CDP client over the pipe transport. Zero dependencies and no gate change, but we would maintain
  browser launch flags and a protocol subset forever.
- (e) `chrome-remote-interface`. Two dependencies, one of them an old `ws` 7.x, and WebSocket transport (a port
  on loopback, which is more surface than a pipe).

**Recommendation: (b).**
- It keeps the gate's intent: nothing is installed into a consumer who doesn't opt in.
- It uses the zero-dependency driver AnyBridge already runs.
- It lets Puppeteer users bring their own page without us depending on Puppeteer.
- (d) is the fallback if the owner won't change the gate at all.

**One step further.** Teach `check-no-runtime-deps` a separate, explicit `OPTIONAL_PEERS` allow-list per package:
`{ 'gcode-preview-headless': ['playwright-core'] }`. Require `peerDependenciesMeta.optional: true`, so the
exception can't spread to other packages.

**Assessment: adopt now.** It is a few lines in the gate plus a test, and it keeps the "no surprise runtime
deps" guarantee checkable.

**AnyBridge input (2026-12-03):** (b) costs them nothing new, since their sidecar already ships Playwright.
**Decided by the owner (2026-12-04):** (b), including the one step further: a scoped `OPTIONAL_PEERS` allow-list
in `check-no-runtime-deps`, with no other change to that gate.

### Q3. Chromium sandbox policy

**Details.**
- AnyBridge launches with `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader --no-sandbox`
  (`server.mjs:122-128`). It runs as `USER 10001:10001` in the Playwright image, under Docker's default
  profile: no `cap_add`, no seccomp profile, no userns, not privileged.
- Without the sandbox, a renderer or GPU-process exploit (a WebGL, ANGLE or SwiftShader bug reached by
  attacker-shaped geometry) runs with the sidecar user's full rights.
- Whether Chromium's sandbox starts in that container is **UNVERIFIED**. AnyBridge's probe (sandbox on,
  pass/fail; §14 Phase 1) is how it gets verified.

**Options.**
- (a) **Sandbox required by default.** Launch fails with a fix hint, and `unsafeNoSandbox: true` opts out, logged
  and reported.
- (b) Sandbox on when available, silently falling back to off. Rejected: the fallback hides exactly the setting
  that matters.
- (c) Leave it to the caller. Rejected: it reproduces today's default.

**Recommendation: (a).** Secure by default, with an explicit and visible escape hatch.

**One step further.** Ship a tested container recipe (Playwright base image plus the seccomp profile or userns
setting) in `tools/example-headless/`, verified in the browser CI job, so "turn the sandbox on" is a copy-paste
rather than research.

**Assessment: follow-up (Phase 3).** It is valuable for AnyBridge's migration but not needed to land the
package; the explicit opt-out covers them meanwhile.

**AnyBridge input (2026-12-03):** they agree sandbox-on is the right library default. They will run with an
explicit, logged `unsafeNoSandbox` until their probe passes. **Decided by the owner (2026-12-04):** sandbox on by
default; starting without it needs the explicit, logged `unsafeNoSandbox: true`.

### Q4. CI cost

**Details.**
- No workflow installs a browser today (`run-tests.yml`, `docs-*.yml`, `fuzz-containers.yml`, the release
  workflows). The DD-008 §4.8 "headless-Chromium CI check" was never added to CI.
- The repo is public, so GitHub-hosted runners are free.
- The job's duration is not measured yet (Phase 1).

**Options.**
- (a) **One new required job**: run the host's end-to-end and hostile-corpus tests in a real Chromium.
- (b) A non-required or nightly job only. Then sandbox, network-block and timeout regressions could merge.
- (c) No browser in CI, with unit tests against fakes only. The security checklist then has no CI evidence.

**Recommendation: (a).** The security review's evidence (network blocked, sandbox enforced, timeout kills,
hostile files refused) needs a real browser, and it must gate merges.

**One step further.** The same job runs the DD-008 §4.8 determinism baseline for `renderStill` and
`renderModelStill`, which closes that DD's open CI promise.

**Assessment: adopt now.** Same job, same browser, one more test file.

**Decision (2026-12-03, AnyBridge Lead): (a), with the one step further.** The job runs in the **same Playwright
image AnyBridge pins**, `mcr.microsoft.com/playwright:v1.65.2-noble`, by the same digest, so the two repos test
against one browser build and can't drift. The full digest is copied from AnyBridge's pin when the job is
written, never typed from memory, and both repos bump it together.

## 13. Risks

- **Browser exploit through WebGL** (the main risk). Mitigated by the sandbox default, patch-currency reporting,
  page-per-render and no network. Residual risk is accepted, documented and signed off in the security review.
- **Trusted publishing for a brand-new package name.** Whether npm lets you configure an OIDC trusted publisher
  before a package's first publish is **UNVERIFIED**. If it doesn't, the first publish needs a one-time
  bootstrap (owner-run). This is owner-gated and goes on the release checklist before the first release that
  carries the package.
- **Page-per-render cost**: unmeasured on both sides today. AnyBridge's probe measures it in Phase 1 (§8), with a
  warm one-shot page pool as the fallback.
- **AnyBridge does not migrate** (Q1's condition fails): then the package does not ship, and this DD falls back to
  the recipe-only option.
- **CDP message size and base64 overhead on large inputs**: measured in Phase 1; chunking already planned.
- **Optional peer version drift**: `launchChromium` declares a tested `playwright-core` range, and the browser
  job pins one version.

## 14. Phased delivery

0. **This DD and the security review signed off by the owner.** Its prerequisites #611, #612 (a), (b) and (c)
   land first: they are library-side and independent.
1. **Spike (no publish):**
   - page bundle;
   - `PageLike` lifecycle;
   - the measurements in §8, §4.4 and §13;
   - sandbox feasibility in the Playwright image.
   - **AnyBridge's probe on their box** verifies the two facts this DD can't: sandbox on (pass/fail) in their
     container, and N warm renders (median and p95). Our spike runs the same probe in the pinned CI image.
   Report back before committing to defaults.
2. **Package v1:**
   - `createStillRenderer`, `launchChromium`, `budgetFromCgroup`;
   - the security defaults;
   - the browser CI job;
   - the example sidecar;
   - the gate change from Q2.
   It joins lockstep as the 15th package in `pack-check`, the publish order, the license gates, typedoc and the
   release checklist.
3. **Follow-ups:**
   - the sandbox container recipe (Q3's one step further);
   - a warm page pool, if Phase 1 asks for one;
   - the AnyBridge migration (theirs; Q1's condition: it deletes `browserLifecycle.mjs` and their launch args).

## 15. Acceptance criteria

- Toolpath (`.gcode`, `.gcode.3mf`, `.bgcode`) and model (STL, 3MF) stills render through the package in the
  browser CI job, deterministically against committed baselines.
- Every adversarial fixture returns `{ ok: false, inputRefusal: true }` with a #611 code. No crash, no hang.
- A timed-out render's page is gone within the grace period: its process exits, verified.
- The page cannot reach the network (CSP and driver block, both tested) or the filesystem.
- Launching without a sandbox fails unless `unsafeNoSandbox` is set, and that setting is visible in
  `renderer.environment`.
- `check-no-runtime-deps` passes with the scoped optional-peer exception. No other package gains a dependency.
- The security review is signed off. No core package depends on AnyBridge.

## Revision log

| Date | Change | By |
|---|---|---|
| 2026-12-03 | First draft for owner review (#612 part d) | G1 (Claude Code) |
| 2026-12-03 | AnyBridge Lead answers: Q1 decided (package, conditional on AnyBridge migrating; example sidecar in their shape); Q4 decided (one required job on AnyBridge's pinned Playwright image digest); Q2 and Q3 AnyBridge input recorded, still open with the owner; sandbox in their container and per-page cost stay unmeasured, with AnyBridge's probe as the verification; unmeasured estimates removed | G1 (Claude Code) |
| 2026-12-04 | Owner decides Q2 (optional `playwright-core` peer, scoped `OPTIONAL_PEERS` gate change) and Q3 (sandbox on by default, explicit `unsafeNoSandbox`) | gcode-preview lead (Claude Code) |
