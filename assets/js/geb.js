/* Thoughts after GEB: show one page at a time and turn pages like a book. */
(() => {
  const book = document.getElementById('book');
  if (!book) return;

  const leaves = Array.from(book.querySelectorAll('.leaf'));
  const slugs = leaves.map((l) => l.id);
  const header = document.querySelector('.site-header');
  const nav = document.querySelector('.book-nav');
  const count = document.querySelector('.book-nav__count');
  const status = document.getElementById('book-status');
  const prevBtn = document.querySelector('.book-nav__btn[data-step="-1"]');
  const nextBtn = document.querySelector('.book-nav__btn[data-step="1"]');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  let cur = 0;
  let busy = false;

  // Math: TeX in the page source becomes KaTeX once the library is in.
  if (window.renderMathInElement) {
    window.renderMathInElement(book, {
      delimiters: [
        { left: '\\[', right: '\\]', display: true },
        { left: '\\(', right: '\\)', display: false },
      ],
      throwOnError: false,
    });
  }

  const titleOf = (leaf) => {
    const h = leaf.querySelector('.leaf__title, .cover__title');
    return h ? h.textContent.replace(/\s+/g, ' ').trim() : '';
  };

  function show(i) {
    leaves.forEach((l, k) => l.classList.toggle('is-current', k === i));
    cur = i;
    if (count) count.textContent = `${i + 1} / ${leaves.length}`;
    prevBtn.disabled = i === 0;
    nextBtn.disabled = i === leaves.length - 1;
    status.textContent = `Page ${i + 1} of ${leaves.length}: ${titleOf(leaves[i])}`;
  }

  const headerBottom = () => (header ? Math.max(0, header.getBoundingClientRect().bottom) : 0);
  const navTop = () => (nav ? nav.getBoundingClientRect().top : window.innerHeight);

  // Bring the top of the book back into view if the reader had scrolled down.
  function toBookTop() {
    const top = book.getBoundingClientRect().top;
    const h = headerBottom();
    if (top >= h) return;
    const de = document.documentElement;
    const before = de.style.scrollBehavior;
    de.style.scrollBehavior = 'auto';
    window.scrollTo(0, Math.max(0, window.scrollY + top - h - 12));
    de.style.scrollBehavior = before;
  }

  // A copy of one page, cut to the part of the book on screen, laid over it.
  function sheetOf(leaf, rect) {
    const visTop = Math.max(rect.top, headerBottom());
    const visBottom = Math.min(navTop(), window.innerHeight);
    const flip = document.createElement('div');
    flip.className = 'flip';
    flip.setAttribute('aria-hidden', 'true');
    const sheet = document.createElement('div');
    sheet.className = 'flip__sheet';
    const shade = document.createElement('div');
    shade.className = 'flip__shade';
    const copy = leaf.cloneNode(true);
    copy.removeAttribute('id');
    copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    copy.querySelectorAll('img').forEach((n) => n.removeAttribute('loading'));
    copy.classList.add('is-current');
    Object.assign(copy.style, { position: 'absolute', left: '0', width: `${rect.width}px`, top: `${rect.top - visTop}px` });
    Object.assign(sheet.style, { left: `${rect.left}px`, width: `${rect.width}px`, top: `${visTop}px` });
    sheet.append(copy, shade);
    flip.append(sheet);
    document.body.append(flip);
    const bottom = Math.min(visBottom, rect.top + copy.offsetHeight);
    sheet.style.height = `${Math.max(0, bottom - visTop)}px`;
    return { flip, sheet, shade };
  }

  function go(i, push = true) {
    if (busy || i < 0 || i >= leaves.length || i === cur) return;
    const from = leaves[cur];
    const to = leaves[i];
    const forward = i > cur;
    if (push) history.pushState({ page: i }, '', `#${slugs[i]}`);

    if (reduce.matches || typeof Element.prototype.animate !== 'function') {
      show(i);
      toBookTop();
      return;
    }

    busy = true;
    const timing = { duration: 640, easing: 'cubic-bezier(.45, .05, .35, 1)', fill: 'forwards' };
    let parts;
    let turn;
    if (forward) {
      // the page you were reading lifts from the right edge and turns away
      parts = sheetOf(from, from.getBoundingClientRect());
      show(i);
      toBookTop();
      turn = parts.sheet.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-90deg)' }], timing);
      parts.shade.animate([{ opacity: 0 }, { opacity: 1 }], timing);
    } else {
      // the previous page comes back over from the left
      toBookTop();
      parts = sheetOf(to, from.getBoundingClientRect());
      turn = parts.sheet.animate([{ transform: 'rotateY(-90deg)' }, { transform: 'rotateY(0deg)' }], timing);
      parts.shade.animate([{ opacity: 1 }, { opacity: 0 }], timing);
    }
    const done = () => {
      if (!forward) show(i);
      parts.flip.remove();
      busy = false;
    };
    turn.finished.then(done, done);
  }

  const indexOfHash = () => slugs.indexOf(decodeURIComponent(location.hash.slice(1)));

  // first page: the one in the address, or the cover
  const start = indexOfHash();
  show(start > 0 ? start : 0);

  prevBtn.addEventListener('click', () => go(cur - 1));
  nextBtn.addEventListener('click', () => go(cur + 1));

  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const i = slugs.indexOf(a.getAttribute('href').slice(1));
    if (i < 0) return;
    e.preventDefault();
    if (i === cur) { toBookTop(); return; }
    go(i);
  });

  window.addEventListener('popstate', () => {
    const i = indexOfHash();
    go(i < 0 ? 0 : i, false);
  });

  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const t = e.target;
    if (t.closest && t.closest('input, textarea, select, [contenteditable]')) return;
    if (header && header.classList.contains('is-open')) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); go(cur + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(cur - 1); }
  });

  // swipe left for the next page, right for the previous one
  let touch = null;
  book.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) { touch = null; return; }
    const t = e.touches[0];
    const sideways = e.target.closest('.katex-display, .math, code');
    touch = sideways ? null : { x: t.clientX, y: t.clientY, at: Date.now() };
  }, { passive: true });
  book.addEventListener('touchend', (e) => {
    if (!touch) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - touch.x;
    const dy = t.clientY - touch.y;
    const quick = Date.now() - touch.at < 700;
    touch = null;
    if (quick && Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) go(cur + (dx < 0 ? 1 : -1));
  }, { passive: true });
})();
