import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  // The app client's sign-out URL is exactly http://localhost:5173/, so fail
  // rather than move to another port.
  // fs.allow: the model name comes from the reviewed config at the repository root.
  server: { port: 5173, strictPort: true, fs: { allow: ['.', '../../config'] } },
  preview: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
  },
})
