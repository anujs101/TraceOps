import { spawn } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const OTEL = path.resolve(__dirname, '../../src/otel.ts');
const TSX = path.resolve(__dirname, '../../../../node_modules/.bin/tsx');

/** Runs the real preload under tsx; resolves on the first matching line (then kills it) or on exit. */
function run(env: Record<string, string | undefined>): Promise<{ out: string; code: number | null }> {
  return new Promise((resolve) => {
    const e = { ...process.env, OTLP_ENDPOINT: 'http://127.0.0.1:1' } as Record<string, string | undefined>;
    delete e.OTEL_METRIC_EXPORT_INTERVAL_MS;
    Object.assign(e, env);
    const child = spawn(TSX, [OTEL], { env: e as NodeJS.ProcessEnv });
    let out = '';
    let done = false;
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      child.kill('SIGKILL');
      resolve({ out, code });
    };
    const onData = (d: Buffer) => {
      out += d.toString();
      if (out.includes('metric export interval')) finish(null);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (d: Buffer) => (out += d.toString()));
    child.on('exit', (code) => finish(code));
  });
}

describe('OTEL_METRIC_EXPORT_INTERVAL_MS', () => {
  it('defaults to 5000 (telemetry.md §2)', async () => {
    expect((await run({})).out).toContain('metric export interval 5000 ms');
  }, 20000);
  it('applies 1000', async () => {
    expect((await run({ OTEL_METRIC_EXPORT_INTERVAL_MS: '1000' })).out).toContain('metric export interval 1000 ms');
  }, 20000);
  it.each(['abc', '499', '1.5', '', '-1', '1e3'])('rejects %j at startup', async (v) => {
    const r = await run({ OTEL_METRIC_EXPORT_INTERVAL_MS: v });
    expect(r.code).not.toBe(0);
    expect(r.code).not.toBeNull();
    expect(r.out).toMatch(/invalid OTEL_METRIC_EXPORT_INTERVAL_MS/);
  }, 20000);
});
