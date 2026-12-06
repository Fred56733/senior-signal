import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// PAGES_BASE is set by the GitHub Pages workflow, which serves the app under
// /<repo>/. Locally and on any host that serves it at the root, it stays '/'.
export default defineConfig({
  base: process.env.PAGES_BASE ?? '/',
  plugins: [react()],
})
