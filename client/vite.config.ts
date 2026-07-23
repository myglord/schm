import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'node:path'

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  server: {
    port: 5173,
    host: true,
    proxy: {
      // Forward API + WebSocket to the SCHM backend (server/) in dev.
      '/api': { target: 'http://localhost:4000', changeOrigin: true },
      '/realtime': { target: 'ws://localhost:4000', ws: true },
    },
  },
})
