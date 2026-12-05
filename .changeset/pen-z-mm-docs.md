---
'@chestnutlabs/gcode-parser': patch
---

Documents that `parseOptions.pen.z.downAtOrBelow` is always in millimetres, including for a `G20` (inch) file.

The threshold is compared with the converted Z, so a file that works in inches still needs the threshold in
millimetres: for a pen that is down at 0.05 in, pass `1.27`, not `0.05`. This release only adds the option's doc
comment, a line in the motion coverage page, and a test that pins this. Parsing behaviour is unchanged.
