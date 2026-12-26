/* Values: does the number a claim states match what its source says, for the period it names?
   A citation can be real and its link live, and the claim still state the wrong year's figure. This asks the source's own data.
   Checked against a SOURCE'S DATA (World Bank, IMF, or a table you seed with figures a person has verified), so it uses the network
   for the first two. It is strict by design: the unit must match, the exact period must exist (a close number for a different year
   never counts), and a model's opinion can flag a mismatch but can never produce "verified". */
import type { Bucket, KeyValueStore, Summary } from './types.js';
import { makeHttp, type Http } from './http.js';
import type { Tally } from './tally.js';
import { createHealthBook, type BreakerOptions, type SourceHealth } from './health.js';
import { extractFigures, extractYears } from './numbers.js';
import { summarizeBuckets } from './summary.js';

/** 'percent', a currency code ('USD', 'NGN'), or null for a bare count such as a population. */
export type Unit = string | null;

export interface ValueClaim {
  /** The number as a full value (19500000000, not 19.5), or the percent figure (62.2 for 62.2%). */
  value: number;
  unit: Unit;
  /** The year it is attributed to. */
  period: number | string;
  /** ISO 3166 alpha-3 country code ('NGA'). */
  geo: string;
  /** What it is about, in words ("remittances", "inflation"): used to pick the indicator when `indicator` is not given. */
  subject?: string;
  /** The source's own indicator id, when you know it. */
  indicator?: string;
}

export interface Series {
  source: string;
  indicatorId: string;
  indicatorName?: string;
  /** The unit the source reports in, as a full value. */
  unit: Unit;
  points: Array<{ year: number; value: number }>;
  /** Where a person can read it. */
  url?: string;
}

export type SourceAnswer =
  | { ok: true; series: Series }
  /** 'no-match': this source does not cover the subject. 'no-data': it does, but has nothing for this country or period. 'unavailable': could not be asked or sent something unexpected. */
  | { ok: false; kind: 'no-match' | 'no-data' | 'unavailable'; problem?: string; retryAfterMs?: number };

export interface ValueSourceContext { http: Http; mailto: string }
export interface ValueCanary { claim: ValueClaim; /** What the source should report. */ expected: number; /** Relative tolerance. */ tolerance: number }
export interface ValueSource {
  name: string;
  /** A known figure that does not change (a past year's population). Before the source's "mismatch" is believed, it is asked for this. */
  canary?: ValueCanary;
  fetch(claim: ValueClaim, ctx: ValueSourceContext): Promise<SourceAnswer>;
}

// ── Reconciling a claim with a series (pure) ──────────────────────────────────────────────────────────────────────────

export interface Tolerance {
  /** A percent claim this close in percentage points counts as exact. Default 0.1. */
  percentPoints?: number;
  /** A claim this close (as a share of the source's value) counts as exact. Default 0.005. */
  exact?: number;
  /** A claim this close counts as matching, "within tolerance". Default 0.05. */
  within?: number;
}

export type ValueState = 'verified' | 'mismatch' | 'unit-mismatch' | 'period-unmatched' | 'no-data' | 'no-source' | 'unavailable' | 'cross-check-mismatch' | 'plausible' | 'not-checkable';

export interface ValueVerdict {
  claim: ValueClaim;
  state: ValueState;
  bucket: Bucket;
  message: string;
  /** What the source says for that period. */
  expected?: number;
  /** The year compared, or for `period-unmatched` the nearest year the source has. */
  year?: number;
  /** How far off, as a share of the source's value (percent claims: in percentage points). */
  delta?: number;
  source?: string;
  indicator?: string;
  /** Where a person can check. */
  url?: string;
  /** True when asking again later may settle it. */
  retryable: boolean;
  stale?: boolean;
}

const BUCKET: Record<ValueState, Bucket> = {
  verified: 'ok', mismatch: 'failed', 'unit-mismatch': 'failed', 'cross-check-mismatch': 'failed',
  'period-unmatched': 'check', 'no-data': 'check', 'no-source': 'check', unavailable: 'check', plausible: 'check', 'not-checkable': 'skip',
};
const make = (claim: ValueClaim, state: ValueState, message: string, extra: Partial<ValueVerdict> = {}): ValueVerdict =>
  ({ claim, state, bucket: BUCKET[state], message, retryable: state === 'unavailable', ...extra });

const fmt = (n: number, unit: Unit) => (unit === 'percent' ? `${n}%` : n.toLocaleString('en-US', { maximumFractionDigits: 2 }));

/** Compares a claim with a source's series. Pure: no network. */
export function reconcile(claim: ValueClaim, series: Series, tol: Tolerance = {}): ValueVerdict {
  const base = { source: series.source, indicator: series.indicatorId, ...(series.url ? { url: series.url } : {}) };
  // A different unit is not a different number, it is a different measurement: a GBP claim against a USD series, a count against a percentage.
  if (claim.unit !== series.unit) {
    return make(claim, 'unit-mismatch', `The claim's unit (${claim.unit ?? 'a bare number'}) is not the source's (${series.unit ?? 'a bare number'}): they measure different things.`, base);
  }
  const year = Number(claim.period);
  const at = series.points.find((p) => p.year === year);
  if (!at) {
    // Period discipline: another year's figure proves nothing about this year's, however close the numbers happen to be.
    const nearest = series.points.length ? series.points.reduce((a, b) => (Math.abs(b.year - year) < Math.abs(a.year - year) ? b : a)) : null;
    return make(claim, 'period-unmatched', nearest ? `The source has no figure for ${year}; the nearest year it has is ${nearest.year}. Nothing was compared.` : `The source has no figures for ${year}.`, { ...base, ...(nearest ? { year: nearest.year } : {}) });
  }
  const exactRel = tol.exact ?? 0.005, withinRel = tol.within ?? 0.05, pp = tol.percentPoints ?? 0.1;
  const actual = at.value;
  let verdict: 'exact' | 'within' | 'mismatch', delta: number;
  if (series.unit === 'percent') {
    delta = Math.abs(claim.value - actual);
    verdict = delta <= pp ? 'exact' : delta / Math.max(Math.abs(actual), 1) <= withinRel ? 'within' : 'mismatch';
  } else {
    delta = Math.abs(claim.value - actual) / Math.max(Math.abs(actual), 1);
    verdict = delta <= exactRel ? 'exact' : delta <= withinRel ? 'within' : 'mismatch';
  }
  const common = { ...base, expected: actual, year, delta };
  return verdict === 'mismatch'
    ? make(claim, 'mismatch', `The claim says ${fmt(claim.value, claim.unit)}; ${series.source} says ${fmt(actual, series.unit)} for ${year}. That is outside tolerance.`, common)
    : make(claim, 'verified', `Matches ${series.source} (${series.indicatorId}) for ${year}: ${fmt(actual, series.unit)} (${verdict === 'exact' ? 'exact' : 'within tolerance'}).`, common);
}

// ── Sources ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

interface Indicator { id: string; keywords: string[]; unit: Unit; /** Multiply the source's number by this to get a full value. */ magnitude?: number; name?: string }

/** The indicator whose keywords match the subject most. Plain substring scoring: right for a short curated list, not a general matcher. */
export function matchIndicator(list: Indicator[], subject: string | undefined): Indicator | null {
  const lower = (subject ?? '').toLowerCase();
  let best: Indicator | null = null, score = 0;
  for (const ind of list) { const s = ind.keywords.filter((k) => lower.includes(k)).length; if (s > score) { score = s; best = ind; } }
  return best;
}

export const WORLD_BANK_INDICATORS: Indicator[] = [
  { id: 'BX.TRF.PWKR.CD.DT', keywords: ['remittance', 'remittances'], unit: 'USD' },
  { id: 'NY.GDP.MKTP.KD.ZG', keywords: ['gdp growth', 'economic growth', 'growth rate'], unit: 'percent' },
  { id: 'NY.GDP.MKTP.CD', keywords: ['gdp', 'gross domestic product'], unit: 'USD' },
  { id: 'FP.CPI.TOTL.ZG', keywords: ['inflation', 'cpi', 'consumer price'], unit: 'percent' },
  { id: 'SL.UEM.TOTL.ZS', keywords: ['unemployment', 'jobless'], unit: 'percent' },
  { id: 'SP.POP.TOTL', keywords: ['population'], unit: null },
  { id: 'NE.EXP.GNFS.CD', keywords: ['export'], unit: 'USD' },
  { id: 'NE.IMP.GNFS.CD', keywords: ['import'], unit: 'USD' },
  { id: 'BX.KLT.DINV.CD.WD', keywords: ['fdi', 'foreign direct investment'], unit: 'USD' },
  { id: 'FI.RES.TOTL.CD', keywords: ['reserves', 'foreign reserves', 'fx reserves'], unit: 'USD' },
  { id: 'PA.NUS.FCRF', keywords: ['exchange rate', 'fx rate'], unit: 'NGN' },
  { id: 'SI.POV.NAHC', keywords: ['poverty'], unit: 'percent' },
];

const failure = (r: { ok: boolean; status: number; networkError?: boolean; retryAfterMs?: number }, why?: string): SourceAnswer => ({
  ok: false, kind: 'unavailable', problem: why ?? (r.networkError ? 'unreachable' : r.status === 429 ? 'rate limited (429)' : r.ok ? 'answered with something unexpected' : `HTTP ${r.status}`),
  ...(r.retryAfterMs !== undefined ? { retryAfterMs: r.retryAfterMs } : {}),
});

/** World Bank Indicators API (free, no key). Asks for a window of years around the claim's, not "the latest": a claim about 2023 needs 2023's own value. */
export const worldBank: ValueSource = {
  name: 'World Bank',
  canary: { claim: { value: 309_000_000, unit: null, period: 2010, geo: 'USA', indicator: 'SP.POP.TOTL' }, expected: 309_000_000, tolerance: 0.03 },
  async fetch(claim, { http }) {
    const ind = claim.indicator ? (WORLD_BANK_INDICATORS.find((i) => i.id === claim.indicator) ?? { id: claim.indicator, keywords: [], unit: claim.unit }) : matchIndicator(WORLD_BANK_INDICATORS, claim.subject);
    if (!ind) return { ok: false, kind: 'no-match' };
    const y = Number(claim.period) || new Date().getFullYear();
    const url = `https://api.worldbank.org/v2/country/${encodeURIComponent(claim.geo)}/indicator/${encodeURIComponent(ind.id)}?format=json&date=${y - 2}:${y + 1}&per_page=20`;
    const r = await http.json(url);
    const body = r.body as unknown;
    // The API answers [meta, rows]. An error comes back as [{ message: [...] }], with no rows entry: that is NOT "no data".
    const okShape = Array.isArray(body) && body.length >= 2 && body[0] && typeof body[0] === 'object' && !(body[0] as any).message && (Array.isArray(body[1]) || body[1] === null);
    if (!r.ok || !okShape) return failure(r);
    const rows = ((body as unknown[])[1] as any[] | null) ?? [];
    const points = rows.filter((x) => x && x.value !== null && x.value !== undefined && Number.isFinite(Number(x.value))).map((x) => ({ year: parseInt(String(x.date), 10), value: Number(x.value) })).filter((p) => Number.isFinite(p.year));
    if (!points.length) return { ok: false, kind: 'no-data', problem: 'no figures for that country and period' };
    return { ok: true, series: { source: 'World Bank', indicatorId: ind.id, indicatorName: rows[0]?.indicator?.value, unit: ind.unit, points, url: `https://data.worldbank.org/indicator/${ind.id}?locations=${claim.geo}` } };
  },
};

export const IMF_INDICATORS: Indicator[] = [
  { id: 'NGDP_RPCH', keywords: ['gdp growth', 'economic growth', 'growth rate', 'economy grew', 'grew'], unit: 'percent', magnitude: 1 },
  { id: 'NGDPD', keywords: ['gdp', 'gross domestic product'], unit: 'USD', magnitude: 1e9 },
  { id: 'PCPIPCH', keywords: ['inflation', 'cpi', 'consumer price'], unit: 'percent', magnitude: 1 },
  { id: 'LUR', keywords: ['unemployment', 'jobless'], unit: 'percent', magnitude: 1 },
  { id: 'LP', keywords: ['population'], unit: null, magnitude: 1e6 },
  { id: 'BCA', keywords: ['current account'], unit: 'USD', magnitude: 1e9 },
  { id: 'GGXWDG_NGDP', keywords: ['government debt', 'public debt', 'gross debt'], unit: 'percent', magnitude: 1 },
];

type ImfAnswer = (ind: Indicator, geo: string, http: Http) => Promise<SourceAnswer>;

const imfAnswer = (ind: Indicator, points: Series['points']): SourceAnswer => ({ ok: true, series: { source: 'IMF', indicatorId: ind.id, unit: ind.unit, points, url: `https://www.imf.org/external/datamapper/${ind.id}@WEO` } });

/** IMF's SDMX 3.0 API (free, no key): one country's series, in full values. The country is read back from the answer, not trusted to the URL. */
const imfSdmx: ImfAnswer = async (ind, geo, http) => {
  const r = await http.json(`https://api.imf.org/external/sdmx/3.0/data/dataflow/IMF.RES/WEO/+/${encodeURIComponent(geo)}.${encodeURIComponent(ind.id)}.A`);
  const data = (r.body as any)?.data;
  const dims = data?.structures?.[0]?.dimensions;
  if (!r.ok || !Array.isArray(data?.dataSets) || !Array.isArray(dims?.series)) return failure(r);
  const series = Object.values(data.dataSets[0]?.series ?? {})[0] as { observations?: Record<string, unknown[]> } | undefined;
  const country = dims.series.find((d: any) => d?.id === 'COUNTRY')?.values?.[0]?.id;
  if (!series || country !== geo) return { ok: false, kind: 'no-data', problem: 'no series for that country' };
  const years: any[] = dims.observation?.[0]?.values ?? [];
  const points = Object.entries(series.observations ?? {})
    .map(([i, o]) => ({ year: parseInt(String(years[Number(i)]?.value), 10), raw: o?.[0] }))
    .filter((p) => p.raw !== null && p.raw !== undefined && p.raw !== '' && Number.isFinite(Number(p.raw)) && Number.isFinite(p.year))
    .map((p) => ({ year: p.year, value: Number(p.raw) }));
  return points.length ? imfAnswer(ind, points) : { ok: false, kind: 'no-data', problem: 'no figures for that country' };
};

/** IMF DataMapper, the older route. Asking for one country returns every country, so the country is read out of the answer. It reports in billions or millions; this converts to full values. */
const imfDataMapper: ImfAnswer = async (ind, geo, http) => {
  const r = await http.json(`https://www.imf.org/external/datamapper/api/v1/${encodeURIComponent(ind.id)}`);
  const values = (r.body as any)?.values?.[ind.id];
  if (!r.ok || !values || typeof values !== 'object') return failure(r);
  const series = values[geo];
  if (!series || typeof series !== 'object') return { ok: false, kind: 'no-data', problem: 'no series for that country' };
  const points = Object.entries(series as Record<string, unknown>).filter(([, v]) => typeof v === 'number' && Number.isFinite(v)).map(([y, v]) => ({ year: parseInt(y, 10), value: (v as number) * (ind.magnitude ?? 1) }));
  return points.length ? imfAnswer(ind, points) : { ok: false, kind: 'no-data', problem: 'no figures for that country' };
};

/** IMF World Economic Outlook (headline indicators only, forecasts included). SDMX 3.0 first; DataMapper when SDMX cannot give the figure, which also covers its own codes for country groups. */
export const imf: ValueSource = {
  name: 'IMF',
  canary: { claim: { value: 309_000_000, unit: null, period: 2010, geo: 'USA', indicator: 'LP' }, expected: 309_000_000, tolerance: 0.03 },
  async fetch(claim, { http }) {
    const ind = claim.indicator ? IMF_INDICATORS.find((i) => i.id === claim.indicator) : matchIndicator(IMF_INDICATORS, claim.subject);
    if (!ind) return { ok: false, kind: 'no-match' };
    const first = await imfSdmx(ind, claim.geo, http);
    if (first.ok) return first;
    const second = await imfDataMapper(ind, claim.geo, http);
    // When neither could answer, the main route's problem is the one worth reporting.
    return !second.ok && second.kind === 'unavailable' ? first : second;
  },
};

export interface SeededEntry {
  geo: string; period: number | string; value: number; unit: Unit; keywords: string[];
  /** Who published it ("NBS", "CBN"), and where a person can read it. */
  source: string; sourceUrl: string;
  /** When a PERSON checked this against the primary source. */
  verifiedAt: string;
}
/**
 * A source made from a table you supply: figures a person read off the primary publication themselves (a central bank's report, a statistics office's
 * release) where no API exists. No network. Every figure in it will be reported as verified, so none should go in from memory or from a model.
 */
export function seededSource(entries: SeededEntry[], name = 'seeded figures'): ValueSource {
  return {
    name,
    async fetch(claim) {
      const subject = (claim.subject ?? '').toLowerCase();
      const mine = entries.filter((e) => e.geo === claim.geo && e.keywords.some((k) => subject.includes(k.toLowerCase())));
      if (!mine.length) return { ok: false, kind: 'no-match' };
      const points = mine.map((e) => ({ year: Number(e.period), value: e.value })).filter((p) => Number.isFinite(p.year));
      const first = mine[0]!;
      return { ok: true, series: { source: first.source, indicatorId: `${name}:${first.keywords[0]}`, unit: first.unit, points, url: first.sourceUrl } };
    },
  };
}

// ── Eurostat ───────────────────────────────────────────────────────────────

/** Eurostat names countries by two-letter code. The claim's `geo` is ISO alpha-3, as everywhere else in Assay. */
const EUROSTAT_GEO: Record<string, string> = { AUT: 'AT', BEL: 'BE', BGR: 'BG', HRV: 'HR', CYP: 'CY', CZE: 'CZ', DNK: 'DK', EST: 'EE', FIN: 'FI', FRA: 'FR', DEU: 'DE', GRC: 'EL', HUN: 'HU', IRL: 'IE', ITA: 'IT', LVA: 'LV', LTU: 'LT', LUX: 'LU', MLT: 'MT', NLD: 'NL', POL: 'PL', PRT: 'PT', ROU: 'RO', SVK: 'SK', SVN: 'SI', ESP: 'ES', SWE: 'SE', ISL: 'IS', NOR: 'NO', CHE: 'CH' };
interface EurostatIndicator extends Indicator { dataset: string; filters: Record<string, string> }
export const EUROSTAT_INDICATORS: EurostatIndicator[] = [
  { id: 'une_rt_a', dataset: 'une_rt_a', filters: { age: 'Y15-74', sex: 'T', unit: 'PC_ACT' }, keywords: ['unemployment', 'jobless'], unit: 'percent' },
  { id: 'prc_hicp_aind', dataset: 'prc_hicp_aind', filters: { coicop: 'CP00', unit: 'RCH_A_AVG' }, keywords: ['inflation', 'hicp', 'consumer price'], unit: 'percent' },
  { id: 'nama_10_gdp', dataset: 'nama_10_gdp', filters: { na_item: 'B1GQ', unit: 'CP_MEUR' }, keywords: ['gdp', 'gross domestic product'], unit: 'EUR', magnitude: 1e6 },
  { id: 'demo_pjan', dataset: 'demo_pjan', filters: { age: 'TOTAL', sex: 'T', unit: 'NR' }, keywords: ['population'], unit: null },
];

/** Eurostat (free, no key): European statistics for the EU, Iceland, Norway and Switzerland. Opt in with `sources: [...defaultValueSources, eurostat]`.
 *  It reads the JSON-stat reply and refuses anything that is not the shape it expects: a changed reply is `unavailable`, never "no data". */
export const eurostat: ValueSource = {
  name: 'Eurostat',
  canary: { claim: { value: 83_166_711, unit: null, period: 2020, geo: 'DEU', indicator: 'demo_pjan' }, expected: 83_166_711, tolerance: 0.001 },
  async fetch(claim, { http }) {
    const ind = claim.indicator ? EUROSTAT_INDICATORS.find((i) => i.id === claim.indicator) : (matchIndicator(EUROSTAT_INDICATORS, claim.subject) as EurostatIndicator | null);
    if (!ind) return { ok: false, kind: 'no-match' };
    const geo = EUROSTAT_GEO[claim.geo];
    if (!geo) return { ok: false, kind: 'no-match' };
    const y = Number(claim.period) || new Date().getFullYear();
    const q = new URLSearchParams({ format: 'JSON', lang: 'EN', geo, sinceTimePeriod: String(y - 2), untilTimePeriod: String(y + 1), ...ind.filters });
    const r = await http.json(`https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/${ind.dataset}?${q}`);
    const body = r.body as any;
    if (body?.error) return { ok: false, kind: 'no-data', problem: 'Eurostat has no figures for that selection' };
    const time = body?.dimension?.time?.category?.index;
    const size: unknown = body?.size;
    const values = body?.value;
    // JSON-stat: every other dimension was pinned to one value, so a value's key is its position in the time axis. Anything else is not the shape we read.
    const okShape = r.ok && time && typeof time === 'object' && values && typeof values === 'object' && Array.isArray(size) && size.slice(0, -1).every((n) => n === 1) && size[size.length - 1] === Object.keys(time).length;
    if (!okShape) return failure(r);
    const points = Object.entries(time as Record<string, number>).map(([year, pos]) => ({ year: parseInt(year, 10), value: (values as Record<string, number>)[String(pos)] })).filter((p) => Number.isFinite(p.year) && typeof p.value === 'number' && Number.isFinite(p.value)).map((p) => ({ year: p.year, value: p.value * (ind.magnitude ?? 1) }));
    if (!points.length) return { ok: false, kind: 'no-data', problem: 'no figures for that country and period' };
    return { ok: true, series: { source: 'Eurostat', indicatorId: ind.id, indicatorName: body.label, unit: ind.unit, points, url: `https://ec.europa.eu/eurostat/databrowser/view/${ind.dataset}/default/table?lang=en` } };
  },
};

// ── Our World in Data ──────────────────────────────────────────────────────

/** Charts known to work, with the words that pick them. Any other chart can be named by its address slug in `claim.indicator` (ourworldindata.org/grapher/<slug>). */
export const OWID_INDICATORS: Array<{ id: string; keywords: string[]; unit: Unit }> = [
  { id: 'population', keywords: ['population', 'inhabitants'], unit: null },
  { id: 'life-expectancy', keywords: ['life expectancy'], unit: 'years' },
  { id: 'co2-emissions-per-capita', keywords: ['co2 per capita', 'carbon emissions per person', 'emissions per capita'], unit: 'tonnes per person' },
  { id: 'gdp-per-capita-worldbank', keywords: ['gdp per capita', 'income per person'], unit: 'international-$ in 2021 prices' },
  { id: 'share-of-individuals-using-the-internet', keywords: ['internet users', 'using the internet', 'internet use'], unit: 'percent' },
  { id: 'child-mortality', keywords: ['child mortality', 'under-five mortality'], unit: 'percent' },
  { id: 'literacy-rate-adults', keywords: ['adult literacy', 'literacy rate'], unit: 'percent' },
];

/** One CSV line, with quoted fields. */
function csvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (q) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}
/** OWID names a unit in words. A percentage becomes 'percent'; a plain head-count ("people") becomes no unit; anything else is kept as OWID writes it, so a claim must say the same. */
export function owidUnit(unit: string, shortUnit: string): Unit {
  const u = `${unit} ${shortUnit}`.toLowerCase();
  if (/%|percent/.test(u)) return 'percent';
  if (/^\s*(people|persons?)\s*$/i.test(unit)) return null;
  return unit.trim() || null;
}

/**
 * Our World in Data (free, no key, CC BY): a compiler of statistics from the UN, the World Bank, national bodies and researchers, each chart carrying where its numbers come from.
 * Opt in with `sources: [...defaultValueSources, ourWorldInData]`. The verdict names the original source OWID cites, because OWID is the route, not the origin.
 * Name any chart by its address slug in `claim.indicator`. The country filter in the address is not trusted (some charts ignore it): the country is read from the data.
 */
export const ourWorldInData: ValueSource = {
  name: 'Our World in Data',
  canary: { claim: { value: 311_000_000, unit: null, period: 2010, geo: 'USA', indicator: 'population' }, expected: 311_000_000, tolerance: 0.03 },
  async fetch(claim, { http }) {
    const known = claim.indicator ? OWID_INDICATORS.find((i) => i.id === claim.indicator) : matchIndicator(OWID_INDICATORS.map((i) => ({ ...i, keywords: i.keywords })), claim.subject);
    const slug = claim.indicator ?? known?.id;
    if (!slug || !/^[a-z0-9][a-z0-9-]{1,100}$/.test(slug)) return { ok: false, kind: 'no-match' };
    if (!/^[A-Z]{3}$/.test(claim.geo)) return { ok: false, kind: 'no-match' };
    if (!http.text) return { ok: false, kind: 'unavailable', problem: 'this Http cannot read text' };
    const y = Number(claim.period) || new Date().getFullYear();
    const base = `https://ourworldindata.org/grapher/${slug}`;
    // One request per year, not a range: for some charts a range returns only its two ends, which would read as "no figure for the year in between".
    const years = [y - 1, y, y + 1];
    const [meta, ...datas] = await Promise.all([http.json(`${base}.metadata.json?v=1&csvType=filtered&useColumnShortNames=true`), ...years.map((yr) => http.text!(`${base}.csv?v=1&csvType=filtered&useColumnShortNames=true&country=${claim.geo}&time=${yr}`))]);
    if (meta.status === 404 || datas.some((d) => d.status === 404)) return { ok: false, kind: 'no-match' };
    const cols = (meta.body as { columns?: Record<string, { unit?: string; shortUnit?: string; titleShort?: string; citationShort?: string }> } | null)?.columns;
    const points: Array<{ year: number; value: number }> = [];
    let valueColumn = '';
    for (const data of datas) {
      const lines = (typeof data.body === 'string' ? data.body : '').split(/\r?\n/).filter(Boolean);
      const head = lines.length ? csvLine(lines[0]!) : [];
      // Anything that is not "entity,code,year,<value>…" (an error page, a renamed column) is an outage, never "no data".
      if (!data.ok || head.length < 4 || head[0] !== 'entity' || head[1] !== 'code' || head[2] !== 'year') return failure(data.ok ? { ...data, ok: true } : data);
      valueColumn = head[3]!;
      for (const line of lines.slice(1)) {
        const f = csvLine(line);
        const value = Number(f[3]);
        if (f[1] === claim.geo && f[3] !== '' && Number.isFinite(value) && Number.isInteger(Number(f[2]))) points.push({ year: Number(f[2]), value });
      }
    }
    const col = cols && (cols[valueColumn] ?? cols[Object.keys(cols)[0] ?? '']);
    if (!meta.ok || !col || typeof col !== 'object') return failure(meta.ok ? { ...meta, ok: true } : meta);
    if (!points.length) return { ok: false, kind: 'no-data', problem: 'no figures for that country and period' };
    const cite = String(col.citationShort ?? '').replace(/\s+/g, ' ').replace(/ – with (major|minor) processing by Our World in Data/i, '').trim().slice(0, 90);
    return { ok: true, series: { source: cite ? `Our World in Data (${cite})` : 'Our World in Data', indicatorId: slug, indicatorName: col.titleShort, unit: owidUnit(String(col.unit ?? ''), String(col.shortUnit ?? '')), points, url: `https://ourworldindata.org/grapher/${slug}` } };
  },
};

// ── ILOSTAT ─────────────────────────────────────────────────

/** Labour figures from national surveys, as the ILO publishes them: not the modelled estimates the World Bank carries. Order matters: "youth unemployment rate" must reach youth first. */
export const ILOSTAT_INDICATORS: Array<Indicator & { classif?: string }> = [
  { id: 'UNE_DEAP_SEX_AGE_RT_A', name: 'youth unemployment', classif: 'AGE_YTHADULT_Y15-24', keywords: ['youth unemployment', 'youth jobless'], unit: 'percent' },
  { id: 'UNE_DEAP_SEX_AGE_RT_A', name: 'unemployment', classif: 'AGE_YTHADULT_YGE15', keywords: ['unemployment', 'jobless'], unit: 'percent' },
  { id: 'EMP_NIFL_SEX_RT_A', name: 'informal employment', keywords: ['informal employment', 'informality', 'informally employed'], unit: 'percent' },
  { id: 'EAP_DWAP_SEX_AGE_RT_A', name: 'labour force participation', classif: 'AGE_YTHADULT_YGE15', keywords: ['labour force participation', 'labor force participation'], unit: 'percent' },
  { id: 'EMP_DWAP_SEX_AGE_RT_A', name: 'employment-to-population ratio', classif: 'AGE_YTHADULT_YGE15', keywords: ['employment-to-population', 'employment to population', 'employment rate'], unit: 'percent' },
];

/**
 * ILOSTAT (free, no key): the International Labour Organization's figures from national labour surveys, both sexes, ages 15 and over (youth: 15 to 24).
 * Opt in with `sources: [ilostat, ...defaultValueSources]`: sources are asked in order, and the first with an answer wins, so put it first for labour claims.
 */
export const ilostat: ValueSource = {
  name: 'ILOSTAT',
  canary: { claim: { value: 9.633, unit: 'percent', period: 2010, geo: 'USA', indicator: 'UNE_DEAP_SEX_AGE_RT_A', subject: 'unemployment' }, expected: 9.633, tolerance: 0.02 },
  async fetch(claim, { http }) {
    // A dataset id can serve more than one age group, so the words choose among those that share it.
    const pool = claim.indicator ? ILOSTAT_INDICATORS.filter((i) => i.id === claim.indicator) : ILOSTAT_INDICATORS;
    const ind = (matchIndicator(pool, claim.subject) ?? (claim.indicator ? pool.find((i) => i.name === 'unemployment') ?? pool[0] : null)) as (typeof ILOSTAT_INDICATORS)[number] | null | undefined;
    if (!ind || !/^[A-Z]{3}$/.test(claim.geo)) return { ok: false, kind: 'no-match' };
    if (!http.text) return { ok: false, kind: 'unavailable', problem: 'this Http cannot read text' };
    const y = Number(claim.period) || new Date().getFullYear();
    const q = new URLSearchParams({ id: ind.id, ref_area: claim.geo, sex: 'SEX_T', ...(ind.classif ? { classif1: ind.classif } : {}), timefrom: String(y - 2), timeto: String(y + 1), format: '.csv' });
    const url = `https://rplumber.ilo.org/data/indicator/?${q}`;
    const r = await http.text(url);
    const lines = (typeof r.body === 'string' ? r.body : '').split(/\r?\n/).filter(Boolean);
    const head = lines.length ? csvLine(lines[0]!) : [];
    const [area, time, value] = ['ref_area', 'time', 'obs_value'].map((c) => head.indexOf(c)) as [number, number, number];
    if (!r.ok || area < 0 || time < 0 || value < 0) return failure(r);
    const points: Array<{ year: number; value: number }> = [];
    for (const line of lines.slice(1)) {
      const f = csvLine(line);
      const year = Number(f[time]);
      if (f[area] === claim.geo && f[value] !== '' && Number.isFinite(Number(f[value])) && Number.isInteger(year) && !points.some((p) => p.year === year)) points.push({ year, value: Number(f[value]) });
    }
    if (!points.length) return { ok: false, kind: 'no-data', problem: 'no figures for that country and period' };
    return { ok: true, series: { source: 'ILOSTAT', indicatorId: ind.id, indicatorName: ind.name, unit: ind.unit, points, url } };
  },
};

// ── WHO Global Health Observatory ──────────────────────────

/** Health figures, by WHO's own indicator codes. A rate's unit is its denominator, so a claim must say the same. */
export const WHO_INDICATORS: Indicator[] = [
  { id: 'WHOSIS_000001', name: 'life expectancy at birth', keywords: ['life expectancy'], unit: 'years' },
  { id: 'MDG_0000000001', name: 'infant mortality', keywords: ['infant mortality'], unit: 'per 1000 live births' },
  { id: 'MDG_0000000007', name: 'under-five mortality', keywords: ['under-five mortality', 'under five mortality', 'child mortality'], unit: 'per 1000 live births' },
  { id: 'MDG_0000000026', name: 'maternal mortality ratio', keywords: ['maternal mortality'], unit: 'per 100000 live births' },
  { id: 'MDG_0000000020', name: 'tuberculosis incidence', keywords: ['tuberculosis'], unit: 'per 100000 population' },
  { id: 'MALARIA_EST_INCIDENCE', name: 'malaria incidence', keywords: ['malaria incidence', 'malaria cases per'], unit: 'per 1000 at risk' },
  { id: 'WHS4_100', name: 'DTP3 immunization coverage', keywords: ['dtp3', 'dtp immunisation', 'dtp immunization', 'diphtheria'], unit: 'percent' },
  { id: 'WHS8_110', name: 'measles immunization coverage', keywords: ['measles'], unit: 'percent' },
  { id: 'GHED_CHEGDP_SHA2011', name: 'health expenditure as a share of GDP', keywords: ['health expenditure', 'health spending'], unit: 'percent' },
  { id: 'HWF_0001', name: 'medical doctors', keywords: ['medical doctors', 'physicians', 'doctors per'], unit: 'per 10000 population' },
];

/** WHO's Global Health Observatory (free, no key): both sexes, whole population. Opt in with `sources: [whoGho, ...defaultValueSources]`. */
export const whoGho: ValueSource = {
  name: 'WHO',
  canary: { claim: { value: 78.7, unit: 'years', period: 2010, geo: 'USA', indicator: 'WHOSIS_000001' }, expected: 78.7, tolerance: 0.03 },
  async fetch(claim, { http }) {
    const ind = claim.indicator ? WHO_INDICATORS.find((i) => i.id === claim.indicator) : matchIndicator(WHO_INDICATORS, claim.subject);
    if (!ind || !/^[A-Z]{3}$/.test(claim.geo)) return { ok: false, kind: 'no-match' };
    const y = Number(claim.period) || new Date().getFullYear();
    const q = new URLSearchParams({ $filter: `SpatialDim eq '${claim.geo}' and TimeDim ge ${y - 2} and TimeDim le ${y + 1}` });
    const url = `https://ghoapi.azureedge.net/api/${ind.id}?${q}`;
    const r = await http.json(url);
    const rows = (r.body as any)?.value;
    if (!r.ok || !Array.isArray(rows)) return failure(r);
    // Only the headline row: both sexes, all wealth groups. An age group is part of what some indicators are (infant, under five), so it is allowed.
    const headline = (d: unknown) => !d || d === 'SEX_BTSX' || /^AGEGROUP_|_TOTL$/.test(String(d));
    const points: Array<{ year: number; value: number }> = [];
    for (const row of rows) {
      const year = Number(row?.TimeDim), value = row?.NumericValue;
      if (row?.SpatialDim === claim.geo && [row.Dim1, row.Dim2, row.Dim3].every(headline) && typeof value === 'number' && Number.isFinite(value) && Number.isInteger(year) && !points.some((p) => p.year === year)) points.push({ year, value });
    }
    if (!points.length) return { ok: false, kind: 'no-data', problem: 'no figures for that country and period' };
    return { ok: true, series: { source: 'WHO', indicatorId: ind.id, indicatorName: ind.name, unit: ind.unit, points, url } };
  },
};

// ── A statistics source added with data ─────────────────────────────────────

export interface JsonValueSourceSpec {
  name: string;
  /** An https address with `{geo}` (ISO alpha-3 country code), `{from}` and `{to}` (years) and `{indicator}` where they go. The host must be fixed. */
  url: string;
  /** Extra headers, such as an API key. Fixed values only: a source added this way is yours, so put your own key in it, never one taken from text. */
  headers?: Record<string, string>;
  /** Dot path to the array of rows in the reply. */
  results: string;
  /** Dot paths, inside each row, to the year and the figure. */
  fields: { year: string; value: string };
  /** What a figure is, in the words claims use: 'percent', 'USD', 'NGN', or null for a plain count. */
  unit: Unit;
  /** Multiply the source's number by this to get a full value (1e6 for "millions"). */
  magnitude?: number;
  /** The indicators this source answers for: the id goes into `{indicator}`, the keywords pick it from a claim's `subject`. */
  indicators: Array<{ id: string; keywords: string[] }>;
  /** A figure that does not change (a past year's). Required: before this source's "mismatch" is believed, it is asked for this. */
  canary: ValueCanary;
}
const at2 = (o: unknown, path: string): unknown => path.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), o);

/**
 * Builds a `ValueSource` from a description, for any statistics service that answers JSON over https: a central bank's data portal, a statistics office, a regulator.
 * The description is checked when you make it (https, a fixed host, a canary, at least one indicator) and the reply every time: a reply that is not an array of rows is an outage, never "no data".
 */
export function jsonValueSource(spec: JsonValueSourceSpec): ValueSource {
  if (!spec.name?.trim()) throw new TypeError('jsonValueSource needs a name');
  if (!spec.canary?.claim || !Number.isFinite(spec.canary.expected)) throw new TypeError(`jsonValueSource "${spec.name}" needs a canary: a figure that does not change, so a broken source cannot be mistaken for a wrong claim`);
  if (!spec.indicators?.length || !spec.results || !spec.fields?.year || !spec.fields?.value) throw new TypeError(`jsonValueSource "${spec.name}" needs indicators, results and the year and value fields`);
  let probe: URL;
  try { probe = new URL(spec.url.replace(/\{(geo|from|to|indicator)\}/g, 'x')); } catch { throw new TypeError(`jsonValueSource "${spec.name}": the url is not an address`); }
  if (probe.protocol !== 'https:') throw new TypeError(`jsonValueSource "${spec.name}": the url must be https`);
  const hostEnd = spec.url.indexOf('/', 'https://'.length);
  if (/[{}]/.test(hostEnd < 0 ? spec.url : spec.url.slice(0, hostEnd))) throw new TypeError(`jsonValueSource "${spec.name}": the host must be fixed, not filled from the claim`);
  const list = spec.indicators.map((i) => ({ id: i.id, keywords: i.keywords, unit: spec.unit }));
  return {
    name: spec.name,
    canary: spec.canary,
    async fetch(claim, { http }) {
      const ind = claim.indicator ? list.find((i) => i.id === claim.indicator) : matchIndicator(list, claim.subject);
      if (!ind) return { ok: false, kind: 'no-match' };
      if (!/^[A-Z]{3}$/.test(claim.geo)) return { ok: false, kind: 'no-match' };
      const y = Number(claim.period) || new Date().getFullYear();
      const url = spec.url.replace(/\{geo\}/g, claim.geo).replace(/\{from\}/g, String(y - 2)).replace(/\{to\}/g, String(y + 1)).replace(/\{indicator\}/g, encodeURIComponent(ind.id));
      const r = await http.json(url, spec.headers && Object.keys(spec.headers).length ? { headers: spec.headers } : undefined);
      const rows = at2(r.body, spec.results);
      if (!r.ok || !Array.isArray(rows)) return failure(r);
      const k = spec.magnitude ?? 1;
      const points = rows.map((row) => ({ year: Number(at2(row, spec.fields.year)), value: Number(at2(row, spec.fields.value)) * k })).filter((p) => Number.isInteger(p.year) && Number.isFinite(p.value));
      if (!points.length) return { ok: false, kind: 'no-data', problem: 'no figures for that country and period' };
      return { ok: true, series: { source: spec.name, indicatorId: ind.id, unit: spec.unit, points } };
    },
  };
}

export const defaultValueSources: ValueSource[] = [worldBank, imf];

// ── The checker ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** An optional second opinion, for a claim no source covers. YOU supply it (a model call, say); Assay makes none. It can flag a mismatch. It can never make a claim "verified". */
export type CrossCheck = (claim: ValueClaim, context: { findings?: string }) => Promise<{ mismatch: boolean | null; note?: string; supersededBy?: string | null }>;

export interface ValuesOptions {
  /** Count what this checker finds in a `Tally` of your own (numbers only). Nothing is sent anywhere: see `shareTally` if you choose to share the counts. */
  tally?: Tally;
  mailto?: string;
  sources?: ValueSource[];
  tolerance?: Tolerance;
  crossCheck?: CrossCheck;
  cache?: KeyValueStore;
  cacheTtlMs?: number;
  staleTtlMs?: number;
  breaker?: BreakerOptions;
  /** Ask a source for its known figure before believing its "mismatch" (default true). */
  selfTest?: boolean;
  fetch?: typeof fetch;
  timeoutMs?: number;
  retryDelayMs?: number;
  requestsPerSecond?: number;
  concurrency?: number;
  now?: () => number;
}

export interface ValueReport { verdicts: ValueVerdict[]; summary: Summary; ok: boolean }

export interface Values {
  /** Checks one structured claim. */
  check(claim: ValueClaim, opts?: { findings?: string }): Promise<ValueVerdict>;
  /**
   * Checks the figures in a sentence against a source: for each year the sentence names that the source covers, does any figure in the sentence match?
   * Give the country, and either an indicator id or what it is about. `url` may be a World Bank indicator link, from which both are read.
   */
  checkText(text: string, about: { geo?: string; indicator?: string; subject?: string; url?: string }, opts?: { findings?: string }): Promise<ValueReport>;
  health(): Promise<SourceHealth[]>;
}

/** A World Bank indicator link, read into its country and indicator id (both the API and the data.worldbank.org forms). */
export function worldBankUrlInfo(url: string): { geo: string; indicator: string } | null {
  const u = String(url ?? '');
  let m = u.match(/worldbank\.org\/v2\/country\/([A-Za-z]{2,3})\/indicator\/([A-Za-z0-9._]+)/i);
  if (m) return { geo: m[1]!.toUpperCase(), indicator: m[2]! };
  m = u.match(/data\.worldbank\.org\/indicator\/([A-Za-z0-9._]+)\?locations=([A-Za-z]{2,3})/i);
  return m ? { geo: m[2]!.toUpperCase(), indicator: m[1]! } : null;
}

export function createValues(opts: ValuesOptions = {}): Values {
  const now = opts.now ?? Date.now;
  const http = makeHttp({ fetch: opts.fetch, timeoutMs: opts.timeoutMs, retryDelayMs: opts.retryDelayMs, requestsPerSecond: opts.requestsPerSecond, concurrency: opts.concurrency });
  const sources = opts.sources ?? defaultValueSources;
  const health = createHealthBook({ ...opts.breaker, now });
  const ctx: ValueSourceContext = { http, mailto: opts.mailto ?? '' };
  const cacheTtl = opts.cacheTtlMs ?? 86_400_000, staleTtl = opts.staleTtlMs ?? 7 * 86_400_000;
  const mem = new Map<string, { v: unknown; until: number }>();
  const cache: KeyValueStore = opts.cache ?? {
    async get(k) { const e = mem.get(k); if (!e || e.until < now()) { mem.delete(k); return undefined; } return e.v; },
    async set(k, v, o) { if (mem.size >= 2000) mem.delete(mem.keys().next().value as string); mem.set(k, { v, until: now() + (o?.ttlMs ?? staleTtl) }); },
  };
  const probes = new Map<string, Promise<boolean>>();
  const selfTestOn = opts.selfTest !== false;

  /** Is this source producing sensible numbers? Asked before a "mismatch" is believed. */
  async function sourceIsSound(src: ValueSource, force = false): Promise<boolean> {
    if (!src.canary || (!selfTestOn && !force)) return true;
    if (!force && health.selfTestFresh(src.name)) return true;
    if (!health.allow(src.name)) return false;   // being given time to recover: not probed
    let p = probes.get(src.name);
    if (!p) {
      const c = src.canary;
      p = (async () => {
        const a = await src.fetch(c.claim, ctx);
        if (!a.ok) { health.failure(src.name, a.problem ?? 'self-test could not run', a.retryAfterMs); return false; }
        const at = a.series.points.find((x) => x.year === Number(c.claim.period));
        const good = !!at && Math.abs(at.value - c.expected) / c.expected <= c.tolerance;
        if (good) health.selfTestPassed(src.name); else health.selfTestFailed(src.name);
        return good;
      })().finally(() => probes.delete(src.name));
      probes.set(src.name, p);
    }
    return p;
  }

  async function seriesFor(claim: ValueClaim): Promise<{ answer: SourceAnswer; src?: ValueSource; stale?: boolean }> {
    let sawNoData: SourceAnswer | null = null;
    const problems: string[] = [];
    for (const src of sources) {
      if (!health.allow(src.name)) { problems.push(`${src.name} is being given time to recover`); continue; }
      const key = `assay:values:v1:${src.name}|${claim.geo}|${claim.indicator ?? (claim.subject ?? '').toLowerCase().slice(0, 60)}|${claim.period}`;
      let entry: { series: Series; at: number } | undefined;
      try { const raw = (await cache.get(key)) as typeof entry; if (raw && typeof raw.at === 'number' && raw.series && Array.isArray(raw.series.points)) entry = raw; } catch { /* a miss */ }
      if (entry && now() - entry.at < cacheTtl) return { answer: { ok: true, series: entry.series }, src };
      const a = await src.fetch(claim, ctx);
      if (a.ok) { health.success(src.name); try { await cache.set(key, { series: a.series, at: now() }, { ttlMs: staleTtl }); } catch { /* ok */ } return { answer: a, src }; }
      if (a.kind === 'no-match') continue;
      if (a.kind === 'no-data') { health.success(src.name); sawNoData ??= a; continue; }
      health.failure(src.name, a.problem ?? 'did not answer', a.retryAfterMs);
      // An older real answer beats "could not tell".
      if (entry) return { answer: { ok: true, series: entry.series }, src, stale: true };
      problems.push(`${src.name}: ${a.problem ?? 'did not answer'}`);
    }
    if (problems.length) return { answer: { ok: false, kind: 'unavailable', problem: problems.join('; ') } };
    return { answer: sawNoData ?? { ok: false, kind: 'no-match' } };
  }

  const tolerance = opts.tolerance ?? {};

  const checkable = (claim: ValueClaim) => !!claim && Number.isFinite(claim.value) && !!claim.geo && Number.isFinite(Number(claim.period));

  /** Turns what the sources said into a verdict. */
  async function judge(claim: ValueClaim, got: { answer: SourceAnswer; src?: ValueSource; stale?: boolean }, o: { findings?: string }): Promise<ValueVerdict> {
    const { answer, src, stale } = got;
    if (answer.ok) {
      let v = reconcile(claim, answer.series, tolerance);
      // A "mismatch" is an accusation: before it stands, the source must have shown it gives sound numbers.
      if (v.state === 'mismatch' && src && !(await sourceIsSound(src))) {
        v = make(claim, 'unavailable', `${src.name} did not pass its self-test, so its figure is not trusted to contradict the claim. It can be checked again later.`, { source: src.name });
      }
      return stale ? { ...v, stale: true, message: `${v.message} (From an earlier check: the source could not be reached just now.)` } : v;
    }
    if (answer.kind === 'unavailable') return make(claim, 'unavailable', `No source could be reached just now (${answer.problem}). This says nothing about the claim; it can be checked again later.`);
    if (answer.kind === 'no-data') return make(claim, 'no-data', `${answer.problem ?? 'The source has no data'}: nothing could be compared.`);
    // No source covers it: an optional second opinion. It can contradict a claim; it can never confirm one.
    if (opts.crossCheck) {
      try {
        const r = await opts.crossCheck(claim, { findings: o.findings });
        if (r && r.mismatch === true) return make(claim, 'cross-check-mismatch', `No data source covers this, and the cross-check says the findings state a different figure${r.note ? `: ${r.note}` : ''}.`);
        if (r && r.mismatch === false) return make(claim, 'plausible', `No data source covers this. The cross-check found nothing against it${r.note ? ` (${r.note})` : ''}. That is not verification.`);
      } catch { /* a cross-check that fails changes nothing */ }
    }
    return make(claim, 'no-source', 'No data source covers this figure, so it could not be checked against one.');
  }

  async function check(claim: ValueClaim, o: { findings?: string } = {}): Promise<ValueVerdict> {
    if (!checkable(claim)) return make(claim, 'not-checkable', 'There is no country, period and value to check.');
    return judge(claim, await seriesFor(claim), o);
  }

  /** A four-digit number that is a year, not an amount: not preceded by a currency symbol. */
  function yearsIn(text: string): number[] {
    const out: number[] = [];
    for (const m of text.matchAll(/\b(?:19|20)\d{2}\b/g)) {
      const before = text.slice(Math.max(0, (m.index ?? 0) - 2), m.index ?? 0);
      if (/[₦$€£]\s?$/.test(before) || /^,\d{3}/.test(text.slice((m.index ?? 0) + 4, (m.index ?? 0) + 8))) continue;
      if (!out.includes(Number(m[0]))) out.push(Number(m[0]));
    }
    return out;
  }

  async function checkText(text: string, about: { geo?: string; indicator?: string; subject?: string; url?: string }, o: { findings?: string } = {}): Promise<ValueReport> {
    const fromUrl = about.url ? worldBankUrlInfo(about.url) : null;
    const geo = about.geo ?? fromUrl?.geo, indicator = about.indicator ?? fromUrl?.indicator;
    const years = yearsIn(text);
    const yearNumbers = new Set(years);
    // A bare four-digit number that is also a year in the text is the year, not a figure, unless a currency symbol sits in front of it ("a fee of ₦1955").
    const figs = extractFigures(text).filter((f) => !(f.kind === 'number' && Number.isInteger(f.value) && /^\d{4}$/.test(f.raw) && yearNumbers.has(f.value) && !/[₦$€£]\s?$/.test(text.slice(Math.max(0, f.index - 2), f.index))));
    if (!geo || !years.length || !figs.length) {
      return finish([make({ value: NaN, unit: null, period: '', geo: geo ?? '' }, 'not-checkable', 'The text needs a country, a year and a figure to be checked.')]);
    }
    const verdicts: ValueVerdict[] = [];
    for (const y of years) {
      const probe: ValueClaim = { value: figs[0]!.value, unit: null, period: y, geo, ...(indicator ? { indicator } : {}), ...(about.subject ? { subject: about.subject } : {}) };
      // The source is asked once for this year. Which figure in the sentence is "the claim" is not knowable from prose, so each is tried against it:
      // does ANY figure match? The SOURCE's own unit decides which figures are comparable (a percentage only to a percentage series).
      const got = await seriesFor(probe);
      let best: ValueVerdict | null = null;
      for (const f of figs) {
        const unit: Unit = got.answer.ok ? (f.kind === 'percent' ? 'percent' : got.answer.series.unit === 'percent' ? '__other__' : got.answer.series.unit) : (f.kind === 'percent' ? 'percent' : null);
        if (unit === '__other__') continue;                                        // a plain number cannot be compared with a percentage series
        if (got.answer.ok && f.kind === 'percent' && got.answer.series.unit !== 'percent') continue;   // nor a percentage with an amount
        const v = await judge({ ...probe, value: f.value, unit }, got, o);
        if (v.state === 'verified') { best = v; break; }
        if (!best || (best.state !== 'mismatch' && v.state === 'mismatch')) best = v;
      }
      verdicts.push(best ?? make(probe, 'unit-mismatch', 'No figure in the text is in the unit the source reports.'));
    }
    return finish(verdicts);
  }

  function finish(verdicts: ValueVerdict[]): ValueReport {
    const summary = summarizeBuckets(verdicts.map((v) => v.bucket), { label: 'Values', ok: 'match their source', check: 'to check', failed: 'contradicted', failedTail: ' — do not state the contradicted figures as they stand.' });
    return { verdicts, summary, ok: summary.failed === 0 };
  }

  async function healthReport(): Promise<SourceHealth[]> {
    for (const src of sources) await sourceIsSound(src, true);
    return health.snapshot(sources.map((s) => s.name));
  }

  return {
    check: async (claim, o) => { const v = await check(claim, o); opts.tally?.add('values', { verdicts: [v] }); return v; },
    checkText: async (text, about, o) => { const r = await checkText(text, about, o); opts.tally?.add('values', r); return r; },
    health: healthReport,
  };
}
