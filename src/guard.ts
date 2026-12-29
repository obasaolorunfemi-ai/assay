/* Guard: the guardrails that sit around a model, before and after it answers. From Fieldstone and Whetstone, where free models showed what goes wrong.
   Before: the rules to put in the prompt. After: cut out pretend tool calls, find references the model named without a tag (which no tag-reading check
   would see), and pull the figure stated in front of each tag so it can be compared with official data.
   No network, no model, deterministic, safe on private text. */
import { parseCitations } from './parse.js';
import type { Citation } from './types.js';
import type { ValueClaim } from './values.js';

export interface RulesOptions {
  /** False when the model has no search or browsing: it is told not to pretend it has. Default true. */
  tools?: boolean;
}

/** Rules for a system prompt, in the tag format `parseCitations` reads. */
export function citationRules(opts: RulesOptions = {}): string {
  const rules = `CITATION RULES. Every empirical or factual claim carries one of these tags, placed straight after it, one tag to a claim:
1. A paper or report with a link: [Author(s), Year, "Exact Title" | Journal or publisher | URL: https://...]
2. The same without a link you are sure of: [Author(s), Year, "Exact Title" | Journal or publisher | search: https://scholar.google.com/scholar?q=TERMS]
3. A finding you are confident of but cannot tie to one work: [CITATION, approximate: Author, year range, topic | search: https://scholar.google.com/scholar?q=TERMS]
4. Reasoning only: [Logical inference: no citation required]
Cite a specific work only if you are certain it exists and you know its real title, authors and year. Otherwise use tag 3, or say plainly that you have no source: a missing citation is better than an invented one.
Never invent authors, titles, DOIs, links, volume numbers, quotations or figures. Give the published title, never a nickname. A programme, policy or body of evidence is not one paper: cite the studies that evaluated it, or use tag 3.`;
  return opts.tools === false
    ? `${rules}\nYou have no tools: no web search, no browsing, no file access. Never output a tool call or a search tag. Answer in plain prose from what you know.`
    : rules;
}

// Every run is bounded, so text full of unclosed openings cannot make this slow.
const TOOL_BLOCK = /<\s{0,5}(search|tool_call|tool|function_call|function|web_search|browse|query)\b[^<>]{0,200}>[\s\S]*?(?:<\s{0,5}\/\s{0,5}\1\s{0,5}>|$)/gi;

/** Removes pretend tool calls ("<search>…</search>"), which some models write as though they could search. Fenced code is left alone. */
export function stripToolCalls(text: string): string {
  return String(text ?? '').split(/(```[\s\S]*?```)/).map((part, i) => (i % 2 ? part : part.replace(TOOL_BLOCK, ''))).join('').trim();
}

/** False when an answer is empty or was nearly all pretend tool call: ask again, or ask another model. A short answer with no tool call in it is fine. */
export function isAnswer(text: string, minChars = 20): boolean {
  const raw = String(text ?? '').trim();
  const cleaned = stripToolCalls(raw);
  return !!cleaned && (cleaned === raw || cleaned.length >= minChars);
}

// A false alarm on "(Lagos, 2021)" teaches people to ignore the warning, so words that are not surnames are left out.
const NOT_SURNAMES = new Set(('january february march april may june july august september october november december q1 q2 q3 q4 fy h1 h2 since in by from until around circa ca '
  + 'nigeria lagos abuja kano ghana accra kenya nairobi africa west east south north europe asia america usa uk eu un who imf cbn nbs covid figure table fig see eg ie cf vs jan feb mar apr jun jul aug sep sept oct nov dec rfc').split(' '));
const NAME = "\\p{Lu}[\\p{L}'’\\-]{1,40}";
const YEAR = '(?:19|20)\\d{2}[a-z]?';
const UNTAGGED = [
  new RegExp(`\\((${NAME})(?:,? (?:et al\\.?|&|and) ?(?:${NAME})?)?,? ${YEAR}[,;)]`, 'gu'), // (Okafor, 2021)  (Okafor & Bello, 2021)
  new RegExp(`\\b(${NAME}) et al\\.?,? \\(?${YEAR}`, 'gu'),                                 // Okafor et al. (2021)
  new RegExp(`\\b(${NAME}) (?:&|and) ${NAME},? \\(${YEAR}\\)`, 'gu'),                       // Okafor and Bello (2021)
  new RegExp(`; (${NAME})(?: et al\\.?)?,? ${YEAR}[,;)]`, 'gu'),                            // the second in (Eze, 2019; Bello, 2020)
];
const TAGS = /\[[^[\]]*\]/g;

/* The same, with no year: "Bongomin and Ntayi report that…", "Suri et al. find…", "a study by Aker". No year, so it takes two names, "et al.",
   a verb that only a person takes, or words that say a work is meant. */
const ET_AL = 'et al\\.?';
const PAIR = `${NAME}(?:, ${NAME}){0,3},? (?:&|and) ${NAME}`;
const AUTHORS = `(${NAME} ${ET_AL}|${PAIR})`;
const VERB = '(?:report|find|show|argue|note|observe|conclude|suggest|demonstrate|establish|contend|posit|propose|claim|estimate|document|examine|point out|highlight|emphasi[sz]e|maintain)(?:s|d|ed|es)?|found|shown|studied';
const BEFORE = '(?:[Aa]ccording to|(?:[Ss]tud(?:y|ies)|[Rr]esearch|[Ww]ork|[Pp]aper|[Ff]indings|[Aa]nalysis|[Ss]urvey) (?:by|of|from)|(?:[Ss]hown|[Rr]eported|[Aa]rgued|[Ff]ound|[Dd]ocumented) by)';
const NARRATIVE = [
  new RegExp(`(?<![\\p{L}\\p{N}])(${NAME} ${ET_AL})`, 'gu'),
  new RegExp(`(?<![\\p{L}\\p{N}])(${PAIR})(?:['’]s? (?:study|research|work|paper|findings|analysis)| (?:(?:also|further|similarly|both|have|has) ){0,2}(?:${VERB})(?![\\p{L}]))`, 'gu'),
  new RegExp(`(?<![\\p{L}\\p{N}])(\\p{Lu}\\p{Ll}[\\p{L}'’\\-]{0,39}) (?:(?:also|further|has) )?(?:argues|argued|contends|contended|posits|posited|theori[sz]es|theori[sz]ed) that(?![\\p{L}])`, 'gu'),
  new RegExp(`(?<![\\p{L}\\p{N}])${BEFORE} ${AUTHORS}`, 'gu'),
  new RegExp(`(?<![\\p{L}\\p{N}])(?:[Ss]tudy|[Rr]esearch|[Ww]ork|[Pp]aper) by (${NAME})(?![\\p{L}])(?! \\p{Lu})`, 'gu'),
];
// Words that open a sentence, or stand where a name would, and are not one.
const NOT_NAMES = new Set(('however similarly moreover furthermore also but yet here indeed meanwhile finally first second both while although though since because if when as the a an this that these those it he she they we you i one some many most several each everyone nobody '
  + 'economists researchers studies critics proponents banks governments ministers governors analysts experts officials data evidence research literature theory model government policy authors scholars others supply demand').split(' '));

/** The surnames in "Aker, Jenny and Mbiti", without the words that only led into them. Empty when one of the rest is not a name. */
function surnames(phrase: string): string[] {
  const names = phrase.split(/,? (?:&|and) |, | et al\.?/).map((n) => n.trim()).filter(Boolean);
  while (names.length && NOT_NAMES.has(names[0]!.toLowerCase())) names.shift();
  return names.some((n) => NOT_SURNAMES.has(n.toLowerCase()) || NOT_NAMES.has(n.toLowerCase())) ? [] : names;
}

/**
 * Authors named in the text with no tag: "(Okonkwo, 2021)", "Bongomin and Ntayi report that…", "Suri et al.". A citation check reads only tags, so
 * without this they pass in silence, with no link for the reader to follow. It does not verify them. Authors that a tag in the same text names are left out.
 */
export function findUntagged(text: string, opts: { max?: number } = {}): string[] {
  const max = opts.max ?? 5;
  const src = String(text ?? '');
  const tagged = parseCitations(src).map((c) => ({ authors: c.authors.toLowerCase(), year: c.year }));
  const covered = (names: string[], year?: string) => tagged.length > 0 && tagged.some((t) => names.every((n) => t.authors.includes(n.toLowerCase())) && (!year || t.year.slice(0, 4) === year));
  const plain = src.replace(TAGS, ' ').replace(/https?:\/\/\S+/g, ' ');
  const found: Array<{ at: number; end: number; hit: string }> = [];
  const taken = (at: number, end: number) => found.some((f) => at < f.end && end > f.at);
  const seen = new Set<string>();
  const add = (at: number, hit: string) => {
    const key = hit.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!seen.has(key)) { seen.add(key); found.push({ at, end: at + hit.length, hit }); }
  };
  // No pattern needs to give more than `max`, which also keeps hostile text quick.
  for (const re of UNTAGGED) {
    const before = found.length;
    for (const m of plain.matchAll(re)) {
      if (found.length - before >= max) break;
      if (NOT_SURNAMES.has(m[1]!.toLowerCase())) continue;
      let hit = m[0].replace(/^[\s(;]+|[\s,;)]{1,5}$/g, '');
      if (hit.split('(').length > hit.split(')').length) hit += ')';
      const year = hit.match(/(?:19|20)\d{2}/)?.[0];
      if (!covered([m[1]!], year)) add(m.index! + m[0].indexOf(m[1]!), hit);
    }
  }
  for (const re of NARRATIVE) {
    const before = found.length;
    for (const m of plain.matchAll(re)) {
      if (found.length - before >= max) break;
      const names = surnames(m[1]!);
      if (!names.length) continue;
      let hit = m[1]!.slice(m[1]!.indexOf(names[0]!));
      if (/ et al$/.test(hit)) hit += '.';
      const at = m.index! + m[0].indexOf(hit.replace(/\.$/, ''));
      if (!taken(at, at + hit.length) && !covered(names)) add(at, hit);
    }
  }
  return found.sort((x, y) => x.at - y.at).slice(0, max).map((f) => f.hit);
}

const PLACES: Record<string, string> = {
  nigeria: 'NGA', nigerian: 'NGA', naira: 'NGA', ghana: 'GHA', ghanaian: 'GHA', kenya: 'KEN', kenyan: 'KEN',
  'south africa': 'ZAF', 'south african': 'ZAF', egypt: 'EGY', egyptian: 'EGY',
};
const SCALE: Record<string, number> = { trillion: 1e12, tn: 1e12, t: 1e12, billion: 1e9, bn: 1e9, b: 1e9, million: 1e6, mn: 1e6, m: 1e6, thousand: 1e3, k: 1e3 };
const MAG = '(trillion|tn|billion|bn|million|mn|thousand|k|[tbmk])';
const NUM = '(\\d[\\d,]{0,20}(?:\\.\\d{1,6})?)';
const MONEY: Array<[RegExp, string]> = [
  [new RegExp(`\\$\\s?${NUM}\\s*${MAG}?\\b`, 'i'), 'USD'],
  [new RegExp(`£\\s?${NUM}\\s*${MAG}?\\b`, 'i'), 'GBP'],
  [new RegExp(`€\\s?${NUM}\\s*${MAG}?\\b`, 'i'), 'EUR'],
  [new RegExp(`₦\\s?${NUM}\\s*${MAG}?\\b`, 'i'), 'NGN'],
  [new RegExp(`\\bN${NUM}\\s*${MAG}?\\b`), 'NGN'],
];
const num = (s: string) => Number(s.replace(/,/g, ''));
const scaled = (n: string, m?: string) => num(n) * (m ? SCALE[m.toLowerCase()]! : 1);

function figureIn(clause: string): { value: number; unit: string | null } | null {
  for (const [re, unit] of MONEY) { const m = clause.match(re); if (m) return { value: scaled(m[1]!, m[2]), unit }; }
  const words = clause.match(new RegExp(`${NUM}\\s*${MAG}\\s*(dollars?|usd|naira|ngn)\\b`, 'i'));
  if (words) return { value: scaled(words[1]!, words[2]), unit: /naira|ngn/i.test(words[3]!) ? 'NGN' : 'USD' };
  const percent = clause.match(new RegExp(`${NUM}\\s*(?:%|percent\\b|per cent\\b)`, 'i'));
  if (percent) return { value: num(percent[1]!), unit: 'percent' };
  const bare = clause.match(new RegExp(`${NUM}\\s*${MAG}\\b`, 'i'));
  return bare ? { value: scaled(bare[1]!, bare[2]), unit: null } : null;
}

export interface TaggedClaim {
  citation: Citation;
  /** Ready for `createValues().check()`. */
  claim: ValueClaim;
}

/**
 * The figure stated in the sentence in front of each tag, with its country and year. The tag says where a number came from; the number itself is outside it,
 * so a live link can carry a wrong one. A tag is returned only when its sentence has all three: nothing is guessed. `places` adds countries (name → ISO alpha-3).
 */
export function claimsBeforeTags(text: string, opts: { places?: Record<string, string> } = {}): TaggedClaim[] {
  const src = String(text ?? '');
  const places = Object.entries({ ...PLACES, ...opts.places }).map(([word, geo]) => ({ re: new RegExp(`\\b${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'), geo }));
  const out: TaggedClaim[] = [];
  for (const citation of parseCitations(src)) {
    const at = src.indexOf(citation.tag);
    const before = src.slice(Math.max(0, at - 240), at);
    // A full stop followed by a space ends a sentence; a decimal point is not followed by one.
    const clause = (before.split(/[.!?](?=\s)|\n/).pop() ?? '').replace(TAGS, ' ').trim();
    const figure = clause ? figureIn(clause) : null;
    const geo = places.find((p) => p.re.test(clause))?.geo;
    const year = clause.match(/\b(?:19|20)\d{2}\b/g)?.pop();
    if (figure && geo && year) out.push({ citation, claim: { ...figure, period: Number(year), geo, subject: clause } });
  }
  return out;
}
