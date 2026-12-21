'use strict';
/* مِرْداد — عارض المصحف بخط QCF
   يُظهر صفحات المصحف الرسمي صفحة-بصفحة ويسمح بتمييز الآيات لحظيًا. */

(function (global) {
  const AR = '٠١٢٣٤٥٦٧٨٩';
  const toAr = n => String(n).replace(/\d/g, d => AR[+d]);

  const qcfFamily = p => `QCF4_P${String(p).padStart(3, '0')}`;
  const qcfUrl = p => `https://static-cdn.tarteel.ai/qul/fonts/quran_fonts/v4/woff2/p${p}.woff2`;
  const BISM_GLYPHS = ['ﱁ', 'ﱂ', 'ﱃ', 'ﱄ'];

  const loadedFonts = new Set();
  function ensurePageFont(p) {
    if (p < 1 || p > 604) return Promise.resolve();
    const fam = qcfFamily(p);
    if (!loadedFonts.has(p)) {
      loadedFonts.add(p);
      const style = document.createElement('style');
      style.setAttribute('data-qcf-page', String(p));
      style.textContent = `@font-face{font-family:"${fam}";src:url("${qcfUrl(p)}") format("woff2");font-weight:normal;font-style:normal;font-display:block;}`;
      document.head.appendChild(style);
    }
    return document.fonts.load(`40px "${fam}"`).catch(() => {});
  }

  // Mushaf page data lives in mlook-1089/sard-rasd on GitHub; jsdelivr serves it with long-term CDN
  // caching, and mirdad's service worker then caches it locally for offline use.
  const PAGE_URL = p => `https://cdn.jsdelivr.net/gh/mlook-1089/sard-rasd@main/public/data/mushaf/page-${p}.json`;
  const pageCache = new Map();
  async function fetchPage(p) {
    if (pageCache.has(p)) return pageCache.get(p);
    const r = await fetch(PAGE_URL(p));
    if (!r.ok) throw new Error(`page ${p} not found`);
    const d = await r.json();
    pageCache.set(p, d);
    return d;
  }

  function surahBand(surah) {
    return `<div class="mus-band"><div class="mus-band-center">
      <div class="mus-orn">۞ ۞ ۞</div>
      <div class="mus-sura">سورة ${surah.name}</div>
    </div></div>`;
  }

  function renderPageHtml(page) {
    const fam = qcfFamily(page.pageNumber);
    const bismFam = qcfFamily(1);
    let out = '';
    if (page.startsWithBismillah) {
      out += surahBand({ name: page.startsWithBismillah.surahName });
      out += `<div class="mus-bism qb" style="font-family:'${bismFam}','Amiri Quran',serif">${BISM_GLYPHS.map(g => '<span>' + g + '</span>').join('')}</div>`;
    }
    for (const line of page.lines) {
      if (line.kind === 'title') {
        out += surahBand({ name: line.name });
        continue;
      }
      if (line.kind === 'bism') {
        out += `<div class="mus-bism qb" style="font-family:'${bismFam}','Amiri Quran',serif">${BISM_GLYPHS.map(g => '<span>' + g + '</span>').join('')}</div>`;
        continue;
      }
      const centerAttr = line.center ? ' data-center="1"' : '';
      out += `<div class="msline${line.center ? ' center' : ''}" data-ln="${line.lineNumber}"${centerAttr}>`;
      out += '<span class="ms-hl" aria-hidden="true"></span>';
      if (line.segments) {
        for (const seg of line.segments) {
          // Group ALL codes + end marker as ONE segment span per ayah to preserve Arabic shaping
          const text = (seg.endMarker && seg.endCode) ? seg.codes.join('') + seg.endCode : seg.codes.join('');
          out += `<span class="ms-seg" data-s="${seg.surah}" data-a="${seg.ayah}" role="button" tabindex="-1" aria-label="سورة ${seg.surah} الآية ${seg.ayah}">${text}</span>`;
        }
      }
      out += '</div>';
    }
    return `<div class="mus-text" style="font-family:'${fam}','Amiri Quran',serif" data-page="${page.pageNumber}">${out}</div>`;
  }

  // Auto-size: sard-rasd recitation screen fits 15 lines into the page height AND the widest line
  // into the page width — this picks the font-size and line-height that satisfy both.
  function fitLines(textEl) {
    const container = textEl.parentElement;
    if (!container) return;
    const cs = getComputedStyle(textEl);
    const containerW = textEl.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    if (containerW < 60) return;
    const lines = textEl.querySelectorAll('.msline');
    if (!lines.length) return;
    const full = textEl.closest('.mus-full') != null;
    const BASE = 80;
    const prevFs = textEl.style.fontSize;
    textEl.classList.add('measuring');
    textEl.style.fontSize = BASE + 'px';
    void textEl.offsetWidth;
    let maxW = 0;
    for (const l of lines) {
      let w = 0;
      for (const c of l.querySelectorAll(':scope > .ms-seg')) w += c.offsetWidth;
      if (w > maxW) maxW = w;
    }
    textEl.classList.remove('measuring');
    textEl.style.fontSize = prevFs;
    if (maxW <= 0) return;
    let fs = Math.max(12, BASE * (containerW / maxW) * 0.995);
    let lh = null;
    if (full) {
      const availH = textEl.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
      const kids = textEl.children.length;
      lh = Math.max(20, availH / Math.max(15, kids));
      fs = Math.max(12, Math.min(fs, lh / 1.7));
    }
    fs = Math.floor(fs * 10) / 10;
    textEl.style.fontSize = fs + 'px';
    if (lh != null) textEl.style.lineHeight = lh + 'px';
  }

  async function renderPage(container, pageNum, opts = {}) {
    container.innerHTML = '<div class="mus-loading"><div class="u-spin"></div></div>';
    try {
      // Page 1 font supplies the bismillah glyphs used across all pages.
      await Promise.all([ensurePageFont(pageNum), ensurePageFont(1)]);
      const page = await fetchPage(pageNum);
      container.innerHTML = renderPageHtml(page);
      const textEl = container.querySelector('.mus-text');
      // Wait for font
      try { await document.fonts.load(`40px "${qcfFamily(pageNum)}"`); } catch {}
      fitLines(textEl);
      // Apply highlights
      if (opts.highlights) applyHighlights(container, opts.highlights);
      // Bind tap events on segments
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

  /**
   * Apply ayah-level highlighting.
   * highlights: { "s:a": "matched" | "current" | "partial" | "missing" }
   */
  function applyHighlights(container, highlights) {
    container.querySelectorAll('.ms-seg').forEach(seg => {
      const k = seg.dataset.s + ':' + seg.dataset.a;
      seg.classList.remove('h-matched', 'h-current', 'h-partial', 'h-missing');
      const h = highlights[k];
      if (h) seg.classList.add('h-' + h);
    });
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

  global.MushafView = {
    renderPage, applyHighlights, pagesForRange, ensurePageFont, fetchPage,
    qcfFamily, fitLines
  };
})(window);
