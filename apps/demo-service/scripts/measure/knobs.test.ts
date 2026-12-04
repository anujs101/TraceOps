import { describe, expect, it } from 'vitest';
import { parseDropS, parseExportIntervalMs } from './knobs';

describe('DROP_S', () => {
  it('defaults to 60', () => expect(parseDropS(undefined)).toBe(60));
  it('accepts 60 and 480', () => {
    expect(parseDropS('60')).toBe(60);
    expect(parseDropS('480')).toBe(480);
  });
  it.each(['59', '0', '', 'abc', '60.5', '-60', '1e3'])('rejects %j', (v) => expect(() => parseDropS(v)).toThrow(/invalid DROP_S/));
});
describe('export interval recorded in the summary', () => {
  it('matches otel.ts rules', () => {
    expect(parseExportIntervalMs(undefined)).toBe(5000);
    expect(parseExportIntervalMs('1000')).toBe(1000);
    expect(() => parseExportIntervalMs('499')).toThrow();
  });
});
