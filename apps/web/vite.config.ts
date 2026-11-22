import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { PORTS } from '@traceops/contracts';

/** Proxy target for /api. 127.0.0.1, not localhost: Node resolves localhost to ::1 first and the API binds IPv4. */
export function apiTarget(env: Record<string, string | undefined> = process.env): string {
  return env.VITE_API_TARGET || `http://127.0.0.1:${PORTS.traceopsApi}`;
}

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: {
    port: PORTS.traceopsUi,
    strictPort: true,
    // VITE_API_TARGET (shell env or apps/web/.env) = http://127.0.0.1:4100 for the dev API (scripts/dev-api-run.ts); default is the real app.
    proxy: { '/api': apiTarget(loadEnv(mode, process.cwd(), 'VITE_')) },
  },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
  },
}));
