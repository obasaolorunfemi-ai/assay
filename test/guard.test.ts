import { describe, expect, it } from 'vitest';
import { citationRules, claimsBeforeTags, findUntagged, findUntaggedSources, isAnswer, stripToolCalls } from '../src/guard.js';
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
  it('are found when they are named with no year', () => {
    const cases: Array<[string, string]> = [
      ['Bongomin and Ntayi report that trust mediates the link between mobile money use and financial inclusion.', 'Bongomin and Ntayi'],
      ['However, Aker and Mbiti find that phones cut search costs.', 'Aker and Mbiti'],
      ['Jack, Suri and Townsend found that M-Pesa smooths risk.', 'Jack, Suri and Townsend'],
      ['Suri et al. show large effects.', 'Suri et al.'],
      ['According to Demirguc-Kunt and Klapper, access rose.', 'Demirguc-Kunt and Klapper'],
      ['A study by Munyegera reaches the same result.', 'Munyegera'],
      ['Stiglitz argues that information is costly.', 'Stiglitz'],
    ];
    for (const [text, who] of cases) expect([text, findUntagged(text)]).toEqual([text, [who]]);
  });
  it('are not seen in ordinary prose', () => {
    for (const text of [
      'Nigeria and Ghana report that inflation fell.', 'Supply and Demand show the same pattern.', 'Lagos argues for more buses.', 'Whetstone argues back through five stages.',
      'IAI argues that bracketing is impossible.', 'Economists and researchers note that costs fell.', 'Both find the same thing.', 'Released Dec 2026, under RFC 1918.',
    ]) expect([text, findUntagged(text)]).toEqual([text, []]);
  });
  it('are found when an organisation or nobody in particular is named', () => {
    const cases: Array<[string, string[]]> = [
      ['One study supports you: Bongomin and Ntayi report that trust mediates the link between mobile money use and financial inclusion. But the World Bank names affordability as a main constraint on internet use across Africa.', ['Bongomin and Ntayi', 'World Bank']],
      ['McKinsey found that 60% of firms struggle with credit.', ['McKinsey']],
      ["The World Bank's 2021 Findex shows 45% access.", ['World Bank']],
      ['According to the Central Bank of Nigeria, inclusion reached 64%.', ['Central Bank of Nigeria']],
      ['The Lagos Remittance Institute said fees doubled.', ['Lagos Remittance Institute']],
      ['Research shows most people distrust agents.', ['Research shows']],
      ['A 2021 report found that fees rose.', ['A 2021 report found']],
      ['One study supports you.', ['One study supports']],
      ['Studies show hubs fail. [Logical inference | no citation required]', ['Studies show']],
    ];
    for (const [text, want] of cases) expect([text, findUntagged(text)]).toEqual([text, want]);
    expect(findUntagged('Moniepoint found that agents matter.', { organisations: ['Moniepoint'] })).toEqual(['Moniepoint']);
  });
  it('give the whole name of an organisation, and read the verbs people use', () => {
    for (const [name, want] of [['Boston Consulting Group', 'Boston Consulting Group'], ['The World Bank', 'World Bank'], ['United Nations', 'United Nations'], ['Lagos Remittance Institute', 'Lagos Remittance Institute'], ['Acme Trading Company', 'Acme Trading Company']]) {
      expect([name, findUntagged(`${name} argues that fees are high.`)]).toEqual([name, [want]]);
    }
    for (const verb of ['say', 'says', 'said', 'warns', 'ranks', 'identifies', 'names']) {
      expect([verb, findUntagged(`Bongomin and Ntayi ${verb} that trust matters.`)]).toEqual([verb, ['Bongomin and Ntayi']]);
    }
    for (const verb of ['demonstrates', 'projects', 'supports', 'documents']) {
      expect([verb, findUntagged(`World Bank ${verb} that access is low.`)]).toEqual([verb, ['World Bank']]);
    }
    expect(findUntagged('The World Bank and IMF say that fees are high.')).toEqual(['World Bank and IMF']);
    expect(findUntagged('The IMF projects growth of 3% next year.')).toEqual(['IMF']);
  });
  it('say who is named', () => {
    expect(findUntaggedSources('Suri et al. disagree. McKinsey found that too. Research shows it. (Okonkwo, 2021).')).toEqual([
      { name: 'Suri et al.', kind: 'authors' }, { name: 'McKinsey', kind: 'organisation' }, { name: 'Research shows', kind: 'unnamed' }, { name: 'Okonkwo, 2021', kind: 'authors' },
    ]);
  });
  it('leaves organisations and studies alone where nothing is claimed or a tag is given', () => {
    for (const text of [
      'What evidence would change your mind about that?', 'Do you think the World Bank would say otherwise?', 'If research shows otherwise, would you move?', 'If research shows otherwise, move.',
      'The research shows a narrower claim.', 'Your data shows the same.', 'According to your brief, the hub opens in May.', 'No study shows that.', 'The Commission said it would.', 'The Bank said it would.', 'Our Group argues that fees are high.', 'World Bank projects in Lagos support schools.', 'Kemi and Tunde said they would come.', 'Adam and Eve named their son.', 'A real WHO report did that.', 'Drafts lean on “studies show” and "research shows".',
      'The World Bank is a lender.', 'UNICEF supports schools.', 'A study you could run would show it.', 'Supply and demand show different things here.',
      'The World Bank reports 64% inclusion. [World Bank, 2023, "Findex" | World Bank | URL: https://example.org/x]',
      'Research shows agents matter [Aker, 2010, "Mobile phones" | JEP | URL: https://doi.org/10.1257/jep.24.3.207]. Then act.',
    ]) expect([text, findUntagged(text)]).toEqual([text, []]);
    const tag = '[Aker, 2010, "Mobile phones" | JEP | URL: https://doi.org/10.1257/jep.24.3.207]';
    expect(findUntagged(`Research shows agents matter. ${tag} McKinsey found the same.`)).toEqual(['McKinsey']);
  });
  it('are left out when a tag in the same text names them', () => {
    const tag = `[Bongomin & Ntayi, 2019, "Trust and financial inclusion" | Journal | URL: ${doi}]`;
    expect(findUntagged(`Bongomin and Ntayi report that trust matters ${tag}. Ntayi argues that it does.`)).toEqual([]);
    expect(findUntagged(`Bongomin and Okello report that trust matters ${tag}.`)).toEqual(['Bongomin and Okello']);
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
    for (const piece of ['<search ', '(Aaaa', 'Aaaa et al ', '[', '$1,', '<   ', 'Aaaa, ', 'Aaaa and ', 'according to ', 'Aaaa and Bbbb report ', 'Aaaa ', 'Aaaa of ', 'World Bank ', 'a study from ', '. A ']) {
      const t = piece.repeat(Math.ceil(1_000_000 / piece.length));
      stripToolCalls(t); findUntagged(t); claimsBeforeTags(t);
    }
    expect(Date.now() - start).toBeLessThan(5000);
  });
});
