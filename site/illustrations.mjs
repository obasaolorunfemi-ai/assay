// One small animated scene for each check, drawn as inline SVG. The page's content-security policy allows no inline styles or scripts,
// so every look and every movement is a class defined in style.css or in the generated animation sheet below (animCss).
// Elements that appear in turn carry a start time as a class (t10 = 10% into the 9-second loop); the keyframes for each start time are generated.
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const T = (x, y, t, cls = 'tx') => `<text class="${cls}" x="${x}" y="${y}">${esc(t)}</text>`;
const svg = (label, body) => `<svg class="ill" viewBox="0 0 320 190" role="img" aria-label="${esc(label)}"><g aria-hidden="true">${body}</g></svg>`;
const stamp = (t, x, y, w, text, ok) => { const k = ok === 'warn' ? ['warnbg', 'warntx'] : ok ? ['okbg', 'oktx'] : ['badbg', 'badtx']; return `<g class="pop t${t}"><rect class="${k[0]}" x="${x}" y="${y}" width="${w}" height="26" rx="13"/>${T(x + w / 2, y + 17.5, text, `tx c ${k[1]}`)}</g>`; };

export const ILL = {
  citations: svg('A citation card is looked up in three public record collections, and a found stamp appears.', `
    <rect class="pane" x="12" y="52" width="122" height="70" rx="9"/>
    ${T(24, 76, 'Rose, 1985', 'tx b')}${T(24, 94, '“Sick individuals and', 'tx s')}${T(24, 106, 'sick populations”', 'tx s')}
    <rect class="pane2" x="200" y="22" width="108" height="34" rx="8"/>${T(254, 43, 'CrossRef', 'tx c')}
    <rect class="pane2" x="200" y="72" width="108" height="34" rx="8"/>${T(254, 93, 'OpenAlex', 'tx c')}
    <rect class="pane2" x="200" y="122" width="108" height="34" rx="8"/>${T(254, 143, 'Open Library', 'tx c')}
    <path class="draw t8 line" pathLength="1" d="M134 87 C168 87 168 39 200 39"/>
    <path class="draw t16 line" pathLength="1" d="M134 87 L200 89"/>
    <path class="draw t24 line" pathLength="1" d="M134 87 C168 87 168 139 200 139"/>
    ${stamp(42, 26, 134, 94, '✓ A record exists', true)}`),

  citationsMissing: svg('A citation card is looked up in three public record collections, none of them holds it, and it is marked as having no record.', `
    <rect class="pane" x="12" y="52" width="122" height="70" rx="9"/>
    ${T(24, 76, 'Smith, 2021', 'tx b')}${T(24, 94, '“A title the author', 'tx s')}${T(24, 106, 'never wrote”', 'tx s')}
    <rect class="pane2" x="200" y="22" width="108" height="34" rx="8"/>${T(248, 43, 'CrossRef', 'tx c')}
    <rect class="pane2" x="200" y="72" width="108" height="34" rx="8"/>${T(248, 93, 'OpenAlex', 'tx c')}
    <rect class="pane2" x="200" y="122" width="108" height="34" rx="8"/>${T(248, 143, 'Open Library', 'tx c')}
    <path class="draw t8 line bad" pathLength="1" d="M134 87 C168 87 168 39 200 39"/>
    <path class="draw t16 line bad" pathLength="1" d="M134 87 L200 89"/>
    <path class="draw t24 line bad" pathLength="1" d="M134 87 C168 87 168 139 200 139"/>
    ${T(295, 44, '✕', 'tx c badtx pop t20')}${T(295, 94, '✕', 'tx c badtx pop t28')}${T(295, 144, '✕', 'tx c badtx pop t36')}
    ${stamp(48, 24, 134, 98, '✕ No record', false)}`),

  quotes: svg('A search bar sweeps down a source text looking for a quote, finds nothing, and the quote is marked not in the text.', `
    <rect class="pane" x="12" y="14" width="190" height="162" rx="9"/>
    ${[[160, 32], [150, 52], [168, 72], [118, 92], [156, 112], [140, 132], [96, 152]].map(([w, y]) => `<rect class="ln" x="26" y="${y}" width="${w}" height="7" rx="3.5"/>`).join('')}
    <rect class="scan" x="18" y="26" width="178" height="18" rx="5"/>
    <rect class="pane2" x="214" y="58" width="96" height="52" rx="9"/>
    ${T(262, 79, '“Relocation is', 'tx s c')}${T(262, 92, 'available for', 'tx s c')}${T(262, 105, 'all staff”', 'tx s c')}
    ${stamp(64, 214, 122, 96, '✕ Not in the text', false)}`),

  figures: svg('Numbers in a draft are matched to numbers in your materials; the one with no match is flagged.', `
    <rect class="pane" x="12" y="12" width="108" height="166" rx="9"/>${T(66, 30, 'Your draft', 'tx s c')}
    <rect class="chip" x="24" y="40" width="84" height="30" rx="8"/>${T(66, 60, '5,000', 'tx c b')}
    <rect class="chip" x="24" y="86" width="84" height="30" rx="8"/>${T(66, 106, '40%', 'tx c b')}
    <rect class="chip" x="24" y="132" width="84" height="30" rx="8"/>${T(66, 152, 'three', 'tx c b')}
    <rect class="pane2" x="200" y="12" width="108" height="166" rx="9"/>${T(254, 30, 'Your materials', 'tx s c')}
    <rect class="chip" x="212" y="86" width="84" height="30" rx="8"/>${T(254, 106, '40%', 'tx c b')}
    <rect class="chip" x="212" y="132" width="84" height="30" rx="8"/>${T(254, 152, 'three', 'tx c b')}
    <path class="draw t12 line" pathLength="1" d="M108 101 L212 101"/>
    <path class="draw t24 line" pathLength="1" d="M108 147 L212 147"/>
    <g class="pop t44"><rect class="alert" x="21" y="37" width="90" height="36" rx="10"/><circle class="badbg" cx="108" cy="40" r="11"/>${T(108, 45, '✕', 'tx c badtx')}</g>
    ${T(160, 82, 'no match', 'tx s c badtx pop t48')}`),

  names: svg('Names in a draft are matched to the names in your materials; an organisation with no match is flagged.', `
    <rect class="pane" x="12" y="12" width="108" height="166" rx="9"/>${T(66, 30, 'Your draft', 'tx s c')}
    <rect class="chip" x="24" y="40" width="84" height="30" rx="8"/>${T(66, 60, 'Oneremit', 'tx c b')}
    <rect class="chip" x="24" y="86" width="84" height="30" rx="8"/>${T(66, 106, 'Acme Capital', 'tx c b')}
    <rect class="chip" x="24" y="132" width="84" height="30" rx="8"/>${T(66, 152, 'Lagos', 'tx c b')}
    <rect class="pane2" x="200" y="12" width="108" height="166" rx="9"/>${T(254, 30, 'Your materials', 'tx s c')}
    <rect class="chip" x="212" y="40" width="84" height="30" rx="8"/>${T(254, 60, 'Oneremit', 'tx c b')}
    <rect class="chip" x="212" y="132" width="84" height="30" rx="8"/>${T(254, 152, 'Lagos', 'tx c b')}
    <path class="draw t12 line" pathLength="1" d="M108 55 L212 55"/>
    <path class="draw t24 line" pathLength="1" d="M108 147 L212 147"/>
    <g class="pop t44"><rect class="alert" x="21" y="83" width="90" height="36" rx="10"/><circle class="badbg" cx="108" cy="86" r="11"/>${T(108, 91, '✕', 'tx c badtx')}</g>
    ${T(160, 128, 'no match', 'tx s c badtx pop t48')}`),

  claims: svg('A leadership word is backed by a matching word in your materials; an embellishment with no match is flagged.', `
    <rect class="pane" x="12" y="12" width="108" height="166" rx="9"/>${T(66, 30, 'Your draft', 'tx s c')}
    <rect class="chip" x="24" y="40" width="84" height="30" rx="8"/>${T(66, 60, 'led', 'tx c b')}
    <rect class="chip" x="24" y="86" width="84" height="30" rx="8"/>${T(66, 106, 'large', 'tx c b')}
    <rect class="chip" x="24" y="132" width="84" height="30" rx="8"/>${T(66, 152, 'team', 'tx c b')}
    <rect class="pane2" x="200" y="12" width="108" height="166" rx="9"/>${T(254, 30, 'Your materials', 'tx s c')}
    <rect class="chip" x="212" y="40" width="84" height="30" rx="8"/>${T(254, 60, 'managed', 'tx c b')}
    <rect class="chip" x="212" y="132" width="84" height="30" rx="8"/>${T(254, 152, 'team', 'tx c b')}
    <path class="draw t12 line" pathLength="1" d="M108 55 L212 55"/>
    <path class="draw t24 line" pathLength="1" d="M108 147 L212 147"/>
    <g class="pop t44"><rect class="alert" x="21" y="83" width="90" height="36" rx="10"/><circle class="badbg" cx="108" cy="86" r="11"/>${T(108, 91, '✕', 'tx c badtx')}</g>
    ${T(160, 128, 'never said', 'tx s c badtx pop t48')}`),

  references: svg('Sources named in a draft are looked for in your materials; a study nobody supplied is flagged.', `
    <rect class="pane" x="12" y="12" width="108" height="166" rx="9"/>${T(66, 30, 'Your draft', 'tx s c')}
    <rect class="chip" x="24" y="40" width="84" height="30" rx="8"/>${T(66, 60, 'World Bank', 'tx c b')}
    <rect class="chip" x="24" y="86" width="84" height="30" rx="8"/>${T(66, 106, 'Smith, 2020', 'tx c b')}
    <rect class="chip" x="24" y="132" width="84" height="30" rx="8"/>${T(66, 152, 'studies show', 'tx c b')}
    <rect class="pane2" x="200" y="12" width="108" height="166" rx="9"/>${T(254, 30, 'Your materials', 'tx s c')}
    <rect class="chip" x="212" y="40" width="84" height="30" rx="8"/>${T(254, 60, 'World Bank', 'tx c b')}
    <path class="draw t12 line" pathLength="1" d="M108 55 L212 55"/>
    <g class="pop t34"><rect class="alert" x="21" y="83" width="90" height="36" rx="10"/><circle class="badbg" cx="108" cy="86" r="11"/>${T(108, 91, '✕', 'tx c badtx')}</g>
    <g class="pop t48"><rect class="alert" x="21" y="129" width="90" height="36" rx="10"/><circle class="badbg" cx="108" cy="132" r="11"/>${T(108, 137, '✕', 'tx c badtx')}</g>
    ${T(254, 104, 'not supplied', 'tx s c badtx pop t38')}`),

  provenance: svg('A link in a draft is looked for in the text the model was shown; the link that was never in it is flagged.', `
    <rect class="pane" x="12" y="12" width="124" height="166" rx="9"/>${T(74, 30, 'The draft', 'tx s c')}
    <rect class="chip" x="22" y="48" width="104" height="30" rx="8"/>${T(74, 68, 'worldbank.org', 'tx c b')}
    <rect class="chip" x="22" y="108" width="104" height="30" rx="8"/>${T(74, 128, 'imf.org/…2024', 'tx c b')}
    <rect class="pane2" x="184" y="12" width="124" height="166" rx="9"/>${T(246, 30, 'Shown to the model', 'tx s c')}
    <rect class="chip" x="194" y="48" width="104" height="30" rx="8"/>${T(246, 68, 'worldbank.org', 'tx c b')}
    <path class="draw t12 line" pathLength="1" d="M126 63 L194 63"/>
    <g class="pop t40"><rect class="alert" x="19" y="105" width="110" height="36" rx="10"/><circle class="badbg" cx="126" cy="108" r="11"/>${T(126, 113, '✕', 'tx c badtx')}</g>
    ${T(246, 128, 'never shown', 'tx s c badtx pop t44')}`),

  sourcelist: svg('The model\'s own Sources list is thrown away and the real one is built from the claims the draft cites.', `
    <rect class="pane" x="12" y="12" width="130" height="166" rx="9"/>${T(77, 30, 'Model\'s Sources', 'tx s c')}
    <rect class="chip" x="22" y="48" width="110" height="30" rx="8"/>${T(77, 68, 'IMF, Informal…', 'tx c b')}
    <rect class="chip" x="22" y="92" width="110" height="30" rx="8"/>${T(77, 112, 'World Bank, data', 'tx c b')}
    <path class="draw t10 line" pathLength="1" d="M28 63 L126 63"/>
    <path class="draw t18 line" pathLength="1" d="M28 107 L126 107"/>
    <g class="pop t30"><rect class="alert" x="19" y="138" width="116" height="30" rx="10"/>${T(77, 158, 'thrown away', 'tx s c badtx')}</g>
    <rect class="pane2" x="178" y="12" width="130" height="166" rx="9"/>${T(243, 30, 'Built from claims', 'tx s c')}
    <rect class="chip" x="188" y="48" width="110" height="30" rx="8"/>${T(243, 68, 'World Bank, data', 'tx c b')}
    ${stamp(46, 188, 100, 110, '✓ approved', true)}`),

  attributions: svg('Lines that name a CV, a quote or a titled person are read against your material; a CV nobody wrote is flagged.', `
    <rect class="pane" x="12" y="12" width="124" height="166" rx="9"/>${T(74, 30, 'The draft', 'tx s c')}
    <rect class="chip" x="22" y="48" width="104" height="30" rx="8"/>${T(74, 68, 'Dr Obi’s CV', 'tx c b')}
    <rect class="chip" x="22" y="108" width="104" height="30" rx="8"/>${T(74, 128, 'reserve desk', 'tx c b')}
    <rect class="pane2" x="184" y="12" width="124" height="166" rx="9"/>${T(246, 30, 'Your material', 'tx s c')}
    <rect class="chip" x="194" y="108" width="104" height="30" rx="8"/>${T(246, 128, 'reserve desk', 'tx c b')}
    <path class="draw t12 line" pathLength="1" d="M126 123 L194 123"/>
    <g class="pop t40"><rect class="alert" x="19" y="45" width="110" height="36" rx="10"/><circle class="badbg" cx="126" cy="48" r="11"/>${T(126, 53, '✕', 'tx c badtx')}</g>
    ${T(246, 66, 'no CV, no Dr Obi', 'tx s c badtx pop t44')}`),

  own: svg('A citation is looked up in your own CV, profile and letters first, found there, and never sent to a public index.', `
    <rect class="pane" x="12" y="52" width="122" height="70" rx="9"/>
    ${T(24, 76, 'Okafor, 2019', 'tx b')}${T(24, 94, '“Mobile payments and', 'tx s')}${T(24, 106, 'informal merchants”', 'tx s')}
    <rect class="pane2" x="196" y="30" width="112" height="46" rx="8"/>${T(252, 50, 'Your CV, profile', 'tx s c')}${T(252, 66, 'and letters', 'tx s c')}
    <rect class="pane2" x="196" y="104" width="112" height="46" rx="8" opacity=".45"/>${T(252, 124, 'Public indexes', 'tx s c')}${T(252, 140, 'not asked', 'tx s c')}
    <path class="draw t8 line" pathLength="1" d="M134 87 C165 87 165 53 196 53"/>
    ${stamp(36, 26, 134, 100, '✓ Found, no request', true)}`),

  draft: svg('A draft is held to figures, names, references and claims at once, and everything the materials do not back is listed.', `
    <rect class="pane" x="12" y="12" width="132" height="166" rx="9"/>${T(78, 30, 'Your draft', 'tx s c')}
    ${T(24, 54, 'Led a large team of 50', 'tx s')}${T(24, 72, 'at Acme Capital, as', 'tx s')}${T(24, 90, 'studies show.', 'tx s')}
    <rect class="pane2" x="168" y="12" width="140" height="166" rx="9"/>${T(238, 30, 'Not backed by materials', 'tx s c')}
    ${stamp(14, 178, 40, 124, '✕ figure 50', false)}${stamp(30, 178, 76, 124, '✕ name Acme', false)}${stamp(46, 178, 112, 124, '✕ claim large', false)}${stamp(62, 178, 148, 124, '✕ source studies', false)}
    <path class="draw t8 line" pathLength="1" d="M144 70 L168 70"/>`),

  gate: svg('A claim backed only by press coverage tries to move up to the specialist tier, is held back, and is dropped.', `
    ${['0 · your own data', '1 · an authority', '2 · a specialist', '3 · the press', '4 · an aggregator'].map((l, i) => `<rect class="${i < 3 ? 'pane2' : 'pane'}" x="14" y="${14 + i * 32}" width="176" height="26" rx="7"/>${T(26, 31 + i * 32, l, i === 3 ? 'tx b' : 'tx')}`).join('')}
    <rect class="zone" x="9" y="9" width="186" height="100" rx="11"/>
    ${T(204, 36, 'A loss estimate', 'tx s')}${T(204, 49, 'needs a source in', 'tx s')}${T(204, 62, 'the dashed box.', 'tx s')}
    <g class="bump"><circle class="token" cx="170" cy="123" r="8"/></g>
    ${stamp(46, 196, 128, 116, '✕ Dropped', false)}`),

  grounding: svg('A line tagged c1 is traced back to the approved fact c1; the two figures differ, so the line is flagged.', `
    <rect class="pane2" x="12" y="12" width="296" height="52" rx="9"/>
    <text class="tx" x="24" y="34">c1 · The official rate averaged <tspan class="hot">₦645.19</tspan> in 2023.</text>
    ${T(24, 54, 'an approved fact', 'tx s')}
    <rect class="pane" x="12" y="116" width="296" height="60" rx="9"/>
    <text class="tx" x="24" y="144">The rate moved to <tspan class="hot">₦425</tspan> in 2023.</text>
    <rect class="chip" x="236" y="130" width="60" height="26" rx="8"/>${T(266, 147, '[[c1]]', 'tx c b')}
    <path class="draw t12 line" pathLength="1" d="M266 130 L266 64"/>
    ${stamp(46, 20, 78, 140, '≠ Figures differ', false)}`),

  values: svg('A bar chart by year; a claim of 25 billion dollars sits above the source figure of 19.5 billion for 2023.', `
    <path class="axis" d="M16 160 H190"/>
    ${[[24, 58], [58, 70], [92, 52], [126, 82]].map(([x, h]) => `<rect class="bar grow" x="${x}" y="${160 - h}" width="24" height="${h}" rx="3"/>`).join('')}
    <rect class="bar hot grow" x="160" y="68" width="24" height="92" rx="3"/>${T(172, 176, '2023', 'tx s c')}
    <path class="draw t34 line bad" pathLength="1" d="M150 38 H196"/>
    ${T(208, 42, 'Claim: $25bn', 'tx b badtx pop t38')}
    ${T(208, 108, 'World Bank:', 'tx s pop t46')}${T(208, 122, '$19.5bn', 'tx b pop t46')}
    ${stamp(56, 200, 134, 110, '✕ Wrong for 2023', false)}`),

  links: svg('One web address reaches a public page and is marked live; a second address that points into a private network is refused before any request is made.', `
    <rect class="chip" x="12" y="20" width="132" height="28" rx="8"/>${T(78, 38, 'example.com/paper.pdf', 'tx s c')}
    <path class="draw t8 line" pathLength="1" d="M144 34 H214"/>
    <circle class="globe" cx="244" cy="34" r="22"/><ellipse class="globe" cx="244" cy="34" rx="9" ry="22"/><path class="globe" d="M222 34 H266"/>
    ${stamp(20, 214, 60, 60, '✓ live', true)}
    <rect class="chip" x="12" y="112" width="132" height="28" rx="8"/>${T(78, 130, '169.254.169.254/…', 'tx s c')}
    <path class="draw t42 line bad" pathLength="1" d="M144 126 H178"/>
    <path class="shield pop t50" d="M184 108 l16 6 v16 c0 11 -8 18 -16 21 c-8 -3 -16 -10 -16 -21 v-16z"/>
    <rect class="pane2" x="226" y="106" width="82" height="40" rx="8"/>${T(267, 130, 'your network', 'tx s c')}
    ${stamp(60, 150, 154, 160, '✕ Refused, nothing sent', false)}`),
  support: svg('A judge points at a sentence in the source to back a claim; Assay finds that exact sentence in the source and asks a person to confirm the reading.', `
    <rect class="pane" x="12" y="14" width="170" height="162" rx="9"/>
    ${[[140, 32], [128, 52], [146, 72], [100, 92], [136, 112], [120, 132], [84, 152]].map(([w, y]) => `<rect class="ln" x="26" y="${y}" width="${w}" height="7" rx="3.5"/>`).join('')}
    <rect class="found pop t40" x="21" y="86" width="152" height="19" rx="5"/>
    <rect class="chip" x="200" y="20" width="108" height="40" rx="9"/>${T(254, 37, 'Claim', 'tx s c')}${T(254, 52, 'in the draft', 'tx b c')}
    <rect class="pane2 pop t12" x="200" y="74" width="108" height="42" rx="9"/>${T(254, 91, 'Judge: supports', 'tx s c pop t12')}${T(254, 105, 'quote: “…”', 'tx s c pop t12')}
    <path class="draw t28 line" pathLength="1" d="M200 96 C 150 96 150 96 124 96"/>
    ${stamp(56, 196, 130, 116, '≈ Person confirms', 'warn')}`),

  retractions: svg('A cited paper is looked up in Crossref and in Retraction Watch notices, and a retracted stamp appears.', `
    <rect class="pane" x="12" y="36" width="118" height="84" rx="9"/>
    ${T(24, 58, 'A cited paper', 'tx b')}${[[90, 70], [78, 82], [86, 94]].map(([w, y]) => `<rect class="ln" x="24" y="${y}" width="${w}" height="6" rx="3"/>`).join('')}${T(24, 112, 'DOI 10.xxxx/…', 'tx s')}
    <rect class="pane2" x="200" y="26" width="108" height="34" rx="8"/>${T(254, 47, 'Crossref', 'tx c')}
    <rect class="pane2" x="200" y="76" width="108" height="34" rx="8"/>${T(254, 97, 'Retraction Watch', 'tx c')}
    <path class="draw t8 line" pathLength="1" d="M130 70 C 164 70 164 43 200 43"/>
    <path class="draw t18 line" pathLength="1" d="M130 86 C 164 86 164 93 200 93"/>
    <g class="pop t34"><rect class="note" x="200" y="124" width="108" height="30" rx="8"/>${T(254, 143, 'notice on record', 'tx s c')}</g>
    ${stamp(50, 22, 134, 100, '✕ Retracted', false)}`),

  legal: svg('A case citation is looked up in CourtListener, which holds a different case under that citation, so it is marked as belonging to another case.', `
    <rect class="pane" x="12" y="46" width="128" height="70" rx="9"/>
    ${T(24, 70, 'Smith v. Jones', 'tx b')}${T(24, 88, '123 F.3d 456', 'tx s')}${T(24, 102, '(as written in the brief)', 'tx s')}
    <rect class="pane2" x="196" y="22" width="112" height="34" rx="8"/>${T(252, 43, 'CourtListener', 'tx c')}
    <path class="draw t8 line" pathLength="1" d="M140 76 C 170 76 170 39 196 39"/>
    <path class="draw t24 line" pathLength="1" d="M252 56 L252 82"/>
    <g class="pop t32"><rect class="chip" x="196" y="82" width="112" height="46" rx="9"/>${T(252, 100, 'holds under 123 F.3d 456:', 'tx s c')}${T(252, 117, 'Doe v. Roe', 'tx b c')}</g>
    ${stamp(52, 14, 138, 150, '✕ A different case', false)}`),

  none: svg('A claim with no source beside it: there is nothing to compare it with, so no check can say anything.', `
    <rect class="chip" x="12" y="52" width="136" height="70" rx="9"/>${T(80, 74, 'Claim in the text', 'tx s c')}${T(80, 92, 'a statement about', 'tx b c')}${T(80, 106, 'the world', 'tx b c')}
    <rect class="zone" x="190" y="52" width="118" height="70" rx="9"/>${T(249, 92, 'no source supplied', 'tx s c')}
    <path class="draw t12 line bad" pathLength="1" d="M148 87 L190 87"/>
    ${stamp(40, 56, 140, 200, '≈ Nothing to compare with', 'warn')}`),
};

/** Generated keyframes: one set per start time for the things that appear (pop) and the lines that draw. */
export const animCss = (() => {
  let c = '/* generated by site/illustrations.mjs */\n';
  for (let n = 0; n <= 75; n += 2) {
    c += `@keyframes pop-${n}{0%,${n}%{opacity:0;transform:scale(.85)}${n + 6}%{opacity:1;transform:scale(1)}90%{opacity:1;transform:scale(1)}98%,100%{opacity:0;transform:scale(1)}}\n`;
    c += `@keyframes draw-${n}{0%,${n}%{stroke-dashoffset:1;opacity:1}${n + 9}%{stroke-dashoffset:0;opacity:1}90%{stroke-dashoffset:0;opacity:1}98%,100%{stroke-dashoffset:0;opacity:0}}\n`;
    c += `.pop.t${n}{animation-name:pop-${n}}.draw.t${n}{animation-name:draw-${n}}\n`;
  }
  return c;
})();
