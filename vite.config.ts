import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

// 版本號只改 package.json 的 version，畫面顯示 v主.次（例：1.0.0 → v1.0）
const { version } = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as { version: string };

// index.html：App 入口。app/index.html：轉送舊書籤。
export default defineConfig({
  base: '/',
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: { rollupOptions: { input: { home: resolve(__dirname, "index.html"), legacy: resolve(__dirname, "app/index.html") } } },
});
