---
'@chestnutlabs/gcode-model-renderer': patch
---

Fix: the model viewer's `getState().loading` no longer stays `true` after `dispose()`.

Disposing the controller while a `setSource` load was still running (or waiting for a canvas) left `loading: true`
and `ready: false` for good, so a UI reading the state after teardown showed a spinner that never ended. `dispose()`
now ends the load state and tells state listeners once. Disposing an idle viewer notifies nobody and keeps its last
`ready` state. The `setSource` promise contract for superseded and disposed loads is a separate decision (#607).
