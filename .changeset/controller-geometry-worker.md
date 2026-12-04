---
'@chestnutlabs/gcode-preview-core': minor
'@chestnutlabs/gcode-preview-vue': minor
'@chestnutlabs/gcode-preview-react': minor
'@chestnutlabs/gcode-preview-svelte': minor
'@chestnutlabs/gcode-preview-element': minor
---

The interactive viewer now takes `createGeometryWorker`, so `createInlineGeometryWorker` keeps tube building parallel
on esbuild and plain Rollup there too, not only in `renderStill` and `ToolpathRenderer`.

```ts
import { createInlineGeometryWorker } from '@chestnutlabs/gcode-renderer-three/inline-worker';

// <GcodePreview rendererOptions={{ createGeometryWorker: createInlineGeometryWorker }} />  (Vue, React, Svelte)
// el.rendererOptions = { createGeometryWorker: createInlineGeometryWorker };                (<gcode-preview>)
// createPreviewController({ renderer: { createGeometryWorker: createInlineGeometryWorker } })
```

`null` or no value keeps the default worker. `geometryConcurrency: 'off'` still makes no workers, so a factory you
pass is not called. A value that is not a function throws `TypeError` when the viewer is created. Before, the option
was a TypeScript error and plain JavaScript ignored it: on those bundlers the viewer built its tubes on the main
thread, with a `pool→serial-tubes` disclosure.

`@chestnutlabs/gcode-preview-core/testing` adds `PREVIEW_RENDERER_OPTION_KEYS` (the frozen list of options every
adapter passes through) and `runRendererOptionsSuite`, a portable case that checks each of them reaches the renderer.
The adapters guide has a new table of every `rendererOptions` key.
