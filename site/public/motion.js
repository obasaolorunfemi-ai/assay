/* Panels rise into place as you reach them. Only what starts below the screen is ever hidden, so the page is never blank; without JavaScript, or with reduced motion,
   nothing is hidden at all. */
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) return;
  const found = document.querySelectorAll('.sec-center, .sec-head, .count-head, .count-panel, .slider, .deck, .card, .entry .file, .stats li, .three li, .page .prose section, .page .table-wrap, main .note');
  const later = [...found].filter((el) => el.getBoundingClientRect().top > innerHeight);
  if (!later.length) return;
  const show = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach((e, i) => {
      const el = e.target;
      show.unobserve(el);
      el.style.transitionDelay = `${Math.min(i, 4) * 80}ms`;
      el.classList.add('shown');
      // tidy up, so hovering and filtering behave as on any other element
      setTimeout(() => { el.classList.remove('reveal', 'shown'); el.style.transitionDelay = ''; }, 1100);
    });
  }, { rootMargin: '0px 0px -6% 0px' });
  for (const el of later) { el.classList.add('reveal'); show.observe(el); }
})();
