import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { sentryVitePlugin } from '@sentry/vite-plugin';
import { VitePWA } from 'vite-plugin-pwa';

import pkg from './package.json' with { type: 'json' };

const { SENTRY_AUTH_TOKEN, SENTRY_PROJECT, VITE_BUGSINK_DSN } = process.env;
const uploadsSourceMaps = Boolean(SENTRY_AUTH_TOKEN && SENTRY_PROJECT && VITE_BUGSINK_DSN);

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
    ...(uploadsSourceMaps && mode === 'production'
      ? [
          sentryVitePlugin({
            url: new URL(VITE_BUGSINK_DSN ?? '').origin,
            org: 'bugsinkhasnoorgs',
            project: SENTRY_PROJECT,
            authToken: SENTRY_AUTH_TOKEN,
            telemetry: false,
            release: { create: false, inject: false },
            sourcemaps: { filesToDeleteAfterUpload: 'dist/client/**/*.map' },
          }),
        ]
      : []),
  ],
  build: {
    license: { fileName: 'third-party-notices.txt' },
    target: 'baseline-widely-available',
    outDir: mode === 'demo' ? 'dist/demo' : 'dist/client',
    sourcemap: uploadsSourceMaps && mode === 'production' ? 'hidden' : false,
  },
  server: { port: 15555, strictPort: true, proxy: { '/api': 'http://127.0.0.1:3000' } },
}));
