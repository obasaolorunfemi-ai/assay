import { describe, expect, it } from 'vitest';
import { createAssay, type CreateOptions } from '../src/check.js';
import { officialSources } from '../src/official.js';
import { defaultSources } from '../src/sources.js';

/** Fixed replies, by a word in the address. Anything else is an academic index that would agree to anything with a similar title. */
function net(replies: Record<string, unknown>) {
  const asked: string[] = [];
  const fetch = (async (url: string) => {
    asked.push(String(url));
    const hit = Object.entries(replies).find(([part]) => String(url).includes(part));
    if (!hit) return new Response('{}', { status: 500 });
    return new Response(JSON.stringify(hit[1]), { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  return { asked, fetch };
}
const host = (u: string) => new URL(u).hostname;
async function verdict(tag: string, replies: Record<string, unknown>, extra: Partial<CreateOptions> = {}) {
  const n = net(replies);
  const assay = createAssay({ sources: [...officialSources, ...defaultSources], selfTest: false, fetch: n.fetch, ...extra });
  return { ...(await assay.check(tag)).verdicts[0]!, asked: n.asked };
}

const looseIndex = { 'openlibrary.org': { docs: [{ title: 'World Development Report 2019', author_name: ['World Bank'], first_publish_year: 2019 }] } };
const worldbank = { 'search.worldbank.org': { total: 2, documents: {
  a: { display_title: 'World Development Report 2019 : The Changing Nature of Work (Vol. 1 of 2) : Main Report', docdt: '2019-01-01T00:00:00Z' },
  b: { display_title: 'Nigeria Development Update : Staying the Course', docdt: '2023-06-01T00:00:00Z' }, facets: {},
} }, ...looseIndex };
const wb = (title: string, year = 2019) => `[World Bank, ${year}, "${title}" | World Bank]`;

describe('World Bank documents', () => {
  it('finds the report, whatever volume the record is', async () => {
    expect(await verdict(wb('World Development Report 2019: The Changing Nature of Work'), worldbank)).toMatchObject({ status: 'found', source: 'World Bank documents' });
    expect(await verdict(wb('Nigeria Development Update', 2023), worldbank)).toMatchObject({ status: 'found' });
  });
  it('passes nothing that is only alike, and asks no index that would', async () => {
    for (const tag of [wb('World Development Report 2019: The Vanishing Nature of Work'), wb('World Development Report 2019: The Changing Nature of Work', 2012), wb('Development Report on the Changing Nature of Work'), wb('Nigeria Development Update: Reforms Have Failed', 2023)]) {
      const v = await verdict(tag, worldbank);
      expect([tag, v.status]).toEqual([tag, 'notfound']);
      expect(v.asked.every((u) => host(u) === 'search.worldbank.org')).toBe(true);
    }
  });
  it('is not asked about a paper by people, or by the Bank and someone else', async () => {
    for (const who of ['Okafor', 'World Bank & Okafor']) {
      const v = await verdict(`[${who}, 2019, "Mobile money and informal traders" | World Bank]`, worldbank);
      expect(v.asked.some((u) => host(u) === 'search.worldbank.org')).toBe(false);
    }
  });
  it('says it could not tell when the records cannot be reached', async () => {
    expect((await verdict(wb('World Development Report 2019: The Changing Nature of Work'), looseIndex)).status).toBe('unavailable');
  });
});

const recent = (rows: Array<[string, string, string]>) => ({ form: rows.map((r) => r[0]), reportDate: rows.map((r) => r[1]), filingDate: rows.map((r) => r[2]) });
const sec = {
  'company_tickers.json': { 0: { cik_str: 320193, title: 'Apple Inc.' }, 1: { cik_str: 1418121, title: 'Apple Hospitality REIT, Inc.' } },
  'CIK0000320193.json': { filings: { recent: recent([['10-K', '2023-09-30', '2023-11-03'], ['8-K', '2023-08-01', '2023-08-01']]), files: [{ name: 'CIK0000320193-submissions-001.json', filingFrom: '1994-01-26', filingTo: '2015-10-28' }] } },
  'submissions-001.json': recent([['10-K', '2012-09-29', '2012-10-31']]),
};
const filing = (who: string, title: string, year: number) => `[${who}, ${year}, "${title}" | SEC Form 10-K]`;

describe('SEC filings', () => {
  it('finds a filing by company, form and year, old ones too, and sends the contact address to SEC', async () => {
    for (const year of [2023, 2012]) expect(await verdict(filing('Apple Inc.', 'Annual Report on Form 10-K', year), sec)).toMatchObject({ status: 'found', source: 'SEC EDGAR' });
    let agent = '';
    const n = net(sec);
    await createAssay({ sources: officialSources, selfTest: false, mailto: 'ops@example.org', fetch: (async (u: string, init: any) => { agent = init.headers['user-agent']; return n.fetch(u); }) as never }).check(filing('Apple Inc.', 'Form 10-K', 2023));
    expect(agent).toBe('Assay citation check (ops@example.org)');
  });
  it('a year with no such filing is not found', async () => {
    expect((await verdict(filing('Apple Inc.', 'Annual Report on Form 10-K', 2031), sec)).status).toBe('notfound');
  });
  it('cannot tell, and never passes, a title that claims more or a company that is not on the list', async () => {
    for (const tag of [filing('Apple Inc.', 'Form 10-K: Apple Moves To Lagos', 2023), filing('Apple Inc.', 'Quarterly Report', 2023), filing('Apple', 'Annual Report 2019', 2023), filing('Apple Holdings Group', 'Annual Report', 2023)]) {
      expect([tag, (await verdict(tag, sec)).status]).toEqual([tag, 'unavailable']);
    }
  });
  it('is not asked about a paper that only mentions a form', async () => {
    const v = await verdict('[Li, 2019, "What investors read in a 10-K" | Journal of Accounting]', sec);
    expect(v.asked.some((u) => host(u).endsWith('.sec.gov'))).toBe(false);
  });
});

const guardian = { 'content.guardianapis.com': { response: { results: [{ webTitle: 'Naira hits record low | Nigeria', webPublicationDate: '2023-06-14T10:00:00Z', fields: { headline: 'Naira hits record low', byline: 'Ada Okafor and Tunde Bello' } }] } } };
const article = (who: string, title: string, year = 2023) => `[${who}, ${year}, "${title}" | The Guardian]`;

describe('The Guardian', () => {
  const keys = { keys: { guardian: 'k' } };
  it('finds an article by headline, year and byline', async () => {
    for (const who of ['The Guardian', 'Okafor']) expect(await verdict(article(who, 'Naira hits record low'), guardian, keys)).toMatchObject({ status: 'found', source: 'The Guardian' });
  });
  it('passes no similar headline, other year or other writer', async () => {
    for (const tag of [article('The Guardian', 'Naira hits record high'), article('The Guardian', 'Naira hits record low', 2021), article('Mensah', 'Naira hits record low')]) {
      expect((await verdict(tag, guardian, keys)).status).not.toBe('found');
    }
  });
  it('cannot tell without a key, and leaves Nigeria’s Guardian alone', async () => {
    expect((await verdict(article('The Guardian', 'Naira hits record low'), guardian)).status).toBe('unavailable');
    const v = await verdict('[The Guardian, 2023, "Naira hits record low" | The Guardian Nigeria]', guardian, keys);
    expect(v.asked.some((u) => u.includes('guardianapis'))).toBe(false);
  });
});
