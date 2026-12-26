'use strict';
/* مِرْداد — عارض المصحف QCF (منقول عن MushafView.tsx في منصة سَرد ورَصد)
   ترويسة مزخرفة لأسماء السور وخطّ المصحف للبسملة،
   كل كلمة في ‎.ms-seg‎ بمفتاح ثابت، وطبقة ‎.ms-hl‎ خلف الكلمات تُرسم بحدود الحبر. */

(function (global) {
  // Each pack covers consecutive pages. Only decode faces the reader visits.
  const layout = global.MUSHAF_LAYOUT;
  const fontRoot = 'https://cdn.jsdelivr.net/npm/quran-qcf4@1.1.0/fonts-woff2/';
  const qcfFamily = p => layout[p][0];
  const qcfUrl = p => fontRoot + qcfFamily(p) + '_W.woff2';
  const headingUrl = fontRoot + 'QCF4_QBSML.woff2';
  const fontUrls = [...new Set(layout.slice(1).map((_, i) => qcfUrl(i + 1)))];
  const loadedFonts = new Map();
  function ensurePageFont(p) {
    const family = qcfFamily(p);
    if (loadedFonts.has(family)) return loadedFonts.get(family);
    const face = new FontFace(family, `url("${qcfUrl(p)}") format("woff2")`);
    const loading = face.load().then(font => {
      document.fonts.add(font);
    }).catch(err => {
      loadedFonts.delete(family);
      throw err;
    });
    loadedFonts.set(family, loading);
    return loading;
  }

  // A pack can take longer to decode than a fast swipe. Start well before
  // the pack boundary without constructing any additional page elements.
  let warmTarget;
  function warmAround(page, direction) {
    warmTarget = page;
    // Prioritize the requested page when jumping to a distant surah.
    ensurePageFont(page).then(() => {
      if (warmTarget !== page) return;
      for (const n of [page + direction * 7, page - direction * 5]) {
        if (layout[n] && qcfFamily(n) !== qcfFamily(page)) ensurePageFont(n).catch(() => {});
      }
    }).catch(() => {});
  }

  // Preserve centered lines of the printed layout, including the opening pages.
  const centered = new Set(['255:2','528:9','534:6','545:6','586:1','593:2','594:5',
    '600:10','602:5','602:11','602:15','603:10','603:15','604:4','604:9','604:14','604:15']);

  // Where a word's ink actually is inside its span: QCF word glyphs carry their spacing inside the
  // glyph's advance, so the span is wider than the word. Measured once per glyph and font.
  let inkCtx = null;
  const inkCache = new Map();
  function inkBounds(w, family, fsPx) {
    const text = w.textContent || '';
    const key = `${family}|${text}`;
    let m = inkCache.get(key);
    if (!m) {
      inkCtx = inkCtx || document.createElement('canvas').getContext('2d');
      if (!inkCtx) return [w.offsetLeft, w.offsetLeft + w.offsetWidth];
      inkCtx.direction = 'ltr';
      inkCtx.textAlign = 'left';
      inkCtx.font = `100px ${family}`;
      const t = inkCtx.measureText(text);
      m = [t.width, -t.actualBoundingBoxLeft, t.actualBoundingBoxRight];
      inkCache.set(key, m);
    }
    const [adv, l, r] = m;
    if (!adv || !(r > l)) return [w.offsetLeft, w.offsetLeft + w.offsetWidth];
    const k = w.offsetWidth / adv;
    const left = Math.max(w.offsetLeft - fsPx * 0.05, w.offsetLeft + l * k);
    const right = Math.min(w.offsetLeft + w.offsetWidth + fsPx * 0.05, w.offsetLeft + r * k);
    return right > left ? [left, right] : [w.offsetLeft, w.offsetLeft + w.offsetWidth];
  }

  // The ayah-number ring is not centred in its line box, so a plain centred fill sits off the ring.
  // Where its ink centre is and how wide it is, per glyph, in em of the font size.
  const markCache = new Map();
  function markerFill(w, family) {
    const text = w.textContent || '';
    const key = `${family}|${text}`;
    let m = markCache.get(key);
    if (!m) {
      inkCtx = inkCtx || document.createElement('canvas').getContext('2d');
      if (!inkCtx) return null;
      inkCtx.direction = 'ltr';
      inkCtx.textAlign = 'left';
      inkCtx.font = `100px ${family}`;
      const t = inkCtx.measureText(text);
      const inkL = -t.actualBoundingBoxLeft, inkR = t.actualBoundingBoxRight;
      const fA = t.fontBoundingBoxAscent != null ? t.fontBoundingBoxAscent : t.actualBoundingBoxAscent;
      const fD = t.fontBoundingBoxDescent != null ? t.fontBoundingBoxDescent : t.actualBoundingBoxDescent;
      const inkMidAboveBase = (t.actualBoundingBoxAscent - t.actualBoundingBoxDescent) / 2;
      const baseBelowMid = (fA - fD) / 2;
      m = {
        x: ((inkL + inkR) / 2 - t.width / 2) / 100,
        y: (baseBelowMid - inkMidAboveBase) / 100,
        d: Math.min(inkR - inkL, t.actualBoundingBoxAscent + t.actualBoundingBoxDescent) / 100
      };
      markCache.set(key, m);
    }
    return m;
  }

  // Marker coordinates are in em, so they only need computing once per mounted page.
  function prepareMarkers(el) {
    const family = getComputedStyle(el).fontFamily;
    el.querySelectorAll('.ms-num').forEach(n => {
      const f = markerFill(n, family);
      if (!f) return;
      n.style.setProperty('--mx', `${f.x}em`);
      n.style.setProperty('--my', `${f.y}em`);
      n.style.setProperty('--md', `${f.d}em`);
    });
  }

  // تظليل متصل خلف كلمات الآية (بدل مربع لكل كلمة) — على نمط المحراب ومنصة سَرد
  function paintHighlights(root) {
    if (!root) return;
    const updates = [];
    root.querySelectorAll('.msline').forEach(line => {
      const layer = line.querySelector('.ms-hl');
      if (!layer) return;
      const words = Array.from(line.querySelectorAll(':scope > .ms-seg'));
      const kind = w =>
        w.classList.contains('h-word') ? 'w'
          : w.classList.contains('h-current') ? 'c'
          : w.classList.contains('h-matched') ? 'm'
          : w.classList.contains('h-partial') ? 'p'
          : w.classList.contains('h-missing') ? 'x' : '';
      const cs = getComputedStyle(line);
      const fsPx = parseFloat(cs.fontSize) || 20;
      const pad = 0.1 * fsPx;
      let html = '';
      for (let i = 0; i < words.length;) {
        const k = kind(words[i]);
        if (!k) { i++; continue; }
        let j = i;
        while (j + 1 < words.length && kind(words[j + 1]) === k) j++;
        let a = Infinity, b = -Infinity;
        for (let q = i; q <= j; q++) {
          const [l, r] = inkBounds(words[q], cs.fontFamily, fsPx);
          a = Math.min(a, l); b = Math.max(b, r);
        }
        html += `<i class="${k}" style="left:${a - pad}px;width:${b - a + 2 * pad}px"></i>`;
        i = j + 1;
      }
      if (layer.innerHTML !== html) updates.push([layer, html]);
    });
    for (const [layer, html] of updates) layer.innerHTML = html;
  }

  // أسماء السور العربية (نفس القائمة المستخدمة في app.js)
  const SURAH_AR = ['الفاتحة','البقرة','آل عمران','النساء','المائدة','الأنعام','الأعراف','الأنفال','التوبة','يونس','هود','يوسف','الرعد','إبراهيم','الحجر','النحل','الإسراء','الكهف','مريم','طه','الأنبياء','الحج','المؤمنون','النور','الفرقان','الشعراء','النمل','القصص','العنكبوت','الروم','لقمان','السجدة','الأحزاب','سبأ','فاطر','يس','الصافات','ص','الزمر','غافر','فصلت','الشورى','الزخرف','الدخان','الجاثية','الأحقاف','محمد','الفتح','الحجرات','ق','الذاريات','الطور','النجم','القمر','الرحمن','الواقعة','الحديد','المجادلة','الحشر','الممتحنة','الصف','الجمعة','المنافقون','التغابن','الطلاق','التحريم','الملك','القلم','الحاقة','المعارج','نوح','الجن','المزمل','المدثر','القيامة','الإنسان','المرسلات','النبأ','النازعات','عبس','التكوير','الانفطار','المطففين','الانشقاق','البروج','الطارق','الأعلى','الغاشية','الفجر','البلد','الشمس','الليل','الضحى','الشرح','التين','العلق','القدر','البينة','الزلزلة','العاديات','القارعة','التكاثر','العصر','الهمزة','الفيل','قريش','الماعون','الكوثر','الكافرون','النصر','المسد','الإخلاص','الفلق','الناس'];

  // QCF4 QBSML includes all 114 headings in Mushaf order. Use real Arabic
  // until the calligraphy is ready, including when reading offline.
  let headings;
  function loadHeadings() {
    if (!document.fonts || headings) return;
    headings = document.fonts.load('32px QBSML').then(fonts => {
      if (fonts.length) document.documentElement.classList.add('qbsml');
    }).catch(() => { headings = null; });
  }
  function renderSurahSeparator(name, number = SURAH_AR.indexOf(name) + 1) {
    loadHeadings();
    const glyph = number >= 1 && number <= 114 ? String.fromCodePoint(0xf100 + number - 1) : '';
    return `<div class="surah-title" role="heading" aria-level="2" aria-label="سورة ${name}">
      <b>سورة ${name}</b>${glyph ? `<span class="calligraphy" aria-hidden="true">${glyph}</span>` : ''}
    </div>`;
  }

  function renderBismLine() {
    const opening = [0xfad4,0xfad6,0xfad7,0xfad8].map(n => `<span>${String.fromCodePoint(n)}</span>`).join('');
    return `<div class="mus-bism qb" aria-label="بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ">
      <span class="bism-text" aria-hidden="true">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</span>
      <span class="calligraphy" aria-hidden="true">${opening}</span>
    </div>`;
  }

  // ترسم الصفحة سطرًا-بسطر: كل كلمة في ‎.ms-seg‎، وعلامة نهاية الآية ‎.ms-num ms-seg‎
  function renderPageHtml(page) {
    const [family, lines] = layout[page];
    let out = '';
    for (const [i, line] of lines.entries()) {
      if (line === 0) { out += renderBismLine(); continue; }
      if (typeof line === 'number') { out += renderSurahSeparator(SURAH_AR[line - 1], line); continue; }
      const center = page <= 2 || centered.has(page + ':' + (i + 1));
      out += `<div class="msline${center ? ' center' : ''}" data-ln="${i + 1}"${center ? ' data-center="1"' : ''}>`;
      out += '<span class="ms-hl" aria-hidden="true"></span>';
      line.forEach(([s, a, words, number, quarter], si) => {
        const attrs = `data-s="${s}" data-a="${a}"`;
        if (quarter) out += `<span class="ms-seg ms-hizb" ${attrs}>${quarter}</span>`;
        Array.from(words).forEach((word, wi) => {
          const label = wi === 0 ? ` role="button" tabindex="-1" aria-label="سورة ${SURAH_AR[s-1]} الآية ${a}"` : '';
          out += `<span class="ms-seg" ${attrs} data-w="${page}:${i + 1}:${si}:${wi}"${label}>${word}</span>`;
        });
        if (number) out += `<span class="ms-seg ms-num" ${attrs}>${number}</span>`;
      });
      out += '</div>';
    }
    return `<div class="mus-text" style="font-family:'${family}','Amiri Quran',serif" data-page="${page}">${out}</div>`;
  }

  // شاشة كاملة مثل المحراب: ارتفاع السطر = ارتفاع الشاشة ÷ ١٥، والخط أكبر ما يسمح به العرض
  const lineWidths = new Map();
  function measurePage(el, pageNum) {
    if (!el.isConnected) return null;
    const lines = Array.from(el.querySelectorAll('.msline'));
    const cs = getComputedStyle(el);
    const containerW = el.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    if (lines.length === 0 || containerW < 60) return null;
    const full = Boolean(el.closest('.mus-full'));
    const BASE = 80;
    const availH = el.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
    let natural = lineWidths.get(pageNum);
    if (!natural) {
      const prevFs = el.style.fontSize;
      el.classList.add('measuring');
      el.style.fontSize = `${BASE}px`;
      natural = lines.map(line => {
        let width = 0;
        for (const word of line.querySelectorAll(':scope > .ms-seg')) width += word.offsetWidth;
        return width;
      });
      el.classList.remove('measuring');
      el.style.fontSize = prevFs;
      if (natural.every(w => w > 0)) lineWidths.set(pageNum, natural);
    }
    const maxW = Math.max(...natural);
    if (maxW <= 0) return null;
    let fs = Math.max(12, BASE * (containerW / maxW) * 0.995);
    let lh = null;
    if (full) {
      // The two opening pages have fewer lines than the rest of the Mushaf.
      const rows = pageNum <= 2 ? el.children.length + .5 : Math.max(15, el.children.length);
      lh = Math.max(20, availH / rows);
      fs = Math.max(12, Math.min(fs, lh / 1.7));
    }
    fs = Math.floor(fs * 10) / 10;
    // السطر الممتلئ تتوزع كلماته على العرض، والقصير (أواخر السور) في الوسط
    const centers = new Set();
    lines.forEach((l, i) => {
      const w = natural[i] * fs / BASE;
      if (l.dataset.center === '1' || w < containerW * 0.8) centers.add(Number(l.dataset.ln));
    });
    return { fs, lh, centers };
  }

  function applyFit(el, fit) {
    if (!fit) return;
    el.style.fontSize = `${fit.fs}px`;
    if (fit.lh != null) {
      el.style.setProperty('--lh', `${fit.lh}px`);
      el.style.lineHeight = `${fit.lh}px`;
    } else {
      el.style.removeProperty('--lh');
      el.style.lineHeight = '';
    }
    el.querySelectorAll('.msline').forEach(line => {
      const ln = Number(line.dataset.ln);
      line.classList.toggle('center', fit.centers.has(ln) || line.dataset.center === '1');
    });
  }

  async function renderPage(container, pageNum, opts = {}) {
    container.innerHTML = '<div class="mus-loading"><div class="u-spin"></div></div>';
    try {
      await ensurePageFont(pageNum);
      if (!container.isConnected) return;
      if (opts.background && window.requestIdleCallback) {
        await new Promise(resolve => requestIdleCallback(resolve, { timeout: 150 }));
      }
      if (!container.isConnected) return;
      container.innerHTML = renderPageHtml(pageNum);
      const textEl = container.querySelector('.mus-text');
      const fit = measurePage(textEl, pageNum);
      if (fit) applyFit(textEl, fit);
      prepareMarkers(textEl);
      textEl.classList.add('ready');
      if (opts.highlights) applyHighlights(container, opts.highlights);
      // Tap on first word of an ayah fires onAyahTap; .ms-num also counts as the ayah.
      if (opts.onAyahTap) {
        container.querySelectorAll('.ms-seg').forEach(seg => {
          seg.addEventListener('click', () => {
            opts.onAyahTap({ s: +seg.dataset.s, a: +seg.dataset.a, el: seg });
          });
        });
      }
      return pageNum;
    } catch (e) {
      container.innerHTML = `<div class="u-empty"><div class="icon">⚠️</div><div>تعذّر تحميل الصفحة.</div><div class="sub">${e.message || ''}</div></div>`;
      throw e;
    }
  }

  // Apply ayah-level highlighting: adds the class to every word-span of that ayah,
  // then paints the ink-tight strips in each line's ‎.ms-hl‎ layer.
  function applyHighlights(container, highlights) {
    container.querySelectorAll('.ms-seg').forEach(seg => {
      const k = seg.dataset.s + ':' + seg.dataset.a;
      seg.classList.remove('h-matched', 'h-current', 'h-partial', 'h-missing');
      const h = highlights[k];
      if (h) seg.classList.add('h-' + h);
    });
    paintHighlights(container);
  }

  function pagesForRange(startS, startA, endS, endA) {
    if (!global.MUSHAF_INDEX) return [];
    const startPage = global.MUSHAF_INDEX[startS + ':' + startA];
    const endPage = global.MUSHAF_INDEX[endS + ':' + endA];
    if (!startPage || !endPage) return [];
    const out = [];
    for (let p = startPage; p <= endPage; p++) out.push(p);
    return out;
  }

  // A persistent listening panel can resize the rail without resizing the window.
  let frame;
  function refitPages() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const pages = document.querySelectorAll('.mushaf-stage .mus-text.ready');
      const fits = Array.from(pages, el => measurePage(el, +el.dataset.page));
      pages.forEach((el, i) => applyFit(el, fits[i]));
      for (const el of pages) {
        if (el.querySelector('.ms-hl i')) paintHighlights(el.parentElement);
      }
    });
  }
  const rail = document.getElementById('mushafRail');
  if (rail && 'ResizeObserver' in window) new ResizeObserver(refitPages).observe(rail);
  else window.addEventListener('resize', refitPages);

  // Warm the opening pages and the common headings during sign-in.
  loadHeadings();
  ensurePageFont(1).catch(() => {});
  global.MushafView = {
    renderSurahSeparator, renderPage, applyHighlights, paintHighlights, pagesForRange, ensurePageFont,
    warmAround, qcfFamily, measurePage, SURAH_AR, fontUrl:qcfUrl, fontUrls, headingUrl
  };
})(window);
