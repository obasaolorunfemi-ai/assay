/* Starts a drawing when it is on screen and stops it when it is not. */
(() => {
  const scenes = [...document.querySelectorAll('.ill')];
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle('in', e.isIntersecting)), { threshold: 0.35 });
    scenes.forEach((s) => io.observe(s));
  } else scenes.forEach((s) => s.classList.add('in'));
})();
