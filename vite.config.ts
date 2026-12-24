import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Served from GitHub Pages at /agenda/. Override with BASE=/ for other hosts.
const base = process.env.BASE ?? '/agenda/';

// `npm run dev` / `preview` forward what the sync server answers to one running locally (server/, port 8080):
// its API, and the sign-in discovery the Claude connector reads under /.well-known.
const api = process.env.API ?? 'http://localhost:8080';
const proxy = { '/api': api, '/.well-known': api };

export default defineConfig({
  base,
  server: { proxy },
  preview: { proxy },
  build: {
    // Flag SVGs (flag-icons) stay separate files instead of being inlined into the JS bundle.
    assetsInlineLimit: (file: string) => (file.includes('flag-icons') ? false : undefined),
    rollupOptions: {
      output: {
        assetFileNames: (info: { names?: string[]; originalFileNames?: string[] }) =>
          (info.originalFileNames ?? []).some((f) => f.includes('flag-icons')) ? 'flags/[name]-[hash][extname]' : 'assets/[name]-[hash][extname]',
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'favicon-32.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Nova · agenda',
        short_name: 'Nova',
        description: 'Your life in one place, with Nova: your days, inbox, apps, goals, money and travel.',
        theme_color: '#020107',
        background_color: '#020107',
        display: 'standalone',
        orientation: 'portrait',
        start_url: base,
        scope: base,
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // ~270 flags: don't download them all up front; cache each one the first time it's shown.
        globIgnores: ['flags/**'],
        // notifications from the sync server (public/push-sw.js)
        importScripts: ['push-sw.js'],
        // What the sync server answers (same address when hosted on DigitalOcean) must never get the app shell:
        // its API, the Claude connector's sign-in page included, and the sign-in discovery under /.well-known.
        navigateFallbackDenylist: [/^\/api\//, /^\/\.well-known\//],
        runtimeCaching: [{
          urlPattern: ({ url }) => url.pathname.includes('/flags/'),
          handler: 'CacheFirst',
          options: { cacheName: 'flags', expiration: { maxEntries: 300 } },
        }],
      },
    }),
  ],
});
