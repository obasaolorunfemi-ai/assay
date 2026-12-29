// Builds the Assay site into site/public. Every example on the home page is produced here by running the real library
// (dist/), and the long pages are rendered from the repository's own README, SECURITY and CHANGELOG, so the site cannot drift from the code.
//   npm run build && node site/build.mjs        (or: npm run site)
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { ILL, animCss } from './illustrations.mjs';
import { emptyTotals, publicView } from '../worker/logic.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const out = join(here, 'public');
const src = join(here, 'src');
const lib = (f) => import(pathToFileURL(join(root, 'dist', f)).href);
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const readme = readFileSync(join(root, 'README.md'), 'utf8');
const SITE = 'https://assay.extrafemi.com';
const GH = 'https://github.com/obasaolorunfemi-ai/assay';
const NPM = 'https://www.npmjs.com/package/@extrafemi-ai/assay';
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Text without tags, stripped until nothing changes so "<scr<b>ipt>" cannot be rebuilt into a tag by one pass. */
const stripTags = (s) => { let t = String(s), prev; do { prev = t; t = t.replace(/<[^<>]*>/g, ''); } while (t !== prev); return t.replace(/[<>]/g, ''); };
const slug = (s) => stripTags(s.toLowerCase()).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
/** A JavaScript string literal in single quotes, with backslashes and quotes escaped. */
const jsq = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

/* ---------- the checks (what each compares with, and whether it touches the network) ---------- */
const CHECKS = [
  ['Citations', 'public records of papers and books: CrossRef, OpenAlex, Open Library, the DOI registries', true, '.'],
  ['Quotes', 'the source text you supply: is this sentence really in it?', false, './quotes'],
  ['Figures', 'the materials you supply: does every number come from them?', false, './figures'],
  ['Names', 'the materials you supply: is every person, organisation, link and DOI in the draft one they mention?', false, './names'],
  ['Claims', 'the materials you supply: does the draft say something about the person (led, large, founded, a PhD, a tool) that they never say?', false, './claims'],
  ['References', 'the materials you supply: does the draft lean on a source (an author and year, "according to…", "studies show") that they never mention?', false, './references'],
  ['Provenance', 'the text the model was shown: did every source link in the claims come from the research, or did the model write it from memory?', false, './provenance'],
  ['Sourcelist', "the claims a draft cites: replace the model's own Sources list with the real one, and remove links nobody approved", false, './sourcelist'],
  ['Attributions', 'the approved material: does every line that names a CV, study, quote, "according to…" or titled person have a claim behind it?', false, './attributions'],
  ['Own materials', "the person's own CV, profile and letters, as a place a citation can be found: no request is made", false, './own'],
  ['Draft', 'all of the above and figures, in one call, for a draft held to every one of them', false, './draft'],
  ['Gate', 'a policy about sources: is each claim sourced well enough to be stated?', false, './gate'],
  ['Grounding', 'a list of approved claims: does every figure in a draft trace to one, and match it?', false, './grounding'],
  ['Values', "a source's own data (World Bank, IMF, Eurostat, Our World in Data, ILOSTAT, WHO, any statistics service you add, or figures you seeded): does the number match, for that year?", true, './values'],
  ['Links', 'the live web: is the page there? (server-side only)', true, './links'],
  ['Support', 'a source text you supply: does it back the sentence? (a judge you supply proposes evidence; Assay verifies it)', false, './support'],
  ['Retractions', 'Crossref notices, including Retraction Watch: has the paper been retracted?', true, './retractions'],
  ['Legal', 'CourtListener, US court decisions: is the case citation real, and is it that case? (server-side only)', true, './legal'],
];
for (const [name, , , sub] of CHECKS) assert.ok(pkg.exports[sub], `${name}: package.json has no export "${sub}"`);
const COUNT_WORD = ({ 10: 'Ten', 11: 'Eleven', 12: 'Twelve', 13: 'Thirteen', 14: 'Fourteen', 15: 'Fifteen', 16: 'Sixteen', 17: 'Seventeen', 18: 'Eighteen', 19: 'Nineteen', 20: 'Twenty' })[CHECKS.length] ?? String(CHECKS.length);
const importPath = (sub) => (sub === '.' ? pkg.name : `${pkg.name}/${sub.slice(2)}`);

/* ---------- real output: each example runs the library and asserts what it expects, so a wrong claim fails the build ---------- */
const N = await lib('names.js'), CL = await lib('claims.js'), R = await lib('references.js');
const PV = await lib('provenance.js'), SL = await lib('sourcelist.js'), AT = await lib('attributions.js');
const Q = await lib('quotes.js'), F = await lib('figures.js'), G = await lib('gate.js'), GR = await lib('grounding.js');
const V = await lib('values.js'), L = await lib('liveness.js'), A = await lib('index.js');

const posting = 'We offer visa sponsorship for this role. Relocation support is available for senior staff only.';
const quote = Q.checkQuote(posting, 'Relocation is available for all staff');
assert.equal(quote.bucket, 'failed');

const draftF = 'We reached 5,000 beneficiaries, a 40% increase, across three districts.';
const materialsF = 'Our programme worked in three districts, and attendance rose 40% on last year.';
const fig = F.checkFigures(draftF, [materialsF]);
const figBad = fig.verdicts.filter((v) => !v.supported);
assert.equal(figBad.length, 1);

const draftN = 'We have worked with the Greenfield Foundation, and our earlier role at Acme Capital taught us to scale.';
const materialsN = 'Ada Example founded a payments company in Lagos and managed a team of five at Oneremit Payments.';
const namesRep = N.checkNames(draftN, [materialsN]);
const namesBad = namesRep.verdicts.filter((v) => !v.supported);
assert.deepEqual(namesBad.map((v) => v.name), ['Greenfield Foundation', 'Acme Capital']);

const draftC = 'Led a large team of engineers.';
const materialsC = 'Managed a team of five engineers at a payments company.';
const claimsRep = CL.checkClaims(draftC, [materialsC]);
const claimsBad = claimsRep.verdicts.filter((v) => !v.supported);
assert.deepEqual(claimsBad.map((v) => v.term), ['large']);
assert.ok(claimsRep.verdicts.some((v) => v.term === 'led' && v.supported), '"led" is backed by "managed"');

const draftR = 'As the Smith and Jones (2020) study shows, research shows that informal traders drive growth.';
const materialsR = 'We built a payments app for informal traders.';
const refsRep = R.checkReferences(draftR, [materialsR]);
const refsBad = refsRep.verdicts.filter((v) => !v.supported);
assert.equal(refsBad.length, 2);

const findingsP = 'Remittances to Nigeria reached $19.5 billion in 2023. Source: https://data.worldbank.org/indicator/BX.TRF.PWKR.CD.DT';
const claimsP = [
  { text: 'Remittances to Nigeria reached $19.5 billion in 2023.', sources: [{ url: 'https://data.worldbank.org/indicator/BX.TRF.PWKR.CD.DT' }] },
  { text: 'Informal channels carry half of all flows.', sources: [{ url: 'https://www.imf.org/en/Publications/informal-flows-2024' }] },
];
const prov = PV.enforceProvenance(claimsP, findingsP);
assert.equal(prov.kept.length, 1);
assert.equal(prov.dropped.length, 1);

const draftS = 'Remittances reached $19.5 billion ([World Bank](https://data.worldbank.org/indicator/BX.TRF.PWKR.CD.DT)). Informal channels carry half of all flows ([IMF report](https://www.imf.org/en/Publications/informal-flows-2024)).\n\n## Sources\n1. IMF, Informal flows (2024)\n2. World Bank, Remittance data';
const split = SL.splitSourceSection(draftS);
assert.equal(split.hadSection, true);
const stripped = SL.stripUnapprovedLinks(split.body, SL.approvedUrls(prov.kept, findingsP), []);
assert.equal(stripped.removed.length, 1);
assert.ok(!stripped.body.includes('imf.org') && stripped.body.includes('IMF report'), 'the link goes, its words stay');

const draftA = 'According to Dr Obi’s CV, she ran the reserve desk at the central bank.';
const attr = AT.checkAttributions(draftA, { corpus: 'The reserve desk is run from Abuja.' });
assert.equal(attr.ok, false);
assert.ok(attr.violations.some((v) => v.code === 'personal-record'));

const gate = G.createGate({ rules: [G.rules.estimatesCausalLegalNeedSpecialist] });
const gateRep = gate.check([{ text: 'Delays cost traders an estimated $400m.', category: 'loss-estimate', sources: [{ url: 'https://reuters.com/x', date: '2026-01-01' }] }]);
assert.equal(gateRep.dropped.length, 1);

const gClaims = [{ ref: 1, text: 'The official rate averaged ₦645.19 in 2023.' }];
const gDraft = 'The rate moved to ₦425 in 2023 [[c1]].';
const grounding = GR.checkGrounding(gDraft, gClaims);
assert.equal(grounding.ok, false);

const series = { source: 'World Bank', indicatorId: 'BX.TRF.PWKR.CD.DT', unit: 'USD', points: [{ year: 2023, value: 19549549365 }] };
const vClaim = { value: 25e9, unit: 'USD', period: 2023, geo: 'NGA', subject: 'remittances' };
const val = V.reconcile(vClaim, series);
assert.equal(val.state, 'mismatch');

const linkUrl = 'http://169.254.169.254/latest/meta-data/';
const link = L.checkUrl(linkUrl);
assert.equal(link.ok, false);

const tag = 'Aid weakens accountability [Rose, 1985, "Sick individuals and sick populations" — IJE — https://doi.org/10.1093/ije/14.1.32].';
const cites = A.parseCitations(tag);
assert.equal(cites.length, 1);

const money = (n) => Number(n).toLocaleString('en-US');
const EXAMPLES = [
  {
    name: 'Quotes', against: 'the source text you supply', sub: './quotes', net: false,
    what: 'A model asked for "an exact quote from the posting" can invent one. This asks whether the sentence is really in the text.',
    code: `const posting = "${posting}";\ncheckQuote(posting, 'Relocation is available for all staff');`,
    out: { cls: 'bad', head: `✕ ${quote.status}`, text: quote.message },
  },
  {
    name: 'Figures', against: 'the materials you supply', sub: './figures', net: false,
    what: 'An invented "5,000 beneficiaries" reads as plausible. This finds every number and asks whether you supplied it.',
    code: `const draft = "${draftF}";\nconst brief = "${materialsF}";\ncheckFigures(draft, [brief]);`,
    out: { cls: 'bad', head: fig.summary.text, text: figBad.map((v) => v.message).join(' ') },
  },
  {
    name: 'Names', against: 'the materials you supply', sub: './names', net: false,
    what: 'An invented partner or employer has no digit, so a figures check passes it. This reads every name and asks whether your materials mention it.',
    code: `const draft = "${draftN}";\nconst materials = "${materialsN}";\ncheckNames(draft, [materials]);`,
    out: { cls: 'bad', head: namesRep.summary.text, text: namesBad.map((v) => `${v.name}: ${v.message}`).join(' ') },
  },
  {
    name: 'Claims', against: 'the materials you supply', sub: './claims', net: false,
    what: '"Led a large team" has no number and no name. Two words carry the claim, and this asks whether your materials make it.',
    code: `const draft = "${draftC}";\nconst materials = "${materialsC}";\ncheckClaims(draft, [materials]);`,
    out: { cls: 'bad', head: claimsRep.summary.text, text: claimsBad.map((v) => `"${v.term}": ${v.message}`).join(' ') },
  },
  {
    name: 'References', against: 'the materials you supply', sub: './references', net: false,
    what: 'Models cite without being asked, in forms the bracketed citation check never reads. This finds them and asks whether your materials mention each.',
    code: `const draft = "${draftR}";\nconst materials = "${materialsR}";\ncheckReferences(draft, [materials]);`,
    out: { cls: 'bad', head: refsRep.summary.text, text: refsBad.map((v) => `${v.source}: ${v.message}`).join(' ') },
  },
  {
    name: 'Provenance', against: 'the text the model was shown', sub: './provenance', net: false,
    what: 'A link the model wrote from memory can sit on a real site and still answer 200. This asks whether the research it was shown ever contained the link.',
    code: `const findings = "${findingsP}";\nenforceProvenance(claims, findings);   // each claim carries the link it cites`,
    out: { cls: 'bad', head: `${prov.dropped.length} of ${claimsP.length} claims dropped`, text: prov.dropped[0].reason },
  },
  {
    name: 'Sourcelist', against: 'the claims a draft cites', sub: './sourcelist', net: false,
    what: 'Nothing downstream reads the Sources list a model adds at the end. This throws it away, and takes out links nobody approved while keeping their words.',
    code: `const { body } = splitSourceSection(draft);\nstripUnapprovedLinks(body, approvedUrls(kept, findings), []);`,
    out: { cls: 'bad', head: 'The link goes, its words stay', text: stripped.body.split('. ').pop() },
  },
  {
    name: 'Attributions', against: 'the approved material', sub: './attributions', net: false,
    what: 'A sentence with no number in it has nothing for a figures check to read. This reads every line that names a CV, a study, a quote or a titled person.',
    code: `const draft = "${draftA}";\ncheckAttributions(draft, { corpus: "The reserve desk is run from Abuja." });`,
    out: { cls: 'bad', head: attr.summary.text.split(' — ')[0].replace(/✕\s?/, ''), text: attr.violations.find((v) => v.code === 'personal-record').reason },
  },
  {
    name: 'Gate', against: 'a policy about sources', sub: './gate', net: false,
    what: 'Is a claim sourced well enough to be stated? It judges how a claim is sourced, never whether it is true. No model, no network.',
    code: `createGate({ rules: [rules.estimatesCausalLegalNeedSpecialist] }).check([{\n  text: 'Delays cost traders an estimated $400m.',\n  category: 'loss-estimate',\n  sources: [{ url: 'https://reuters.com/x', date: '2026-01-01' }],\n}]);`,
    out: { cls: 'bad', head: `✕ dropped`, text: gateRep.dropped[0].reason },
  },
  {
    name: 'Grounding', against: 'a list of approved claims', sub: './grounding', net: false,
    what: 'A model that tags its own sentence [[c1]] has proved nothing until something checks that c1 exists and says the same number.',
    code: `const claims = [{ ref: 1, text: 'The official rate averaged ₦645.19 in 2023.' }];\ncheckGrounding('${gDraft}', claims);`,
    out: { cls: 'bad', head: grounding.summary.text, text: `${grounding.violations[0].code}: ${grounding.violations[0].reason}` },
  },
  {
    name: 'Values', against: "a source's own data", sub: './values', net: true,
    what: 'A citation can be real and still state the wrong year. reconcile() is the comparison, with no request: give it a claim and a series.',
    code: `reconcile(\n  { value: 25e9, unit: 'USD', period: 2023, geo: 'NGA', subject: 'remittances' },\n  { source: 'World Bank', indicatorId: 'BX.TRF.PWKR.CD.DT', unit: 'USD',\n    points: [{ year: 2023, value: 19549549365 }] },\n);`,
    out: { cls: 'bad', head: `✕ ${val.state}`, text: val.message },
  },
  {
    name: 'Links', against: 'the live web', sub: './links', net: true,
    what: 'Is the page there? Server-side only, because it fetches addresses that came out of AI text. A crafted link must never reach your own network.',
    code: `checkUrl('${linkUrl}');`,
    out: { cls: 'warn', head: 'refused without a request', text: `The address is refused: ${link.reason}.` },
  },
  {
    name: 'Citations', against: 'public records of papers and books', sub: '.', net: true,
    what: 'The lookup needs the network, so this page does not run it. This is what is read from a tag before CrossRef, OpenAlex or the DOI registry is asked.',
    code: `parseCitations(${jsq(tag)});`,
    out: { cls: 'good', head: `${cites.length} citation read`, text: `Author ${cites[0].authors}, ${cites[0].year}, titled “${cites[0].title}”, in ${cites[0].venue}, with a ${cites[0].tier === 'link' ? 'link to check' : cites[0].tier}.`, cap: 'Then each source is asked for the work, and the verdict says what was found.' },
  },
];

/* ---------- markdown from the repository's own files ---------- */
const hrefOf = (h) => {
  if (h === 'SECURITY.md') return '/security/';
  if (h === 'CHANGELOG.md') return '/changelog/';
  return /^(https?:\/\/|\/|#)/.test(h) ? h : '#';
};
function inline(s) {
  const codes = [];
  let t = esc(s).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
  t = t.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(^|[^*\w])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  // A bare address in the text becomes a link (the references are written that way); an address already inside [text](url) is left to the rule below.
  t = t.replace(/(?<!\]\()(?<!["=>])\bhttps?:\/\/[^\s<>"')\]]*[^\s<>"')\].,;]/g, (u) => `<a href="${u}">${u}</a>`);
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, txt, href) => `<a href="${hrefOf(href.replace(/&amp;/g, '&'))}">${txt}</a>`);
  return t.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
}
function md(text, { minLevel = 2 } = {}) {
  const lines = text.replace(/\r/g, '').split('\n');
  const html = [];
  let para = [], list = null;
  const flush = () => {
    if (para.length) { html.push(`<p>${inline(para.join(' '))}</p>`); para = []; }
    if (list) { html.push(`<${list.tag}>${list.items.map((i) => `<li>${inline(i.join(' '))}</li>`).join('')}</${list.tag}>`); list = null; }
  };
  const cells = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^```/.test(l)) {
      flush();
      const body = [];
      for (i++; i < lines.length && !/^```/.test(lines[i]); i++) body.push(lines[i]);
      html.push(`<pre><code>${esc(body.join('\n'))}</code></pre>`);
    } else if (/^\|/.test(l) && /^\|[\s:|-]+\|?\s*$/.test(lines[i + 1] || '')) {
      flush();
      const head = cells(l); i += 2;
      const rows = [];
      for (; i < lines.length && /^\|/.test(lines[i]); i++) rows.push(cells(lines[i]));
      i--;
      html.push(`<div class="table-wrap"><table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
    } else if (/^#{1,6}\s/.test(l)) {
      flush();
      const m = l.match(/^(#+)\s+(.*)$/);
      if (m[1].length === 1) continue;
      const n = Math.min(Math.max(m[1].length - 2 + minLevel, minLevel), 4);
      html.push(`<h${n} id="${slug(m[2])}">${inline(m[2])}</h${n}>`);
    } else if (/^\s*([-*]|\d+\.)\s+/.test(l)) {
      const tag = /^\s*\d+\./.test(l) ? 'ol' : 'ul';
      if (para.length) flush();
      if (list && list.tag !== tag) flush();
      if (!list) list = { tag, items: [] };
      list.items.push([l.replace(/^\s*([-*]|\d+\.)\s+/, '')]);
    } else if (/^\s+\S/.test(l) && list) {
      list.items[list.items.length - 1].push(l.trim());
    } else if (!l.trim()) {
      flush();
    } else {
      if (list) flush();
      para.push(l.trim());
    }
  }
  flush();
  return html.join('\n');
}
/** The text under a heading of the given level, up to the next heading of that level or higher. */
function section(text, heading, level = 2) {
  const mark = '#'.repeat(level) + ' ';
  const lines = text.split('\n');
  const start = lines.findIndex((l) => l === mark + heading);
  assert.ok(start >= 0, `README has no "${mark}${heading}"`);
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) if (/^#{1,6} /.test(lines[i]) && lines[i].match(/^#+/)[0].length <= level) { end = i; break; }
  return lines.slice(start + 1, end).join('\n').trim();
}
const dropSub = (text, heading) => {
  const mark = '### ' + heading;
  const lines = text.split('\n');
  const s = lines.findIndex((l) => l === mark);
  assert.ok(s >= 0, `no ${mark}`);
  let e = lines.length;
  for (let i = s + 1; i < lines.length; i++) if (/^#{1,3} /.test(lines[i])) { e = i; break; }
  return [...lines.slice(0, s), ...lines.slice(e)].join('\n');
};

/* ---------- page furniture ---------- */
const PAGES = {
  home: ['/', 'Home'],
  cases: ['/cases/', 'Cases'],
  try: ['/try/', 'Try it'],
  start: ['/start/', 'Get started'],
  checks: ['/checks/', 'Reference'],
  paper: ['/paper/', 'Paper'],
  evidence: ['/evidence/', 'Evidence'],
  disclaimer: ['/disclaimer/', 'Disclaimer'],
  heal: ['/self-healing/', 'Self-healing'],
  limits: ['/limits/', 'Limits'],
  security: ['/security/', 'Security'],
  changelog: ['/changelog/', 'Changelog'],
};
const NAV = ['cases', 'try', 'start', 'evidence', 'checks', 'paper'];
const PAPER = ['heal', 'limits', 'security', 'changelog'];
const THEME_BTN = '<button type="button" class="icon-btn" id="theme" aria-label="Switch to dark mode" title="Light or dark"><svg class="i-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg><svg class="i-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.3M12 19.2v2.3M2.5 12h2.3M19.2 12h2.3M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/></svg></button>';
const MENU_BTN = '<button type="button" class="icon-btn menu-btn" id="menu" aria-expanded="false" aria-controls="sections" aria-label="Open menu"><svg class="i-open" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg><svg class="i-close" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>';
const MARK = readFileSync(join(src, 'favicon.svg'), 'utf8').trim().replace('<svg xmlns="http://www.w3.org/2000/svg"', '<svg class="brand-mark" aria-hidden="true"');
const sitebar = (key) => `<div class="col sitebar-in"><a class="brand" href="/">${MARK}Assay</a><nav class="sections" id="sections" aria-label="Site">${NAV.map((k) => `<a href="${PAGES[k][0]}"${k === key || (k === 'paper' && PAPER.includes(key)) ? ' aria-current="page"' : ''}>${PAGES[k][1]}</a>`).join('')}<a href="${GH}">GitHub</a><a href="${NPM}">npm</a></nav>${THEME_BTN}${MENU_BTN}</div>`;
const FOOT_GROUPS = [
  ['Use it', [['/cases/', 'When AI made things up'], ['/try/', 'Try it in your browser'], ['/start/', 'Get started'], ['/checks/', 'Reference']]],
  ['Trust', [['/evidence/', 'What counts as evidence'], ['/paper/', 'Technical paper'], ['/limits/', 'Limits'], ['/self-healing/', 'Self-healing'], ['/security/', 'Security'], ['/disclaimer/', 'Disclaimer']]],
  ['Project', [['/changelog/', 'Changelog'], [GH, 'GitHub'], [NPM, 'npm'], ['https://labs.extrafemi.com/', 'Extrafemi Labs'], ['https://lodestone.extrafemi.com/', 'Lodestone']]],
];
const foot = `<footer class="site-foot">
  <div class="col foot-cols">
    <div><div class="mark">Assay</div><p>Checks AI-written text against evidence: citations, quotes, figures, statistics and sources, and says what it compared them against.</p><p class="foot-labs">A build by <a href="https://labs.extrafemi.com/"><img class="foot-lockup on-light" src="/extrafemi-labs-lockup-light.png" width="827" height="139" alt="Extrafemi Labs"><img class="foot-lockup on-dark" src="/extrafemi-labs-lockup-dark.png" width="827" height="139" alt="Extrafemi Labs"></a></p><p class="foot-home"><a href="/">Back to the home page</a></p></div>
    ${FOOT_GROUPS.map(([title, links]) => `<nav aria-label="${title}"><h3>${title}</h3><ul>${links.map(([h, t]) => `<li><a href="${h}">${t}</a></li>`).join('')}</ul></nav>`).join('\n    ')}
  </div>
  <div class="col foot-base">
    <p>Assay ${esc(pkg.version)} · MIT licence. Figtree and Inter are set in the SIL Open Font Licence and are served from this site.</p>
    <p>© 2026 Extrafemi Labs · No cookies, no tracking. Your light or dark choice, and the demo’s count of what it caught for you, are kept in your browser, nowhere else. Results can be wrong: <a href="/disclaimer/">read the disclaimer</a>.</p>
  </div>
</footer>`;

const sums = createHash('sha256');
for (const f of ['style.css', 'theme.js', 'menu.js', 'demo.js', 'anim.js', 'counter.js', 'motion.js', 'slides.js', 'search.js']) sums.update(readFileSync(join(src, f)));
sums.update(animCss);
const V8 = sums.digest('hex').slice(0, 8);

/* ---------- search and social: one place for each page's title and description, and the structured data derived from it ---------- */
const SITE_UPDATED = JSON.parse(readFileSync(join(here, 'site.json'), 'utf8')).updated;   // bump when the content changes: it is the sitemap's lastmod
// Social sites keep a preview image by its address, so the address changes when the picture does.
const CARD = `${SITE}/assay-share-card-1200x630.png?v=${createHash('sha256').update(readFileSync(join(src, 'assay-share-card-1200x630.png'))).digest('hex').slice(0, 8)}`;
const SEO = {
  '/': { title: 'Assay: catch fake citations, quotes and numbers in AI text', desc: 'Free, open-source checks for AI-written text: invented citations, quotes that are not in the source, and numbers nobody supplied. Runs in your browser.' },
  '/cases/': { title: 'AI hallucination cases and what they cost · Assay', desc: 'Documented court, tribunal and report cases where AI made things up, with sourced costs and an honest verdict on whether Assay would have caught each.', crumb: 'Cases', type: 'CollectionPage' },
  '/try/': { title: 'Try the checks in your browser · Assay', desc: 'Check a quote against its source, a draft’s numbers against your materials, or tagged lines against approved facts. Nothing leaves your browser.', crumb: 'Try it', type: 'WebPage' },
  '/start/': { title: 'Get started with Assay: install and run a check', desc: 'Install @extrafemi-ai/assay and run the check that fits: citations, quotes, figures, sourcing or grounding. Short recipes for each, in TypeScript.', crumb: 'Get started', type: 'TechArticle' },
  '/evidence/': { title: 'What counts as evidence: Assay’s sources and rules', desc: 'Exactly what Assay counts as evidence, why, and which sources it uses for each check, with every source’s self-test and limits, and how to add your own.', crumb: 'Evidence', type: 'TechArticle' },
  '/checks/': { title: 'Assay reference: every check, option and message', desc: 'Reference for all eighteen Assay checks, with options, statuses and messages: citations, quotes, figures, names, claims, sources, draft and more.', crumb: 'Reference', type: 'TechArticle' },
  '/paper/': { title: 'Technical paper: checking AI-written text against evidence', desc: 'Technical report by Obasa Olorunfemi and Precious Olusegun (Extrafemi Research): design, self-healing, security, evaluation and limits of Assay.', crumb: 'Paper', type: 'ScholarlyArticle' },
  '/self-healing/': { title: 'How Assay keeps checking when its sources fail', desc: 'How Assay’s citation and value checks survive throttled, changed or unavailable sources without accusing real work: breakers, self-tests and stale answers.', crumb: 'Self-healing', type: 'TechArticle' },
  '/limits/': { title: 'What Assay cannot do: limits and privacy · Assay', desc: 'Where Assay falls short: it shows a source exists, not that it says what a sentence claims. Coverage gaps, what it sends, and what it never sees.', crumb: 'Limits', type: 'TechArticle' },
  '/security/': { title: 'Assay security: publishing, protections, link checker', desc: 'How Assay is published and protected, and the guarantees and limits of its link checker against server-side request forgery.', crumb: 'Security', type: 'TechArticle' },
  '/changelog/': { title: 'Assay changelog: what changed in each release', desc: 'Release notes for Assay: new checks, fixes found by testing, the live counter, and every breaking change, from 0.3.0 onward.', crumb: 'Changelog', type: 'TechArticle' },
  '/disclaimer/': { title: 'Disclaimer · Assay', desc: 'Limits of Assay and this site: not advice, results can be wrong, no warranty, third-party data, what is sent, and how to report a correction.', crumb: 'Disclaimer', type: 'WebPage' },
};
const ORG = { '@type': 'Organization', '@id': `${SITE}/#org`, name: 'Extrafemi Labs', url: 'https://labs.extrafemi.com', sameAs: [GH] };
function ldFor(path, title, desc) {
  const seo = SEO[path];
  const graph = [];
  if (path === '/') {
    graph.push({ '@type': 'WebSite', '@id': `${SITE}/#site`, url: `${SITE}/`, name: 'Assay', description: desc, inLanguage: 'en', publisher: { '@id': `${SITE}/#org` } });
    graph.push(ORG);
    graph.push({ '@type': 'SoftwareApplication', '@id': `${SITE}/#app`, name: 'Assay', url: `${SITE}/`, description: pkg.description, applicationCategory: 'DeveloperApplication', operatingSystem: 'Any', softwareVersion: pkg.version, license: 'https://opensource.org/license/mit', downloadUrl: NPM, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, author: { '@id': `${SITE}/#org` }, image: CARD });
    graph.push({ '@type': 'SoftwareSourceCode', name: 'Assay', codeRepository: GH, programmingLanguage: 'TypeScript', license: 'https://opensource.org/license/mit', description: pkg.description });
  } else if (seo) {
    graph.push({ '@type': 'BreadcrumbList', itemListElement: [{ '@type': 'ListItem', position: 1, name: 'Assay', item: `${SITE}/` }, { '@type': 'ListItem', position: 2, name: seo.crumb, item: `${SITE}${path}` }] });
    const page = { '@type': seo.type, '@id': `${SITE}${path}#page`, url: `${SITE}${path}`, name: title, description: desc, inLanguage: 'en', isPartOf: { '@id': `${SITE}/#site` }, publisher: { '@id': `${SITE}/#org` }, dateModified: SITE_UPDATED, image: CARD };
    if (seo.type === 'ScholarlyArticle') Object.assign(page, { headline: paperTitle, author: [paperAuthors.split(';')[0], paperAuthors.split(';')[1]].map((a) => ({ '@type': 'Person', name: a.trim(), affiliation: { '@type': 'Organization', name: paperAffil } })), datePublished: '2026-11', license: 'https://opensource.org/license/mit', about: 'Checking AI-written text against evidence' });
    if (seo.type === 'TechArticle') Object.assign(page, { headline: title, author: { '@id': `${SITE}/#org` } });
    graph.push(page);
  }
  return graph.length ? `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>\n` : '';
}

function page({ path, key, title: t0, desc: d0, body, scripts = '', noindex = false }) {
  const title = SEO[path]?.title ?? t0, desc = SEO[path]?.desc ?? d0;
  const ld = noindex ? '' : ldFor(path, title, desc);
  const url = `${SITE}${path === '404' ? '/' : path}`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="theme-color" content="#f3f8f2" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0d1715" media="(prefers-color-scheme: dark)">
<link rel="canonical" href="${url}">
<meta property="og:type" content="${path === '/paper/' ? 'article' : 'website'}"><meta property="og:url" content="${url}"><meta property="og:site_name" content="Assay"><meta property="og:locale" content="en">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${CARD}"><meta property="og:image:type" content="image/png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="Assay: catch what AI made up. Three verdicts: a quote nobody wrote, a number from nowhere, could not look so it says so.">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${CARD}"><meta name="twitter:image:alt" content="Assay: catch what AI made up.">
<meta name="author" content="Extrafemi Labs">
<meta name="robots" content="${noindex ? 'noindex' : 'index,follow,max-image-preview:large'}">
${ld}<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="preload" href="/fonts/figtree-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/fonts/fonts.css">
<link rel="stylesheet" href="/style.css?v=${V8}">
<script src="/theme.js?v=${V8}"></script>
<script src="/menu.js?v=${V8}" defer></script>
<script src="/motion.js?v=${V8}" defer></script>${scripts}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="sitebar">${sitebar(key)}</header>
${body}
${foot}
</body>
</html>
`;
}
const tocOf = (html) => [...html.matchAll(/<h2 id="([^"]+)"[^>]*>(.*?)<\/h2>/g)].map((m) => [m[1], stripTags(m[2])]);
const niceDate = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const timeTag = (d) => `<time datetime="${d}">${niceDate(d)}</time>`;
// Each top-level heading and what follows it, as one unit the search box can show or hide.
const sectioned = (html) => html.split(/(?=<h2 )/).map((part) => (part.startsWith('<h2 ') ? `<section data-item>${part}</section>` : part)).join('');
const finder = (what, noun, extra = '') => `<div class="finder" data-noun="${noun}"><div class="finder-box"><label class="sr" for="find">Search ${what}</label><input id="find" type="search" placeholder="Search ${what}" autocomplete="off">${extra}</div><p class="finder-count" id="find-count" aria-live="polite"></p></div>`;
const RELEASES = [...readFileSync(join(root, 'CHANGELOG.md'), 'utf8').matchAll(/^## (.*)$/gm)].map((m) => {
  const r = m[1].match(/^(\S+) - (\d{4}-\d{2}-\d{2})$/);
  assert.ok(r, `CHANGELOG heading "## ${m[1]}" needs a date: ## <version> - YYYY-MM-DD`);
  return { version: r[1], date: r[2] };
});
assert.equal(RELEASES[0].version, pkg.version, 'the newest CHANGELOG entry is not the package version');
const RELEASED = `<p class="dated">Describes Assay ${esc(pkg.version)}, released ${timeTag(RELEASES[0].date)}.</p>`;
const CASES_UPDATED = '2026-11-04';   // bump when a case changes

const doc = (h1, lede, inner, kicker = '', byline = '', cls = '', { after = '', side = true } = {}) => {
  const toc = tocOf(inner);
  const list = `<ol>${toc.map(([id, t]) => `<li><a href="#${id}">${t}</a></li>`).join('')}</ol>`;
  const grid = side && toc.length >= 3
    ? `<details class="toc-top"><summary>On this page</summary>${list}</details><div class="page-grid"><nav class="toc-side" aria-label="On this page"><p class="toc-title">On this page</p>${list}</nav><div class="prose">${inner}</div></div>`
    : `<div class="prose">${inner}</div>`;
  return `<main class="col page${cls ? ' ' + cls : ''}" id="main">${kicker ? `<p class="tag"><a href="/paper/">Technical paper</a> · ${kicker}</p>` : ''}<h1>${h1}</h1>${byline ? `<p class="authors">${byline}</p>` : ''}<p class="lede">${lede}</p>${after}${grid}</main>`;
};

/* ---------- the pages ---------- */
const outputBlock = (o) => `<div class="out ${o.cls}"><strong>${esc(o.head)}</strong><p>${esc(o.text)}</p>${o.cap ? `<p class="cap">${esc(o.cap)}</p>` : ''}</div>`;

// One square card on the home page takes these in turn. Each has its own drawing.
const slide = (art, id, title, said, out, more = '') => `<article class="slide" id="ex-${id}"><div class="stage">${ILL[art]}</div><div class="words"><h3>${title}</h3><p class="what">${said}</p>${out}${more}</div></article>`;
const story = (e, title, said) => slide(slug(e.name), slug(e.name), title, said,
  `<div class="out ${e.out.cls}"><strong>Assay says</strong><p>${esc(e.out.text.replace(/^[a-z]+(-[a-z]+)+: /, '').replace(/^[a-z]/, (c) => c.toUpperCase()))}</p></div>`,
  `<details><summary><span class="when-shut">Show the code</span><span class="when-open">Hide the code</span></summary><pre><code>${esc(e.code)}</code></pre><p class="imp">${esc(`import … from '${importPath(e.sub)}'`)}</p></details>`);
const ex = (n) => EXAMPLES.find((e) => e.name === n);
const REAL_RUNS = ['Quotes', 'Figures', 'Names', 'Claims', 'References', 'Provenance', 'Sourcelist', 'Attributions', 'Grounding', 'Values'].filter((n) => ex(n)).length;
const REAL_RUNS_WORD = ({ 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 11: 'eleven', 12: 'twelve' })[REAL_RUNS] ?? String(REAL_RUNS);
const CHECK_CARDS = [
  ['citations', 'Citations', 'Is this paper real?', 'Assay looks each citation up in public records of papers and books, and says found, look again, or not found. It also checks that the link points to that paper.', 'Looks it up online'],
  ['quotes', 'Quotes', 'Is this quote really in the source?', 'It searches your source text for the exact sentence. It forgives curly quotes, dashes and capital letters, never different words.', 'Stays on your device'],
  ['figures', 'Figures', 'Did I make up a number?', 'It finds every number in the draft and checks that you supplied the same number in your own materials. “three” matches 3.', 'Stays on your device'],
  ['names', 'Names', 'Did it invent a partner or an employer?', 'It reads every name and acronym in the draft and checks that each word of it is in your own materials. It also checks links, DOIs and email addresses.', 'Stays on your device'],
  ['claims', 'Claims', 'Does it claim more than you said?', '“Led a large team” has no number and no name. Assay checks that your materials use a word like “led”, and the word “large”, and says which they never do.', 'Stays on your device'],
  ['references', 'References', 'Did it lean on a source you never gave?', 'It reads author-and-year citations, numbered references, “according to…” and “studies show”, and checks each against your materials. A source nobody supplied is one to check or cut.', 'Stays on your device'],
  ['provenance', 'Provenance', 'Did that link come from the research?', 'A link on a real site can answer 200 even if the model wrote it from memory. Assay checks that every source link was in the text the model was shown, and drops a claim left with no source.', 'Stays on your device'],
  ['sourcelist', 'Sourcelist', 'Who wrote the Sources list?', 'It takes away the list the model wrote and builds the real one from the claims the draft cites. A link nobody approved is removed, and the words that carried it stay.', 'Stays on your device'],
  ['attributions', 'Attributions', 'Did it cite a CV nobody wrote?', 'It reads every line, headings and bullets included, that names a CV, a study, a quote, “according to…” or a titled person, and checks each is in your approved material.', 'Stays on your device'],
  ['own', 'Own materials', 'Is this one of my own papers?', 'Put your CV, profile and letters ahead of the public indexes, and a citation they list is confirmed from them. No request is made, and your own work is never sent out to be checked.', 'Stays on your device'],
  ['draft', 'Draft', 'All of the above, at once.', 'One call holds a draft to figures, names, references and claims, and lists everything your materials do not back. A citation that trips several checks is reported once.', 'Stays on your device'],
  ['gate', 'Gate', 'Is this claim sourced well enough to say?', 'Sources are ranked from your own data down to news aggregators. Some claims, like a loss estimate, need a specialist source. With only press coverage behind it, the gate drops the claim.', 'Stays on your device'],
  ['grounding', 'Grounding', 'Does every number trace to a fact I approved?', 'Each line carries a tag naming the approved fact it came from. Assay checks that the fact exists and that the line states the same figure.', 'Stays on your device'],
  ['values', 'Values', 'Is this figure right for that year?', 'It asks the source’s own data, such as the World Bank, the IMF, Eurostat or Our World in Data, or figures read off a central bank’s bulletin, for that exact year and unit. A nearby year never counts as a match.', 'Looks it up online'],
  ['links', 'Links', 'Does this link work, and is it safe to open?', 'From a server only. It checks the page is there, and refuses addresses that point into your own network without making any request.', 'Makes web requests, server only'],
  ['support', 'Support', 'Does the source actually say it?', 'A model you supply proposes a sentence from the source as evidence. Assay finds that exact sentence in the source, or marks the evidence as invented. Even when found, a person confirms the reading.', 'Stays on your device (your model may not)'],
  ['retractions', 'Retractions', 'Has this paper been retracted?', 'It asks Crossref, which includes the Retraction Watch database, whether the paper has a retraction, withdrawal, correction or expression-of-concern notice.', 'Looks it up online'],
  ['legal', 'Legal', 'Is this case citation real, and is it that case?', 'It asks CourtListener what case is held under each citation, and catches a real citation attached to the wrong case. Server side only; needs a free token.', 'Sends the text to CourtListener, server only'],
];
const COUNT0 = publicView(emptyTotals(0));
const COUNT_BAR = (() => { const t = Math.max(1, COUNT0.ok + COUNT0.check + COUNT0.failed); return [COUNT0.ok, COUNT0.check, COUNT0.failed].map((n) => Math.round((n / t) * 1000) / 10); })();
// The panel beside the headline is what the guard check really returns for this draft, run at build time.
const HERO_DRAFT = 'Bongomin and Ntayi report that trust mediates the link between mobile money use and financial inclusion. The World Bank names affordability as a main constraint.';
const HERO_FOUND = (await lib('guard.js')).findUntagged(HERO_DRAFT);
assert.equal(HERO_FOUND.length, 2, 'the home page panel expects two named sources');
const HERO_DEMO = `<div class="demo"><p class="label">A draft, checked</p><p class="draft">${HERO_FOUND.reduce((t, n) => t.replace(n, `<mark>${n}</mark>`), esc(HERO_DRAFT))}</p>`
  + `<p class="count">${HERO_FOUND.length} sources named, no link given</p><ul>${HERO_FOUND.map((n) => `<li>${esc(n)}</li>`).join('')}</ul><p class="hint">Assay flags them. You find the source, or cut the claim.</p></div>`;
const home = `<main id="main">
<section class="col hero">
<div class="hero-grid"><div class="hero-text">
<p class="tag">Free and open source · MIT</p>
<h1>AI writes with total confidence. <em>Sometimes it makes things up.</em></h1>
<p class="lede">Assay reads what the AI wrote and tells you which citations and sources are not real, which quotes are not in the source, and which numbers or statistics nobody gave it or got wrong. It works on research, reports, news and company figures alike. You decide what to publish.</p>
<div class="actions"><a class="pill solid" href="/try/">Try it now</a><a class="pill" href="/start/">Add it to your app</a></div>
<p class="tag">The checks that use your own text run in your browser and send nothing anywhere.</p>
</div>${HERO_DEMO}</div>
</section>
<section class="band" id="checks"><div class="col">
<div class="sec-center"><h2>${COUNT_WORD} checks, each for one job</h2>
<p class="sub">They answer different questions, so each is its own check with its own import. Use the one that fits; they are not meant to run all at once. Each picture loops to show what the check does.</p></div>
<div class="slider" data-slider role="group" aria-roledescription="carousel" aria-label="The checks" tabindex="0"><div class="checks">
${CHECK_CARDS.map(([key, name, q, text, net]) => `<article class="check" id="check-${key}"><div class="stage">${ILL[key]}</div><div class="words"><span class="name">${name}</span><h3>${q}</h3><p>${text}</p><span class="where ${net ? 'net' : 'local'}">${net}</span></div></article>`).join('\n')}
</div></div>
</div></section>
<section class="band"><div class="col">
<div class="sec-center"><h2>Where AI goes wrong</h2>
<p class="sub">The last ${REAL_RUNS_WORD} are real runs: Assay checked the text described, when this page was built. Open “Show the code” to see the call.</p></div>
<div class="deck" data-deck role="group" aria-roledescription="carousel" aria-label="Where AI goes wrong" tabindex="0">
${slide('citationsMissing', 'citations', 'A paper that does not exist', "Asked for sources, AI models write convincing ones: a real author with a title they never wrote, or a link that goes to a different paper. In a test of free models, some citations were invented outright.", "<div class=\"out plain\"><strong>What Assay does</strong><p>It looks each citation up in public records of papers and books, and says found, look again, or not found. If a record service is down, it says it could not look. It never calls that “not found”.</p></div>")}
${story(ex('Quotes'), 'A quote nobody wrote', `You asked for an exact quote from a job posting. The AI wrote “Relocation is available for all staff.” The posting says relocation is for senior staff only.`)}
${story(ex('Figures'), 'A number from nowhere', `Your draft says “5,000 beneficiaries”. The brief you gave the AI never mentions that number, but it does mention 40% and three districts.`)}
${story(ex('Names'), 'An employer nobody had', `You gave the AI a CV. Its draft says you worked with the Greenfield Foundation and learned to scale at Acme Capital. Neither name is anywhere in the CV, and neither has a number, so a figures check passes them.`)}
${story(ex('Claims'), 'A bigger claim than you made', `Your CV says you managed a team of five. The draft says you led a large team. “Led” is backed by “managed”, and “large” is a word your CV never uses.`)}
${story(ex('References'), 'A study from nowhere', `The draft cites “Smith and Jones (2020)” and says “research shows” your point. Your materials name no such study, and nothing is in the bracketed form the citations check reads.`)}
${story(ex('Provenance'), 'A link nobody gave', `The research the AI was shown had one source: a World Bank page. Its claim about informal channels cites an IMF report, at an address that was never in the research. The claim is dropped.`)}
${story(ex('Sourcelist'), 'A Sources list the model wrote', `The draft ends with a Sources list the model wrote, and one of its links was never approved. Assay discards the list and removes the link, and “IMF report” stays as plain words.`)}
${story(ex('Attributions'), 'A CV nobody wrote', `The draft says “According to Dr Obi’s CV, she ran the reserve desk.” Your material never mentions Dr Obi or a CV, and the sentence has no number, so a figures check passes it.`)}
${story(ex('Grounding'), 'A number tied to the wrong fact', `The AI says the rate moved to ₦425 and tags the line as coming from a fact that says ₦645.19.`)}
${story(ex('Values'), 'The right source, the wrong year', `A draft says Nigerian remittances reached $25 billion in 2023. The World Bank figure for that year is about $19.5 billion.`)}
<div class="deck-progress" aria-hidden="true"><span class="deck-count"></span><span class="deck-bar"><i></i></span></div>
</div>
</div></section>
<section class="band" id="counter"><div class="col">
<div class="count-head"><h2>What Assay has caught</h2><p class="live-pill" aria-live="polite"><i class="dot" aria-hidden="true"></i><span id="live-state">Live</span></p></div>
<div class="count-panel" id="live">
<div class="count-main"><span class="count-num" data-k="failed">${COUNT0.failed}</span><span class="count-cap">invented, missing or contradicted things caught</span></div>
<dl class="count-side">
<div><dt>Checked</dt><dd data-k="checked">${COUNT0.checked}</dd></div>
<div><dt>Sent for a look</dt><dd data-k="check">${COUNT0.check}</dd></div>
<div><dt>Reported live by apps</dt><dd data-a="checked">0</dd></div>
</dl>
<svg class="count-bar" viewBox="0 0 100 3" preserveAspectRatio="none" role="img" aria-label="Share of checked items that were fine, to look at, and caught"><rect id="bar-ok" class="b-ok" x="0" y="0" width="${COUNT_BAR[0]}" height="3"/><rect id="bar-check" class="b-check" x="${COUNT_BAR[0]}" y="0" width="${COUNT_BAR[1]}" height="3"/><rect id="bar-failed" class="b-failed" x="${COUNT_BAR[0] + COUNT_BAR[1]}" y="0" width="${COUNT_BAR[2]}" height="3"/></svg>
<p class="count-key"><span><i class="k-ok"></i>Fine</span><span><i class="k-check"></i>Look at it</span><span><i class="k-failed"></i>Caught</span></p>
</div>
<details class="count-more"><summary>Where the numbers come from, and how to take part</summary>
<p class="small">One counter: the project's own documented runs plus what apps that chose to take part have reported. Only numbers are ever sent, never text, and app reports are self-reported and not verified.</p>
<div class="table-wrap"><table><caption class="sr">Where the counted items come from</caption><thead><tr><th>Where they come from</th><th>When</th><th>Checked</th><th>Caught</th><th>To look at</th></tr></thead><tbody>
${COUNT0.sources.map((r) => `<tr><td><a href="${r.link}">${esc(r.label)}</a></td><td>${esc(r.when)}</td><td>${r.checked}</td><td>${r.failed}</td><td>${r.check}</td></tr>`).join('\n')}
<tr><td>Apps that chose to report, live</td><td id="live-when">none yet</td><td data-a="checked">0</td><td data-a="failed">0</td><td data-a="check">0</td></tr>
</tbody></table></div>
<p class="small" id="live-note">Loading the live part of the counter.</p>
<h3>Take part: three lines in your app</h3>
<pre><code>${esc(`import { createAssay } from '@extrafemi-ai/assay';
import { createTally } from '@extrafemi-ai/assay/tally';
import { startSharing } from '@extrafemi-ai/assay/share';

const tally = createTally();
const assay = createAssay({ tally });   // counts what it finds, in memory
startSharing(tally);                    // sends the numbers, never text, every ten minutes`)}</code></pre>
<p class="small">What is sent: for each check, how many items were checked and how many came back ok, to check or failed. No text, names or identifiers. The counter keeps no address: it hashes the sender with the day's date, in memory, only to limit what one sender can add in a day, and forgets it. Its code is in the repository, in <code>worker/</code>.</p>
<p class="small">Also found while building Assay, and not counted above because they were not checks: one real bug in Assay itself (a correctly cited paper looked wrong because its title carried markup, fixed in 0.4.0) and ten places where its own text parsing could be made to run for minutes on hostile input. See the <a href="/changelog/">changelog</a> and the <a href="/security/">security notes</a>.</p>
</details>
</div></section>
<section class="band"><div class="col">
<h2>Why a red mark is worth believing</h2>
<div class="cards">
<article class="card"><h3>It says what it compared against</h3><p class="what">Every result names the thing it checked the text with: a public record, your own source text, a list of facts you approved.</p></article>
<article class="card"><h3>It does not accuse when it could not look</h3><p class="what">Free record services get busy or break. When that happens Assay says “could not check”, and tries again later. It keeps earlier answers and uses them, marked as old, until the service is back.</p></article>
<article class="card"><h3>It is honest about its limits</h3><p class="what">It can show that a source exists, not that the source says what the sentence claims. Books and reports are thinly covered, so a real work can come back as not found. <a href="/limits/">Read the limits.</a></p></article>
</div>
</div></section>
</main>`;

const checksOverview = readme.split('\n## ')[0];
// provenance, sourcelist and attributions share one README section ("Draft sources"): each reference entry gets its own part of it.
const draftSources = section(readme, 'Draft sources').split('\n');
const firstBullet = draftSources.findIndex((l) => l.startsWith('- **'));
const endBullets = draftSources.findIndex((l, i) => i > firstBullet && !l.trim());
const sourcesIntro = draftSources.slice(0, firstBullet).join('\n').trim();
const sourcesBullets = Object.fromEntries(draftSources.slice(firstBullet, endBullets).join('\n').split(/\n(?=- \*\*)/).map((b) => [b.match(/^- \*\*(\w+)\*\*/)[1], b]));
const sourcesOutro = draftSources.slice(endBullets).join('\n').trim();
const SOURCE_PARTS = { Provenance: () => `${sourcesIntro}\n\n${sourcesBullets.provenance}`, Sourcelist: () => sourcesBullets.sourcelist, Attributions: () => `${sourcesBullets.attributions}\n\n${sourcesOutro}` };
const checkSections = CHECKS.map(([n]) => {
  let body = SOURCE_PARTS[n] ? SOURCE_PARTS[n]() : section(readme, n);
  if (n === 'Citations') body += '\n\n### Use\n' + dropSub(section(readme, 'Use'), 'Self-healing');
  return `<h2 id="${slug(n)}">${n}</h2>\n${md(body, { minLevel: 2 })}`;
}).join('\n');
const jump = `<label class="sr" for="jump">Go to a check</label><select id="jump" class="choose"><option value="">Go to a check…</option>${CHECKS.map(([n]) => `<option value="${slug(n)}">${n}</option>`).join('')}</select>`;
const checksPage = doc('Reference', `Every check, with its options, statuses and messages. ${COUNT_WORD} separate checks: each compares the text with a different thing, so each has its own entry point.`, `<section data-item>${md(checksOverview.split('\n').filter((l) => l.startsWith('|')).join('\n'))}</section>${sectioned(checkSections)}`, '', '', '', { side: false, after: RELEASED + finder('the reference', 'sections', jump) });

const healPage = doc('Self-healing', 'How the citation and value checks keep working when the free sources they rely on do not.', md(readme.split('### Self-healing\n')[1].split('\n## ')[0].trim(), { minLevel: 2 }), 'how it keeps working');
const limitsPage = doc('What it cannot do', 'Read this before you trust a green tick.', `${md(section(readme, 'What it cannot do').replace(/^Read this before you trust a green tick\.\n*/, ''))}<h2 id="privacy">Privacy</h2>${md(section(readme, 'Privacy'))}`, 'what it cannot do');
const securityPage = doc('Security', 'Reporting a problem, how the package is published and protected, and what the link checker guarantees.', md(readFileSync(join(root, 'SECURITY.md'), 'utf8')), 'security');
const changelogHtml = md(readFileSync(join(root, 'CHANGELOG.md'), 'utf8').replace(/^(## \S+) - \d{4}-\d{2}-\d{2}$/gm, '$1'))
  .replace(/<h2 id="[^"]+">([^<]+)<\/h2>/g, (h, version) => `${h}<p class="dated">${timeTag(RELEASES.find((r) => r.version === version).date)}</p>`);
const changelogPage = doc('Changelog', 'What changed, release by release.', sectioned(changelogHtml), 'changelog', '', '', { after: finder('the changelog', 'releases') });


const startMd = `## 1. Install

\`\`\`
npm install ${pkg.name}
\`\`\`

## 2. Pick the check that fits

### You ask an AI to write with sources: check the citations

\`\`\`
import { createAssay, strip } from '${pkg.name}';

const assay = createAssay({ mailto: 'you@example.org' });   // lets the record services contact you instead of blocking you
const report = await assay.check(aiText);

report.summary.text;                 // "Citations: 3 · ✓ 2 verified · ✕ 1 not verified"
report.ok;                           // false if any citation failed
const clean = strip(aiText, report); // failed citations become "[citation removed: could not be verified]"
\`\`\`

### You ask an AI to write from your own documents (a CV, a brief, a call): check quotes and numbers

\`\`\`
import { checkQuote } from '${pkg.name}/quotes';
import { checkFigures } from '${pkg.name}/figures';

checkQuote(jobPosting, 'Visa sponsorship is available for this role');   // found, or missing
checkFigures(draft, [cv, brief]).summary.text;                           // "Figures: 3 · ✓ 2 supported · ✕ 1 not in your materials"
\`\`\`

These two never touch the network, so they are safe to run on private text.

### You publish claims that need a good source: use the gate

\`\`\`
import { createGate, rules } from '${pkg.name}/gate';

const gate = createGate({ rules: [rules.estimatesCausalLegalNeedSpecialist] });
gate.check([{ text: 'Delays cost traders an estimated $400m.', category: 'loss-estimate', sources: [{ url: 'https://reuters.com/x', date: '2026-01-01' }] }]);
\`\`\`

### Your draft tags each line with the approved fact it came from: check the grounding

\`\`\`
import { checkGrounding } from '${pkg.name}/grounding';

checkGrounding('The rate moved to ₦425 in 2023 [[c1]].', [{ ref: 1, text: 'The official rate averaged ₦645.19 in 2023.' }]);
\`\`\`

## 3. Show the result

Every check answers the same way: \`ok\`, a one-line \`summary.text\`, and a verdict for each item with a \`message\` in plain words. Messages can contain text that came from the web or from a model, so put them on a page with \`textContent\`, or run \`escapeHtml()\` (exported) first.

## Good to know

- **Browsers and servers.** Citations, quotes, figures, the gate, grounding and values run anywhere with \`fetch\`: Node 20 or later, browsers, Cloudflare Workers. The link checker is server-side only on purpose.
- **Be polite to the free services.** Give \`mailto\` so CrossRef and OpenAlex can reach you. OpenAlex also gives each address a small daily budget; a free key from openalex.org lifts it.
- **Read the limits** before you trust a green tick. [What it cannot do](/limits/).
- **Every option, every status, every message** is in the [reference](/checks/).`;
const startPage = doc('Get started', 'Install it, pick the check that fits, read the verdict.', md(startMd, { minLevel: 2 }));

const paperSrc = readFileSync(join(root, 'docs/paper.md'), 'utf8').replace(/\r/g, '');
const paperTitle = paperSrc.match(/^# (.*)$/m)[1];
const paperAuthors = paperSrc.match(/^\*\*Authors:\*\* (.*)$/m)[1];
const paperAffil = paperSrc.match(/^\*\*Affiliation:\*\* (.*)$/m)[1];
const paperStatus = paperSrc.match(/^\*(.*)\*$/m)[1];
const [paperBody, paperRefs] = paperSrc.replace(/^# .*$/m, '').replace(/^\*\*Authors:\*\*.*$/m, '').replace(/^\*\*Affiliation:\*\*.*$/m, '').replace(/^\*.*\*$/m, '').split('\n## References\n');
const appendices = [['/checks/', 'Reference', 'Every check, option, status and message.'], ['/self-healing/', 'Self-healing', 'The full description of how the network checks keep working when their sources do not.'], ['/limits/', 'What it cannot do', 'The limits, in the README’s own words, and what happens to your data.'], ['/security/', 'Security policy', 'Reporting, publishing, repository protections and the link checker’s guarantees.'], ['/changelog/', 'Changelog', 'What changed, release by release.']];
const paperPage = doc(esc(paperTitle), esc(paperStatus), `${md(paperBody)}<h2 id="appendices">Appendices</h2><p>Material kept alongside the report:</p><ul class="parts">${appendices.map(([h, t, d]) => `<li><a href="${h}">${t}</a><span>${d}</span></li>`).join('')}</ul><h2 id="references">References</h2><div class="refs">${md(paperRefs, { minLevel: 3 })}</div>`, '', `${esc(paperAuthors)}</p><p class="affil">${esc(paperAffil)}`, 'paper');


/* ---------- the cases page: every figure here was read from a court decision, a tribunal decision, a published study or press reports, and is attributed ---------- */
const CASES = [
  {
    id: 'bard', year: '2023', kind: 'At a product launch', title: 'Google’s Bard demonstration', when: '8 February 2023', where: 'Worldwide',
    short: 'Google’s Bard demo', stat: '$100bn', statNote: 'about this much market value fell that day, with other factors at work',
    what: 'A promotional post for Google’s chatbot showed it answering that the James Webb Space Telescope took the first pictures of a planet outside our solar system. The first such pictures were taken by a different telescope in 2004. Reuters pointed out the error.',
    cost: 'Alphabet’s shares fell about 7.7% that day, roughly $100 billion of market value.',
    note: 'The fall cannot be pinned on the error alone. The same week Microsoft announced a chatbot for its search engine, and investors were also reacting to worries that Google was losing ground. Read the figure as the size of the reaction, not the price of one mistake.',
    scene: 'none', verdict: ['no', 'No, not on its own'],
    would: 'This was a wrong general-knowledge statement with no source supplied, and none of Assay’s checks compares a statement with the world at large. Given a source, such as the telescope’s mission page, the support check could test the sentence against it. The lesson is that Assay needs something to compare against.',
    sources: [['Global News: Bard chatbot wrong answer, shares plummet', 'https://globalnews.ca/news/9473928/bard-google-ai-chatbot-wrong-answer-shares-plummet/amp'], ['The Week: AI chatbot makes $100bn mistake', 'https://theweek.com/google/959623/googles-bard-ai-chatbot-makes-100bn-mistake']], cite: '',
  },
  {
    id: 'mata', year: '2023', kind: 'In court', title: 'Mata v. Avianca', when: 'Sanctions order, 22 June 2023', where: 'US District Court, Southern District of New York',
    short: 'Mata v. Avianca', stat: '$5,000', statNote: 'sanction on the lawyers and their firm',
    what: 'Lawyers for a passenger suing an airline filed a brief citing court decisions that did not exist. A chatbot had written them, complete with plausible names and citations. The court found the citations fictitious and, more seriously, that the lawyers kept vouching for them after the court asked about them.',
    cost: 'A $5,000 fine, an order to write to each judge whose name had been put on a fake opinion, and the passenger’s case dismissed as filed too late.',
    note: 'The dollar figure is small. The reputational cost, and the lesson for every lawyer after them, is not.',
    scene: 'legal', verdict: ['yes', 'Yes, for the fake citations'],
    would: 'The legal check looks every case citation up in CourtListener and catches a real citation attached to the wrong case. Its first live run, on 4 November 2026, found a real citation, caught a real citation attached to the wrong case, and left an invented one unverified. No check fixes the second failure: standing by a citation after being asked about it.',
    sources: [['Bloomberg Law: Phony ChatGPT brief leads to $5,000 fine', 'https://news.bloomberglaw.com/energy/chatgpt-phony-legal-filing-case-gets-lawyers-a-5-000-fine']],
    cite: 'Mata v. Avianca, Inc., No. 22-cv-1461 (PKC), 678 F. Supp. 3d 443 (S.D.N.Y. 2023).',
  },
  {
    id: 'aircanada', year: '2024', kind: 'To a customer', title: 'Moffatt v. Air Canada', when: 'Decision, 14 February 2024', where: 'Civil Resolution Tribunal of British Columbia',
    short: 'Moffatt v. Air Canada', stat: '$812', statNote: 'ordered in total ($650.88 in damages, plus interest and fees)',
    what: 'After a family death, a customer asked the airline’s website chatbot about bereavement fares and was told he could claim the discount after travelling. The airline’s actual policy did not allow that. The airline argued the chatbot was a separate entity responsible for its own words. The tribunal rejected that.',
    cost: 'The tribunal found negligent misrepresentation and ordered the difference in fare: $650.88 in damages, about $812 in total with interest and fees. Small money, but the ruling is that a company answers for what its chatbot tells customers.',
    note: 'Secondary reports sometimes call the $812 figure the damages. The damages were $650.88; the total includes interest and tribunal fees.',
    scene: 'grounding', verdict: ['partly', 'Partly'],
    would: 'The policy was written down on the airline’s own site. Checking each chatbot answer against that approved text, with grounding (every statement traces to an approved fact) or support (a judge you supply, with its evidence verified against the policy), would have flagged a refund rule the policy did not contain. Both need the policy text to be supplied.',
    sources: [['Civil Resolution Tribunal decision, 2024 BCCRT 149', 'https://decisions.civilresolutionbc.ca/crt/crtd/en/525448/1/document.do'], ['Manatt: Airline has to honor a refund policy its chatbot fabricated', 'https://manatt.com/insights/newsletters/advertising-law/ai-gone-wild-airline-has-to-honor-a-refund-policy']],
    cite: 'Moffatt v. Air Canada, 2024 BCCRT 149.',
  },
  {
    id: 'deloitte', year: '2025', kind: 'In a government report', title: 'Deloitte Australia’s review for the Department of Employment and Workplace Relations', when: 'Commissioned December 2024; refund reported October 2025', where: 'Australia',
    short: 'Deloitte Australia', stat: 'A$290,000', statNote: 'reported refund on a report of about A$440,000; the amount was not officially disclosed',
    what: 'A report of about A$440,000 on a welfare compliance system contained references to academic works that did not exist and a misquoted federal court judgment, found by an academic reader. A corrected version disclosed that a generative AI tool had been used in producing it.',
    cost: 'The department said the firm agreed to repay the final instalment under the contract. The amount was not officially disclosed; some outlets put it at roughly A$290,000. The firm maintained that the findings of the report were unchanged.',
    note: 'A researcher who raised the alarm argued that some corrections replaced fake references with other doubtful ones, which is what happens when a model is asked to fix its own citations without a check.',
    scene: 'citations', verdict: ['yes', 'Yes'],
    would: 'The citations check looks up every reference. The quotes check compares a quotation with the text of the judgment it is attributed to. The repair loop asks the model again, but only keeps a replacement that the checks then verify.',
    sources: [['Malay Mail: Deloitte to pay partial refund to Australian government', 'https://www.malaymail.com/news/world/2025/10/07/deloitte-to-pay-partial-refund-to-australian-govt-for-report-using-ai/193773'], ['TechSpot: Deloitte admits AI hallucinated quotes in government report', 'https://www.techspot.com/news/109758-deloitte-admits-ai-hallucinated-quotes-government-report-offers.html']], cite: '',
  },
];
const STUDIES = [
  ['55%', 'of GPT-3.5 citations fabricated', 'Walters and Wilder (2023): 636 citations across 42 topics. For GPT-4, 18% were fabricated; of the real citations, 43% (GPT-3.5) and 24% (GPT-4) had substantive errors.', 'https://doi.org/10.1038/s41598-023-41032-5'],
  ['47%', 'of references fabricated', 'Bhattacharyya and colleagues (2023): 115 references in medical papers written by ChatGPT-3.5. 46% were real but inaccurate; only 7% were real and accurate.', 'https://doi.org/10.7759/cureus.39238'],
  ['≥58%', 'hallucination on legal questions', 'Dahl and colleagues (2024): public language models hallucinated at least 58% of the time on legal queries and often accepted users’ wrong legal assumptions.', 'https://doi.org/10.1093/jla/laae003'],
  ['17–33%', 'in tools sold as “hallucination-free”', 'Magesh and colleagues (2025): commercial legal research tools, tested in a preregistered study. Fewer than general chatbots, far from none.', 'https://doi.org/10.1111/jels.12413'],
];
const verdictIcon = { yes: '✓', partly: '≈', no: '✕' };
const caseEntry = (c) => `<li class="entry" id="${c.id}" data-item><div class="rail"><span class="year">${esc(c.year)}</span><span class="dot" aria-hidden="true"></span></div>
<article class="file"><header class="file-head"><div><p class="tag">${esc(c.kind)} · ${esc(c.when)}</p><h2>${esc(c.title)}</h2><p class="small">${esc(c.where)}</p></div><p class="bignum"><span>${esc(c.stat)}</span><small>${esc(c.statNote)}</small></p></header>
<div class="file-grid"><div class="file-text"><h3>What happened</h3><p>${esc(c.what)}</p><h3>What it cost</h3><p>${esc(c.cost)}</p><p class="small">${esc(c.note)}</p></div>
<div class="file-scene"><div class="stage">${ILL[c.scene]}</div><div class="verdict ${c.verdict[0]}"><strong><span aria-hidden="true">${verdictIcon[c.verdict[0]]}</span> Would Assay have caught it? ${esc(c.verdict[1])}.</strong><p>${esc(c.would)}</p></div></div></div>
<p class="small sources">${c.cite ? `${esc(c.cite)} ` : ''}Sources: ${c.sources.map(([t, u]) => `<a href="${u}">${esc(t)}</a>`).join('; ')}.</p></article></li>`;
const casesPage = `<main id="main">
<section class="col cases-hero"><p class="tag">Documented, sourced, and checked against what Assay can and cannot do</p><h1>When AI made things up</h1>
<p class="lede">Text written by a chatbot was wrong in a way that cost someone money or standing. Here is what happened in four cases, what each cost, and, honestly, whether Assay would have caught it.</p>
<p class="dated">Cases last updated ${timeTag(CASES_UPDATED)}.</p>
<ul class="ledger" aria-label="The costs, as reported">${CASES.map((c) => `<li><a href="#${c.id}"><span class="num">${esc(c.stat)}</span><span class="what">${esc(c.statNote)}</span><span class="who">${esc(c.short)}, ${esc(c.year)}</span></a></li>`).join('')}</ul>
<p class="note">Written from a court decision, a tribunal decision, published studies and press reports. Figures are as reported there, not a measure of the full harm. This is not legal advice: read the <a href="/disclaimer/">disclaimer</a>. Spotted a mistake? Open an issue on <a href="${GH}">GitHub</a>.</p></section>
<section class="col">${finder('the cases', 'entries')}<ol class="timeline">${CASES.map(caseEntry).join('\n')}</ol></section>
<section class="band"><div class="col"><h2>Measured, not just reported</h2><p class="sub">Studies that counted the problem instead of waiting for it to be reported. Each is a rate for particular models, prompts and dates.</p>
<ul class="stats">${STUDIES.map(([n, l, d, u]) => `<li data-item><span class="num">${esc(n)}</span><strong>${esc(l)}</strong><p>${esc(d)}</p><a href="${u}">Read the study</a></li>`).join('')}</ul>
<p class="sub">Courts are keeping count too. Damien Charlotin maintains a public database of court decisions in which a judge addressed AI-generated content, mostly invented citations; press coverage in mid-2026 put it above 1,600 entries. It lists only what was caught and reported, so it is a floor. <a href="https://www.damiencharlotin.com/hallucinations/">See the database</a>.</p></div></section>
<section class="band"><div class="col"><h2>What the cases have in common</h2>
<ol class="three"><li><strong>The text looked finished.</strong><p>Fluent, formatted, confident. Nothing in it said “unchecked”.</p></li><li><strong>The facts were checkable.</strong><p>A citation exists or it does not. A refund policy is written down. A quotation is in the document or it is not.</p></li><li><strong>Nobody checked, or someone checked and kept going.</strong><p>No tool replaces the person who decides. Assay’s job is to put the unchecked things in front of that person, in plain words, before the filing, the report or the launch.</p></li></ol>
<p class="actions"><a class="pill solid" href="/try/">Try the offline checks</a><a class="pill" href="/evidence/">What counts as evidence</a><a class="pill" href="/limits/">What Assay cannot do</a></p></div></section>
</main>`;

const tool = (id, title, intro, fields, run) => `<section class="tool" id="${id}"><h2>${title}</h2><p class="sub tight">${intro}</p>${fields}<div class="results" id="${id}-out" aria-live="polite"></div></section>`;
const field = (id, label, value, rows = 4) => `<div><label for="${id}">${label}</label><textarea id="${id}" rows="${rows}" spellcheck="false">${esc(value)}</textarea></div>`;
const tryPage = `<main class="col page" id="main"><h1>Try the offline checks</h1>
<p class="lede">These run in your browser, with the same code as the package. Nothing you type leaves this page: its security policy does not allow it to make a request at all.</p>
<p class="caught" id="caught" hidden><span>Fake or unsupported things caught here, on this device: <strong id="caught-n">0</strong></span><button type="button" class="linkbtn" id="caught-reset">Reset</button><small>Counted when you finish editing a box. Kept in this browser only and never sent anywhere: this page cannot make a request.</small></p>
<div class="picker"><label for="pick">Choose a check</label><select id="pick"><option value="t-quotes">Quotes: is this quote really in the source?</option><option value="t-figures">Figures: did I make up a number?</option><option value="t-grounding">Grounding: does every number trace to an approved fact?</option></select></div>
<div class="tools" id="tools">
${tool('t-quotes', 'Quotes', 'Is each quote really in the source text? One quote per line.', field('q-source', 'Source text', posting, 4) + field('q-quotes', 'Quotes to check', 'We offer visa sponsorship for this role\nRelocation is available for all staff', 3))}
${tool('t-figures', 'Figures', 'Does every number in the draft appear in the materials you supplied?', field('f-draft', 'Draft', draftF, 3) + field('f-materials', 'Your materials', materialsF, 3))}
${tool('t-grounding', 'Grounding', 'Does each tagged line trace to an approved claim, with the same figure? One claim per line, numbered c1, c2 in order.', field('g-claims', 'Approved claims', gClaims[0].text, 3) + field('g-draft', 'Draft, with [[c1]] tags', gDraft, 3))}
</div>
<p class="note">Citations, retractions, values, links and legal need the network, and support needs a model, so they are not here. The <a href="/checks/">reference</a> shows how to run each.</p>
<noscript><p class="note">These tools need JavaScript. The code is the same as the package's, and the home page shows real output from it.</p></noscript>
</main>`;

/* ---------- the evidence page: what counts, why, and which sources. The self-test works are read from the code, so they cannot drift. ---------- */
const canaryOf = (src) => (src.canary ? `finds “${src.canary.title}” (${src.canary.surname})` : '—');
const valueCanaryOf = (src) => (src.canary ? `returns about ${src.canary.expected.toLocaleString('en-US')} for ${src.canary.claim.geo}, ${src.canary.claim.period}` : '—');
const SOURCES = [
  ['CrossRef', 'Scholarly', 'citations, retractions', 'Metadata that publishers deposit for journal articles, books and more; notices of retraction, withdrawal and correction, including Retraction Watch’s.', 'Free API. Give an address (`mailto`) so they can contact you.', canaryOf(A.crossref), 'Yes'],
  ['OpenAlex', 'Scholarly', 'citations', 'An open index of scholarly works; stronger on books and working papers.', 'Free. Each address has a small daily credit budget; a free key lifts it.', canaryOf(A.openalex), 'Yes'],
  ['Open Library', 'Scholarly', 'citations', 'A free catalogue of books, which the journal indexes hold under other titles.', 'Free.', canaryOf(A.openlibrary), 'Yes'],
  ['PubMed (opt-in)', 'Scholarly', 'citations', 'The biomedical literature, including work the others index poorly.', 'NCBI E-utilities, free.', canaryOf(A.pubmed), 'Yes'],
  ['Semantic Scholar (opt-in)', 'Scholarly', 'citations', 'A broad index, strong in computer science.', 'Free shared pool; a key lifts it.', canaryOf(A.semanticscholar), 'No: its shared pool answered 429 whenever tried'],
  ['DOI registries', 'Scholarly', 'citations (links)', 'Where a DOI, SSRN or arXiv link resolves: doi.org, and DataCite for DOIs CrossRef does not hold.', 'Free.', 'none (a lookup, not a search)', 'Tested on recorded replies'],
  ['World Bank', 'Official statistics', 'values', 'The Indicators API: remittances, GDP, inflation, unemployment, population and more, by country and year.', 'Free, no key.', valueCanaryOf(V.worldBank), 'Yes'],
  ['IMF', 'Official statistics', 'values', 'SDMX 3.0, then DataMapper: World Economic Outlook headline indicators only.', 'Free, no key.', valueCanaryOf(V.imf), 'Yes'],
  ['Eurostat (opt-in)', 'Official statistics', 'values', 'European statistics for the EU, Iceland, Norway and Switzerland: unemployment, inflation, GDP, population.', 'Free, no key.', valueCanaryOf(V.eurostat), 'Yes'],
  ['Our World in Data (opt-in)', 'Data compiler', 'values', 'Charts compiled from the UN, the World Bank, national bodies and researchers, each naming its original source, which the verdict repeats. Any chart can be named by its address slug.', 'Free, no key, CC BY.', valueCanaryOf(V.ourWorldInData), 'Yes'],
  ['ILOSTAT (opt-in)', 'Official statistics', 'values', 'National labour survey figures: unemployment (all and youth), informal employment, labour force participation, employment-to-population.', 'Free, no key.', valueCanaryOf(V.ilostat), 'Yes'],
  ['WHO (opt-in)', 'Official statistics', 'values', 'Global Health Observatory: life expectancy, infant, child and maternal mortality, tuberculosis, malaria, immunisation, health spending, doctors.', 'Free, no key.', valueCanaryOf(V.whoGho), 'Yes'],
  ['Any statistics or records service you describe', 'Central banks, statistics offices, regulators, registers, news APIs, your own records', 'values or citations', 'Whatever the service holds. Described with data (`jsonValueSource`, `jsonSource`) or code.', 'Yours: https, a fixed host, and a required self-test.', 'required, and chosen by you', 'Not applicable: yours to verify'],
  ['Seeded figures', 'Central banks, statistics offices, anything with no interface', 'values', 'Figures a person read off a primary publication (a central bank’s bulletin, a statistics office’s release) where no interface exists.', 'Supplied by you. Every figure is reported as verified, so none should come from memory or from a model.', 'none (a person verifies)', 'Not applicable'],
  ['CourtListener', 'Legal', 'legal', 'The Free Law Project’s database of US court decisions, with a citation-lookup API.', 'Free token. Sends the text to courtlistener.com.', 'none (it asks about citations you give it)', 'Yes, once: three citations on 4 November 2026'],
  ['Your tier policy', 'News, official bodies, specialist analysts, first-party data', 'gate', 'Which bodies and outlets rank where, as you list them. The example policy puts UN agencies, central banks and regulators first, specialist analysts second, the financial press third, and encyclopaedias and aggregators never alone.', 'No network: it judges how a claim is sourced, not whether it is true.', 'not applicable', 'Tested on recorded examples'],
  ['The live web', 'Any page: bulletins, filings, news, official sites', 'links', 'Whether the page is there.', 'Server side only, public addresses only.', 'none (a request, not a search)', 'Yes, on real pages'],
];
const sourcesTable = `<div class="table-wrap wide"><table><thead><tr><th>Source</th><th>Kind</th><th>Used by</th><th>What it holds</th><th>How it is reached</th><th>Its self-test</th><th>Checked against the live service</th></tr></thead><tbody>${SOURCES.map((r) => `<tr>${r.map((c, i) => `<td>${i === 0 ? '<strong>' + esc(c) + '</strong>' : inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const EVID_TABLE = [
  ['Citations', 'A bibliographic record whose authors, title and year match; a registry entry for the DOI given.', 'A model’s say-so. A record that matches only the title.', 'A record can be opened by anyone; a model’s confidence cannot.'],
  ['Quotes', 'The sentence occurring in the source text you supply.', 'A paraphrase. A fragment under twelve characters.', 'A short fragment appears in almost any text and proves nothing.'],
  ['Figures', 'The same value in the materials you supply.', 'The same digits with another unit or kind (40% against 40).', 'A percentage and a count are different claims.'],
  ['Gate', 'A source whose domain is in your tier policy at the tier the claim needs, counted over distinct sites.', 'A source’s own claim about its standing. An unlisted domain raised above tier 3.', 'Nobody, least of all the author of a claim, may promote their own source.'],
  ['Grounding', 'An approved claim that exists and states the same figure.', 'A tag that names no approved claim. Reasoning offered to justify a number.', 'A tag the model wrote proves nothing until it is checked.'],
  ['Values', 'A published series for the exact period and unit.', 'A nearby year. A different unit. A model’s figure.', 'A close number for another year is a different measurement.'],
  ['Links', 'An HTTP response from the page.', 'A blocked or unreachable response read as absence.', 'A site refusing a robot says nothing about whether the page exists.'],
  ['Support', 'A quotation given by a judge that is found in your source.', 'The judge’s verdict on its own.', 'A model can propose evidence; only evidence that can be found can count.'],
  ['Retractions', 'A retraction, withdrawal, correction or concern notice for the DOI.', 'An absence of notice read as proof that there is none.', 'Notices reach Crossref late, and from different places.'],
  ['Legal', 'A decision held under the citation, with the case named.', 'A citation not held (reported as not verified, never as invented).', 'No database holds every court.'],
];
const evidTable = `<div class="table-wrap wide"><table><thead><tr><th>Check</th><th>Counts as evidence</th><th>Does not count</th><th>Why</th></tr></thead><tbody>${EVID_TABLE.map((r) => `<tr>${r.map((c, i) => `<td>${i === 0 ? '<strong>' + esc(c) + '</strong>' : esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const tierTable = `<div class="table-wrap"><table><thead><tr><th>Tier</th><th>What it is</th><th>May it carry a claim?</th></tr></thead><tbody><tr><td><strong>0</strong></td><td>Your own first-party data</td><td>Yes</td></tr><tr><td><strong>1</strong></td><td>An authority within its mandate</td><td>Yes</td></tr><tr><td><strong>2</strong></td><td>A specialist</td><td>Yes</td></tr><tr><td><strong>3</strong></td><td>The press</td><td>Yes, but a loss estimate, a causal or legal claim needs a tier-2 source or better</td></tr><tr><td><strong>4</strong></td><td>An aggregator: it points to a source and is never one</td><td>Never alone</td></tr></tbody></table></div>`;
const bucketTable = `<div class="table-wrap"><table><thead><tr><th>Bucket</th><th>Means</th></tr></thead><tbody><tr><td><strong>ok</strong></td><td>Nothing was found against it, by the evidence this check accepts.</td></tr><tr><td><strong>check</strong></td><td>Look at it: the evidence is partial, ambiguous, or could not be gathered. This includes every “could not look”.</td></tr><tr><td><strong>failed</strong></td><td>The evidence this check accepts contradicts it, or is missing where it should exist. Do not rely on it.</td></tr><tr><td><strong>skip</strong></td><td>Not checked, and nothing is implied.</td></tr></tbody></table></div>`;
const EVID_CITE = 'Olorunfemi, O., & Olusegun, P. (2026). Assay: Checking AI-written text against evidence, one question at a time (Technical report, version 1.0). Extrafemi Research. https://assay.extrafemi.com/paper/';
const evidencePage = doc('What counts as evidence', 'A verdict is only as good as what the text was compared with. This page says exactly what Assay counts as evidence, why, and which sources it uses, so that anyone can disagree with a verdict by opening the same record.', sectioned(`
${md(`## 1. Why this page exists

A tool that says "verified" without saying *against what* is asking to be trusted blindly. Assay does not ask for that. Every verdict names the comparison it made, and this page is the definition behind those words.`)}
${md(`## 2. What counts as evidence

Assay uses "evidence" in a narrow sense. Something is evidence only if all four hold:

1. **A person could open and read it.** It is a record or a text, not a feeling. Anyone who disagrees with a verdict can open the same record.
2. **It comes from a source named on this page**, whose coverage and limits are stated, so the meaning of "found" and "not found" is knowable.
3. **It was fetched or supplied at the time of the check.** An old answer is only used when it is plainly marked stale.
4. **It can be compared with the text mechanically**, so that two people running the check get the same result.

**What does not count, anywhere in Assay:** a model's statement that a source exists or says something; a tag the model wrote (such as \`[[c3]]\`) before it has been checked against the claims you approved; a search engine's snippet; a link elsewhere in the same text; and the fact that a web page loads, which is evidence of liveness only and is reported as that. A model's judgement that a source *supports* a sentence is not evidence either: only a quotation it points to can be, and only once that quotation has been found in the source.

**Why these rules.** The documented harms from AI-written text share one pattern: something plausible was accepted because nothing it could be compared with was looked at. Four conditions make the comparison contestable (open it yourself), bounded (the source's limits are written down), fresh, and repeatable.`)}
${md(`## 3. Evidence, check by check`)}
${evidTable}
${md(`## 4. The sources`)}
<p>Assay is not only for academic work. Its checks came from tools that lean on central-bank bulletins, statistics offices, regulatory filings, industry analysts and the financial press as much as on papers, and the table says which kind each source is. Where a source has an open interface, Assay can look it up itself. Where it has none, the evidence is the page, which the links check confirms and your tier policy ranks, or a figure a person read off it and seeded. These are all the places Assay ever sends a request, apart from the addresses in a text you ask its link checker to check. It does not add to this list by itself: a new source is a new thing whose answers are believed, so adding one is a decision for a person (see section 8). The self-test column is the work each source must be able to find before its "not found" is believed.</p>
${sourcesTable}
${md(`## 5. Source quality: the tiers behind the gate

The gate judges how a claim is *sourced*, not whether it is true. Sources are ranked by tier, from a policy that you supply (Assay ships only a small neutral default).`)}
${tierTable}
${md(`A rule says which claims need stronger backing, chosen by label *or* by what the text reads like, so a wrong label does not dodge it, and satisfied by alternatives counted over *different sites* ("one authority, or two news sources"). Nobody, including the claim's author, can raise an unlisted domain above tier 3 by saying so.`)}
${md(`## 6. How a verdict is reached

Every item in every check gets one bucket and a sentence in plain words.`)}
${bucketTable}
${md(`The rule that matters most: **"could not look" is never "not found."** If a source is throttled, down, or answers in a shape it does not normally use, the result is *check* ("this says nothing about the citation"), never *failed*.`)}
${md(`## 7. How the safeguards work, and what they do not do

Assay is only as trustworthy as its safeguards, so be clear about what they are:

- **They regulate themselves while Assay runs.** A failing or throttled source is left alone and probed later; a changed reply is treated as an outage; a source that cannot find a work it must know has its "not found" discarded; an earlier answer is served, marked stale, when sources are down.
- **They do not update themselves.** Nothing in the running library notices that a source has permanently renamed a field or retired the work used as its self-test. In those cases Assay fails safe (the source is treated as unreliable and its answers are discarded) but does not repair itself, and a source that stays broken quietly reduces coverage.
- **Something outside the library notices.** \`assay health\` asks every built-in source for a work it must know, and a scheduled job in the repository runs it every week and opens an issue when one answers wrongly. That is monitoring, not repair: a person still has to fix the source, and a weekly check can miss a change for up to a week.

Self-regulating, then, not self-updating. The [technical paper](/paper/) sets out the mechanisms and their failure modes.`)}
${md(`## 8. Adding your own source

You can add a source; Assay will not add one to itself. A library that adopted sources automatically could be pointed at a poisoned one, and would change which hosts it contacts without anyone deciding to. A source you add inherits the same safeguards: its replies are shape-checked, its "not found" is not believed until it passes its self-test, and a failing source is left alone.

It can be a university repository, but just as well a central bank's data portal, a statistics office, a regulator's register, a company-filings API, a news API, or your own first-party records. You can describe one with data, for any service that answers JSON over https: \`jsonSource\` for citations, \`jsonValueSource\` for statistics. It must have a fixed host and a self-test work, or Assay refuses it. A citation source looks like this:`)}
<pre><code>${esc(`import { createAssay, defaultSources, jsonSource } from '@extrafemi-ai/assay';

const myIndex = jsonSource({
  name: 'My Institution Repository',
  url: 'https://repo.example.org/api/search?title={title}&author={surname}',
  results: 'data.items',
  fields: { title: 'name', authors: 'writers', year: 'meta.year', doi: 'ids.doi' },
  authorName: 'fullName',
  canary: { title: 'A work this repository certainly holds', surname: 'Surname', authors: ['Surname'] },
});
const assay = createAssay({ sources: [...defaultSources, myIndex] });`)}</code></pre>
${md(`Or implement the \`SearchSource\` or \`ValueSource\` interface in code, or supply figures you checked yourself with \`seededSource\`. For sources with no interface at all, rank them with the gate: [\`examples/gate-policy-markets-and-trade.mjs\`](https://github.com/obasaolorunfemi-ai/assay/blob/main/examples/gate-policy-markets-and-trade.mjs) is a ready-made policy for markets, energy, trade and food-security claims. To add a source to Assay itself, open a pull request with the source, a fixture recorded from the real service, a self-test work, and a note saying whether it was verified live. The [reference](/checks/) has the details.`)}
${md(`## 9. Known limitations

- **Evidence that something exists is not evidence that it says what the sentence claims.** A verified citation can still be attached to a false claim. The support check reaches toward this, but only as far as a model's reading plus a quotation found in the source.
- **Coverage has gaps.** Books, reports, grey literature and non-English work are thinly indexed, so a real work can come back "not verified". That is why Assay says "not verified", never "invented".
- **Sources can be wrong.** A bibliographic database with an error will pass it on.
- **"No notice recorded" is not proof.** For retractions, notices arrive late and from several places.
- **The labelled sample is small.** Thirty hand-labelled citations are not a benchmark, and no accuracy figure is claimed. See [what Assay cannot do](/limits/).`)}
${md(`## 10. Citing Assay, and the licence

Assay is free and open source under the MIT licence. To cite the method:`)}
<blockquote class="cite">${esc(EVID_CITE)}</blockquote>
${md(`## 11. Corrections

If a source is described wrongly, a limit is missing, or a definition here does not match what Assay does, open an issue on [GitHub](${GH}). This page is generated in part from the code: the self-test works in section 4 are read from the sources themselves.`)}
`), '', '', '', { after: RELEASED + finder('this page', 'sections') });

/* ---------- the disclaimer ---------- */
const disclaimerPage = doc('Disclaimer', 'Please read this before you rely on anything on this site or in Assay. Last updated 4 November 2026.', md(`## Not advice

Assay, this website and everything on it are provided for information. Nothing here is legal, financial, medical, academic or other professional advice, and no professional relationship is created by using Assay or reading this site. If a decision matters, take advice from a qualified person who knows your circumstances.

## Results can be wrong

Assay compares text with the sources described on the [evidence page](/evidence/). It can be wrong in both directions: a real work can come back "not verified" because a source does not hold it, and an invented claim can pass because a matching record exists. "Verified" means only that a matching record exists; it does not mean a statement is true, that a source says what a sentence claims, or that a document is fit to publish, file or submit. A source that is down, throttled or changed can give an incomplete answer, and Assay reports those as "check", not as a finding. Read [what Assay cannot do](/limits/).

## You are responsible for what you publish

Assay is an aid to a person who decides. You remain responsible for checking anything before you publish, file, submit, sell or rely on it, including every item Assay marks as fine. Do not use Assay as the only check on material where an error could cause harm, loss or legal consequences.

## No warranty

Assay is released under the MIT licence and is provided "as is", without warranty of any kind, express or implied, including warranties of merchantability, fitness for a particular purpose, accuracy, availability and non-infringement. The authors do not warrant that Assay, its sources or this website will be uninterrupted, error-free or secure.

## Limitation of liability

To the fullest extent permitted by law, the authors and Extrafemi Labs and Extrafemi Research are not liable for any loss or damage of any kind, direct or indirect, including loss of money, profit, data, reputation or opportunity, or for any claim by a third party, arising from the use of, or inability to use, Assay or this site, or from reliance on any result or content. Nothing here excludes or limits liability that cannot be excluded or limited by law.

## Third-party services and data

Assay can query services run by others, including CrossRef, OpenAlex, Open Library, PubMed, Semantic Scholar, the DOI registries, the World Bank, the IMF, Eurostat and CourtListener. Those services have their own terms, limits and accuracy, and are outside our control. Names of services, organisations and products belong to their owners and are used only to say what Assay talks to; their use does not mean affiliation with, or endorsement by, anyone named. If you use Assay, you are responsible for following those services' terms.

## The cases page

The [cases page](/cases/) describes publicly reported court decisions, tribunal decisions, studies and press reports, each with its sources, to illustrate what can go wrong with AI-written text. Figures and statements are as reported in those sources, which we did not independently verify beyond what is stated, and the page is not a finding about the conduct of any person or organisation. Where a source is secondary we say so. If you believe something on that page is inaccurate or unfair, please tell us through the issue tracker below and we will review and correct it promptly.

## Your text and your data

The checks that compare text with material you supply run on your own device or server and make no requests. The research search, if you call it, sends your claim to OpenAlex, or key words from it to Europe PMC. The citation check sends the author names, title, year and link of each citation, and the retraction, value and link checks send DOIs, search terms or addresses, to the services they query, as the documentation states. The legal check sends the text you give it to CourtListener, and a model you supply to the support check will receive whatever you send it. Do not send confidential or personal text anywhere you would not otherwise send it. The offline demonstration on this site sends nothing: its security policy does not allow the page to make a request. Assay itself sends no usage data. An app that chooses to can share a handful of counts (how many items were checked and how many were ok, to check or failed, per check) with the public counter shown on the home page: no text, no names, no identifiers, and the counter keeps no address. That counter is self-reported and not verified.

## Changes and corrections

We may change this site, Assay and this disclaimer at any time. Please report errors, or anything here that seems wrong, to the project's issue tracker on [GitHub](${GH}).

## About this page

This page is a good-faith plain-language statement of the limits of the project, written by its authors. It is not itself legal advice and may not suit your circumstances; if you rely on Assay in a regulated or high-stakes setting, have a lawyer review how you use it.`));

const notFound = `<main class="col notfound" id="main"><span class="tag">404</span><h1>That page isn't here.</h1><p>Try the checks, or go back to the start.</p><div class="actions"><a class="pill solid" href="/">Back to Assay</a><a class="pill" href="/checks/">The checks</a></div></main>`;

/* ---------- write everything ---------- */
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const put = (path, html) => {
  const file = path === '404' ? join(out, '404.html') : join(out, path, 'index.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
};
put('', page({ path: '/', key: 'home', title: 'Assay: catch what AI made up', desc: 'Finds invented citations, quotes that are not in the source, and numbers nobody gave the AI. Free, open source, and the checks on your own text run in your browser.', body: home, scripts: `\n<script src="/anim.js?v=${V8}" defer></script>\n<script src="/counter.js?v=${V8}" defer></script>\n<script src="/slides.js?v=${V8}" defer></script>` }));
put('start', page({ path: '/start/', key: 'start', title: 'Get started · Assay', desc: 'Install Assay and run the check that fits: citations, quotes, figures, the source gate or grounding.', body: startPage }));
put('paper', page({ path: '/paper/', key: 'paper', title: 'Technical paper · Assay', desc: 'How Assay works, how it fails and where it stops: design, self-healing, limits, security and changelog.', body: paperPage }));
put('evidence', page({ path: '/evidence/', key: 'evidence', title: 'What counts as evidence · Assay', desc: 'What Assay counts as evidence, why, and which sources it uses, check by check, with the self-tests and limits of each source.', body: evidencePage, scripts: `\n<script src="/search.js?v=${V8}" defer></script>` }));
put('disclaimer', page({ path: '/disclaimer/', key: 'disclaimer', title: 'Disclaimer · Assay', desc: 'Limits of Assay and this site: not advice, results can be wrong, no warranty, third-party data, and how to report a correction.', body: disclaimerPage }));
put('checks', page({ path: '/checks/', key: 'checks', title: 'Reference · Assay', desc: 'Citations, quotes, figures, the source-tier gate, grounding, values and links: what each compares the text with, every option and every status.', body: checksPage, scripts: `\n<script src="/search.js?v=${V8}" defer></script>` }));
put('cases', page({ path: '/cases/', key: 'cases', title: 'When AI made things up · Assay', desc: 'Documented cases where AI-written text was wrong and cost real money or standing, and whether Assay would have caught each one.', body: casesPage, scripts: `\n<script src="/search.js?v=${V8}" defer></script>` }));
put('try', page({ path: '/try/', key: 'try', title: 'Try it · Assay', desc: 'Run the offline checks (quotes, figures, grounding) in your browser. Nothing leaves the page.', body: tryPage, scripts: `\n<script type="module" src="/demo.js?v=${V8}"></script>` }));
put('self-healing', page({ path: '/self-healing/', key: 'heal', title: 'Self-healing · Assay', desc: 'How Assay keeps checking when its free sources throttle, change shape or go down, without turning an outage into an accusation.', body: healPage }));
put('limits', page({ path: '/limits/', key: 'limits', title: 'What it cannot do · Assay', desc: 'Where Assay falls short: it proves a source exists, not that it says what the sentence claims.', body: limitsPage }));
put('security', page({ path: '/security/', key: 'security', title: 'Security · Assay', desc: 'How Assay is published and protected, and what its link checker guarantees against server-side request forgery.', body: securityPage }));
put('changelog', page({ path: '/changelog/', key: 'changelog', title: 'Changelog · Assay', desc: 'What changed in each Assay release.', body: changelogPage, scripts: `\n<script src="/search.js?v=${V8}" defer></script>` }));
put('404', page({ path: '404', key: '', title: 'Not found · Assay', desc: 'Page not found.', body: notFound, noindex: true }));

for (const f of ['theme.js', 'menu.js', 'demo.js', 'anim.js', 'counter.js', 'motion.js', 'slides.js', 'search.js', 'favicon.svg', 'extrafemi-labs-lockup-light.png', 'extrafemi-labs-lockup-dark.png', '_headers', 'robots.txt', 'assay-share-card-1200x630.png']) copyFileSync(join(src, f), join(out, f));
writeFileSync(join(out, 'style.css'), readFileSync(join(src, 'style.css'), 'utf8') + '\n' + animCss);
cpSync(join(src, 'fonts'), join(out, 'fonts'), { recursive: true });

// The in-browser tools import the real offline modules. Copy exactly those and what they import.
const need = new Set();
const walk = (f) => {
  if (need.has(f)) return;
  need.add(f);
  const code = readFileSync(join(root, 'dist', f), 'utf8');
  for (const m of code.matchAll(/from '\.\/([^']+\.js)'/g)) walk(m[1]);
};
['quotes.js', 'figures.js', 'grounding.js'].forEach(walk);
for (const f of need) {
  assert.ok(!/(http|netguard|liveness|sources|check|health)\.js$/.test(f), `the browser tools must not pull in ${f}`);
  mkdirSync(join(out, 'lib'), { recursive: true });
  copyFileSync(join(root, 'dist', f), join(out, 'lib', f));
}

const urls = ['/', '/cases/', '/try/', '/start/', '/evidence/', '/checks/', '/paper/', '/disclaimer/', '/self-healing/', '/limits/', '/security/', '/changelog/'];
writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${SITE}${u}</loc><lastmod>${SITE_UPDATED}</lastmod></url>`).join('\n')}\n</urlset>\n`);
writeFileSync(join(out, 'llms.txt'), `# Assay\n\n> Checks AI-written text against evidence. A set of separate checks (citations, quotes, figures, gate, grounding, values, links), each saying what it compared the text with. npm: ${pkg.name}. MIT.\n\n- [What counts as evidence](${SITE}/evidence/): what Assay counts as evidence, why, and which sources\n- [Disclaimer](${SITE}/disclaimer/): limits of Assay and this site\n- [When AI made things up](${SITE}/cases/): documented cases and whether Assay would have caught each\n- [Get started](${SITE}/start/): install and recipes\n- [Reference](${SITE}/checks/): every check, option and status\n- [Self-healing](${SITE}/self-healing/): how it avoids accusing when a source is down\n- [Limits](${SITE}/limits/): what it cannot do\n- [Security](${SITE}/security/): publishing, protections, link-checker threat model\n- [Changelog](${SITE}/changelog/)\n- [Source](${GH})\n- [Full text](${SITE}/llms-full.txt)\n`);
writeFileSync(join(out, 'llms-full.txt'), `${readme}\n\n---\n\n${readFileSync(join(root, 'SECURITY.md'), 'utf8')}`);
console.log(`site built: ${urls.length + 1} pages, ${need.size} library files for the browser tools, v=${V8}`);
