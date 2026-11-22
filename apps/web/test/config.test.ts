import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadEnv } from 'vite';
import { describe, expect, it } from 'vitest';
import { apiTarget } from '../vite.config.ts';

describe('Vite /api proxy target', () => {
  it('defaults to the real TraceOps API on 4000, over IPv4 127.0.0.1', () => {
    expect(apiTarget({})).toBe('http://127.0.0.1:4000');
  });
  it('follows VITE_API_TARGET (dev API on 4100)', () => {
    expect(apiTarget({ VITE_API_TARGET: 'http://127.0.0.1:4100' })).toBe('http://127.0.0.1:4100');
  });
  it('reads VITE_API_TARGET from an env file, not only the shell', () => {
    const dir = mkdtempSync(join(tmpdir(), 'web-env-'));
    const before = process.env.VITE_API_TARGET;
    delete process.env.VITE_API_TARGET;
    try {
      writeFileSync(join(dir, '.env'), 'VITE_API_TARGET=http://127.0.0.1:4100\n');
      expect(apiTarget(loadEnv('development', dir, 'VITE_'))).toBe('http://127.0.0.1:4100');
    } finally {
      if (before !== undefined) process.env.VITE_API_TARGET = before;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
