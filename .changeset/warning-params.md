---
'@chestnutlabs/toolpath-core': minor
'@chestnutlabs/gcode-parser': minor
---

Parse warnings can carry `params`: the numbers and names in their message, so you can write your own (for example, translated) text without parsing the English `message`. Five codes have them: `canned-cycle-repeat-limit` (`l`, `limit`, `left`, `repeats`), `unsupported-command` (`command`), `pen-state-conflict` (`trigger`), `line-too-long` (`length`, `limit`) and `layers-partially-inferred` (`paths`). `WARNING_PARAM_KEYS` in `@chestnutlabs/toolpath-core` lists them. A code that repeats is still reported once: `params` describe its first occurrence, as `message` and `srcByte` already do. `params` is a new optional field, and warnings without it are unchanged. Code that deep-compares whole warning objects will see the extra key on these five codes.
