import { readFileSync } from 'node:fs'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The browser only ever talks to this origin; /api is forwarded, so the session cookie stays first-party.
const proxy = { '/api': { target: process.env.API_URL ?? 'http://127.0.0.1:8000', changeOrigin: false } }

// `npm run preview` serves the build with the production content security policy, so a blocked resource shows up locally.
const hosting = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8')) as { headers: { headers: { key: string; value: string }[] }[] }
const csp = hosting.headers[0].headers.find((h) => h.key === 'Content-Security-Policy')!.value

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, strictPort: true, proxy },
  preview: { port: 4173, strictPort: true, proxy, headers: { 'Content-Security-Policy': csp } },
  build: { chunkSizeWarningLimit: 1200 },
})
