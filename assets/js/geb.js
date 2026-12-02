/* Thoughts after GEB: lay the articles out on fixed book pages and turn them.
   Two facing pages on a wide screen, one page on a phone. Each article starts
   on a new page; its text flows through page-sized columns (CSS multi-column),
   and every page shows one column of it. */
(() => {
  const root = document.documentElement;
  const source = document.getElementById('book');
  const reader = document.getElementById('reader');
  const spreadEl = document.getElementById('spread');
  if (!source || !reader || !spreadEl) return;

  const shell = reader.parentElement;
  const slotL = spreadEl.querySelector('.slot--left');
  const slotR = spreadEl.querySelector('.slot--right');
  const header = document.querySelector('.site-header');
  const status = document.getElementById('book-status');
  const prevBtn = document.querySelector('.book-nav__btn[data-step="-1"]');
  const nextBtn = document.querySelector('.book-nav__btn[data-step="1"]');
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
  const articles = Array.from(source.querySelectorAll('.leaf'));
  const slugs = articles.map((a) => a.id);

  let g = null;        // page geometry
  let templates = [];  // one flowed copy of each article
  let figures = [];    // each article's figures, one page each
  let counts = [];     // pages per article
  let starts = [];     // first page of each article
  let pages = [];      // every page: { a: article, c: column }
  let view = 0;        // the spread (or single page) on screen
  let named = -1;      // the article a link asked for, while it is on screen
  let busy = false;

  const giveUp = (err) => {
    root.classList.remove('js');
    if (err) console.error(err);
  };

  // Page size from the space between the header and the page buttons.
  // Two facing pages when each can be at least 440px wide; then the page
  // buttons sit beside the book and the Contents link under it, so the
  // pages get the full height. Otherwise one page with the buttons below.
  const SIDE = 84, TOP = 16, BOTTOM = 40;
  function geometry() {
    const narrow = window.innerWidth < 700;
    const sh = shell.clientHeight;
    const spreadW = Math.min(Math.floor((shell.clientWidth - 2 * SIDE) / 2), Math.round((sh - TOP - BOTTOM) * 0.9), 700);
    const two = !narrow && spreadW >= 440 && sh >= 460;
    shell.classList.toggle('is-spread', two);
    reader.classList.toggle('is-single', !two);
    let W, H;
    if (two) {
      W = spreadW;
      H = Math.min(reader.clientHeight - TOP - BOTTOM, 940, Math.round(W * 1.42));
    } else {
      const m = narrow ? 10 : 24;
      const aw = reader.clientWidth - 2 * m;
      H = Math.min(reader.clientHeight - 2 * m, 1000);
      W = narrow ? aw : Math.min(aw, Math.round(H * 0.85), 700);
    }
    const px = Math.round(Math.max(20, Math.min(60, W * 0.085)));
    const pt = Math.round(Math.max(22, Math.min(56, H * 0.06)));
    const pb = Math.round(Math.max(40, Math.min(60, H * 0.075)));
    return {
      two, W, H, px, pt, pb,
      cw: W - 2 * px,
      ch: H - pt - pb,
      gap: 2 * px,
      fs: Math.max(16, Math.min(18.5, W / 32)),
    };
  }

  function applyGeometry() {
    const s = reader.style;
    const px = (v) => `${v}px`;
    s.setProperty('--pw', px(g.W));
    s.setProperty('--ph', px(g.H));
    s.setProperty('--px', px(g.px));
    s.setProperty('--pt', px(g.pt));
    s.setProperty('--pb', px(g.pb));
    s.setProperty('--cw', px(g.cw));
    s.setProperty('--ch', px(g.ch));
    s.setProperty('--gap', px(g.gap));
    s.setProperty('--fs', px(g.fs));
    s.setProperty('--sw', px(g.two ? 2 * g.W : g.W));
    s.setProperty('--rx', px(g.two ? g.W : 0));
    reader.classList.toggle('is-single', !g.two);
  }

  // A flowed copy of an article. Its figures come out of the text and get
  // pages of their own; a marker stays where each one was.
  function makeTemplate(article, a) {
    const f = document.createElement('div');
    f.className = 'flow';
    article.classList.forEach((c) => { if (c.startsWith('leaf--')) f.classList.add(`flow--${c.slice(6)}`); });
    article.childNodes.forEach((n) => f.appendChild(n.cloneNode(true)));
    f.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    f.querySelectorAll('[tabindex]').forEach((n) => n.removeAttribute('tabindex'));
    f.querySelectorAll('img[loading]').forEach((n) => n.removeAttribute('loading'));
    figures[a] = Array.from(f.querySelectorAll('.fig')).map((fig) => {
      const mark = document.createElement('div');
      mark.className = 'fig-anchor';
      fig.replaceWith(mark);
      const box = document.createElement('div');
      box.className = 'figpage';
      box.appendChild(fig);
      return box;
    });
    return f;
  }

  // Size a figure to fill its page: as wide as the page allows, unless the
  // picture and its caption would then be taller than the page.
  function fitFigure(box, host) {
    const fig = box.firstElementChild;
    const img = fig.querySelector('img');
    const cap = fig.querySelector('figcaption');
    const ar = Number(img.getAttribute('width')) / Number(img.getAttribute('height'));
    const fw = g.W - g.px;
    const fh = g.ch;
    box.style.height = 'auto';
    box.style.width = `${fw}px`;
    host.appendChild(box);
    const capH = () => (cap ? cap.getBoundingClientRect().height + parseFloat(getComputedStyle(cap).marginTop) : 0);
    fig.style.width = `${fw}px`;
    let w = Math.min(fw, (fh - capH()) * ar);
    fig.style.width = `${Math.round(Math.max(w, fw * 0.7))}px`;
    w = Math.min(fw, (fh - capH()) * ar);
    img.style.width = `${Math.floor(w)}px`;
    box.remove();
    box.style.removeProperty('height');
    box.style.removeProperty('width');
  }

  // Lay every article out at the current page size and count its pages.
  async function paginate() {
    const host = document.createElement('div');
    host.className = 'measure';
    host.setAttribute('aria-hidden', 'true');
    reader.appendChild(host);
    figures = [];
    templates = articles.map(makeTemplate);
    templates.forEach((t) => {
      t.querySelectorAll('.toc__page').forEach((s) => { s.textContent = '00'; });
      host.appendChild(t);
    });
    void host.offsetHeight;
    try { await document.fonts.ready; } catch (e) { /* fonts API missing: measure anyway */ }
    await new Promise((r) => requestAnimationFrame(() => r()));

    const step = g.cw + g.gap;
    counts = templates.map((t) => (t.classList.contains('flow--cover')
      ? 1
      : Math.max(1, Math.round((t.scrollWidth + g.gap) / step))));
    // the page each figure's marker landed on
    const anchors = templates.map((t, a) => {
      const left = t.getBoundingClientRect().left;
      return Array.from(t.querySelectorAll('.fig-anchor')).map((m) => Math.min(counts[a] - 1,
        Math.max(0, Math.floor((m.getBoundingClientRect().left - left + 2) / step))));
    });
    figures.forEach((list) => list.forEach((box) => fitFigure(box, host)));
    host.remove();

    // each figure gets the page after the one where it is mentioned;
    // the text runs on without a gap
    pages = [];
    starts = [];
    counts.forEach((n, a) => {
      starts[a] = pages.length;
      for (let c = 0; c < n; c += 1) {
        pages.push({ a, c });
        anchors[a].forEach((at, k) => { if (at === c) pages.push({ a, c, fig: k }); });
      }
    });
    templates.forEach((t) => t.querySelectorAll('.toc__page[data-for]').forEach((s) => {
      const a = slugs.indexOf(s.dataset.for);
      s.textContent = a >= 0 ? String(starts[a] + 1) : '';
    }));
  }

  const viewOfPage = (i) => (g.two ? Math.ceil(i / 2) : i);
  const pagesOfView = (v) => (g.two ? (v === 0 ? [-1, 0] : [2 * v - 1, 2 * v]) : [null, v]);
  const lastView = () => viewOfPage(pages.length - 1);
  const visible = (v) => pagesOfView(v).filter((i) => i !== null && i >= 0 && i < pages.length);
  const firstPageOf = (v) => visible(v)[0];
  // the page that names the spread: an article that starts here, else the first page
  const mainPageOf = (v) => {
    const vis = visible(v);
    const start = vis.find((i) => pages[i].c === 0 && pages[i].fig === undefined);
    return start === undefined ? vis[0] : start;
  };

  function pageEl(i, side) {
    const el = document.createElement('div');
    el.className = `page page--${side}`;
    const p = i === null ? null : pages[i];
    if (!p) {
      el.classList.add('page--blank');
      return el;
    }
    const clip = document.createElement('div');
    clip.className = 'page__clip';
    if (p.fig !== undefined) {
      el.classList.add('page--figure');
      clip.appendChild(figures[p.a][p.fig].cloneNode(true));
    } else {
      const f = templates[p.a].cloneNode(true);
      if (p.c) f.style.transform = `translateX(${-p.c * (g.cw + g.gap)}px)`;
      clip.appendChild(f);
    }
    el.appendChild(clip);
    if (p.a !== 0) {
      const n = document.createElement('div');
      n.className = 'page__folio';
      n.textContent = String(i + 1);
      el.appendChild(n);
    }
    return el;
  }

  const titleOf = (a) => {
    const h = a.querySelector('.leaf__title, .cover__title');
    return h ? h.textContent.replace(/\s+/g, ' ').trim() : '';
  };

  function updateUI() {
    prevBtn.disabled = view <= 0;
    nextBtn.disabled = view >= lastView();
    const vis = visible(view);
    const asked = named >= 0 ? vis.find((k) => pages[k].a === named) : undefined;
    const i = asked === undefined ? mainPageOf(view) : asked;
    const p = pages[i];
    if (!p) return;
    status.textContent = `Page ${i + 1} of ${pages.length}: ${titleOf(articles[p.a])}`;
    const slug = slugs[p.a];
    const want = slug === 'cover' ? '' : `#${slug}`;
    if (location.hash !== want) history.replaceState(null, '', want || location.pathname + location.search);
  }

  function render() {
    const [l, r] = pagesOfView(view);
    if (g.two) slotL.replaceChildren(pageEl(l, 'left'));
    else slotL.replaceChildren();
    slotR.replaceChildren(pageEl(r, 'right'));
    updateUI();
  }

  function face(kind, page) {
    const el = document.createElement('div');
    el.className = `turn__face turn__face--${kind}`;
    const shade = document.createElement('div');
    shade.className = 'turn__shade';
    el.append(page, shade);
    return el;
  }

  function go(v, article = -1) {
    if (busy || !pages.length) return;
    v = Math.max(0, Math.min(lastView(), v));
    if (v === view) {
      if (article >= 0 && article !== named) { named = article; updateUI(); }
      return;
    }
    named = article;
    const forward = v > view;
    const [ol, or] = pagesOfView(view);
    const [nl, nr] = pagesOfView(v);

    if (reduce.matches || typeof Element.prototype.animate !== 'function') {
      view = v;
      render();
      return;
    }

    busy = true;
    const timing = { duration: g.two ? 820 : 620, easing: 'cubic-bezier(.42, .08, .3, 1)', fill: 'forwards' };
    const turn = document.createElement('div');
    turn.className = forward ? 'turn' : 'turn turn--back';
    turn.setAttribute('aria-hidden', 'true');
    let front;
    let back = null;
    let keys;
    let finish = () => {};

    if (g.two && forward) {
      // the right page lifts at its outer edge and turns over onto the left
      front = face('front', pageEl(or, 'right'));
      back = face('back', pageEl(nl, 'left'));
      Object.assign(turn.style, { left: `${g.W}px`, transformOrigin: 'left center' });
      slotR.replaceChildren(pageEl(nr, 'right'));
      keys = [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-180deg)' }];
      finish = () => slotL.replaceChildren(pageEl(nl, 'left'));
    } else if (g.two) {
      // the left page turns back over onto the right
      front = face('front', pageEl(ol, 'left'));
      back = face('back', pageEl(nr, 'right'));
      Object.assign(turn.style, { left: '0px', transformOrigin: 'right center' });
      slotL.replaceChildren(pageEl(nl, 'left'));
      keys = [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }];
      finish = () => slotR.replaceChildren(pageEl(nr, 'right'));
    } else if (forward) {
      // one page: it turns away to the left and the next one is underneath
      front = face('front', pageEl(or, 'right'));
      Object.assign(turn.style, { left: '0px', transformOrigin: 'left center' });
      slotR.replaceChildren(pageEl(nr, 'right'));
      keys = [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(-90deg)' }];
    } else {
      // one page: the previous page comes back over it
      front = face('front', pageEl(nr, 'right'));
      Object.assign(turn.style, { left: '0px', transformOrigin: 'left center' });
      keys = [{ transform: 'rotateY(-90deg)' }, { transform: 'rotateY(0deg)' }];
      finish = () => slotR.replaceChildren(pageEl(nr, 'right'));
    }

    turn.appendChild(front);
    if (back) turn.appendChild(back);
    spreadEl.appendChild(turn);

    const anim = turn.animate(keys, timing);
    const fs = front.querySelector('.turn__shade');
    if (back) {
      fs.animate([{ opacity: 0 }, { opacity: 0.7 }, { opacity: 0.7 }], timing);
      back.querySelector('.turn__shade').animate([{ opacity: 0.7 }, { opacity: 0.7 }, { opacity: 0 }], timing);
    } else {
      fs.animate(forward ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], timing);
    }

    view = v;
    const done = () => {
      finish();
      turn.remove();
      busy = false;
      updateUI();
    };
    anim.finished.then(done, done);
  }

  const goArticle = (k) => go(viewOfPage(starts[k]), k);

  async function relayout() {
    const keep = pages[firstPageOf(view)];
    busy = false;
    spreadEl.querySelectorAll('.turn').forEach((t) => t.remove());
    g = geometry();
    applyGeometry();
    await paginate();
    let i = 0;
    if (keep) {
      const c = Math.min(keep.c, counts[keep.a] - 1);
      i = pages.findIndex((p) => p.a === keep.a && (keep.fig === undefined ? p.fig === undefined && p.c === c : p.fig === keep.fig));
      if (i < 0) i = starts[keep.a];
    }
    view = viewOfPage(i);
    render();
  }

  async function init() {
    if (window.renderMathInElement) {
      window.renderMathInElement(source, {
        delimiters: [
          { left: '\\[', right: '\\]', display: true },
          { left: '\\(', right: '\\)', display: false },
        ],
        throwOnError: false,
      });
    }
    g = geometry();
    applyGeometry();
    await paginate();
    const k = slugs.indexOf(decodeURIComponent(location.hash.slice(1)));
    view = k > 0 ? viewOfPage(starts[k]) : 0;
    named = k > 0 ? k : -1;
    render();

    prevBtn.addEventListener('click', () => go(view - 1));
    nextBtn.addEventListener('click', () => go(view + 1));

    // links to an article (contents, cover, notes) turn to its first page
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[href^="#"]');
      if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const t = slugs.indexOf(a.getAttribute('href').slice(1));
      if (t < 0) return;
      e.preventDefault();
      goArticle(t);
    });

    window.addEventListener('hashchange', () => {
      const t = slugs.indexOf(decodeURIComponent(location.hash.slice(1)));
      if (t >= 0) goArticle(t);
    });

    // a click near the outer edge of a page turns it, as with a real book
    spreadEl.addEventListener('click', (e) => {
      if (e.target.closest('a, button') || String(window.getSelection() || '').length) return;
      const r = spreadEl.getBoundingClientRect();
      const x = e.clientX - r.left;
      const edge = g.W * 0.22;
      if (x > r.width - edge) go(view + 1);
      else if (x < edge) go(view - 1);
    });

    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target;
      if (t.closest && t.closest('input, textarea, select, [contenteditable]')) return;
      if (header && header.classList.contains('is-open')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); go(view + 1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(view - 1); }
    });

    let touch = null;
    reader.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) { touch = null; return; }
      const t = e.touches[0];
      touch = e.target.closest('.katex-display, .math') ? null : { x: t.clientX, y: t.clientY, at: Date.now() };
    }, { passive: true });
    reader.addEventListener('touchend', (e) => {
      if (!touch) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - touch.x;
      const dy = t.clientY - touch.y;
      const quick = Date.now() - touch.at < 700;
      touch = null;
      if (quick && Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) go(view + (dx < 0 ? 1 : -1));
    }, { passive: true });

    let timer;
    const later = () => { clearTimeout(timer); timer = setTimeout(() => { relayout().catch(giveUp); }, 180); };
    window.addEventListener('resize', later);
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', later);
  }

  init().catch(giveUp);
})();
