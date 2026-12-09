import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// index.html：介紹首頁；app/index.html：App 本體
export default defineConfig({
  base: '/',
  plugins: [react()],
  build: { rollupOptions: { input: { home: resolve(__dirname, 'index.html'), app: resolve(__dirname, 'app/index.html') } } },
});
