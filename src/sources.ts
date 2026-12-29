import type { Http, HttpResult } from './http.js';
import type { Candidate, Citation } from './types.js';
import { nameKey, mainTitle } from './text.js';

/** What a source is asked: a title, and the first author's surname as written. */
export interface SearchQuery {
  title: string;
  surname: string;
  /** The rest of the citation, for sources that need it. */
  authors?: string;
  year?: string;
  venue?: string;
}
export interface SearchResult {
  /** False when the source could not be reached, was throttled, or answered with something that is not what it normally sends. That says nothing about the citation. */
  ok: boolean;
  candidates: Candidate[];
  /** What the source asked for, if it asked us to wait. */
  retryAfterMs?: number;
  /** Why it was not ok, in a few words (for `health()`). */
  problem?: string;
  /** The source answered, but its records cannot settle this citation, and why. Never counted as "no such work", and not held against the source. */
  cannotTell?: string;
}
/** What a source is given besides the query. */
export interface SourceContext {
  /** Your address, for the services that ask for one (CrossRef, OpenAlex). Empty when none was given. */
  mailto: string;
  /** Optional keys by source name in lower case: `{ openalex: '…' }`. */
  keys: Record<string, string>;
}
/** A work that certainly exists, which a healthy source can find. Before a source's "not found" is believed, it is asked for this. */
export interface Canary { title: string; surname: string; authors: string[]; year?: string; venue?: string; /** The authors as a citation would write them. */ by?: string }

/** A place that can be asked "is there a work with this title by this author?". Add your own by implementing this. */
export interface SearchSource {
  name: string;
  /** 'family' when `authors` are surnames (CrossRef), 'display' when they are full names (the default). */
  authorMode?: 'family' | 'display';
  /** A known work. Without one, the source's "no match" is believed as it stands. */
  canary?: Canary;
  /** Set on a source that holds one organisation's own records: true for citations of its work. Such a source is asked about nothing else, and when it
   *  applies, only the sources that apply are asked. Left out: a general index. */
  applies?(c: Citation): boolean;
  search(q: SearchQuery, http: Http, ctx: SourceContext): Promise<SearchResult>;
}

const arr = (x: unknown): any[] => (Array.isArray(x) ? x : []);
/** Titles from the indexes can carry markup and line breaks (CrossRef sends `<scp>AI</scp>` for small capitals). Compare the words, not the markup. */
export const plainTitle = (s: unknown): string => {
  // Strip until nothing changes, so "<scr<b>ipt>" cannot be rebuilt into a tag by one pass; this text is only compared, never put in a page, but a sanitiser should be right anyway.
  let t = String(s ?? ''), prev: string;
  do { prev = t; t = t.replace(/<[^<>]*>/g, ''); } while (t !== prev);
  return t.replace(/[<>]/g, '').replace(/\s+/g, ' ').trim();
};
const mail = (m: string) => (m ? `&mailto=${encodeURIComponent(m)}` : '');
export const openalexKey = (keys: Record<string, string>) => (keys.openalex ? `&api_key=${encodeURIComponent(keys.openalex)}` : '');

/** A source that did not answer properly. A reply that is not the shape the source normally sends (an HTML error page, a renamed field) is treated exactly like an outage: it must never read as "no results". */
export function failed(r: HttpResult, problem?: string): SearchResult {
  const why = problem ?? (r.networkError ? 'unreachable' : r.status === 429 ? 'rate limited (429)' : r.ok ? 'answered with something unexpected' : `HTTP ${r.status}`);
  return { ok: false, candidates: [], problem: why, ...(r.retryAfterMs !== undefined ? { retryAfterMs: r.retryAfterMs } : {}) };
}

/** Some indexes keep a subtitle in a field of its own. Without it, a genuine subtitle could not be told from an invented one. */
export const withSubtitle = (title: string, subtitle: unknown): string => {
  const s = plainTitle(subtitle);
  return title && s && !nameKey(title).includes(nameKey(s)) ? `${title}: ${s}` : title;
};

/** CrossRef: the broadest index of journal articles. */
export const crossref: SearchSource = {
  name: 'CrossRef',
  authorMode: 'family',
  canary: { title: 'The Problem of Social Cost', surname: 'Coase', authors: ['Coase'] },
  async search(q, http, { mailto }) {
    const r = await http.json(`https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(q.title)}&rows=5${mail(mailto)}`);
    const items = (r.body as any)?.message?.items;
    if (!r.ok || !Array.isArray(items)) return failed(r);
    return {
      ok: true,
      candidates: items.map((it: any) => ({
        title: withSubtitle(plainTitle(arr(it.title)[0]), arr(it.subtitle)[0]),
        authors: arr(it.author).map((a) => a.family || '').filter(Boolean),
        year: it.issued?.['date-parts']?.[0]?.[0] || 0,
        doi: it.DOI || '',
        article: it.type === 'journal-article',
        venue: arr(it['container-title'])[0] || '',
      })),
    };
  },
};

/** OpenAlex: stronger on books and working papers. Asked for 15 results because a book can rank fifth. */
export const openalex: SearchSource = {
  name: 'OpenAlex',
  canary: { title: 'Attention Is All You Need', surname: 'Vaswani', authors: ['Vaswani'] },
  async search(q, http, { mailto, keys }) {
    const r = await http.json(`https://api.openalex.org/works?search=${encodeURIComponent(q.title)}&per_page=15${mail(mailto)}${openalexKey(keys)}`);
    const results = (r.body as any)?.results;
    if (!r.ok || !Array.isArray(results)) return failed(r);
    return {
      ok: true,
      candidates: results.map((it: any) => ({
        title: plainTitle(it.title),
        authors: arr(it.authorships).map((a) => a.author?.display_name || '').filter(Boolean),
        year: it.publication_year || 0,
        doi: String(it.doi || '').replace(/^https?:\/\/doi\.org\//i, ''),
        article: it.type === 'article',
        venue: it.primary_location?.source?.display_name || '',
      })),
    };
  },
};

/** Open Library: a free catalogue of books, which neither journal index holds under the book's own title. */
export const openlibrary: SearchSource = {
  name: 'Open Library',
  canary: { title: 'Why Nations Fail', surname: 'Acemoglu', authors: ['Daron Acemoglu'] },
  async search(q, http) {
    const r = await http.json(`https://openlibrary.org/search.json?title=${encodeURIComponent(mainTitle(q.title).trim())}&author=${encodeURIComponent(q.surname)}&limit=10&fields=title,subtitle,author_name,first_publish_year`);
    const docs = (r.body as any)?.docs;
    if (!r.ok || !Array.isArray(docs)) return failed(r);
    return {
      ok: true,
      candidates: docs.map((d: any) => ({ title: withSubtitle(d.title || '', d.subtitle), authors: arr(d.author_name), year: d.first_publish_year || 0, doi: '', article: false, venue: '' })),
    };
  },
};

/** PubMed (NCBI E-utilities, free, no key): the biomedical literature, including work CrossRef and OpenAlex index poorly. Opt in with `sources: [...defaultSources, pubmed]`. */
export const pubmed: SearchSource = {
  name: 'PubMed',
  authorMode: 'family',
  canary: { title: 'The sequence of the human genome', surname: 'Venter', authors: ['Venter'] },
  async search(q, http) {
    // Not a quoted phrase: PubMed answers a quoted title it has not indexed as a phrase with nothing at all. Best-match order puts the real paper first.
    const term = `${q.title.replace(/["\[\]]/g, ' ').trim()}[Title]`;
    const found = await http.json(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=8&sort=relevance&term=${encodeURIComponent(term)}`);
    const ids = (found.body as any)?.esearchresult?.idlist;
    if (!found.ok || !Array.isArray(ids)) return failed(found);
    if (!ids.length) return { ok: true, candidates: [] };
    const r = await http.json(`https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=${ids.map(String).map(encodeURIComponent).join(',')}`);
    const result = (r.body as any)?.result;
    if (!r.ok || !result || !Array.isArray(result.uids)) return failed(r);
    return {
      ok: true,
      candidates: (result.uids as string[]).map((id) => result[id]).filter(Boolean).map((it: any) => ({
        title: String(it.title || '').replace(/\.$/, ''),
        // PubMed writes "Alkaissi H": the surname is everything before the trailing initials.
        authors: arr(it.authors).map((a) => String(a.name || '').replace(/\s+[A-Z]{1,3}$/, '')).filter(Boolean),
        year: parseInt(String(it.pubdate || '').slice(0, 4), 10) || 0,
        doi: String(arr(it.articleids).find((x) => x?.idtype === 'doi')?.value || ''),
        article: arr(it.pubtype).some((t) => /journal article/i.test(String(t))),
        venue: String(it.source || ''),
      })),
    };
  },
};

/** Semantic Scholar (free; a shared pool without a key, a key lifts it): broad coverage, strong on computer science. Opt in with `sources: [...defaultSources, semanticscholar]`; pass `keys: { semanticscholar }`.
 *  Built from the published API reference; the unauthenticated pool answered 429 throughout testing, so no live response has been read. A reply of the wrong shape is treated as an outage. */
export const semanticscholar: SearchSource = {
  name: 'Semantic Scholar',
  canary: { title: 'Attention Is All You Need', surname: 'Vaswani', authors: ['Vaswani'] },
  async search(q, http, { keys }) {
    const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(q.title)}&limit=10&fields=title,year,authors,externalIds,venue,publicationTypes`;
    const r = await http.json(url, keys.semanticscholar ? { headers: { 'x-api-key': keys.semanticscholar } } : undefined);
    const data = (r.body as any)?.data;
    if (!r.ok || !Array.isArray(data)) return failed(r);
    return {
      ok: true,
      candidates: data.map((it: any) => ({
        title: it.title || '',
        authors: arr(it.authors).map((a) => a?.name || '').filter(Boolean),
        year: Number(it.year) || 0,
        doi: String(it.externalIds?.DOI || ''),
        article: arr(it.publicationTypes).includes('JournalArticle'),
        venue: it.venue || '',
      })),
    };
  },
};

/** Describes a citation source that speaks JSON over HTTPS, so one can be added with data instead of code. */
export interface JsonSourceSpec {
  name: string;
  /** An https address with `{title}` and `{surname}` where the search words go (they are URL-encoded). The host must be fixed: no placeholder before the first "/" after it. */
  url: string;
  /** Extra headers, such as an API key. A value of the form `key:NAME` is replaced by `keys.NAME` from the options. */
  headers?: Record<string, string>;
  /** Dot path to the array of records in the reply, for example `data.items`. */
  results: string;
  /** Dot paths, inside each record, to the fields. `authors` points at an array of strings, or of objects (then give `authorName`). */
  fields: { title: string; authors: string; year: string; doi?: string; venue?: string };
  authorName?: string;
  authorMode?: 'family' | 'display';
  /** A work that certainly exists. Required: before this source's "not found" is believed, it is asked for this. */
  canary: Canary;
}
const at = (o: unknown, path: string | undefined): unknown => (path ? path.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), o) : undefined);

/** Builds a `SearchSource` from a description. It checks the description when you make it (https, a fixed host, a canary) and the reply every time (a reply that is not an array of records is an outage, never "no results"). */
export function jsonSource(spec: JsonSourceSpec): SearchSource {
  if (!spec.name?.trim()) throw new TypeError('jsonSource needs a name');
  if (!spec.canary?.title || !spec.canary?.surname) throw new TypeError(`jsonSource "${spec.name}" needs a canary: a work that certainly exists, so a broken source cannot be mistaken for "not found"`);
  if (!spec.results || !spec.fields?.title || !spec.fields?.authors || !spec.fields?.year) throw new TypeError(`jsonSource "${spec.name}" needs results and the title, authors and year fields`);
  let probe: URL;
  try { probe = new URL(spec.url.replace(/\{(title|surname)\}/g, 'x')); } catch { throw new TypeError(`jsonSource "${spec.name}": the url is not an address`); }
  if (probe.protocol !== 'https:') throw new TypeError(`jsonSource "${spec.name}": the url must be https`);
  const hostPart = spec.url.slice(0, spec.url.indexOf('/', 'https://'.length) < 0 ? spec.url.length : spec.url.indexOf('/', 'https://'.length));
  if (/[{}]/.test(hostPart)) throw new TypeError(`jsonSource "${spec.name}": the host must be fixed, not filled from the search words`);
  return {
    name: spec.name,
    ...(spec.authorMode ? { authorMode: spec.authorMode } : {}),
    canary: spec.canary,
    async search(q, http, { keys }) {
      const url = spec.url.replace(/\{title\}/g, encodeURIComponent(q.title)).replace(/\{surname\}/g, encodeURIComponent(q.surname));
      const headers = Object.fromEntries(Object.entries(spec.headers ?? {}).map(([k, v]) => [k, v.startsWith('key:') ? (keys[v.slice(4)] ?? '') : v]));
      const r = await http.json(url, Object.keys(headers).length ? { headers } : undefined);
      const rows = at(r.body, spec.results);
      if (!r.ok || !Array.isArray(rows)) return failed(r);
      return {
        ok: true,
        candidates: rows.map((row) => {
          const names = at(row, spec.fields.authors);
          return {
            title: plainTitle(at(row, spec.fields.title)),
            authors: arr(names).map((a) => (typeof a === 'string' ? a : String(at(a, spec.authorName) ?? ''))).filter(Boolean),
            year: Number(at(row, spec.fields.year)) || 0,
            doi: String(at(row, spec.fields.doi) ?? '').replace(/^https?:\/\/doi\.org\//i, ''),
            article: false,
            venue: String(at(row, spec.fields.venue) ?? ''),
          };
        }),
      };
    },
  };
}

export const defaultSources: SearchSource[] = [crossref, openalex, openlibrary];

/** Do the candidate's authors include these surnames? Accents are folded. */
export function countAuthorMatches(surnames: string[], authors: string[], mode: 'family' | 'display'): number {
  const names = authors.map(nameKey).filter(Boolean);
  return surnames.filter((sn) => names.some((n) => (mode === 'family' ? n.includes(sn) || sn.includes(n) : n.includes(sn)))).length;
}
