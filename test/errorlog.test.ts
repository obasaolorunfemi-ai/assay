import { describe, expect, it } from 'vitest';
import { createAssay } from '../src/check.js';
import { createErrorLog } from '../src/errorlog.js';
import { checkFigures } from '../src/figures.js';
import { createGate } from '../src/gate.js';
import { checkGrounding } from '../src/grounding.js';
import { checkQuote, checkQuotes } from '../src/quotes.js';
import { createTally } from '../src/tally.js';

const on = (day: string) => () => new Date(`${day}T12:00:00Z`);
const invented = { quote: 'Relocation is available for all staff', source: 'Relocation support is available for senior staff only.' };

describe('kinds and days', () => {
  it('counts what kind each caught item was, on the day it was added', () => {
    let day = '2026-01-01';
    const t = createTally({ now: () => on(day)() });
    t.add('citations', { verdicts: [{ bucket: 'failed', status: 'notfound' }, { bucket: 'failed', status: 'mismatch' }, { bucket: 'ok', status: 'found' }] as never });
    day = '2026-01-02';
    t.add('citations', { verdicts: [{ bucket: 'failed', status: 'notfound' }] as never });
    const s = t.snapshot();
    expect(s.byCheck.citations!.byKind).toEqual({ notfound: 2, mismatch: 1 });
    expect(s.byDay['2026-01-01']).toMatchObject({ checked: 3, failed: 2 });
    expect(s.byDay['2026-01-02']!.byCheck.citations!.byKind).toEqual({ notfound: 1 });
  });
  it('never holds text, even when a report puts it where the kind goes', () => {
    const t = createTally();
    t.add('quotes', { verdicts: [{ bucket: 'failed', status: 'A sentence that was secret.' }] as never });
    expect(t.snapshot().byCheck.quotes!.byKind).toEqual({ other: 1 });
  });
  it('keeps kinds and days through drain, undrain and merge, and accepts counts saved without them', () => {
    const t = createTally({ now: on('2026-01-01') });
    t.add('quotes', checkQuotes([invented]));
    const out = t.drain();
    t.undrain(out);
    expect(t.drain().byDay['2026-01-01']!.byCheck.quotes!.byKind).toEqual({ missing: 1 });
    const u = createTally();
    u.merge(t.snapshot());
    u.merge({ checked: 1, ok: 1, check: 0, failed: 0, skipped: 0, byCheck: { quotes: { checked: 1, ok: 1, check: 0, failed: 0, skipped: 0 } } });
    expect(u.snapshot().byCheck.quotes).toMatchObject({ checked: 2, byKind: { missing: 1 } });
  });
});

describe('the checks that run offline take a tally too', () => {
  it('quotes, figures, the gate and grounding are counted once each', () => {
    const t = createTally();
    checkQuotes([invented], { tally: t });
    checkQuote(invented.source, invented.quote, { tally: t });
    checkFigures('We reached 5,000 people.', 'We reached some people.', { tally: t });
    createGate({}, { tally: t }).check([{ text: 'A claim', sources: [] }]);
    checkGrounding('Output rose 40%.', [], { tally: t });
    const k = Object.fromEntries(Object.entries(t.snapshot().byCheck).map(([name, c]) => [name, c.byKind]));
    expect(k).toEqual({ quotes: { missing: 2 }, figures: { unsupported: 1 }, gate: { 'no-source': 1 }, grounding: { 'untagged-figure': 1 } });
  });
});

describe('error log', () => {
  it('keeps each caught item with its kind and text, and hands it on', () => {
    const saved: unknown[] = [];
    const log = createErrorLog({ now: on('2026-01-01'), onEntry: (e) => saved.push(e) });
    const t = createTally({ log });
    checkQuotes([invented, { quote: 'Relocation support is available for senior staff', source: invented.source }], { tally: t });
    expect(log.entries()).toEqual([{ at: '2026-01-01T12:00:00.000Z', check: 'quotes', kind: 'missing', bucket: 'failed', message: expect.stringContaining('not in the source'), text: invented.quote }]);
    expect(saved).toHaveLength(1);
    expect(log.entries({ kind: 'mismatch' })).toEqual([]);
    expect(log.entries({ since: '2026-01-02' })).toEqual([]);
    expect(JSON.stringify(t.snapshot())).not.toContain('Relocation');
  });
  it('reads the words checked from every shape of verdict', () => {
    const log = createErrorLog();
    const v = (x: object) => ({ verdicts: [{ bucket: 'failed' as const, ...x }] });
    log.add('citations', v({ citation: { tag: '[A, 1999]' }, source: 'CrossRef' }));
    log.add('legal', v({ citation: '1 U.S. 1' }));
    log.add('values', v({ claim: { value: 5, unit: 'percent', period: 2024, geo: 'NGA', subject: 'inflation' }, source: 'IMF' }));
    log.add('gate', v({ claim: { text: 'A claim', sources: [] } }));
    log.add('links', v({ url: 'https://example.org/x' }));
    log.add('references', v({ source: 'Studies show' }));
    expect(log.entries().map((e) => e.text)).toEqual(['[A, 1999]', '1 U.S. 1', 'inflation NGA 2024: 5 percent', 'A claim', 'https://example.org/x', 'Studies show']);
  });
  it('holds no more than it was told to, and trims long text', () => {
    const log = createErrorLog({ max: 2, maxChars: 5 });
    for (const q of ['first quote', 'second quote', 'third quote']) log.add('quotes', { verdicts: [{ bucket: 'failed', quote: q }] as never });
    expect(log.entries().map((e) => e.text)).toEqual(['secon', 'third']);
    expect(log.dropped()).toBe(1);
  });
  it('a store that fails does not break the check, and is reported', async () => {
    const problems: unknown[] = [];
    const thrown = createErrorLog({ onEntry: () => { throw new Error('disk full'); }, onEntryError: (e) => problems.push(e) });
    const rejected = createErrorLog({ onEntry: async () => { throw new Error('db down'); }, onEntryError: (e) => problems.push(e) });
    expect(checkQuotes([invented], { tally: createTally({ log: thrown }) }).verdicts).toHaveLength(1);
    checkQuotes([invented], { tally: createTally({ log: rejected }) });
    await rejected.flush();
    expect(problems.map((e) => (e as Error).message)).toEqual(['disk full', 'db down']);
  });
  it('an error that settles only on a re-check is logged, and not counted twice', async () => {
    const log = createErrorLog();
    const t = createTally({ log });
    let up = false;
    const source = { name: 'Index', canary: { title: 'x', author: 'y' }, search: async () => ({ ok: up, candidates: [] }) };
    const a = createAssay({ tally: t, sources: [source as never], selfTest: false });
    const first = await a.check('[Nobody, 1999, "A title that was never written"]');
    expect(log.entries().map((e) => e.kind)).toEqual(['unavailable']);
    up = true;
    await a.recheck(first);
    expect(log.entries().map((e) => e.kind)).toEqual(['unavailable', 'notfound']);
    expect(t.snapshot().checked).toBe(1);
  });
});
