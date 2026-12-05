import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: {
      // Resolve sibling workspaces from SOURCE (npm runs lifecycle scripts
      // alphabetically, not in dependency order).
      '@chestnutlabs/toolpath-core': fileURLToPath(new URL('../toolpath-core/src/index.ts', import.meta.url)),
      '@chestnutlabs/gcode-colors': fileURLToPath(new URL('../gcode-colors/src/index.ts', import.meta.url)),
      '@chestnutlabs/gcode-renderer-2d': fileURLToPath(new URL('../gcode-renderer-2d/src/index.ts', import.meta.url)),
      '@chestnutlabs/gcode-parser': fileURLToPath(new URL('../gcode-parser/src/index.ts', import.meta.url)),
      // Before the bare name: a string alias also matches `<name>/...`, which would map `/lite` to index.ts/lite.
      '@chestnutlabs/gcode-renderer-three/lite': fileURLToPath(
        new URL('../gcode-renderer-three/src/lite.ts', import.meta.url)
      ),
      '@chestnutlabs/gcode-renderer-three': fileURLToPath(
        new URL('../gcode-renderer-three/src/index.ts', import.meta.url)
      )
    }
  },
  test: {
    include: ['src/__tests__/**/*.test.ts'],
    // Type-level tests (*.test-d.ts): the package tsconfig excludes __tests__, so they compile against their own.
    typecheck: { enabled: true, include: ['src/__tests__/**/*.test-d.ts'], tsconfig: './tsconfig.typecheck.json' },
    environment: 'node',
    setupFiles: ['./vitest.setup.ts'],
    globals: false,
    testTimeout: 30000
  }
});
