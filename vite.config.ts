import { fileURLToPath } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const source = fileURLToPath(new URL('./src', import.meta.url))

export default defineConfig({
  plugins: [react(), cloudflare({ persistState: { path: './my-app/.wrangler/state' } })],
  resolve: {
    alias: { '@': source },
  },
})
