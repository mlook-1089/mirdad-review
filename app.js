/* ============ حالة التشغيل ============ */
let asrWorker = null;
let recorder = null, stream = null, chunks = [], start = 0, timer = null;
let audioCtx = null, analyser = null, raf = null, recording = false, busy = false;
let liveState = null, liveSource = null, liveCapture = null, liveSink = null;
/* ============ Confetti ============ */
function confetti() {
  const wrap = document.createElement('div');
  wrap.className = 'confetti-wrap';
  document.body.appendChild(wrap);
  const colors = ['#E3C170', '#1F8A5B', '#0B3B5C', '#3657B8', '#A8841F'];
  for (let i = 0; i < 80; i++) {
    const p = document.createElement('i');
    p.style.left = Math.random() * 100 + 'vw';
    p.style.top = -10 + 'vh';
    p.style.background = colors[i % colors.length];
    p.style.animationDelay = (Math.random() * 0.4) + 's';
    p.style.animationDuration = (1.8 + Math.random() * 1.2) + 's';
    p.style.transform = 'rotate(' + (Math.random() * 360) + 'deg)';
    wrap.appendChild(p);
  }
  setTimeout(() => wrap.remove(), 3500);
}
if ($('musPrev')) $('musPrev').onclick = () => stepMushaf(-1);
if ($('musNext')) $('musNext').onclick = () => stepMushaf(1);
// تنقّل المصحف بالسحب الأفقي
(function attachMushafSwipe() {
  const card = $('mushafCard'); if (!card) return;
  let sx = 0, sy = 0, tracking = false;
  card.addEventListener('touchstart', e => { if (e.touches.length !== 1) return; sx = e.touches[0].clientX; sy = e.touches[0].clientY; tracking = true; }, { passive: true });
  card.addEventListener('touchend', e => {
    if (!tracking) return; tracking = false;
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    stepMushaf(dx > 0 ? 1 : -1); // RTL: السحب يمينًا = الصفحة التالية
  }, { passive: true });
})();
/* ============ المحرك الصوتي — كما كان ============ */
function ensureWorker() {
  if (!window.Worker) throw Error('المتصفح لا يدعم تشغيل محرك التحليل.');
  if (asrWorker) return asrWorker;
  const worker = new Worker('asr-worker.js?v=5');
  asrWorker = worker;
  worker.onmessage = e => {
    if (worker !== asrWorker) return;
    const msg = e.data;
    if (msg.type === 'progress') {
      if (liveState && !liveState.done) updateInitBar(msg.message, msg.n, msg.total);
      return;
    }
    if (msg.type?.startsWith('live-')) {
      const st = liveState; if (!st || st.id !== msg.id || st.done) return;
      if (msg.type === 'live-ready') { st.ready = true; hideInit(); setLiveBadge('مباشر', 'ok'); return; }
      if (msg.type === 'live-update') { st.latest = msg; if (!st.finalizing) renderLive(st, msg); return; }
      if (msg.type === 'live-result') { st.latest = msg; settleLive(st, msg); return; }
      if (msg.type === 'live-error') { settleLive(st, { error: msg.message || 'تعذر التحليل.' }); return; }
    }
  };
  worker.onerror = () => { if (worker !== asrWorker) return; resetWorker('تعذر تشغيل المحرك المحلي.'); };
  return worker;
}
function resetWorker(reason) {
  const w = asrWorker; asrWorker = null; if (w) w.terminate();
  if (liveState && !liveState.done) settleLive(liveState, { error: reason });
}
function updateInitBar(label, n = null, total = null) {
  $('initPanel').hidden = false;
  $('initLabel').textContent = label + (n != null && total ? ' (' + Math.round(n / total * 100) + '%)' : '');
  $('initBar').style.width = (n != null && total ? Math.round(n / total * 100) : 15) + '%';
}
function hideInit() { $('initPanel').hidden = true; }
function setLiveBadge(label, kind = '') {
  const el = $('liveBadge'); el.textContent = label; el.className = 'u-pill' + (kind ? ' ' + kind : '');
}

function renderLive(st, msg = null) {
  $('livePanel').hidden = false;
  const plan = st.planFull;
  const total = plan.verses.length;
  let verified = 0, items = [], alignmentOk = false;
  if (msg && msg.letters >= 3 && msg.confidence >= 0.72) {
    try {
      const m = QuranMatch.align(plan, msg.text);
      verified = m.verified; items = m.items; alignmentOk = true;
    } catch (e) {}
  }
  const percent = Math.round(100 * verified / Math.max(1, total));
  $('livePercent').textContent = percent + '%';
  $('liveCount').textContent = toAr(verified) + ' من ' + toAr(total) + ' آيات';
  $('liveBar').style.width = percent + '%';
  $('livePanel').className = 'live-card' + (percent >= 90 ? ' ok' : percent >= 40 ? ' warn' : percent > 0 ? ' bad' : '');
  if (msg) $('liveDetail').textContent = 'حُلّل ' + toAr(msg.chunks) + ' مقطع — يتحدث عند الوقفات.';
  // Mushaf dock: grade + error count mirror the alignment while recording
  if ($('mushafCard')?.classList.contains('mus-live')) {
    $('musGrade').textContent = 'د\u00A0' + toAr(percent);
    const missing = Math.max(0, total - verified);
    $('musCountError').textContent = toAr(missing);
    // Verses not yet reached count as "تنبيه" (soft) once the student is actively past them:
    // we approximate this as (verified + current) vs total – the gap outside the heard window.
    $('musCountAlert').textContent = toAr(Math.max(0, total - verified - (alignmentOk ? 1 : 0)));
  }

  // Highlight verses in mushaf
  if (alignmentOk) {
    const highlighted = {};
    items.forEach((v, i) => {
      if (v.status === 'matched') highlighted[i] = 'matched';
      else if (v.status === 'partial') highlighted[i] = 'partial';
    });
    // Mark the first unmatched verse as "current"
    const firstUnmatched = items.findIndex(v => v.status !== 'matched');
    if (firstUnmatched >= 0 && items.slice(0, firstUnmatched).some(v => v.status === 'matched')) {
      highlighted[firstUnmatched] = 'current';
    }
    updateMushafHighlight(highlighted);
  }
}

/* ============ عارض المصحف QCF ============ */
const mushafState = { planKey: null, pages: [], pageIndex: 0, highlights: {}, firstUnmatched: null };

// مؤقّت شريط المصحف — يبدأ مع التسجيل ويتوقف عند الحفظ
let _musTimerId = 0, _musTimerStart = 0;
function _fmtTime(s) { const m = Math.floor(s / 60), r = s % 60; return toAr(String(m).padStart(2, '0')) + ':' + toAr(String(r).padStart(2, '0')); }
function startMushafTimer() {
  stopMushafTimer();
  _musTimerStart = Date.now();
  const tick = () => { const s = Math.floor((Date.now() - _musTimerStart) / 1000); const t = $('musTime'); if (t) t.textContent = _fmtTime(s); };
  tick();
  _musTimerId = setInterval(tick, 500);
}
function stopMushafTimer() {
  if (_musTimerId) { clearInterval(_musTimerId); _musTimerId = 0; }
  $('musTimer')?.classList.remove('running');
}

function planKey(plan) { return plan.start.s + ':' + plan.start.a + '→' + plan.end.s + ':' + plan.end.a; }

async function loadMushafForPlan(plan) {
  // كل مرة تُفتح فيها خطة اليوم: الآيات مخفية افتراضيًا، لا ينكشف إلا ما يسمّعه الطالب.
  $('mushafCard')?.classList.remove('mus-hide-unread');
  const key = planKey(plan);
  if (mushafState.planKey === key && mushafState.pages.length) {
    // Same plan — re-render current page without reload
    renderMushafPage();
    return;
  }
  mushafState.planKey = key;
  mushafState.highlights = {};
  mushafState.firstUnmatched = null;
  const pages = [plan.page];
  if (!pages.length) {
    $('mushafStage').innerHTML = '<div class="u-empty"><div class="icon">⚠️</div><div>خطة غير صالحة.</div></div>';
    setMushafTop('—', '—', '—');
    return;
  }
  mushafState.pages = pages;
  mushafState.pageIndex = 0;
  await renderMushafPage();
  // Preload adjacent fonts quietly
  if (pages[1]) MushafView.ensurePageFont(pages[1]);
}

// SURAH_NAMES lookup for the top bar
const SURAH_AR = ['الفاتحة','البقرة','آل عمران','النساء','المائدة','الأنعام','الأعراف','الأنفال','التوبة','يونس','هود','يوسف','الرعد','إبراهيم','الحجر','النحل','الإسراء','الكهف','مريم','طه','الأنبياء','الحج','المؤمنون','النور','الفرقان','الشعراء','النمل','القصص','العنكبوت','الروم','لقمان','السجدة','الأحزاب','سبأ','فاطر','يس','الصافات','ص','الزمر','غافر','فصلت','الشورى','الزخرف','الدخان','الجاثية','الأحقاف','محمد','الفتح','الحجرات','ق','الذاريات','الطور','النجم','القمر','الرحمن','الواقعة','الحديد','المجادلة','الحشر','الممتحنة','الصف','الجمعة','المنافقون','التغابن','الطلاق','التحريم','الملك','القلم','الحاقة','المعارج','نوح','الجن','المزمل','المدثر','القيامة','الإنسان','المرسلات','النبأ','النازعات','عبس','التكوير','الانفطار','المطففين','الانشقاق','البروج','الطارق','الأعلى','الغاشية','الفجر','البلد','الشمس','الليل','الضحى','الشرح','التين','العلق','القدر','البينة','الزلزلة','العاديات','القارعة','التكاثر','العصر','الهمزة','الفيل','قريش','الماعون','الكوثر','الكافرون','النصر','المسد','الإخلاص','الفلق','الناس'];

// الحزب = نصف الجزء؛ الجزء = ٢٠ صفحة، فالحزب ≈ ١٠ صفحات. تقريب كافٍ لعرض البنر.
function hizbOfPage(p) { return Math.min(60, Math.ceil(p / 10.0667)); }

function setMushafTop(page, mid, sura) {
  const el = $('musTopPage'); if (el) el.textContent = page;
  const bl = $('musTopMid');  if (bl) bl.innerHTML = mid; // mid may contain <span dir="ltr"> wrappers
  const su = $('musTopSura'); if (su) su.textContent = sura;
}

async function renderMushafPage() {
  const p = mushafState.pages[mushafState.pageIndex];
  if (!p) return;
  const stage = $('mushafStage').cloneNode(false);
  $('mushafStage').replaceWith(stage);
  if(S.parts.some(part=>part[0].page===p&&part[0].start.a!==1&&Object.keys(MUSHAF_INDEX).find(k=>MUSHAF_INDEX[k]===p)!==part[0].start.s+':'+part[0].start.a))fallback(stage,p);
  else try { await MushafView.renderPage(stage, p, {
    highlights: mushafState.highlights,
    onAyahTap: a => { /* reserved for teacher error-mark mode */ }
  });
  } catch { fallback(stage,p) }
  if(!stage.isConnected||active?.page!==p)return;
  // اقرأ اسم السورة المهيمنة على الصفحة من أول segment
  let suraName = '';
  const firstSeg = stage.querySelector('.ms-seg');
  if (firstSeg) suraName = SURAH_AR[(+firstSeg.dataset.s || 1) - 1] || '';
  // dir="ltr" على الأرقام يمنع القلب ثنائي الاتجاه (bidi) الذي يدمج أرقامًا متجاورة
  const topMid = current().plan.range;
  setMushafTop(
    toAr(p),
    topMid,
    suraName ? 'سورة ' + suraName : ''
  );

}
function stepMushaf(delta){ if(!recording&&!busy&&!$('recordBtn').disabled) selectPage(position+delta) }
function updateMushafHighlight(hl) {
  // Live alignment: `hl` is keyed by verse index within the plan's verses array.
  const plan = QuranHelpers.materializePlan(current().plan);
  const byCoord = {};
  Object.keys(hl).forEach(i => {
    const v = plan.coords[+i]; if (!v) return;
    byCoord[v.s + ':' + v.a] = hl[i];
  });
  mushafState.highlights = byCoord;
  // Auto-flip to the page that holds the current verse
  const currentKey = Object.keys(byCoord).find(k => byCoord[k] === 'current');
  if (currentKey && window.MUSHAF_INDEX) {
    const targetPage = window.MUSHAF_INDEX[currentKey];
    const idx = mushafState.pages.indexOf(targetPage);
    if (idx >= 0 && idx !== mushafState.pageIndex) {
      mushafState.pageIndex = idx;
      renderMushafPage();
      return;
    }
  }
  const stage = $('mushafStage');
  MushafView.applyHighlights(stage, byCoord);
  // Old-style legacy box (test view) also updated:
  const box = $('versesBox');
  if (!box) return;
  Object.keys(hl).forEach(i => {
    const el = box.querySelector('.ayah-' + i);
    if (el) {
      el.classList.remove('matched', 'partial', 'current');
      el.classList.add(hl[i]);
    }
  });
}

function settleLive(st, value) { if (st.done) return; st.done = true; st.value = value; st.resolve(value); }

function startLiveRecognition(plan) {
  const id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
  let resolve; const promise = new Promise(r => resolve = r);
  const planFull = QuranHelpers.materializePlan(plan);
  const st = { id, plan, planFull, promise, resolve, done: false, ready: false, latest: null, accepting: false, finalizing: false, resampler: null, capture: 'none', flushResolve: null };
  liveState = st;
  updateInitBar('تهيئة محرك المطابقة…');
  setLiveBadge('تهيئة', '');
  try { const w = ensureWorker(); w.postMessage({ type: 'live-start', id }); }
  catch (e) { settleLive(st, { error: e.message }); }
  return st;
}

function sendPcm(st, samples) {
  if (!st || st !== liveState || st.done || !st.accepting || !st.resampler) return;
  const out = st.resampler.push(samples);
  if (out.length) { try { asrWorker?.postMessage({ type: 'live-chunk', id: st.id, pcm: out.buffer }, [out.buffer]); } catch (e) { resetWorker('تعذر تمرير الصوت.'); } }
}

async function startCapture(st, mediaStream) {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (st.done) return false;
  if (!AC) { settleLive(st, { error: 'الصوت المباشر غير مدعوم.' }); return false; }
  try {
    audioCtx = new AC();
    liveSource = audioCtx.createMediaStreamSource(mediaStream);
    analyser = audioCtx.createAnalyser(); analyser.fftSize = 128; liveSource.connect(analyser);
    liveSink = audioCtx.createGain(); liveSink.gain.value = 0; liveSink.connect(audioCtx.destination);
    st.resampler = new LiveAudio.Resampler(audioCtx.sampleRate);
    if (audioCtx.audioWorklet && window.AudioWorkletNode) {
      try {
        await Promise.race([
          audioCtx.audioWorklet.addModule('capture-worklet.js?v=5'),
          new Promise((_, reject) => setTimeout(() => reject(Error('worklet timeout')), 5000))
        ]);
        liveCapture = new AudioWorkletNode(audioCtx, 'mirdad-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
        liveCapture.port.onmessage = e => {
          if (e.data?.type === 'pcm') sendPcm(st, new Float32Array(e.data.data));
          else if (e.data?.type === 'flushed' && st.flushResolve) { st.flushResolve(); st.flushResolve = null; }
        };
        st.capture = 'worklet';
      } catch (e) { liveCapture = null; }
    }
    if (!liveCapture && audioCtx.createScriptProcessor) {
      liveCapture = audioCtx.createScriptProcessor(4096, 1, 1);
      liveCapture.onaudioprocess = e => { sendPcm(st, e.inputBuffer.getChannelData(0)); e.outputBuffer.getChannelData(0).fill(0); };
      st.capture = 'script';
    }
    if (!liveCapture) throw Error('التقاط الصوت غير مدعوم.');
    liveSource.connect(liveCapture); liveCapture.connect(liveSink);
    if (audioCtx.state === 'suspended') await Promise.race([audioCtx.resume(), new Promise(r => setTimeout(r, 1500))]);
    if (audioCtx.state !== 'running') throw Error('قناة الصوت لم تبدأ.');
    return true;
  } catch (e) {
    if (!st.done) { resetWorker(e.message); settleLive(st, { error: e.message }); }
    return false;
  }
}

async function finishCapture(st) {
  if (!st) return null;
  st.finalizing = true;
  if (st.done) { st.accepting = false; return st.value; }
  updateInitBar('التحقق النهائي من التسميع…');
  if (st.capture === 'worklet' && liveCapture?.port) {
    await new Promise(resolve => {
      const t = setTimeout(() => { st.flushResolve = null; resolve(); }, 400);
      st.flushResolve = () => { clearTimeout(t); resolve(); };
      try { liveCapture.port.postMessage({ type: 'flush' }); } catch (e) { clearTimeout(t); resolve(); }
    });
  }
  if (st.resampler && st.accepting) {
    const out = st.resampler.flush();
    if (out.length) { try { asrWorker?.postMessage({ type: 'live-chunk', id: st.id, pcm: out.buffer }, [out.buffer]); } catch (e) {} }
  }
  st.accepting = false;
  try { asrWorker?.postMessage({ type: 'live-stop', id: st.id }); } catch (e) { settleLive(st, { error: e.message }); }
  let timeout;
  const result = await Promise.race([st.promise, new Promise(r => { timeout = setTimeout(() => { resetWorker('لم يكتمل التحليل.'); r({ error: 'تجاوز التحقق الحد الزمني.' }); }, 120000); })]);
  clearTimeout(timeout);
  return result;
}

function cancelLive() {
  const st = liveState;
  if (st && !st.done) { try { asrWorker?.postMessage({ type: 'live-cancel', id: st.id }); } catch (e) {} settleLive(st, { error: 'أُلغي التسميع.' }); }
  liveState = null; $('livePanel').hidden = true; hideInit();
}

function stopCaptureGraph() {
  if (liveCapture) { try { liveCapture.disconnect(); } catch (e) {} if (liveCapture.port) { liveCapture.port.onmessage = null; try { liveCapture.port.close(); } catch (e) {} } if ('onaudioprocess' in liveCapture) liveCapture.onaudioprocess = null; liveCapture = null; }
  if (liveSource) { try { liveSource.disconnect(); } catch (e) {} liveSource = null; }
  if (liveSink) { try { liveSink.disconnect(); } catch (e) {} liveSink = null; }
}

/* ============ النتيجة النهائية ============ */
async function finalize(liveData, plan, studentId, duration) {
  busy = true;
  const planFull = QuranHelpers.materializePlan(plan);
  const r = {
    id: crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    student: studentId,
    planId: plan.id || (plan.start ? plan.start.s + ':' + plan.start.a + '→' + plan.end.s + ':' + plan.end.a : 'custom'),
    planTitle: planFull.title,
    range: planFull.range,
    created: Date.now(),
    duration,
    status: 'unverified',
    result: null
  };
  if (liveData && !liveData.error && liveData.text) {
    try {
      r.result = QuranMatch.verify(planFull, liveData.text, liveData.confidence, [planFull], { letters: liveData.letters });
      r.result.text = liveData.text;
      r.status = r.result.status;
    } catch (e) {
      r.result = { status: 'unverified', reason: 'تعذر تطبيق المطابقة: ' + e.message, pct: null, verified: null, total: planFull.verses.length };
    }
  } else {
    r.result = { status: 'unverified', reason: liveData?.error || 'لم يتعرف المحرك على صوت كافٍ.', pct: null, verified: null, total: planFull.verses.length };
  }

  try {

    const saved=await saveResult(r,plan);
    showCurrent(r);
    if(saved) afterResult(r);
    // Freeze the mushaf highlighting on the final per-verse status
    if (r.result?.items) {
      const final = {};
      r.result.items.forEach((item,i) => { const v=planFull.coords[i];
        final[v.s + ':' + v.a] = item.status;
      });
      mushafState.highlights = final;
      MushafView.applyHighlights($('mushafStage'), final);
    }
    // بعد انتهاء التسميع: نكشف كل الآيات ليرى الطالب نتيجته على المصحف،
    // ونوقف عدّاد المصحف وتظل العدّادات تعرض النتيجة النهائية.
    $('mushafCard')?.classList.remove('mus-hide-unread');
    stopMushafTimer();
    $('mushafCard')?.classList.remove('mus-live');
    $('musSave')?.removeAttribute('disabled');
    const msg = r.status === 'complete' ? (assignment.todo.length?'حُفظ الوجه. تابع وردك.':'أتممت ورد اليوم، بارك الله فيك.') :
      r.status === 'incomplete' ? 'الورد ناقص — راجع الآيات غير المتحقق منها.' :
      r.status === 'wrong' ? 'المقدار لا يطابق الورد المطلوب.' :
      'تعذر التحقق — أعد التسميع في مكان هادئ.';
    if(saved) toast(msg, r.status === 'complete' ? 'ok' : 'info', 4500);
    if (r.status === 'complete') confetti();
  } catch (e) { toast('تعذر حفظ النتيجة محليًا.', 'bad'); }
  busy = false;
  setMicIdle();
}

function showCurrent(r) {
  const el = $('currentResult');
  const s = resultStatus(r);
  const kind = s === 'complete' ? 'ok' : s === 'incomplete' ? 'warn' : s === 'wrong' ? 'bad' : 'brand';
  const pct = r.result?.pct ?? 0;
  const verified = r.result?.verified ?? 0, total = r.result?.total ?? 0;
  el.hidden = false;
  el.innerHTML =
    '<div class="u-note ' + kind + '">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;">' +
        '<strong>نتيجة التحقق</strong>' + pillFor(s) +
      '</div>' +
      '<div style="display:flex;gap:14px;flex-wrap:wrap;font-weight:700;">' +
        '<span>التغطية: ' + toAr(pct) + '%</span>' +
        '<span>الآيات: ' + toAr(verified) + '/' + toAr(total) + '</span>' +
      '</div>' +
      '<p style="margin-top:6px;font-weight:500;line-height:1.7;">' + esc(r.result?.reason || '') + '</p>' +
    '</div>';
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/* ============ المسجّل ============ */
function setMicRecording() { $('action').textContent='إنهاء';
  $('recordBtn').classList.add('on');
  $('recordBtn').setAttribute('aria-label', 'إيقاف التسميع');
  $('waveform').classList.add('on');
  setRecState('يسمّع الآن', 'warn');
  $('recHint').textContent = 'اقرأ وردك بوضوح، ثم اضغط لإنهاء التسميع.';
}
function setMicIdle() { stopMushafTimer(); $('action').textContent='بدء التسميع'; $('mushafCard').classList.remove('mus-live','mus-hide-unread');
  $('recordBtn').classList.remove('on');
  $('recordBtn').setAttribute('aria-label', 'بدء التسميع');
  $('waveform').classList.remove('on');
  setRecState('جاهز', '');
  $('recHint').textContent = 'اضغط لبدء التسميع · التحقق يتم على جهازك';
  $('timer').textContent = '00:00';
}
function setRecState(text, kind = '') {
  const el = $('recState'); el.textContent = text; el.className = 'u-pill' + (kind ? ' ' + kind : '');
}

$('recordBtn').onclick = async () => {
  if (recording) {
    if (recorder?.state === 'recording') { setRecState('يتحقق نهائيًا…', 'info'); recorder.stop(); }
    return;
  }
  if (busy || !current().plan) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    toast('المتصفح لا يدعم التسجيل المباشر.', 'bad'); return;
  }

  $('currentResult').hidden = true;
  // Fresh mushaf for this attempt — clear highlights and start with every verse hidden.
  // كل آية تنكشف لحظة يسمّعها الطالب؛ قبلها تبقى ضبابية.
  mushafState.highlights = {};
  MushafView.applyHighlights($('mushafStage'), {});
  $('mushafCard')?.classList.add('mus-hide-unread');
  const planLen = QuranHelpers.materializePlan(current().plan).verses.length;
  $('musCountError').textContent = toAr(planLen);
  $('musCountAlert').textContent = toAr(0);
  $('musGrade').textContent = 'د\u00A0٠';
  $('mushafCard')?.classList.add('mus-live');
  $('musTimer')?.classList.add('running');
  startMushafTimer();
  setRecState('تهيئة الميكروفون…', 'info');
  $('recordBtn').disabled = true;
  const target = { plan: current().plan, student: currentStudentId };
  let st = null;

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const supported = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(t));
    recorder = new MediaRecorder(stream, supported ? { mimeType: supported } : undefined);
    chunks = []; let failed = false;
    recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
    recorder.onerror = () => { failed = true; recording = false; cancelLive(); resetWorker('حدث خطأ في التسجيل.'); stopVisual(); setMicIdle(); toast('حدث خطأ في التسجيل.', 'bad'); $('recordBtn').disabled = false; };

    recorder.onstop = async () => {
      if (failed) return;
      const duration = Math.max(0, (Date.now() - start) / 1000);
      recording = false; $('recordBtn').disabled=true; clearInterval(timer); cancelAnimationFrame(raf);
      setRecState('يتحقق نهائيًا…', 'info');
      chunks = [];
      const finalPromise = finishCapture(st);
      if (st?.capture === 'worklet') await new Promise(r => setTimeout(r, 300));
      stopVisual();
      let liveData; try { liveData = await finalPromise; } catch (e) { liveData = { error: e.message }; }
      liveState = null;
      $('livePanel').hidden = true;
      hideInit();
      if (duration < 1) { toast('التسميع قصير جدًا.', 'warn'); setMicIdle(); $('recordBtn').disabled = false; return; }
      $('recordBtn').disabled = false;
      await finalize(liveData, target.plan, target.student, duration);
    };

    st = startLiveRecognition(target.plan);
    const captureReady = await startCapture(st, stream);
    recorder.start(500);
    start = Date.now(); recording = true; st.accepting = captureReady && !st.done;
    setMicRecording();
    $('recordBtn').disabled = false;

    timer = setInterval(() => {
      const sec = (Date.now() - start) / 1000;
      $('timer').textContent = fmt(sec);
      if (sec >= 1200 && recorder.state === 'recording') recorder.stop(); // 20m cap
    }, 250);

    if (analyser) {
      const a = new Uint8Array(analyser.frequencyBinCount);
      const bars = [...$('waveform').children];
      const animate = () => {
        if (!recording) return;
        analyser.getByteFrequencyData(a);
        bars.forEach((b, i) => { const val = (a[i * 2] || 0) / 255; b.style.height = (18 + Math.round(val * 100)) + '%'; });
        raf = requestAnimationFrame(animate);
      };
      animate();
    }
  } catch (e) {
    cancelLive(); resetWorker('تعذر بدء التسجيل.'); stopVisual(); recording = false;
    setMicIdle(); $('recordBtn').disabled = false;
    toast('تعذر بدء التسميع. امنح إذن الميكروفون.', 'bad');
  }
};

function stopVisual() {
  stopCaptureGraph();
  clearInterval(timer); cancelAnimationFrame(raf);
  [...$('waveform').children].forEach(b => b.style.height = '20%');
  if (audioCtx) { audioCtx.close().catch(() => {}); audioCtx = null; }
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
}

let position=0,currentStudentId,active,assignment;
const current=()=>({plan:active});
function render(){
  const s=students[0];
  currentStudentId=s.id;
  $('reader').hidden=$('history').hidden=false;
  $('history').onclick=()=>historyFor(students[0]);
  $('hello').textContent=s.name+' · '+pretty(date);
  assignment=S.status(s,date);
  const {pages,todo,done}=assignment;
  $('progress').style.width=100*done/(pages.length||1)+'%';
  $('remaining').textContent=pages.length?toAr(done)+' / '+toAr(pages.length):'';
  $('reading').hidden=!pages.length;
  $('empty').hidden=!!pages.length;
  if(!pages.length){
    active=null;
    $('title').textContent=date<s.plans[0].start?'تبدأ مراجعتك قريبًا':'اليوم راحة';
    let d=S.shift(date,1);
    while(!S.status(s,d).pages.length)d=S.shift(d,1);
    $('empty').textContent='وردك القادم يوم '+pretty(d)+' · '+ranges(S.status(s,d).pages);
  }else selectPage(todo.length?pages.indexOf(todo[0]):0);
  retryPending();
}
function selectPage(i){
  const v=assignment.pages[i];
  if(!v)return;
  position=i;
  active={...v,range:label(v),date,plan:students[0].plans.findLast(p=>p.start<=date).id};
  $('title').textContent=(assignment.todo.length?'ورد اليوم':'أتممت ورد اليوم')+' · ص '+toAr(v.page);
  $('action').textContent=assignment.results[v.page]?.status==='complete'?'إعادة التسميع':'بدء التسميع';
  $('musPrev').disabled=i===0;
  $('musNext').disabled=i===assignment.pages.length-1;
  $('currentResult').hidden=true;
  loadMushafForPlan(active);
}
function fallback(stage,page){
  if(active?.page!==page)return;
  stage.innerHTML='<div class="plain">'+QuranHelpers.rangeVerses(active.start,active.end).map(v=>
    '<span class="ms-seg" data-s="'+v.s+'" data-a="'+v.a+'">'+esc(v.text)+' ﴿'+toAr(v.a)+'﴾ </span>').join('')+'</div>';
  MushafView.applyHighlights(stage,mushafState.highlights);
}
const pendingKey=()=> 'mirdad-pending-'+currentStudentId;
async function saveResult(r,plan){
  const body={date:plan.date,plan:plan.plan,page:plan.page,id:r.student,status:r.status,pct:r.result?.pct||0};
  try{await api('record',body);return true}
  catch(e){
    if(e.status && e.status!==409 && e.status<500 && e.status!==401){toast(failure(e),'bad');return false}
    const key=pendingKey();
    localStorage.setItem(key,JSON.stringify([...JSON.parse(localStorage.getItem(key)||'[]'),body]));
    toast('حُفظت المحاولة على جهازك. سنعيد إرسالها عند الاتصال أو فتح الورد.','info',6500);
    return false;
  }
}
let sending=false;
async function retryPending(){
  if(!currentStudentId||sending||busy||recording)return;
  const key=pendingKey();
  const pending=JSON.parse(localStorage.getItem(key)||'[]');
  if(!pending.length)return;
  sending=true;
  try{
    for(const item of pending){
      try{await api('record',item)}
      catch(e){if(e.status!==400)throw e;toast(failure(e),'bad')}
      localStorage.setItem(key,JSON.stringify(JSON.parse(localStorage.getItem(key)).slice(1)));
    }
    if(!recording&&!busy)render();
  }catch(e){toast(failure(e),'bad')}finally{sending=false}
}
window.addEventListener('online',retryPending);
function afterResult(r){
  assignment=S.status(students[0],date);
  $('remaining').textContent=toAr(assignment.done)+' / '+toAr(assignment.pages.length);
  $('progress').style.width=100*assignment.done/assignment.pages.length+'%';
  if(!assignment.todo.length)$('title').textContent='أتممت ورد اليوم';
  else if(r.status==='complete'){
    const next=document.createElement('button');
    next.className='primary wide';next.textContent='متابعة الورد ←';
    next.onclick=()=>selectPage(assignment.pages.indexOf(assignment.todo[0]));
    $('currentResult').append(next);
  }
}
setInterval(()=>{if(currentStudentId&&!busy&&!recording&&!$('recordBtn').disabled&&S.today()!==date)enter()},60000);
