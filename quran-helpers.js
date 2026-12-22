'use strict';
/* =====================================================================
   مساعدات بيانات القرآن — يعتمد على window.QURAN من quran-data.js
   ===================================================================== */
(function (root) {
  const Q = () => root.QURAN;

  const toArabicNum = n => String(n).replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[+d]);

  function surahName(s) { return Q().surahs[s - 1]?.name || ''; }
  function ayahCount(s) { return Q().surahs[s - 1]?.verses || 0; }
  function verseText(s, a) { return Q().verses[s + ':' + a] || ''; }

  // Returns array of verse coordinates [{s,a,text}, ...] from the start to the end (inclusive).
  function rangeVerses(start, end) {
    const out = [];
    let { s, a } = start;
    while (s < end.s || (s === end.s && a <= end.a)) {
      const text = verseText(s, a);
      if (text) out.push({ s, a, text });
      a++;
      if (a > ayahCount(s)) { s++; a = 1; }
      if (s > 114) break;
    }
    return out;
  }

  // Counts verses between two coordinates.
  function rangeVerseCount(start, end) {
    let n = 0, { s, a } = start;
    while (s < end.s || (s === end.s && a <= end.a)) {
      n++; a++;
      if (a > ayahCount(s)) { s++; a = 1; }
      if (s > 114) break;
    }
    return n;
  }

  // Human-readable range label.
  function rangeLabel(start, end) {
    const sameS = start.s === end.s;
    if (sameS) {
      if (start.a === end.a) return 'سورة ' + surahName(start.s) + '، الآية ' + toArabicNum(start.a);
      return 'سورة ' + surahName(start.s) + '، ' + toArabicNum(start.a) + ' – ' + toArabicNum(end.a);
    }
    return surahName(start.s) + ' ' + toArabicNum(start.a) + ' – ' + surahName(end.s) + ' ' + toArabicNum(end.a);
  }

  // Short title for cards.
  function rangeTitle(start, end) {
    if (start.s === end.s) return 'سورة ' + surahName(start.s);
    return surahName(start.s) + ' → ' + surahName(end.s);
  }

  // Converts an old-format plan {id,title,verses:[...]} → new {start,end}. Falls through for new-format.
  function normalizePlan(plan) {
    if (plan.start && plan.end) return plan;
    return plan;
  }

  // Expand a plan to a legacy plan object the matcher expects: { id, title, verses: [str], range }.
  function materializePlan(plan) {
    if (plan.start && plan.end) {
      const vs = rangeVerses(plan.start, plan.end);
      return {
        id: plan.id,
        title: plan.title || rangeTitle(plan.start, plan.end),
        range: rangeLabel(plan.start, plan.end),
        start: plan.start, end: plan.end,
        verses: vs.map(v => v.text),
        coords: vs
      };
    }
    // Legacy preset plan (array of verses already).
    return { ...plan, coords: (plan.verses || []).map((t, i) => ({ s: 0, a: i + 1, text: t })) };
  }

  // Describe the assigned passages, independent of the open page or completion.
  function dailyRange(pages) {
    const groups = [];
    for (const page of pages) {
      const last = groups.at(-1);
      if (last && last.page + 1 === page.page) {
        last.end = page.end;
        last.page = page.page;
      } else groups.push({...page});
    }
    const ref = v => surahName(v.s) + ' ' + toArabicNum(v.a);
    return groups.map(({start,end}) => 'من ' + ref(start) + ' إلى ' + ref(end)).join('، ثم ');
  }

  root.QuranHelpers = { dailyRange, toArabicNum, surahName, ayahCount, verseText, rangeVerses, rangeVerseCount, rangeLabel, rangeTitle, normalizePlan, materializePlan };
})(typeof self !== 'undefined' ? self : globalThis);
