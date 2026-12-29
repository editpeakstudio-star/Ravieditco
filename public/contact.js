(() => {
  const section = document.querySelector('.ct-section');
  if (!section) return;

  const prefersReduced =
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const targets = section.querySelectorAll('.ct-reveal');

  if (prefersReduced || !('IntersectionObserver' in window) || targets.length === 0) {
    targets.forEach((el) => {
      el.classList.add('ct-in', 'ct-hover-ready');
    });
    return;
  }

  section.classList.add('ct-js-ready');

  const markRevealed = (el) => {
    if (el.classList.contains('ct-in')) return;
    el.classList.add('ct-in');
    const delayStr = getComputedStyle(el).getPropertyValue('--ct-delay').trim();
    const delayMs = parseFloat(delayStr) || 0;
    if (el.classList.contains('ct-email-card') || el.classList.contains('ct-pill')) {
      window.setTimeout(() => {
        el.classList.add('ct-hover-ready');
      }, delayMs + 720);
    }
  };

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          markRevealed(entry.target);
          observer.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.08, rootMargin: '0px 0px -30px 0px' }
  );

  targets.forEach((el) => {
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.95 && rect.bottom > 0) {
      markRevealed(el);
    } else {
      observer.observe(el);
    }
  });
})();
