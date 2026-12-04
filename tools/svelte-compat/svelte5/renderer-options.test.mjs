import { describe, it, expect } from 'vitest';
import * as svelte from 'svelte';
import { registerRendererOptions } from '../shared/renderer-options.mjs';

// #634: the component's rendererOptions reach the renderer (the real core, no spy).
registerRendererOptions({ describe, it, expect, svelte, expectedMajor: 5 });
