import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
export default defineConfig({
  plugins: [vue()],
  server: { strictPort: true, proxy: { '/api': 'http://backend:8080' } }
})
