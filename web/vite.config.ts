import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: Number(process.env.PORT) || 55553,
    strictPort: !!process.env.PORT,
  },
  resolve: {
    alias: {
      '@types': path.resolve(__dirname, '../../packages/types/index.ts')
    }
  }
})
