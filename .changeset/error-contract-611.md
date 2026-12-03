---
'@chestnutlabs/toolpath-core': minor
'@chestnutlabs/gcode-parser': minor
'@chestnutlabs/gcode-renderer-three': minor
'@chestnutlabs/gcode-preview-core': minor
'@chestnutlabs/gcode-preview-vue': minor
'@chestnutlabs/gcode-preview-react': minor
'@chestnutlabs/gcode-preview-svelte': minor
'@chestnutlabs/gcode-preview-element': minor
---

Errors now carry stable codes everywhere, a new `classifyError()` sorts them, and disclosures come as records too (#611).

- **`classifyError(error)`** (from `@chestnutlabs/gcode-preview-core` or `@chestnutlabs/toolpath-core`) takes a thrown error, `state.error`, a parse `stopReason` or a bare code, and returns `{ code, category, inputRefusal }`. The categories are `empty`, `damaged`, `unsupported`, `encrypted`, `too-large`, `memory-budget`, `cancelled` and `fault`. It goes by the `code` only, and an unknown code is a `fault`. `ERROR_CODES` and `ERROR_CODE_CATEGORY` list every code. Codes and categories may grow in a minor release, so keep a default branch.
- **A limit that keeps a partial toolpath is not a refusal.** `E_LIMIT_BUFFER_BYTES` and `E_LIMIT_SEGMENTS` classify with `inputRefusal: false`.
- **Disclosure records.** `state.disclosures` holds the disclosure as `{ code, params }` records (`decimated`, `non-finite-skipped`), next to the unchanged `state.disclosure` text. Every adapter delivers them: React `onDisclosure(text, records)`, Vue `@disclosure` (text, records), the Web Component's `disclosure` event `detail.records`, and Svelte's new `disclosures` event. `getRenderStats()` adds `disclosureRecords` (`pool-serial-tubes`, `tubes-lines`) next to `disclosures`.

Behaviour changes:

- `BudgetExceededError` now has `code: 'E_LIMIT_BUFFER_BYTES'`.
- An `E_WORKER_CRASHED` message now reads what the browser reported, or `worker crashed: the browser gave no detail`, instead of `worker crashed: [object Event]`. The browser's event is on `error.cause`.
