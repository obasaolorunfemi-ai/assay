/* Official records: World Bank documents, SEC filings and Guardian articles, for citations that name one of them. Opt-in.
   Fieldstone counted these as found when a search turned up anything alike, which can pass an invented citation. Here a record counts only when it IS the
   thing cited: same organisation, same year, same whole title (for a filing: same company, form and year). "Something similar" is not a match, and what these
   records cannot settle is reported as "could not tell", never as found.
   Each source is asked only about citations that name its organisation, so none of them can vouch for a journal paper. */
import { splitAuthors } from './parse.js';
import { failed, type SearchQuery, type SearchResult, type SearchSource } from './sources.js';
import { mainTitle } from './text.js';
import type { Http } from './http.js';
import type { Candidate, Citation } from './types.js';

/** A title or name as plain words, keeping digits: "Report 2019" and "Report 2020" are different titles. */
const key = (s: unknown) => String(s ?? '').slice(0, 600).normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/['’]s\b/g, 's').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '');
const yearOf = (s: unknown) => parseInt(String(s ?? '').slice(0, 4), 10) || 0;
const none: SearchResult = { ok: true, candidates: [] };
const cannot = (why: string): SearchResult => ({ ok: true, candidates: [], cannotTell: why });
/** A record found to be the cited work. The cited names are carried over because the record is the organisation's own. */
const same = (q: SearchQuery, title: string, year: number, venue: string, authors = splitAuthors(q.authors ?? '')): Candidate =>
  ({ title, authors, year, doi: '', article: false, venue, identical: true });

/* Records split one publication into volumes and parts. */
const PART = /\s*(?:\((?:vol|volume)\b[^()]{0,40}\)|[:\-–]\s*(?:main report|overview))\s*$/i;
const whole = (t: string) => { let s = t.replace(/\s+/g, ' ').trim().slice(0, 400), prev: string; do { prev = s; s = s.replace(PART, ''); } while (s !== prev); return s; };
/** The whole title, or the record's title without its subtitle when the citation gave none (three words at least, so a bare "Annual Report" is not enough). */
function sameTitle(cited: string, record: string): boolean {
  const a = key(whole(cited)), b = whole(record);
  if (!a) return false;
  return a === key(b) || (!/[:—–]/.test(cited) && a.split(' ').length >= 3 && a === key(mainTitle(b)));
}

const WB_NAME = /^(?:the\s+)?(?:world bank(?:\s+group)?|international finance corporation|ifc)$/i;

/** The World Bank's Documents & Reports. Asked only when every author cited is the World Bank or the IFC. */
export const worldBankDocuments: SearchSource = {
  name: 'World Bank documents',
  canary: { title: 'World Development Report 2019: The Changing Nature of Work', surname: 'Bank', authors: ['World Bank'], year: '2019', by: 'World Bank' },
  applies: (c: Citation) => { const a = splitAuthors(c.authors); return a.length > 0 && a.every((x) => WB_NAME.test(x)); },
  async search(q, http) {
    const year = yearOf(q.year);
    const r = await http.json(`https://search.worldbank.org/api/v3/wds?format=json&rows=20&fl=display_title,docdt&qterm=${encodeURIComponent(q.title.slice(0, 300))}`);
    const docs = (r.body as any)?.documents;
    if (!r.ok || !docs || typeof docs !== 'object') return failed(r);
    if (!year) return cannot('no year was cited, and the same title recurs from year to year');
    const hit = Object.values(docs as Record<string, any>).find((d) => typeof d?.display_title === 'string' && Math.abs(yearOf(d.docdt) - year) <= 1 && sameTitle(q.title, d.display_title));
    return hit ? { ok: true, candidates: [same(q, q.title, yearOf(hit.docdt), 'World Bank')] } : none;
  },
};

const FORMS: Array<[string, RegExp]> = [['10-K', /\b10-?K\b/i], ['10-Q', /\b10-?Q\b/i], ['8-K', /\b8-?K\b/i], ['20-F', /\b20-?F\b/i], ['40-F', /\b40-?F\b/i], ['6-K', /\b6-?K\b/i], ['S-1', /\bS-1\b/i], ['DEF 14A', /\bDEF ?14A\b/i]];
/** The one filing form a citation names, or null when it names none or several. */
const formOf = (text: string) => { const found = FORMS.filter(([, re]) => re.test(text)); return found.length === 1 ? found[0]! : null; };
const LEGAL = new Set(['inc', 'incorporated', 'corp', 'corporation', 'co', 'company', 'ltd', 'limited', 'plc', 'llc', 'lp', 'sa', 'nv', 'ag']);
/** "Apple Inc." and "APPLE INC" are one name; "Apple Hospitality REIT" is another. */
function companyKey(name: string): string {
  const words = key(name.replace(/[\/\\][A-Za-z]{2,3}[\/\\]?\s*$/, '')).split(' ');
  while (words.length > 1 && LEGAL.has(words[words.length - 1]!)) words.pop();
  return words.join(' ');
}
const KIND: Record<string, string[]> = { annual: ['10-K', '20-F', '40-F'], quarterly: ['10-Q'], current: ['8-K', '6-K'], proxy: ['DEF 14A'], registration: ['S-1'] };
const FILLER = new Set(('form filing report statement fiscal financial year fy ended ending for the of on to and sec edgar pursuant '
  + 'january february march april may june july august september october november december q1 q2 q3 q4').split(' '));
/** True when a title says nothing beyond which filing it is. Anything more is a claim the list of filings cannot confirm. */
function onlyNamesTheFiling(title: string, company: string, form: [string, RegExp], year: number): boolean {
  const own = new Set([...company.split(' '), ...LEGAL]);
  const rest = key(title.replace(new RegExp(form[1].source, 'gi'), ' ')).split(' ').filter(Boolean);
  return rest.every((w) => own.has(w) || FILLER.has(w) || !!KIND[w]?.includes(form[0])
    || (/^(?:19|20)\d\d$/.test(w) ? Math.abs(Number(w) - year) <= 1 : /^\d{1,2}$/.test(w) && Number(w) <= 31));
}

const registrants = new WeakMap<Http, Promise<any[] | null>>();
const agent = (mailto: string) => ({ headers: { 'user-agent': `Assay citation check (${mailto || 'assay.extrafemi.com'})` } });

/** SEC EDGAR: did this company file this form for this year? Server-side only (SEC sends no CORS headers). Asked only when the citation names a form and SEC, EDGAR or sec.gov. */
export const secFilings: SearchSource = {
  name: 'SEC EDGAR',
  canary: { title: 'Annual Report on Form 10-K', surname: 'Inc.', authors: ['Apple'], year: '2023', by: 'Apple Inc.', venue: 'SEC Form 10-K' },
  applies: (c: Citation) => !!formOf(`${c.title} ${c.venue}`) && (/\b(?:SEC|EDGAR|Securities and Exchange Commission)\b/.test(c.venue) || /^https?:\/\/(?:[\w-]+\.)?sec\.gov\//i.test(c.url)),
  async search(q, http, { mailto }) {
    const form = formOf(`${q.title} ${q.venue ?? ''}`), year = yearOf(q.year), company = companyKey(q.authors ?? '');
    if (!form || !year || !company) return cannot('a filing is checked by company, form and year, and one is missing');
    let list = registrants.get(http);
    if (!list) {
      list = http.json('https://www.sec.gov/files/company_tickers.json', agent(mailto)).then((r) => (r.ok && r.body && typeof r.body === 'object' ? Object.values(r.body as object) : null));
      registrants.set(http, list);
    }
    const all = await list;
    if (!all?.length) { registrants.delete(http); return { ok: false, candidates: [], problem: 'the list of companies could not be read' }; }
    const ciks = [...new Set(all.filter((c: any) => companyKey(String(c?.title ?? '')) === company).map((c: any) => Number(c.cik_str)).filter((n) => Number.isInteger(n) && n > 0))];
    // A company that was delisted or never listed is not in the list, so its absence proves nothing.
    if (!ciks.length) return cannot('no company by that exact name is on SEC’s current list');
    const filed = (t: any) => Array.isArray(t?.form) && t.form.some((f: string, i: number) => f === form[0] && (yearOf(t.reportDate?.[i]) === year || yearOf(t.filingDate?.[i]) === year));
    for (const cik of ciks.slice(0, 3)) {
      const r = await http.json(`https://data.sec.gov/submissions/CIK${String(cik).padStart(10, '0')}.json`, agent(mailto));
      const filings = (r.body as any)?.filings;
      if (!r.ok || !Array.isArray(filings?.recent?.form)) return failed(r);
      let found = filed(filings.recent);
      // Older filings are kept in further files.
      for (const file of found ? [] : (filings.files ?? [])) {
        if (!/^CIK\d{10}-submissions-\d{3}\.json$/.test(String(file?.name)) || yearOf(file.filingTo) < year || yearOf(file.filingFrom) > year + 1) continue;
        const older = await http.json(`https://data.sec.gov/submissions/${file.name}`, agent(mailto));
        if (!older.ok || !Array.isArray((older.body as any)?.form)) return failed(older);
        if ((found = filed(older.body))) break;
      }
      if (!found) continue;
      return onlyNamesTheFiling(q.title, company, form, year)
        ? { ok: true, candidates: [same(q, q.title, year, 'SEC EDGAR')] }
        : cannot(`a ${form[0]} was filed for ${year}, but the title says more than the list of filings can confirm`);
    }
    return none;
  },
};

const GUARDIAN = /^(?:the\s+)?guardian(?:\s*\(uk\))?$/i;

/** The Guardian (UK), by headline and year. Needs a free key: `keys: { guardian: '…' }`. Not the Guardian of Nigeria, which it is never asked about. */
export const guardianNews: SearchSource = {
  name: 'The Guardian',
  applies: (c: Citation) => !/nigeria|guardian\.ng/i.test(`${c.authors} ${c.venue} ${c.url}`)
    && (GUARDIAN.test(c.venue.trim()) || GUARDIAN.test(c.authors.trim()) || /^https?:\/\/(?:www\.)?theguardian\.com\//i.test(c.url)),
  async search(q, http, { keys }) {
    const year = yearOf(q.year);
    if (!keys.guardian) return cannot('no Guardian API key was given');
    if (!year) return cannot('no year was cited');
    const r = await http.json(`https://content.guardianapis.com/search?q=${encodeURIComponent(`"${q.title.replace(/"/g, ' ').slice(0, 250)}"`)}&query-fields=headline&from-date=${year}-01-01&to-date=${year}-12-31&show-fields=headline,byline&page-size=10&api-key=${encodeURIComponent(keys.guardian)}`);
    const results = (r.body as any)?.response?.results;
    if (!r.ok || !Array.isArray(results)) return failed(r);
    const title = key(q.title);
    const hit = results.find((a: any) => yearOf(a?.webPublicationDate) === year && [a.fields?.headline, String(a.webTitle ?? '').replace(/\s*\|[^|]*$/, '')].some((h) => h && key(h) === title));
    if (!hit) return none;
    // The writer named in the citation has to be on the byline.
    const byline = String(hit.fields?.byline ?? '').split(/,|\band\b/).map((s) => s.trim()).filter(Boolean);
    return { ok: true, candidates: [same(q, q.title, year, 'The Guardian', [...byline, 'The Guardian'])] };
  },
};

/** All three, to put before the academic indexes: `createAssay({ sources: [...officialSources, ...defaultSources] })`. */
export const officialSources: SearchSource[] = [worldBankDocuments, secFilings, guardianNews];
