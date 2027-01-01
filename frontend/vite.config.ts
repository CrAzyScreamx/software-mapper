import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';
import { fakeApi } from './src/fake/plugin.ts';

const server = { target: 'http://127.0.0.1:8787', changeOrigin: false };

// `vite` talks to the real server. `vite --mode fake` answers from src/fake instead.
export default defineConfig(({ mode }) => ({
  plugins: [react(), ...(mode === 'fake' ? [fakeApi()] : [])],
  server: {
    // The browser's own Host and Origin are passed on, because the server compares them with PUBLIC_URL.
    port: 5173,
    strictPort: true,
    ...(mode !== 'fake' && { proxy: { '/api': server, '/mcp': server } }),
  },
  test: { environment: 'jsdom', setupFiles: './src/tests/setup.ts' },
}));
