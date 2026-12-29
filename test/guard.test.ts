import { describe, expect, it } from 'vitest';
import { citationRules, claimsBeforeTags, findUntagged, isAnswer, stripToolCalls } from '../src/guard.js';
import { parseCitations } from '../src/parse.js';

const fields = (t: string) => parseCitations(t).map(({ authors, year, title, venue, url, tier }) => ({ authors, year, title, venue, url, tier }));
const doi = 'https://doi.org/10.1093/ije/14.1.32';

describe('tags with their fields split by a bar, as Whetstone and Fieldstone write them', () => {
  it('reads authors, year, title, journal and link', () => {
    expect(fields(`[Rose, 1985, "Sick individuals and sick populations" | IJE | URL: ${doi}]`)).toEqual([
      { authors: 'Rose', year: '1985', title: 'Sick individuals and sick populations', venue: 'IJE', url: doi, tier: 'link' },
    ]);
  });
  it('reads an approximate tag written with a comma', () => {
    expect(fields('[CITATION, approximate: Rose, 1980-1990, population strategy | search: https://scholar.google.com/scholar?q=rose]')[0])
      .toMatchObject({ authors: 'Rose, population strategy', year: '1980', tier: 'approximate' });
  });
  it('reads the examples in its own rules', () => {
    expect(citationRules()).toContain('| Journal or publisher | URL:');
    const t = '[Okafor, 2019, "Mobile money and informal traders" | Journal of Finance | search: https://scholar.google.com/scholar?q=okafor]';
    expect(fields(t)[0]).toMatchObject({ authors: 'Okafor', venue: 'Journal of Finance', tier: 'search' });
  });
  it('tells a model with no tools not to pretend', () => {
    expect(citationRules()).not.toContain('You have no tools');
    expect(citationRules({ tools: false })).toContain('You have no tools');
  });
});

describe('pretend tool calls', () => {
  it('are cut out, closed or not', () => {
    expect(stripToolCalls('<search>remittances 2023</search>\nRemittances rose.')).toBe('Remittances rose.');
    expect(stripToolCalls('Here. <tool_call name="x">{"q":1}')).toBe('Here.');
  });
  it('are left alone inside code', () => {
    const t = 'Use it like this:\n```html\n<search>site search</search>\n```';
    expect(stripToolCalls(t)).toBe(t);
  });
  it('an answer that is nothing but one is not an answer; a short real one is', () => {
    expect(isAnswer('<search>q</search>')).toBe(false);
    expect(isAnswer('<search>q</search> ok')).toBe(false);
    expect(isAnswer('Why?')).toBe(true);
    expect(isAnswer('')).toBe(false);
  });
});

describe('references named without a tag', () => {
  it('are found, and tagged ones and places are not', () => {
    const t = `Firms grow slowly (Okonkwo, 2021). Adeyemi et al. (2022) agree, as do Mensah and Ibe (2020). Lagos (2021) grew. [Rose, 1985, "Sick individuals" | IJE | URL: ${doi}]`;
    expect(findUntagged(t)).toEqual(['Okonkwo, 2021', 'Adeyemi et al. (2022)', 'Mensah and Ibe (2020)']);
  });
  it('stops at the number asked for', () => {
    expect(findUntagged('(Eze, 2019; Bello, 2020) (Obi, 2018).', { max: 2 })).toHaveLength(2);
  });
});

describe('the figure in front of a tag', () => {
  const tag = `[World Bank, 2024, "Migration brief" | World Bank | URL: https://www.worldbank.org/x]`;
  it('is read with its country and year', () => {
    const got = claimsBeforeTags(`Intro. Nigeria's remittances reached $19.5 billion in 2023 ${tag}`);
    expect(got).toHaveLength(1);
    expect(got[0]!.claim).toMatchObject({ value: 19.5e9, unit: 'USD', geo: 'NGA', period: 2023 });
  });
  it('keeps a decimal percentage whole, and takes nothing from the sentence before', () => {
    const got = claimsBeforeTags(`Ghana grew 9% in 2019. Nigerian inflation was 22.4% in 2023 ${tag}`);
    expect(got[0]!.claim).toMatchObject({ value: 22.4, unit: 'percent', geo: 'NGA', period: 2023 });
  });
  it('guesses nothing: no country, no year or no figure means no claim', () => {
    expect(claimsBeforeTags(`Inflation was 22.4% in 2023 ${tag}`)).toEqual([]);
    expect(claimsBeforeTags(`Nigeria's inflation was 22.4% ${tag}`)).toEqual([]);
    expect(claimsBeforeTags(`Nigeria changed in 2023 ${tag}`)).toEqual([]);
    expect(claimsBeforeTags(`Niger's inflation was 4% in 2023 ${tag}`)).toEqual([]);
  });
  it('takes more countries', () => {
    expect(claimsBeforeTags(`Senegal grew 8% in 2023 ${tag}`, { places: { senegal: 'SEN' } })[0]!.claim.geo).toBe('SEN');
  });
});

describe('hostile text', () => {
  it('stays fast on a megabyte of openings', () => {
    const start = Date.now();
    for (const piece of ['<search ', '(Aaaa', 'Aaaa et al ', '[', '$1,', '<   ']) {
      const t = piece.repeat(Math.ceil(1_000_000 / piece.length));
      stripToolCalls(t); findUntagged(t); claimsBeforeTags(t);
    }
    expect(Date.now() - start).toBeLessThan(5000);
  });
});
