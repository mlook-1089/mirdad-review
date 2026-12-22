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

/* ============ المحرك الصوتي — كما كان ============ */
function ensureWorker() {
  if (!window.Worker) throw Error('المتصفح لا يدعم تشغيل محرك التحليل.');
  if (asrWorker) return asrWorker;
  const worker = new Worker('asr-worker.js?v=31');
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
      if (msg.type === 'live-update') { st.latest = msg; if (!st.finalizing) followPages(st,msg); return; }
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

function followPages(st,msg,final=false){
  if(msg?.error||!msg?.text)return msg;
  const words=QuranMatch.words(msg.text);
  const remaining={...msg,text:words.slice(st.offset).join(' ')};
  while(remaining.text&&position>=0&&position+1<assignment.pages.length){
    const split=QuranMatch.splitPage(st.planFull,remaining);
    if(!split)break;
    const finished=st.plan;
    const row={student:currentStudentId,status:split.result.status,result:split.result};
    st.writes=st.writes.then(async()=>{
      if(await saveResult(row,finished)){
        assignment=S.status(students[0],date);
        showDailyRange();
        $('remaining').textContent=toAr(assignment.done)+' / '+toAr(assignment.pages.length);
        $('progress').style.width=100*assignment.done/assignment.pages.length+'%';
      }
    }).catch(()=>toast('تعذّر حفظ الوجه. راجع السجل.','bad'));
    st.offset+=split.consumed;
    remaining.text=split.rest;
    const next=assignment.pages[position+1];
    prepare(next.page);
    rail.scrollTo({left:-(next.page-1)*rail.clientWidth,behavior:'instant'});
    displayPage(next.page);
    st.plan=active;
    st.planFull=QuranHelpers.materializePlan(active);
    savePlace(active.start);
    if(row.status==='incomplete')toast('انتقلت للوجه التالي. بقي نقص في الوجه السابق.');
  }
  if(!final)renderLive(st,remaining);
  return remaining;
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
    const last=items.findLastIndex(item=>item.status==='matched'||item.status==='partial');
    if(last>=0)savePlace(plan.coords[last]);
    updateMushafHighlight(highlighted);
  }
}

/* ============ عارض المصحف QCF ============ */
const mushafState = { highlights: {} };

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

// Keep the whole book in reading order, with a moving window of rendered pages.
const bookPages=S.cycle({hizbs:Array.from({length:60},(_,i)=>i+1)});
const rail=$('mushafRail');
const sheets=bookPages.map(v=>{
  const el=document.createElement('section');
  el.className='sheet';
  el.setAttribute('aria-label','صفحة '+toAr(v.page));
  rail.append(el);
  return el;
});
let pageNumber=0,scrollFrame,resizeTimer;
const readyPages=new Set();
function prepare(p){
  const sheet=sheets[p-1];
  if(!sheet||readyPages.has(p))return;
  readyPages.add(p);
  const v=bookPages[p-1];
  const body=document.createElement('div');
  body.className='mushaf-stage';
  const verses=QuranHelpers.rangeVerses(v.start,v.end);
  body.innerHTML='<div class="plain">'+verses.map(a=>
    (a.a===1?'<div class="chapter">سورة '+QuranHelpers.surahName(a.s)+'</div>'+
     (a.s!==1&&a.s!==9?'<div class="bism">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</div>':''):'')+
    '<span class="ms-seg" data-s="'+a.s+'" data-a="'+a.a+'">'+esc(a.text)+' ﴿'+toAr(a.a)+'﴾ </span>').join('')+'</div>';
  const exact=document.createElement('div');
  exact.className='mushaf-stage preparing';
  exact.setAttribute('aria-hidden','true');
  const foot=document.createElement('small');
  foot.className='folio';foot.textContent=toAr(p);
  sheet.append(body,exact,foot);
  decoratePage(body,p);
  MushafView.renderPage(exact,p).then(()=>{
    if(!exact.isConnected||!exact.querySelector('.ms-seg'))return;
    if(p===pageNumber){
      MushafView.applyHighlights(exact,mushafState.highlights);
      exact.id='mushafStage';
    }
    decoratePage(exact,p);
    exact.classList.remove('preparing');
    exact.removeAttribute('aria-hidden');
    body.remove();
  }).catch(()=>exact.remove());
}
function displayPage(p){
  if(!sheets[p-1])return;
  const previous=pageNumber;
  pageNumber=p;
  const old=$('mushafStage');
  if(old){old.removeAttribute('id');MushafView.applyHighlights(old,{})}
  mushafState.highlights={};
  for(const n of [p,p+1,p-1,p+2,p-2])prepare(n);
  for(const n of readyPages)if(Math.abs(n-p)>3){
    sheets[n-1].replaceChildren();readyPages.delete(n);
  }
  sheets[p-1].querySelector('.mushaf-stage:not(.preparing)').id='mushafStage';
  if(previous&&previous!==p&&!recording)document.body.classList.remove('controls');
  if(previous!==p)savePlace(assignment.pages.find(v=>v.page===p)?.start||bookPages[p-1].start);
  position=assignment.pages.findIndex(v=>v.page===p);
  const v=assignment.pages[position];
  active=v?{...v,range:label(v),date,plan:students[0].plans.findLast(x=>x.start<=date).id}:null;
  $('sheetNumber').textContent='ص '+toAr(p);
  $('restLabel').hidden=!!assignment.pages.length;
  $('recordBtn').hidden=!active;
  $('backToPlan').hidden=!!active||!assignment.pages.length;
  if(!recording)$('action').textContent=assignment.results[p]?.status==='complete'?'إعادة التسميع':'بدء التسميع';
  $('musPrev').disabled=p===1;
  $('musNext').disabled=p===604;
  $('currentResult').hidden=true;
}
const locked=()=>recording||busy||$('recordBtn').disabled;
function goToPage(p,smooth=false){
  if(!sheets[p-1]||locked())return;
  prepare(p);
  const animate=smooth&&Math.abs(pageNumber-p)===1&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
  rail.scrollTo({left:-(p-1)*rail.clientWidth,behavior:animate?'smooth':'instant'});
  if(!animate)displayPage(p);
}
function stepMushaf(delta){goToPage(pageNumber+delta,true)}
function selectPage(i){if(assignment.pages[i])goToPage(assignment.pages[i].page,true)}
rail.addEventListener('scroll',()=>{
  if(scrollFrame)return;
  scrollFrame=requestAnimationFrame(()=>{
    scrollFrame=0;
    if(!rail.clientWidth||locked())return;
    const p=Math.round(Math.abs(rail.scrollLeft)/rail.clientWidth)+1;
    if(p!==pageNumber)displayPage(p);
  });
},{passive:true});
window.addEventListener('resize',()=>{
  clearTimeout(resizeTimer);
  resizeTimer=setTimeout(()=>{if(pageNumber)rail.scrollLeft=-(pageNumber-1)*rail.clientWidth},120);
});
let idleTimer;
function armDismiss(){
  clearTimeout(idleTimer);
  if(!document.body.classList.contains('controls'))return;
  idleTimer=setTimeout(()=>{
    if(!locked() && $('modalWrap').hidden && $('currentResult').hidden &&
       !document.querySelector('.dock :focus-visible')){
      document.body.classList.remove('controls');
    }
  },4500);
}
function toggleControls(){
  if(recording||!locked()){
    const shown=document.body.classList.toggle('controls');
    if(!shown)$('currentResult').hidden=true;
  }
  armDismiss();
}
rail.onclick=e=>{
  const word=e.target.closest('.ms-seg');
  if(word&&!locked()&&!document.body.classList.contains('controls')&&!$('mushafStage').querySelector('.h-matched'))savePlace({s:+word.dataset.s,a:+word.dataset.a});
  toggleControls();
};
$('indexOpen').onclick=openIndex;
$('resumeVerse').onclick=()=>{const v=readPlace();if(v)jump(v)};
$('download').onclick=downloadReader;
$('downloadPrint').onclick=downloadPrint;
const dock=document.querySelector('.dock');
dock.addEventListener('pointerenter',()=>clearTimeout(idleTimer));
dock.addEventListener('pointerleave',armDismiss);
$('more').onclick=()=>{
  if(locked())return;
  clearTimeout(idleTimer);
  const options=$('options');
  const place=readPlace();
  $('resumeVerse').textContent=place?'آخر موضع · '+refText(place):'آخر موضع';
  $('resumeVerse').disabled=!place;
  if(localStorage.getItem(offlineEnabled)===currentStudentId&&!downloading){
    $('download').textContent='تحديث التنزيل';$('downloadPrint').hidden=false;
  }
  openModal('وردي', '',()=>{
    $('optionsHome').append(options);
    armDismiss();
  });
  $('modalBody').append(options);
  const themeLabel=()=>$('appearance').textContent=document.documentElement.classList.contains('dark')?'الوضع النهاري':'الوضع الليلي';
  themeLabel();
  $('appearance').onclick=()=>{$('themeBtn').click();themeLabel()};
  $('signOut').onclick=()=>$('exit').click();
  $('modalClose').focus({preventScroll:true});
};
$('musPrev').onclick=()=>{closeModal();stepMushaf(-1)};
$('musNext').onclick=()=>{closeModal();stepMushaf(1)};
$('backToPlan').onclick=()=>goToPage((assignment.todo[0]||assignment.pages[0]).page);
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||!pageNumber||!$('modalWrap').hidden||e.target.closest('input,button')||$('reader').hidden)return;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();stepMushaf(e.key==='ArrowLeft'?1:-1)}
  if(e.key==='Escape'&&document.body.classList.contains('controls'))toggleControls();
  if(['Enter',' '].includes(e.key)){e.preventDefault();toggleControls()}
});


function updateMushafHighlight(hl) {
  // Live alignment: `hl` is keyed by verse index within the plan's verses array.
  const plan = QuranHelpers.materializePlan(current().plan);
  const byCoord = {};
  Object.keys(hl).forEach(i => {
    const v = plan.coords[+i]; if (!v) return;
    byCoord[v.s + ':' + v.a] = hl[i];
  });
  mushafState.highlights = byCoord;
  MushafView.applyHighlights($('mushafStage'),byCoord);
}

function settleLive(st, value) { if (st.done) return; st.done = true; st.value = value; st.resolve(value); }

function startLiveRecognition(plan) {
  const id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
  let resolve; const promise = new Promise(r => resolve = r);
  const planFull = QuranHelpers.materializePlan(plan);
  const st = { id, plan, planFull, offset:0, writes:Promise.resolve(), promise, resolve, done: false, ready: false, latest: null, accepting: false, finalizing: false, resampler: null, capture: 'none', flushResolve: null };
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
          audioCtx.audioWorklet.addModule('capture-worklet.js?v=31'),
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
      const last=r.result.items.findLastIndex(v=>v.status==='matched'||v.status==='partial');
      if(last>=0&&liveData.confidence>=.72)savePlace(planFull.coords[last]);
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
    if(saved&&!assignment.results[plan.page]?.queued) toast(msg, r.status === 'complete' ? 'ok' : 'info', 4500);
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
function setMicIdle() { document.body.classList.add('controls'); rail.classList.remove('fixed'); stopMushafTimer(); $('action').textContent='بدء التسميع'; $('mushafCard').classList.remove('mus-live','mus-hide-unread');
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

  rail.classList.add('fixed');
  $('currentResult').hidden = true;
  highlightPlace($('mushafStage'),null);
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
      recording = false; document.body.classList.add('controls'); $('recordBtn').disabled=true; clearInterval(timer); cancelAnimationFrame(raf);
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
      liveData=followPages(st,liveData,true);
      await st.writes;
      $('recordBtn').disabled = false;
      if(st.offset&&(!liveData?.text||(!QuranMatch.align(st.planFull,liveData.text).matched&&QuranMatch.words(liveData.text).length<3))){
        setMicIdle();
        toast('انتهى التسجيل. راجع تقدّمك في السجل.');
        return;
      }
      await finalize(liveData, st.plan, target.student, duration);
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
      if (sec >= 600 && recorder.state === 'recording') recorder.stop(); // Match the worker limit.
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
function showDailyRange(){
  progressLine();
  const {pages,todo}=assignment;
  const state=todo.length?'ورد اليوم':'أتممت ورد اليوم';
  $('title').textContent=pages.length?state+' · '+QuranHelpers.dailyRange(pages):'لا ورد اليوم';
}
function render(){
  const s=students[0];
  currentStudentId=s.id;
  $('reader').hidden=$('history').hidden=false;
  $('history').onclick=()=>{if(!locked()){historyFor(students[0]);modalOnClose=armDismiss}};
  $('hello').textContent=s.name+' · '+pretty(date);
  assignment=S.status(s,date);
  showDailyRange();
  const {pages,todo,done}=assignment;
  $('progress').style.width=100*done/(pages.length||1)+'%';
  $('remaining').textContent=pages.length?toAr(done)+' / '+toAr(pages.length):'';
  document.body.classList.add('immersive');
  $('empty').hidden=!!pages.length;
  if(!s.plans.length){
    $('empty').textContent='يمكنك القراءة حتى يحدّد المعلّم وردك.';
    $('restLabel').textContent='قراءة حرة';
  }else if(!pages.length){
    let d=S.shift(date,1);
    while(!S.status(s,d).pages.length)d=S.shift(d,1);
    $('empty').textContent='الورد القادم · '+pretty(d)+' · '+ranges(S.status(s,d).pages);
  }
  const place=readPlace();
  const restore=place&&place.plan===s.plans.findLast(p=>p.start<=date)?.id;
  for(const n of readyPages)sheets[n-1].replaceChildren();
  readyPages.clear();
  if(restore)jump(place);
  else goToPage((todo[0]||pages[0]||(s.plans.length?S.cycle(s.plans.at(-1))[0]:{page:1})).page);
  if(localStorage.getItem(offlineEnabled)===s.id)$('downloadPrint').hidden=false;
  retryPending();
}
const pendingKey=()=> 'mirdad-pending-'+currentStudentId;
async function saveResult(r,plan){
  const body={date:plan.date,plan:plan.plan,page:plan.page,id:r.student,status:r.status,pct:r.result?.pct||0};
  try{await api('record',body);return true}
  catch(e){
    if(e.status && e.status!==409 && e.status<500 && e.status!==401){toast(failure(e),'bad');return false}
    const key=pendingKey();
    body.offline=true;
    localStorage.setItem(key,JSON.stringify([...JSON.parse(localStorage.getItem(key)||'[]'),body]));
    mergeQueued();
    toast('حُفظت المحاولة على جهازك. سنعيد إرسالها عند الاتصال أو فتح الورد.','info',6500);
    return true;
  }
}
let sending=false;
async function retryPending(){
  if(!navigator.onLine||!currentStudentId||sending||locked()||$('reader').hidden)return;
  const key=pendingKey();
  const pending=JSON.parse(localStorage.getItem(key)||'[]');
  if(!pending.length)return;
  sending=true;
  try{
    for(const item of pending){
      try{await api('record',item)}
      catch(e){if(e.status!==400&&!(e.status===409&&e.message.includes('تغيّر الورد')))throw e;toast(failure(e),'bad')}
      localStorage.setItem(key,JSON.stringify(JSON.parse(localStorage.getItem(key)).slice(1)));
    }
    if(!locked()){await api('load');render()}
  }catch(e){toast(failure(e),'bad')}finally{sending=false}
}
window.addEventListener('online',retryPending);
function afterResult(r){
  assignment=S.status(students[0],date);
  $('remaining').textContent=toAr(assignment.done)+' / '+toAr(assignment.pages.length);
  $('progress').style.width=100*assignment.done/assignment.pages.length+'%';
  showDailyRange();
  if(assignment.todo.length && r.status==='complete'){
    const next=document.createElement('button');
    next.className='primary wide';next.textContent='متابعة الورد ←';
    next.onclick=()=>selectPage(assignment.pages.indexOf(assignment.todo[0]));
    $('currentResult').append(next);
  }
}
setInterval(()=>{if(currentStudentId&&!busy&&!recording&&!$('recordBtn').disabled&&S.today()!==date)enter()},60000);
