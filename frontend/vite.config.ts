import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import { msw } from 'msw/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')

  // Guard: mocks must never ship in a production build
  if (command === 'build' && env.VITE_USE_MOCKS === 'true') {
    throw new Error('VITE_USE_MOCKS=true is not allowed in a production build.')
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      // MSW worker is served in dev only; production bundles never import virtual:msw
      msw(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'prompt',
        injectRegister: false,
        manifest: {
          name: 'NafaFlow',
          short_name: 'NafaFlow',
          description: 'Keep your revenue flowing. Turn cancellations into opportunities.',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          background_color: '#FAF8F7',
          theme_color: '#412D3A',
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        injectManifest: {
          // Static assets only: never HTML routes, API or offer pages
          globPatterns: ['assets/**/*.{js,css,woff2}', 'icons/**/*.png', 'favicon.svg', 'offline.html'],
        },
        devOptions: { enabled: false },
      }),
    ],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': { target: env.VITE_PROXY_TARGET || 'http://localhost:5080', changeOrigin: false },
        // SignalR live updates (websocket upgrade)
        '/hubs': { target: env.VITE_PROXY_TARGET || 'http://localhost:5080', changeOrigin: false, ws: true },
      },
    },
    build: { sourcemap: false, target: 'es2023' },
  }
})
