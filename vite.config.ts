import { execSync } from 'child_process';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { transform as esbuildTransform } from 'esbuild';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function mirrorDistToHtdocs() {
  return {
    name: 'mirror-dist-to-htdocs',
    apply: 'build' as const,
    closeBundle() {
      const distDir = path.resolve(__dirname, 'dist');
      const htdocsDir = path.resolve(__dirname, 'HTDOCS_UPLOAD');
      const zipPath = path.resolve(__dirname, 'HOSTING_UPLOAD.zip');
      if (!fs.existsSync(path.join(distDir, 'index.html'))) return;
      try {
        const aistudioAssets = path.join(distDir, 'assets', 'aistudio');
        if (fs.existsSync(aistudioAssets)) {
          fs.rmSync(aistudioAssets, { recursive: true, force: true });
        }
        fs.rmSync(htdocsDir, { recursive: true, force: true });
        fs.cpSync(distDir, htdocsDir, { recursive: true });

        try {
          const pyZipScript = [
            'import os, zipfile',
            `dist_dir = ${JSON.stringify(distDir)}`,
            `zip_path = ${JSON.stringify(zipPath)}`,
            'tmp_path = zip_path + ".tmp"',
            'with zipfile.ZipFile(tmp_path, "w", zipfile.ZIP_DEFLATED) as zf:',
            '    for root, _, files in os.walk(dist_dir):',
            '        for fn in files:',
            '            if fn == ".DS_Store": continue',
            '            full = os.path.join(root, fn)',
            '            rel = os.path.relpath(full, dist_dir)',
            '            zf.write(full, rel)',
            'os.replace(tmp_path, zip_path)',
          ].join('\n');
          execSync('python3 -', { input: pyZipScript, cwd: __dirname, stdio: 'pipe' });
        } catch (zipErr) {
          console.warn('[Build] Could not update HOSTING_UPLOAD.zip:', zipErr);
        }
      } catch (err) {
        console.warn('[Build] Could not mirror dist to HTDOCS_UPLOAD:', err);
      }
    },
  };
}

const BUILD_CACHE_TAG = '299';

function cacheBustBuiltIndexHtml() {
  return {
    name: 'cache-bust-built-index-html',
    apply: 'build' as const,
    transformIndexHtml(html: string) {
      return html
        .replace(/(\.\/assets\/app\.js)(["'])/g, `$1?v=${BUILD_CACHE_TAG}$2`)
        .replace(/(\.\/assets\/app\.css)(["'])/g, `$1?v=${BUILD_CACHE_TAG}$2`);
    },
  };
}

function downlevelBundleCompatibility() {
  return {
    name: 'downlevel-bundle-compatibility',
    apply: 'build' as const,
    async generateBundle(_options: unknown, bundle: Record<string, { type?: string; code?: string }>) {
      for (const [fileName, asset] of Object.entries(bundle)) {
        if (!asset || asset.type !== 'chunk' || typeof asset.code !== 'string' || !fileName.endsWith('.js')) {
          continue;
        }
        const transformed = await esbuildTransform(asset.code, {
          loader: 'js',
          format: 'esm',
          target: ['chrome64', 'firefox67', 'safari11.1'],
          minify: true,
          legalComments: 'none',
          drop: ['debugger'],
          pure: ['console.log', 'console.debug', 'console.info'],
        });
        asset.code = transformed.code;
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  const isProd = mode === 'production';
  return {
    base: './',
    define: {
      'process.env.NODE_ENV': JSON.stringify(isProd ? 'production' : 'development'),
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      sourcemap: false,
      target: ['chrome64', 'firefox67', 'safari11.1'],
      cssTarget: ['chrome64', 'firefox67', 'safari11.1'],
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          entryFileNames: 'assets/app.js',
          chunkFileNames: 'assets/chunk-[name]-[hash].js',
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (id.includes('/firebase/') || id.includes('/@firebase/')) return 'vendor-firebase';
            if (id.includes('/lucide-react/')) return 'vendor-icons';
            if (id.includes('/react-dom/') || id.includes('/react/') || id.includes('/scheduler/')) return 'vendor-react';
            return undefined;
          },
          assetFileNames: (assetInfo) => {
            const names = assetInfo.names || (assetInfo.name ? [assetInfo.name] : []);
            if (names.some((n) => n.endsWith('.css'))) {
              return 'assets/app.css';
            }
            return 'assets/[name][extname]';
          },
        },
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'lucide-react',
        'firebase/app',
        'firebase/firestore',
        'firebase/auth',
      ],
    },
    plugins: [
      react(),
      tailwindcss(),
      downlevelBundleCompatibility(),
      cacheBustBuiltIndexHtml(),
      mirrorDistToHtdocs(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      port: 3000,
      host: '0.0.0.0',
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
      allowedHosts: true as true,
    },
    preview: {
      port: 3000,
      host: '0.0.0.0',
    },
  };
});
