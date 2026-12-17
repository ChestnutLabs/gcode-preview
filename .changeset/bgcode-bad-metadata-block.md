---
'@chestnutlabs/gcode-bgcode': patch
---

A damaged metadata or thumbnail block in a `.bgcode` file no longer rejects the whole file. The block is skipped, the G-code is kept, and a `bgcode-metadata-invalid` warning names it (`warnings` on `openBgcode`'s result, `metadata.warnings` on `openBgcodeContainer`). This covers a CRC mismatch, an unknown compression id, a size that disagrees with the block header, and the 32 MiB metadata budget (the block that crosses it and every later one are skipped). A damaged G-code block still rejects.
