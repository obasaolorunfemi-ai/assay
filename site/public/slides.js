/* The two moving pieces on the home page: the row of checks, and the one card that goes through the stories. Neither has buttons. Both wait while the pointer is on them,
   while they have keyboard focus, while a finger is down, when they are off screen, and when "Show the code" is open. Drag, swipe or use the arrow keys to move by hand.
   With reduced motion, or without JavaScript, the row scrolls by hand and every story is listed. */
(() => {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const mover = (el, every, go, tick = () => {}) => {
    let elapsed = 0, hover = false, touched = 0, seen = !('IntersectionObserver' in window), start = null;
    if (!seen) new IntersectionObserver((es) => es.forEach((e) => { seen = e.isIntersecting; }), { threshold: 0.25 }).observe(el);
    const held = () => hover || !seen || document.hidden || Date.now() < touched || el.matches(':focus-visible') || el.querySelector(':focus-visible, details[open]');
    const move = (dir) => { elapsed = 0; go(dir); tick(0); };
    el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') hover = true; });
    el.addEventListener('pointerleave', () => { hover = false; });
    el.addEventListener('pointerdown', (e) => { if (e.target.closest('summary, pre, a')) return; start = [e.clientX, e.clientY]; if (e.pointerType !== 'mouse') touched = Date.now() + 8000; });
    addEventListener('pointerup', (e) => {
      if (!start) return;
      const dx = e.clientX - start[0], dy = e.clientY - start[1];
      start = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) move(dx < 0 ? 1 : -1);
    });
    addEventListener('pointercancel', () => { start = null; });
    el.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); move(e.key === 'ArrowRight' ? 1 : -1); } });
    setInterval(() => {
      if (held()) return;
      elapsed += 100;
      if (elapsed >= every) move(1); else tick(elapsed / every);
    }, 100);
  };

  const slider = document.querySelector('[data-slider]');
  if (slider) {
    const track = slider.querySelector('.checks');
    let busy = false;
    slider.classList.add('moving');
    const step = () => track.firstElementChild.getBoundingClientRect().width + parseFloat(getComputedStyle(track).columnGap || '0');
    // The first card goes to the back once it has left, so the row never runs out.
    const go = (dir) => {
      if (busy) return;
      busy = true;
      if (dir < 0) { track.style.transition = 'none'; track.prepend(track.lastElementChild); track.style.transform = `translateX(${-step()}px)`; track.getBoundingClientRect(); }
      track.style.transition = 'transform .7s cubic-bezier(.45, 0, .2, 1)';
      track.style.transform = `translateX(${dir > 0 ? -step() : 0}px)`;
      setTimeout(() => {
        track.style.transition = 'none';
        if (dir > 0) track.append(track.firstElementChild);
        track.style.transform = 'translateX(0)';
        busy = false;
      }, 720);
    };
    mover(slider, 3200, go);
  }

  const deck = document.querySelector('[data-deck]');
  if (deck) {
    const slides = [...deck.querySelectorAll('.slide')];
    const count = deck.querySelector('.deck-count');
    const bar = deck.querySelector('.deck-bar i');
    let at = 0;
    deck.classList.add('live');
    const show = (n) => {
      const open = slides[at].querySelector('details');
      if (open) open.open = false;
      slides[at].classList.remove('on');
      at = (n + slides.length) % slides.length;
      slides[at].classList.add('on');
      count.textContent = `${at + 1} / ${slides.length}`;
      // its drawing starts from the beginning each time the card turns to it
      const art = slides[at].querySelector('.ill');
      if (art && art.getAnimations) art.getAnimations({ subtree: true }).forEach((a) => { a.currentTime = 0; });
    };
    show(0);
    mover(deck, 8500, (dir) => show(at + dir), (k) => { bar.style.transform = `scaleX(${k})`; });
  }
})();
