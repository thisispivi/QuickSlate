import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

import pkg from './package.json' with { type: 'json' };

export default defineConfig(({ mode }) => ({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      ...(mode === 'demo'
        ? ({
            strategies: 'injectManifest',
            srcDir: 'src',
            filename: 'demo-sw.ts',
            injectRegister: false,
            injectManifest: {
              globPatterns: ['**/*.{js,css,html,png,svg,woff2,webmanifest}'],
              maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
            },
          } as const)
        : {}),
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'QuickSlate',
        short_name: 'QuickSlate',
        description: 'Your self-hosted scratchpad and Markdown notebook',
        theme_color: '#f5f6f7',
        background_color: '#f5f6f7',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
        share_target: {
          action: '/share',
          method: 'GET',
          params: { title: 'title', text: 'text', url: 'url' },
        },
        shortcuts: [
          { name: 'New note', url: '/share', icons: [{ src: '/icon-192.png', sizes: '192x192' }] },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  build: { outDir: mode === 'demo' ? 'dist/demo' : 'dist/client' },
  server: { port: 15555, strictPort: true, proxy: { '/api': 'http://127.0.0.1:3000' } },
}));
