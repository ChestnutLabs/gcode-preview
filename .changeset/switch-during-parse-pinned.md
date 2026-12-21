---
'@chestnutlabs/gcode-preview-core': patch
---

Pins, for every adapter, that changing `source` or `plate` while a parse runs is safe without a consumer-side queue: the last change wins, older calls resolve cancelled, only one parse is open at a time and `E_BUSY` never surfaces (checked on v0.25.0 and dev: neither throws or double-parses). `runComponentConformanceSuite` gains that case, and `SuiteStubWorker` gains `holdParses`, `holdCancels`, `heldCount()` and `finishHeld()` for cases that switch mid-parse. The adapters guide now says consumers do not need their own queue.
