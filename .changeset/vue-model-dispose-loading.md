---
'@chestnutlabs/gcode-preview-vue': patch
---

Fix: `useModelViewer().state.loading` no longer stays `true` after `dispose()` (or scope disposal) while a `setSource`
load is still running. The composable now disposes the controller before it stops listening, so the state mirror
receives the final `loading: false`.
