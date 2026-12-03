import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  root: 'apps/web',
  plugins: [react(), tailwind()],
  preview: { proxy: { '/api/v1': 'http://127.0.0.1:8042' } },
  server: {
    proxy: { '/api/v1': 'http://127.0.0.1:8042' },
    fs: { allow: [fileURLToPath(new URL('.', import.meta.url))] },
  },
  build: { outDir: '../../dist', emptyOutDir: true },
})
