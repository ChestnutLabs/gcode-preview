---
'@chestnutlabs/gcode-preview-core': minor
'@chestnutlabs/toolpath-core': minor
---

`renderStill` can return the still as image bytes: pass `encode: { type: 'image/png' }` (the default type) or `encode: { type: 'image/webp', quality: 0.8 }` and read `result.image.bytes` and `result.image.type`.

- Without `encode`, the result has no `image` and works exactly as before.
- A browser that cannot produce the requested type rejects with `RenderStillError` code `E_ENCODE_UNSUPPORTED`; it never hands back a different format. A null blob or an encoder that throws rejects with `E_ENCODE_FAILED`.
- A `type` other than `image/png` or `image/webp`, a `quality` outside [0, 1] or NaN, and a `quality` given with png reject with `RangeError` before any parse or GL work. `quality: null` counts as not given.
