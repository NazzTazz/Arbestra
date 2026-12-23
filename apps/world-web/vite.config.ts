import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const environment = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react()],
    // Public maps (the game is open source): field profiles stay readable.
    build: { sourcemap: true, rollupOptions: { input: { main: 'index.html', workshop: 'factory-preview.html' } } },
    server: {
      host: mode === 'development' ? '0.0.0.0' : 'localhost',
      // As on the deployed world pages: lets `new Profiler` sample the dev village.
      headers: { 'Document-Policy': 'js-profiling' },
      proxy: {
        '/api': {
          target: environment.VITE_API_PROXY_TARGET ?? 'http://127.0.0.1:3000',
          changeOrigin: false,
          // The API restarts on each source change: a stream it cut must end in the browser too, or the
          // village waits on a dead one.
          configure: (proxy) =>
            proxy.on('proxyRes', (from, _request, to) =>
              from.once('close', () => {
                if (!from.complete) to.destroy();
              }),
            ),
        },
      },
    },
  };
});
