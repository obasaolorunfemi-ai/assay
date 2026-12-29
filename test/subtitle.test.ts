import { describe, expect, it } from 'vitest';
import { createAssay } from '../src/check.js';
import { cacheKey } from '../src/verify.js';
import { parseCitations } from '../src/parse.js';
import { crossref, openlibrary, type SearchSource } from '../src/sources.js';
import { subtitleUnconfirmed } from '../src/text.js';

const index = (name: string, ...titles: string[]): SearchSource => ({
  name, search: async () => ({ ok: true, candidates: titles.map((title) => ({ title, authors: ['Daron Acemoglu'], year: 2012, doi: '', article: false, venue: '' })) }),
});
const tag = (title: string) => `[Acemoglu, 2012, "${title}" | Crown]`;
const check = async (title: string, ...sources: SearchSource[]) => (await createAssay({ sources, selfTest: false }).check(tag(title))).verdicts[0]!;
const bare = index('Bare', 'Why Nations Fail');
const full = index('Full', 'Why Nations Fail: The Origins of Power, Prosperity, and Poverty');
const real = 'Why Nations Fail: The Origins of Power, Prosperity and Poverty';
const invented = 'Why Nations Fail: How Lagos Markets Decide Everything';

describe('a subtitle no record shows', () => {
  it('is found but to be checked, never exact', async () => {
    const v = await check(invented, bare);
    expect(v).toMatchObject({ status: 'found', exact: false, subtitleUnconfirmed: true, bucket: 'check' });
    expect(v.message).toContain('subtitle is not confirmed');
  });
  it('is the same when the record has another subtitle', async () => {
    expect(await check(invented, full)).toMatchObject({ status: 'found', subtitleUnconfirmed: true, bucket: 'check' });
  });
  it('is confirmed by a later source that shows it', async () => {
    const v = await check(real, bare, full);
    expect(v).toMatchObject({ status: 'found', exact: true, bucket: 'ok', source: 'Full' });
    expect(v.subtitleUnconfirmed).toBeUndefined();
  });
  it('does not touch a citation that gives no subtitle, or a record that writes it without punctuation', async () => {
    for (const source of [bare, full]) expect(await check('Why Nations Fail', source)).toMatchObject({ exact: true, bucket: 'ok' });
    expect(await check(real, index('Plain', 'Why Nations Fail The Origins of Power Prosperity and Poverty'))).toMatchObject({ exact: true, bucket: 'ok' });
  });
  it('does not make another work match', async () => {
    expect((await check('Why Empires Rise: The Origins of Power', full)).status).not.toBe('found');
    expect(subtitleUnconfirmed('Why Nations Fail: Anything', 'Why Empires Rise')).toBe(false);
  });
});

describe('subtitles kept apart by the indexes', () => {
  const ask = async (source: SearchSource, body: unknown) => (await source.search({ title: real, surname: 'Acemoglu' }, { json: async () => ({ ok: true, status: 200, body }) }, { mailto: '', keys: {} })).candidates[0]!.title;
  it('are read from CrossRef and Open Library', async () => {
    const want = 'Why Nations Fail: The Origins of Power';
    expect(await ask(crossref, { message: { items: [{ title: ['Why Nations Fail'], subtitle: ['The Origins of Power'] }] } })).toBe(want);
    expect(await ask(openlibrary, { docs: [{ title: 'Why Nations Fail', subtitle: 'The Origins of Power' }] })).toBe(want);
    expect(await ask(openlibrary, { docs: [{ title: want, subtitle: 'The Origins of Power' }] })).toBe(want);
  });
});

it('two subtitles after a long shared title are not one cached answer', () => {
  const long = 'A very long main title about the economic consequences of institutions across nations and time';
  const key = (s: string) => cacheKey(parseCitations(tag(`${long}: ${s}`))[0]!);
  expect(key('Evidence from Ghana')).not.toBe(key('Evidence from Kenya'));
});
