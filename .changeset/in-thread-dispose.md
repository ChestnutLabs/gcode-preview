---
'@chestnutlabs/gcode-parser': patch
---

`parseInThread()` now releases its parse session on every exit, including when the parse rejects, is aborted, or `onProgress` throws. Before, nothing disposed the session it created.
