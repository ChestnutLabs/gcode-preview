---
'@chestnutlabs/gcode-preview-core': patch
'@chestnutlabs/gcode-model-renderer': patch
---

For an external harness author using the `/testing` subpaths: the `Matchers` your `expect` must satisfy now includes `toStrictEqual` (vitest and jest already have it); the model `autoFrameOnResize` case now fails a harness without `resize` instead of skipping; and `MountedComponent.setSource` accepts a `Blob`, which a new conformance case passes through the component's `source` prop.
