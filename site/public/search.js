/* The search box on the changelog, evidence, reference and cases pages. It hides the sections that do not mention every word typed, and, inside a section that does,
   narrows its tables and lists to the matching rows. On the reference page the dropdown beside it jumps to a check. Nothing is sent anywhere. */
(() => {
  const input = document.getElementById('find');
  const items = [...document.querySelectorAll('[data-item]')];
  if (!input || !items.length) return;
  const box = input.closest('.finder');
  const count = document.getElementById('find-count');
  const links = [...document.querySelectorAll('.toc-side a, .toc-top a')];
  const bands = [...document.querySelectorAll('section.band')].filter((b) => b.querySelector('[data-item]'));
  const norm = (s) => s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"');
  const has = (el, words) => { const t = norm(el.textContent); return words.every((w) => t.includes(w)); };

  const mark = (words) => {
    if (!window.Highlight || !CSS.highlights) return;
    const ranges = [];
    for (const item of items) {
      if (item.hidden || !words.length) continue;
      const walk = document.createTreeWalker(item, NodeFilter.SHOW_TEXT);
      for (let node = walk.nextNode(); node; node = walk.nextNode()) {
        const text = node.textContent.toLowerCase();
        for (const w of words) {
          for (let i = text.indexOf(w); i >= 0 && ranges.length < 2000; i = text.indexOf(w, i + w.length)) {
            const r = new Range();
            r.setStart(node, i);
            r.setEnd(node, i + w.length);
            ranges.push(r);
          }
        }
      }
    }
    CSS.highlights.set('find', new Highlight(...ranges));
  };

  const run = () => {
    const words = norm(input.value).split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const el of document.querySelectorAll('.reveal')) el.classList.remove('reveal');   // results appear at once
    for (const item of items) {
      const groups = [...item.querySelectorAll('tbody, ul:not(.sources), ol')];
      for (const g of groups) for (const row of g.children) row.hidden = false;
      const ok = !words.length || has(item, words);
      item.hidden = !ok;
      if (!ok) continue;
      shown++;
      const head = item.querySelector('h2, h3');
      const when = item.querySelector('.dated');
      if (!words.length || (head && has(head, words)) || (when && has(when, words))) continue;
      for (const g of groups) {
        const rows = [...g.children];
        const match = rows.filter((r) => has(r, words));
        if (match.length) for (const r of rows) r.hidden = !match.includes(r);
      }
    }
    for (const a of links) {
      const target = document.getElementById(a.hash.slice(1));
      const item = target && target.closest('[data-item]');
      a.parentElement.hidden = Boolean(item && item.hidden);
    }
    for (const b of bands) b.hidden = Boolean(words.length) && [...b.querySelectorAll('[data-item]')].every((i) => i.hidden);
    count.textContent = !words.length ? '' : shown ? `${shown} of ${items.length} ${box.dataset.noun} match` : `Nothing matches “${input.value.trim()}”.`;
    mark(words);
    // Searching from far down the page: bring the first result up to just under the box.
    const first = words.length ? items.find((i) => !i.hidden) : null;
    if (first) {
      const top = first.getBoundingClientRect().top;
      if (top < box.getBoundingClientRect().bottom - 8 || top > innerHeight * 0.8) first.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  };

  let t;
  input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(run, 120); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { input.value = ''; run(); } });
  if (input.value) run();

  const jump = document.getElementById('jump');
  if (!jump) return;
  const sync = () => { const id = location.hash.slice(1); if ([...jump.options].some((o) => o.value === id)) jump.value = id; };
  jump.addEventListener('change', () => {
    if (!jump.value) return;
    const target = document.getElementById(jump.value);
    if (target && target.closest('[data-item]').hidden) { input.value = ''; run(); }
    location.hash = '';
    location.hash = jump.value;
  });
  addEventListener('hashchange', sync);
  sync();
})();
