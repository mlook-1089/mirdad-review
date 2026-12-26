'use strict';
/* مِرْداد — عارض المصحف QCF (منقول عن MushafView.tsx في منصة سَرد ورَصد)
   ترويسة مزخرفة لأسماء السور وخطّ المصحف للبسملة،
   كل كلمة في ‎.ms-seg‎ بمفتاح ثابت، وطبقة ‎.ms-hl‎ خلف الكلمات تُرسم بحدود الحبر. */

(function (global) {
  const AR = '٠١٢٣٤٥٦٧٨٩';
  const toAr = n => String(n).replace(/\d/g, d => AR[+d]);

  const qcfFamily = p => `QCF4_P${String(p).padStart(3, '0')}`;
  const qcfUrl = p => `https://static-cdn.tarteel.ai/qul/fonts/quran_fonts/v4/woff2/p${p}.woff2`;
  const BISM_GLYPHS = ['ﱁ', 'ﱂ', 'ﱃ', 'ﱄ'];

  const loadedFonts = new Map();
  function ensurePageFont(p) {
    if (p < 1 || p > 604) return Promise.resolve();
    if (loadedFonts.has(p)) return loadedFonts.get(p);
    const face = new FontFace(qcfFamily(p), `url("${qcfUrl(p)}") format("woff2")`);
    const loading = face.load().then(font => {
      document.fonts.add(font);
    }).catch(err => {
      loadedFonts.delete(p);
      throw err;
    });
    loadedFonts.set(p, loading);
    return loading;
  }

  // Page data lives in mlook-1089/sard-rasd on GitHub; jsdelivr serves it with long-term CDN
  // caching, and mirdad's service worker then caches it locally for offline use.
  const PAGE_URL = p => `https://cdn.jsdelivr.net/gh/mlook-1089/sard-rasd@main/public/data/mushaf/page-${p}.json`;
  const pageCache = new Map();
  function fetchPage(p) {
    if (pageCache.has(p)) return pageCache.get(p);
    // Share in-flight requests when a reader quickly turns back.
    const loading = fetch(PAGE_URL(p)).then(r => {
      if (!r.ok) throw new Error(`page ${p} not found`);
      return r.json();
    }).catch(err => {
      pageCache.delete(p);
      throw err;
    });
    pageCache.set(p, loading);
    return loading;
  }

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

  function renderBismLine(bismFam) {
    const opening = [0xfad4,0xfad6,0xfad7,0xfad8].map(n => `<span>${String.fromCodePoint(n)}</span>`).join('');
    return `<div class="mus-bism qb" aria-label="بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ">
      <span class="bism-text" aria-hidden="true" style="font-family:'${bismFam}'">${BISM_GLYPHS.map(g => `<span>${g}</span>`).join('')}</span>
      <span class="calligraphy" aria-hidden="true">${opening}</span>
    </div>`;
  }

  // ترسم الصفحة سطرًا-بسطر: كل كلمة في ‎.ms-seg‎، وعلامة نهاية الآية ‎.ms-num ms-seg‎
  function renderPageHtml(page) {
    const fam = qcfFamily(page.pageNumber);
    const bismFam = qcfFamily(1);
    let out = '';
    if (page.startsWithBismillah) {
      out += renderSurahSeparator(page.startsWithBismillah.surahName);
      out += renderBismLine(bismFam);
    }
    for (const line of page.lines) {
      if (line.kind === 'title') { out += renderSurahSeparator(line.name, line.surah); continue; }
      if (line.kind === 'bism')  { out += renderBismLine(bismFam); continue; }
      const centerAttr = line.center ? ' data-center="1"' : '';
      out += `<div class="msline${line.center ? ' center' : ''}" data-ln="${line.lineNumber}"${centerAttr}>`;
      out += '<span class="ms-hl" aria-hidden="true"></span>';
      (line.segments || []).forEach((seg, si) => {
        const words = (seg.endMarker && seg.endCode) ? seg.codes.concat([seg.endCode]) : seg.codes.slice();
        words.forEach((w, wi) => {
          const isNum = wi === words.length - 1 && seg.endMarker;
          const cls = [
            'ms-seg',
            isNum && 'ms-num',
            !isNum && wi === 0 && seg.hizbMark && 'ms-hizb'
          ].filter(Boolean).join(' ');
          const wk = isNum ? '' : `${page.pageNumber}:${line.lineNumber}:${si}:${wi}`;
          out += `<span class="${cls}" data-s="${seg.surah}" data-a="${seg.ayah}"${wk ? ` data-w="${wk}"` : ''}${wi === 0 && !isNum ? ` role="button" tabindex="-1" aria-label="سورة ${SURAH_AR[seg.surah-1] || seg.surah} الآية ${seg.ayah}"` : ''}>${w}</span>`;
        });
      });
      out += '</div>';
    }
    return `<div class="mus-text" style="font-family:'${fam}','Amiri Quran',serif" data-page="${page.pageNumber}">${out}</div>`;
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
      const [page] = await Promise.all([fetchPage(pageNum), ensurePageFont(pageNum)]);
      if (!container.isConnected) return;
      if (page.startsWithBismillah || page.lines.some(line => line.kind === 'bism')) await ensurePageFont(1);
      if (opts.background && window.requestIdleCallback) {
        await new Promise(resolve => requestIdleCallback(resolve, { timeout: 150 }));
      }
      if (!container.isConnected) return;
      container.innerHTML = renderPageHtml(page);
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
      return page;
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

  global.MushafView = {
    renderSurahSeparator, renderPage, applyHighlights, paintHighlights, pagesForRange, ensurePageFont, fetchPage,
    qcfFamily, measurePage, SURAH_AR, pageUrl:PAGE_URL, fontUrl:qcfUrl
  };
})(window);
