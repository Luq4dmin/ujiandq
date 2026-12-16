import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import tailwindcss from '@tailwindcss/vite';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const appDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(appDir, '..');

// The built site is emitted to the repository root so GitHub Pages can keep
// serving the branch root without any Pages settings changes.
function cleanPublishedAssets() {
  return {
    name: 'clean-published-assets',
    apply: 'build',
    buildStart() {
      rmSync(path.join(repoRoot, 'assets'), { recursive: true, force: true });
    }
  };
}

export default defineConfig({
  plugins: [vue(), tailwindcss(), cleanPublishedAssets()],
  base: './',
  server: { port: 5173, strictPort: false },
  build: {
    outDir: repoRoot,
    emptyOutDir: false,
    assetsDir: 'assets',
    sourcemap: false
  }
});
