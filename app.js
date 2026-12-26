/* ============ حالة التشغيل ============ */
let asrWorker = null, stream = null, audioCtx = null;
let liveState = null, liveSource = null, liveCapture = null, liveSink = null;
let recording = false, busy = false, ticker = null;
const LIMIT = 600, WARN_AT = 540; // Seconds; the worker stops at the same limit.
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

/* ============ المحرك الصوتي ============ */
const ENGINE_FAILED = 'تعذّر تشغيل محرك التسميع على هذا الجهاز.';
// Browser exceptions are English; the student only ever sees a sentence of ours.
const arabic = (message, fallback = ENGINE_FAILED) => /[\u0621-\u064A]/.test(message || '') && !/[a-z]{3}/i.test(message) ? message : fallback;
function ensureWorker() {
  if (asrWorker) return asrWorker;
  const worker = asrWorker = new Worker('asr-worker.js?v=44');
  worker.onmessage = e => {
    if (worker !== asrWorker) return;
    const msg = e.data, st = liveState;
    if (!st || st.done) return;
    if (msg.type === 'progress') { onEngineProgress(st, msg); return; }
    if (!msg.type?.startsWith('live-') || st.id !== msg.id) return;
    st.touched = Date.now();
    if (msg.type === 'live-ready') { engineReady(st); return; }
    if (msg.type === 'live-level') { onLevel(st, msg.state); return; }
    if (msg.type === 'live-update') {
      st.latest = msg;
      if (st.ending) finalProgress(st, msg.queued);
      else followPages(st, msg);
      return;
    }
    if (msg.type === 'live-result') { st.latest = msg; settleLive(st, msg); return; }
    if (msg.type === 'live-error') settleLive(st, { error: arabic(msg.message), code: msg.code || 'infer' });
  };
  worker.onerror = e => { e.preventDefault?.(); if (worker === asrWorker) resetWorker(liveState?.ready ? 'توقّف محرك التسميع فجأة.' : ENGINE_FAILED); };
  return worker;
}
function resetWorker(reason) {
  const w = asrWorker; asrWorker = null; w?.terminate();
  if (reason && liveState && !liveState.done) settleLive(liveState, { error: reason, code: 'infer' });
}
function settleLive(st, value) {
  if (st.done) return;
  st.done = true; st.resolve(value);
  if (!value.error) return;
  // A failed engine may be unusable; the next attempt starts a fresh one.
  if (value.code !== 'limit') resetWorker();
  if (recording && !st.ending) stopSession(st, value.code === 'limit' ? 'limit' : 'error');
}
function showInit(label, pct = null) {
  $('initPanel').hidden = false;
  $('initLabel').textContent = label;
  $('initBar').style.width = (pct ?? 15) + '%';
}
function hideInit() { $('initPanel').hidden = true; }
function finalProgress(st, queued) {
  if (!(queued >= 0)) return;
  st.backlog = Math.max(st.backlog || 0, queued + 1);
  showInit('يتحقق من تلاوتك…', Math.round(100 * (1 - queued / st.backlog)));
}
// A real download can take minutes: hold the recitation until the engine is ready.
// Loading an engine already on the device takes seconds, and the worker keeps the audio.
function onEngineProgress(st, msg) {
  if (st.ready || st.ending || msg.stage !== 'download' || msg.n == null || !msg.total) return;
  const pct = Math.min(100, Math.round(100 * msg.n / msg.total));
  if (!st.hold) {
    st.hold = true; st.accepting = false;
    if (recording) showHold();
  }
  showInit('انتظر قبل القراءة · يُنزَّل المحرك أول مرة ' + toAr(pct) + '٪', pct);
}
function showHold() {
  document.body.classList.add('controls');
  $('recordBtn').classList.add('hold');
  $('action').textContent = 'إلغاء';
  $('recordBtn').setAttribute('aria-label', 'إلغاء التسميع');
  $('timer').textContent = '';
  paint();
}
function engineReady(st) {
  st.ready = true; hideInit();
  if (st.hold) {
    st.hold = false;
    if (recording) { setMicRecording(); st.lastPcm = Date.now(); st.accepting = !st.broken; navigator.vibrate?.(40); }
    flash(st, 'المحرك جاهز · ابدأ القراءة');
  }
  paint();
}

/* ============ متابعة الأوجه ============ */
// The part of the engine's text that belongs to the current page, with its own confidence.
function sliceSnapshot(msg, offset = 0) {
  const words = QuranMatch.words(msg.text);
  const conf = Array.isArray(msg.wordConf) ? msg.text.split(' ').flatMap((w, i) => QuranMatch.words(w).map(() => msg.wordConf[i])) : [];
  const out = { ...msg, text: words.slice(offset).join(' '), wordConf: undefined };
  if (!words.length || conf.length !== words.length) return out;
  out.wordConf = conf.slice(offset);
  out.letters = 0; out.confidence = 0;
  words.slice(offset).forEach((w, i) => { out.letters += w.length; out.confidence += w.length * out.wordConf[i]; });
  if (out.letters) out.confidence /= out.letters;
  return out;
}
// Ayahs verified earlier today on an incomplete page, by position in the page.
const attempts = new Map();
const attemptKey = plan => [currentStudentId, plan.date, plan.plan, plan.page].join('/');
const credit = items => items?.filter(v => v?.status === 'matched').length || 0;
function remember(plan, result) {
  if (result.status === 'complete') attempts.delete(attemptKey(plan));
  else if (result.status === 'incomplete' && credit(result.items)) attempts.set(attemptKey(plan), result.items);
}
const missingFrom = items => items.findIndex(v => v?.status !== 'matched');
function setPage(st, plan, prior = null, resume = false) {
  st.plan = plan; st.prior = prior; st.resumed = resume; st.snap = st.final = null; st.doneAt = 0;
  st.full = QuranHelpers.materializePlan(plan);
  st.base = resume ? missingFrom(prior) : 0;
  st.planFull = st.base ? QuranHelpers.materializePlan({ ...plan, start: st.full.coords[st.base] }) : st.full;
}
// Join this attempt with the ayahs verified earlier. An ayah counts only if one attempt heard it.
function joinPrior(st, result) {
  if (!st.prior) return result;
  const heard = ['complete', 'incomplete'].includes(result.status) ? result.items : [];
  const items = st.full.verses.map((verse, i) => {
    const now = heard[i - st.base], old = st.prior[i];
    if (now?.status === 'matched' || !old) return now || { ...st.prior[i], verse };
    return old.status === 'matched' || old.matched > (now?.matched || 0) ? old : now || old;
  });
  const verified = credit(items), total = items.length;
  const words = items.reduce((n, v) => n + v.count, 0);
  const got = items.reduce((n, v) => n + (v.status === 'matched' ? v.count : v.matched), 0);
  const complete = verified === total;
  return { ...result, items, verified, total, complete, status: complete ? 'complete' : 'incomplete',
    pct: complete ? 100 : Math.min(99, Math.round(100 * got / words)),
    reason: complete || heard.length ? '' : result.reason };
}
function verifyPage(st, snap, boundary) {
  let result;
  try {
    result = QuranMatch.verify(st.planFull, snap.text, snap.confidence, [st.planFull], { letters: snap.letters, boundary });
  } catch {
    result = { status: 'unverified', reason: 'تعذّرت مطابقة هذه التلاوة بالوجه. أعد التسميع.', pct: 0, verified: 0, total: st.planFull.verses.length, items: [] };
  }
  return joinPrior(st, result);
}
function showProgress() {
  assignment = ward();
  showDailyRange();
  showMeter();
}
function followPages(st, msg, final = false) {
  let snap = sliceSnapshot(msg, st.offset);
  while (snap.text && position >= 0 && position + 1 < assignment.pages.length) {
    const next = assignment.pages[position + 1];
    const split = QuranMatch.splitPage(st.planFull, snap, QuranHelpers.materializePlan(next));
    if (!split) break;
    const page = st.plan, result = joinPrior(st, split.result);
    remember(page, result);
    const body = resultBody(result, page);
    st.unsaved.add(body);
    st.writes = st.writes.then(async () => {
      if (await saveResult(body)) showProgress();
    }).catch(() => toast('تعذّر حفظ الوجه. راجع السجل.', 'bad')).finally(() => st.unsaved.delete(body));
    st.offset += split.consumed; st.turned++;
    snap = sliceSnapshot(msg, st.offset);
    pager.go(next.page);
    setPage(st, active, attempts.get(attemptKey(active)));
    savePlace(active.start);
    if (result.status === 'incomplete') toast('انتقلت للوجه التالي. بقي نقص في الوجه السابق.');
    if (result.status === 'unverified') toast('انتقلت للوجه التالي. لم يتضح الوجه السابق، فأعد تسميعه لاحقًا.');
  }
  st.snap = snap;
  if (!final) { renderLive(st, snap); checkDone(st, snap); }
  return snap;
}
// The last page, or the last gap of a continued page, ends the session by itself.
function checkDone(st, snap) {
  if (st.doneAt || !snap.text) return;
  const last = position === assignment.pages.length - 1;
  if (!last && !st.resumed) return;
  const ended = last && QuranMatch.finished?.(st.planFull, snap);
  const result = ended ? joinPrior(st, ended.result) : st.resumed ? verifyPage(st, snap, false) : null;
  if (result?.status !== 'complete') return;
  st.final = result; st.doneAt = Date.now(); st.doneCap = ended ? 6000 : 25000;
  paint();
}
function renderLive(st, snap = null) {
  let items = [];
  if (snap?.letters >= 3 && snap.confidence >= .72) {
    try { items = QuranMatch.align(st.planFull, snap.text).items; } catch {}
  }
  const states = st.full.coords.map((_, i) => st.prior?.[i]?.status === 'matched' ? 'matched' : items[i - st.base]?.status || 'missing');
  st.verified = states.filter(v => v === 'matched').length;
  const next = states.findIndex(v => v !== 'matched');
  const highlights = {};
  states.forEach((state, i) => {
    const mark = i === next && next > 0 ? 'current' : state === 'missing' ? '' : state;
    if (mark) highlights[coordKey(st.full.coords[i])] = mark;
  });
  mushafState.highlights = highlights;
  MushafView.applyHighlights($('mushafStage'), highlights);
  const last = items.findLastIndex(v => v.status !== 'missing');
  if (last >= 0) savePlace(st.planFull.coords[last]);
  paint();
}

/* ============ عارض المصحف QCF ============ */
const mushafState = { highlights: {} };

// Keep only the current page and its two nearest pages on either side mounted.
const bookPages=S.cycle({hizbs:Array.from({length:60},(_,i)=>i+1)});
const rail=$('mushafRail'),strip=$('pageStrip');
const sheets=new Map();
let pageNumber=0;
const locked=()=>recording||busy||$('recordBtn').disabled;
const pager=new PageTurn(rail,strip,{
  current:()=>pageNumber, count:bookPages.length, show:displayPage, locked, tap:tapPage
});
// While waiting for a font, allow native vertical scrolling only if the
// fallback actually overflows. Watch the active page, including text reflow.
const fallbackSize=window.ResizeObserver&&new ResizeObserver(()=>{
  const el=$('mushafStage')?.querySelector('.plain');
  if(el)el.classList.toggle('fits',el.scrollHeight<=el.clientHeight);
});
function clearPages(){
  fallbackSize?.disconnect();
  pager.reset();
  strip.replaceChildren();
  sheets.clear();
}
// The text marks open tanween with code points that Amiri Quran draws as boxes or other signs.
const TANWEEN={'\u0657':'\u064B','\u065E':'\u064C','\u0656':'\u064D'};
const drawable=text=>text.replace(/[\u0656\u0657\u065E]/g,c=>TANWEEN[c]);
function prepare(p){
  const v=bookPages[p-1];
  if(!v||sheets.has(p))return;
  const sheet=document.createElement('section');
  sheet.className='sheet';
  sheet.setAttribute('aria-label','صفحة '+toAr(p));
  sheets.set(p,sheet);
  const body=document.createElement('div');
  body.className='mushaf-stage';
  const verses=QuranHelpers.rangeVerses(v.start,v.end);
  body.innerHTML='<div class="plain"><div>'+verses.map(a=>
    (a.a===1?MushafView.renderSurahSeparator(QuranHelpers.surahName(a.s),a.s)+
     (a.s!==1&&a.s!==9?'<div class="bism">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</div>':''):'')+
    '<span class="ms-seg" data-s="'+a.s+'" data-a="'+a.a+'">'+esc(drawable(a.text))+' ﴿'+toAr(a.a)+'﴾ </span>').join('')+'</div></div>';
  sheet.append(body);
  strip.append(sheet);
  decoratePage(body,p);
  loadPrintedPage(p,sheet,body);
}
function retryPrintedPages(url){
  for(const [p,sheet] of sheets){
    if(url&&MushafView.fontUrl(p)!==url)continue;
    const fallback=sheet.querySelector('.plain');
    if(fallback&&!sheet.querySelector('.preparing'))loadPrintedPage(p,sheet,fallback.parentElement);
  }
}
window.addEventListener('online',()=>retryPrintedPages());
function loadPrintedPage(p,sheet,body){
  const exact=document.createElement('div');
  exact.className='mushaf-stage preparing';
  exact.setAttribute('aria-hidden','true');
  sheet.append(exact);
  MushafView.renderPage(exact,p,{background:Math.abs(p-pageNumber)>1}).then(()=>{
    if(!exact.isConnected||!exact.querySelector('.ms-seg'))return;
    pager.whenStill(p,()=>{
      if(!exact.isConnected)return;
      if(p===pageNumber){
        if(Object.keys(mushafState.highlights).length)MushafView.applyHighlights(exact,mushafState.highlights);
        fallbackSize?.disconnect();
        exact.id='mushafStage';
      }
      decoratePage(exact,p);
      exact.classList.remove('preparing');
      exact.removeAttribute('aria-hidden');
      body.remove();
    });
  }).catch(()=>exact.remove());
}
function displayPage(p,keepTools){
  const previous=pageNumber;
  const old=$('mushafStage');
  if(old){
    old.removeAttribute('id');
    if(old.querySelector('.h-matched,.h-partial,.h-missing,.h-current,.h-word')){
      old.querySelectorAll('.h-word').forEach(word=>word.classList.remove('h-word'));
      MushafView.applyHighlights(old,{});
    }
  }
  pageNumber=p;
  mushafState.highlights={};
  const dir=p>=previous?1:-1;
  for(const n of [p,p+dir,p-dir,p+2*dir,p-2*dir])prepare(n);
  MushafView.warmAround(p,dir);
  for(const [n,sheet] of sheets){
    if(Math.abs(n-p)>2){
      sheet.remove();
      sheets.delete(n);
      continue;
    }
    sheet.style.left=(p-n)*100+'%';
    sheet.inert=n!==p;
  }
  const stage=sheets.get(p).querySelector('.mushaf-stage:not(.preparing)');
  stage.id='mushafStage';
  fallbackSize?.disconnect();
  const fallback=stage.querySelector('.plain');
  if(fallback&&fallbackSize){
    fallbackSize.observe(fallback);
    fallbackSize.observe(fallback.firstElementChild);
  }
  if(previous&&previous!==p&&!recording){
    if(keepTools)armDismiss();
    else document.body.classList.remove('controls');
  }
  if(previous!==p)savePlace(assignment.pages.find(v=>v.page===p)?.start||bookPages[p-1].start);
  position=assignment.pages.findIndex(v=>v.page===p);
  const v=assignment.pages[position];
  active=v?{...v,range:label(v),date,plan:free?free.id:students[0].plans.findLast(x=>x.start<=date).id}:null;
  $('sheetNumber').textContent='ص '+toAr(p);
  const start=bookPages[p-1].start;
  const part=S.parts.findLastIndex(group=>!S.before(start,group[0].start))+1;
  $('folioNumber').textContent=p;
  $('folio').parentElement.classList.toggle('odd',p%2===1);
  $('folio').setAttribute('aria-label','صفحة '+toAr(p)+'، فتح فهرس المصحف');
  $('folioSurah').textContent=QuranHelpers.surahName(start.s);
  $('folioPart').textContent='الجزء '+part;
  $('recordBtn').hidden=!active;
  $('freeBtn').hidden=!!active;
  $('history').hidden=false;
  $('quickIndex').hidden=!!free||!!active||!!assignment.pages.length;
  $('freeShortcut').hidden=!!free||!active;
  $('backToPlan').hidden=!free&&(!!active||!assignment.pages.length);
  $('backToPlan').querySelector('span').textContent=free?'رجوع':'وردي';
  $('backToPlan').setAttribute('aria-label',free?'إنهاء التسميع الحر':'العودة إلى وردي');
  if(!recording)idleLabel();
  $('pagePrev').disabled=$('musPrev').disabled=p===1;
  $('pageNext').disabled=$('musNext').disabled=p===604;
  $('currentResult').hidden=true;
}
function goToPage(p,smooth=false){
  if(!locked())pager.go(p,smooth);
}
function stepMushaf(delta){
  if(!locked())pager.go(pageNumber+delta,true,true);
}
function selectPage(i){if(assignment.pages[i])goToPage(assignment.pages[i].page,true)}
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
  if(liveState?.hold)return;
  if(recording||!locked()){
    const shown=document.body.classList.toggle('controls');
    if(!shown)$('currentResult').hidden=true;
  }
  armDismiss();
}
$('mushafCard').onclick=e=>tapPage(e.target);
function tapPage(target){
  if(target.closest('button'))return;
  if(Listen.tap(target))return;
  const word=target.closest('.ms-seg');
  if(word&&!locked()&&!document.body.classList.contains('controls')&&!$('mushafStage').querySelector('.h-matched'))savePlace({s:+word.dataset.s,a:+word.dataset.a});
  toggleControls();
}
$('folio').onclick=$('indexOpen').onclick=$('quickIndex').onclick=openIndex;
$('pagePrev').onclick=()=>stepMushaf(-1);
$('pageNext').onclick=()=>stepMushaf(1);
Object.assign(paths,{
  listen:'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1ZM20 14h-3v6h2a1 1 0 0 0 1-1Z',
  passage:'M4 7V4h4M16 4h4v3M20 17v3h-4M8 20H4v-3M7 12h1m3-3v6m3-8v10m3-7v4',
  book:'M12 6Q7 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15',
  page:'M5 3h10l4 4v14H5ZM15 3v5h4M9 12h6M9 16h6'
});
for(const [id,icon] of Object.entries({
  history:'history',backToPlan:'book',quickIndex:'list',freeShortcut:'passage',recordBtn:'mic',
  freeBtn:'mic',listenBtn:'listen',more:'more',indexOpen:'list',freeOpen:'passage',
  planOpen:'plan',restartPage:'history',signOut:'logout'
})){
  $(id).insertAdjacentHTML('afterbegin',glyph(icon));
}
$('freeOpen').onclick=$('freeBtn').onclick=$('freeShortcut').onclick=openFree;
$('restartPage').onclick=()=>{closeModal();startRecitation()};
// آخر خطة مرسومة، ولو لم يحن أول أيامها
const drawnPlan=()=>{const p=students[0].plans.at(-1);return p?.drawing&&{...p.drawing,name:students[0].name,circle:students[0].circle}};
$('planOpen').onclick=async()=>{
  const plan=drawnPlan();
  closeModal();
  openModal(plan.title,'<p class="note" id="planState" role="status">جارٍ رسم الخطة…</p>',armDismiss);
  try{
    const file=await PlanImage.file(plan),state=$('planState');
    if(!state)return;
    const src=URL.createObjectURL(file);
    $('modalBody').innerHTML='<img id="planImage" alt="صورة الخطة"><div class="tools"><button class="primary" id="planShare">مشاركة</button><button id="planSave">تحميل الصورة</button></div>';
    $('planImage').src=src;
    modalOnClose=()=>{URL.revokeObjectURL(src);armDismiss()};
    $('planShare').onclick=()=>PlanImage.share(file,plan.title);
    $('planSave').onclick=()=>PlanImage.save(file);
  }catch{if($('planState'))$('planState').textContent='تعذّر رسم الصورة. أعد المحاولة.'}
};
$('resumeVerse').onclick=()=>{const v=readPlace();if(v)jump(v)};
const dock=document.querySelector('.dock');
dock.addEventListener('pointerenter',()=>clearTimeout(idleTimer));
dock.addEventListener('pointerleave',armDismiss);
$('more').onclick=()=>{
  if(locked())return;
  clearTimeout(idleTimer);
  const options=$('options');
  const place=readPlace();
  $('resumeVerse').textContent='آخر موضع';
  $('resumeVerse').title=place?refText(place):'';
  $('resumeVerse').insertAdjacentHTML('afterbegin',glyph('bookmark'));
  $('resumeVerse').disabled=!place;
  $('planOpen').hidden=!drawnPlan();
  $('restartPage').hidden=!canResume();
  openModal(free?'المقطع والخيارات':'وردي والخيارات', '',()=>{
    $('optionsHome').append(options);
    armDismiss();
  });
  $('modalBody').append(options);
  const themeLabel=()=>$('appearance').innerHTML=document.documentElement.classList.contains('dark')
    ?glyph('sun')+'الوضع النهاري':glyph('moon')+'الوضع الليلي';
  themeLabel();
  $('appearance').onclick=()=>{$('themeBtn').click();themeLabel()};
  $('signOut').onclick=()=>$('exit').click();
  $('modalClose').focus({preventScroll:true});
};
$('musPrev').onclick=()=>{closeModal();stepMushaf(-1)};
$('musNext').onclick=()=>{closeModal();stepMushaf(1)};
$('backToPlan').onclick=()=>free?leaveFree():goToPage((assignment.todo[0]||assignment.pages[0]).page);
document.addEventListener('keydown',e=>{
  if(e.defaultPrevented||!pageNumber||!$('modalWrap').hidden||$('reader').hidden)return;
  if(e.altKey||e.ctrlKey||e.metaKey||e.target.closest('input,select,summary'))return;
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();stepMushaf(e.key==='ArrowLeft'?1:-1)}
  if(e.key==='Escape'&&document.body.classList.contains('controls'))toggleControls();
  if(['Enter',' '].includes(e.key)&&!e.target.closest('button')){e.preventDefault();toggleControls()}
});


/* ============ التقاط الصوت ============ */
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function startLiveRecognition(plan, prior) {
  const id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
  let resolve; const promise = new Promise(r => resolve = r);
  const st = liveState = { id, promise, resolve, offset: 0, turned: 0, seconds: 0, writes: Promise.resolve(), unsaved: new Set() };
  setPage(st, plan, prior, !!prior);
  try { ensureWorker().postMessage({ type: 'live-start', id }); }
  catch { settleLive(st, { error: ENGINE_FAILED, code: 'load' }); }
  return st;
}
function sendPcm(st, samples) {
  if (st !== liveState || st.done) return;
  st.lastPcm = Date.now(); st.dead = 0;
  if (!st.accepting) return;
  let sum = 0; for (const v of samples) sum += v * v;
  const rms = Math.sqrt(sum / (samples.length || 1));
  st.peak = Math.max(rms, (st.peak || 0) * .98);
  if (rms > Math.max(.004, st.peak * .15)) st.voiceAt = Date.now();
  $('recState').style.setProperty('--l', Math.min(1, Math.sqrt(rms) * 2.4).toFixed(2));
  st.seconds += samples.length / audioCtx.sampleRate; // The timer counts only audio that was kept.
  post(st, st.resampler.push(samples));
}
function post(st, out) {
  if (out.length) asrWorker?.postMessage({ type: 'live-chunk', id: st.id, pcm: out.buffer }, [out.buffer]);
}
function micMessage(e) {
  if (!window.isSecureContext) return 'المتصفح يمنع الميكروفون في الروابط غير الآمنة. افتح المنصة برابط يبدأ بـ https.';
  switch (e?.name) {
    case 'NotAllowedError': case 'SecurityError': return 'الميكروفون محجوب عن المنصة. اسمح به من إعدادات الموقع في المتصفح، ثم أعد المحاولة.';
    case 'NotFoundError': case 'OverconstrainedError': return 'لا يوجد ميكروفون متصل بهذا الجهاز. صِل ميكروفونًا ثم أعد المحاولة.';
    case 'NotReadableError': case 'AbortError': return 'الميكروفون مشغول بتطبيق آخر أو مكالمة. أغلقها ثم أعد المحاولة.';
    case 'NotSupportedError': return 'هذا المتصفح لا يدعم التسميع. افتح المنصة في متصفح سفاري أو كروم المحدّث.';
    default: return 'تعذّر تشغيل الميكروفون. أعد المحاولة، أو أغلق المتصفح وافتحه من جديد.';
  }
}
async function openMic() {
  if (!navigator.mediaDevices?.getUserMedia || !window.Worker || !(window.AudioContext || window.webkitAudioContext))
    throw Object.assign(Error('unsupported'), { name: 'NotSupportedError' });
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
}
function attachMic(st, fresh) {
  stream?.getTracks().forEach(t => t.stop());
  stream = fresh;
  liveSource?.disconnect();
  liveSource = audioCtx.createMediaStreamSource(fresh);
  liveSource.connect(liveCapture);
  const track = fresh.getAudioTracks()[0];
  const mine = () => stream === fresh;
  track.addEventListener('ended', () => { if (mine()) { breakAudio(st, 'mic'); recover(st); } });
  track.addEventListener('mute', () => setTimeout(() => { if (mine() && track.muted) breakAudio(st, 'audio'); }, 700));
  track.addEventListener('unmute', () => { if (mine()) recover(st); });
}
async function startCapture(st, fresh) {
  const ctx = audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  liveSink = ctx.createGain(); liveSink.gain.value = 0; liveSink.connect(ctx.destination);
  st.resampler = new LiveAudio.Resampler(ctx.sampleRate);
  if (ctx.audioWorklet && window.AudioWorkletNode) {
    try {
      await Promise.race([ctx.audioWorklet.addModule('capture-worklet.js?v=44'), wait(5000).then(() => { throw Error('worklet timeout'); })]);
      liveCapture = new AudioWorkletNode(ctx, 'mirdad-capture', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      liveCapture.port.onmessage = e => {
        if (e.data?.type === 'pcm') sendPcm(st, new Float32Array(e.data.data));
        else if (e.data?.type === 'flushed') st.flushed?.();
      };
    } catch { liveCapture = null; }
  }
  if (!liveCapture) {
    liveCapture = ctx.createScriptProcessor(4096, 1, 1);
    liveCapture.onaudioprocess = e => { sendPcm(st, e.inputBuffer.getChannelData(0)); e.outputBuffer.getChannelData(0).fill(0); };
  }
  liveCapture.connect(liveSink);
  attachMic(st, fresh);
  if (ctx.state !== 'running') await Promise.race([ctx.resume(), wait(1500)]);
  if (ctx.state !== 'running') throw Error('audio');
  ctx.onstatechange = () => {
    if (ctx !== audioCtx || st.paused || st.ending) return;
    if (ctx.state === 'running') recover(st); else breakAudio(st, 'audio');
  };
}
function stopCapture() {
  if (liveCapture?.port) { liveCapture.port.onmessage = null; liveCapture.port.close(); }
  if (liveCapture && 'onaudioprocess' in liveCapture) liveCapture.onaudioprocess = null;
  for (const node of [liveCapture, liveSource, liveSink]) try { node?.disconnect(); } catch {}
  liveCapture = liveSource = liveSink = null;
  const ctx = audioCtx, old = stream; audioCtx = stream = null;
  old?.getTracks().forEach(t => t.stop());
  ctx?.close().catch(() => {});
}

/* ============ الانقطاع والإيقاف المؤقت ============ */
// A call, a removed headset or a suspended page: stop counting, say so, and try to come back.
function breakAudio(st, why) {
  if (st !== liveState || !recording || st.ending || st.paused) return;
  if (st.broken !== why) { st.broken = why; st.askedMic = false; }
  st.accepting = false;
  document.body.classList.add('controls');
  paint();
}
async function recover(st, tapped = false) {
  if (!st.broken || st.recovering || st !== liveState || st.ending || st.paused) return;
  st.recovering = true;
  try {
    let track = stream?.getAudioTracks()[0];
    if (!track || track.readyState === 'ended') {
      if (st.askedMic && !tapped) return;
      st.askedMic = true;
      const fresh = await openMic();
      if (st !== liveState || st.ending) { fresh.getTracks().forEach(t => t.stop()); return; }
      attachMic(st, fresh); track = fresh.getAudioTracks()[0];
    }
    if (audioCtx.state !== 'running') await Promise.race([audioCtx.resume(), wait(1500)]);
    if (st !== liveState || st.ending || st.paused || audioCtx?.state !== 'running' || track.muted) return;
    const interrupted = st.broken !== 'pause';
    st.broken = null; st.lastPcm = Date.now(); st.accepting = !st.hold;
    keepAwake(true);
    if (interrupted) flash(st, 'عاد الصوت · أكمل من حيث توقفت', 5000);
  } catch (e) {
    if (tapped && st === liveState && !st.ending) toast(micMessage(e), 'bad', 6000);
  } finally {
    st.recovering = false;
    if (st.broken === 'pause') st.broken = 'audio';
    if (st === liveState) paint();
  }
}
function togglePause() {
  const st = liveState;
  if (!recording || !st || st.ending || st.hold) return;
  // iOS resumes audio only inside the tap itself.
  if (st.broken || st.paused) audioCtx?.resume().catch(() => {});
  if (st.broken) { recover(st, true); return; }
  if (!st.paused) {
    st.paused = true; paint(); keepAwake(false);
    // Half a second more keeps the end of the word that was being said.
    setTimeout(() => {
      if (!st.paused || st !== liveState || st.ending) return;
      st.accepting = false; audioCtx?.suspend().catch(() => {});
    }, 500);
    return;
  }
  st.paused = false; st.broken = 'pause';
  recover(st, true);
}
let wakeLock = null, awake = false;
async function keepAwake(on) {
  awake = on;
  if (!on) { wakeLock?.release().catch(() => {}); wakeLock = null; return; }
  if (!navigator.wakeLock || document.visibilityState !== 'visible' || wakeLock && !wakeLock.released) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (awake && (!wakeLock || wakeLock.released)) wakeLock = lock; else lock.release().catch(() => {});
  } catch {}
}
document.addEventListener('visibilitychange', () => {
  const st = liveState;
  if (document.visibilityState !== 'visible') { keepDraft(); return; }
  if (awake) keepAwake(true);
  if (st) recover(st);
});
navigator.mediaDevices?.addEventListener?.('devicechange', () => {
  if (liveState?.broken === 'mic') { liveState.askedMic = false; recover(liveState); }
});

/* ============ حالة التسميع أثناء القراءة ============ */
// The level must hold for a few seconds before the advice changes, so it never flickers.
const HOLD_LEVEL = { ok: 2, quiet: 3, noisy: 3, silent: 6 };
const LEVEL_TEXT = { quiet: 'قرّب الجوال', noisy: 'المكان مزعج', silent: 'بانتظار قراءتك' };
function onLevel(st, state) {
  if (!HOLD_LEVEL[state]) return;
  st.levelRun = st.levelNow === state ? st.levelRun + 1 : 1;
  st.levelNow = state;
  if (st.levelRun >= HOLD_LEVEL[state] && st.level !== state) { st.level = state; paint(); }
}
function flash(st, text, ms = 3500) {
  st.note = text; clearTimeout(st.noteTimer);
  st.noteTimer = setTimeout(() => { st.note = ''; if (st === liveState) paint(); }, ms);
  paint();
}
function paint() {
  const st = liveState, on = recording && !!st && !st.ending;
  $('recState').hidden = !on || !!st.hold;
  $('pauseBtn').hidden = !on || !!st.hold;
  if (!on) return;
  const halted = st.paused || st.broken && st.broken !== 'pause';
  const left = LIMIT - st.seconds;
  let kind = 'warn', text = '';
  if (st.paused) text = 'متوقف مؤقتًا';
  else if (st.broken === 'mic') text = 'انفصل الميكروفون';
  else if (halted) text = 'انقطع الصوت';
  else if (st.note) { text = st.note; kind = ''; }
  else if (st.doneAt) { text = 'اكتملت القراءة'; kind = 'ok'; }
  else if (left <= LIMIT - WARN_AT) text = 'يقف التسجيل بعد ' + (left > 45 ? 'دقيقة' : left > 20 ? 'نصف دقيقة' : 'ثوانٍ');
  else if (LEVEL_TEXT[st.level]) { text = LEVEL_TEXT[st.level]; kind = st.level === 'silent' ? '' : 'warn'; }
  else if (!st.ready) { text = 'يُجهَّز المحرك · تلاوتك محفوظة'; kind = ''; }
  $('recState').className = kind + (halted ? ' halted' : '');
  if ($('recMsg').textContent !== text) $('recMsg').textContent = text;
  $('recCount').textContent = toAr(st.verified || 0) + ' من ' + toAr(st.full.verses.length);
  $('pauseBtn').classList.toggle('go', !!halted);
  $('pauseBtn').setAttribute('aria-label', halted ? 'متابعة التسميع' : 'إيقاف مؤقت');
  if (!st.hold) $('timer').textContent = fmt(st.seconds);
}
function tick() {
  const st = liveState;
  if (!recording || !st || st.ending) return;
  const now = Date.now();
  paint();
  if (st.hold || st.paused) return;
  if (st.broken) { if (now - (st.triedAt || 0) > 1000) { st.triedAt = now; recover(st); } return; }
  if (now - st.lastPcm > 3000) {
    if ((st.dead = (st.dead || 0) + 1) > 2) { stopSession(st, 'error', 'لا يصل صوت من الميكروفون. أعد المحاولة، أو أغلق المتصفح وافتحه من جديد.'); return; }
    breakAudio(st, 'audio'); return;
  }
  if (st.seconds >= LIMIT) { stopSession(st, 'limit'); return; }
  if (!st.warned && st.seconds >= WARN_AT) { st.warned = true; document.body.classList.add('controls'); }
  if (st.doneAt && (now - st.doneAt > 1500 && now - (st.voiceAt || 0) > 900 || now - st.doneAt > st.doneCap)) {
    navigator.vibrate?.(40); stopSession(st, 'auto');
  }
}

/* ============ حفظ ما قُرئ عند إغلاق الصفحة ============ */
const draftKey = () => 'mirdad-draft-' + currentStudentId;
// A closing page cannot wait for the server; what was heard is queued and sent on the next visit.
function keepDraft() {
  const st = liveState;
  if (!st || !currentStudentId || isFree(st.plan)) return;
  const rows = [...st.unsaved];
  if (st.snap?.text) {
    const result = verifyPage(st, st.snap, false);
    if (['complete', 'incomplete'].includes(result.status)) rows.push(resultBody(result, st.plan));
  }
  if (rows.length) try { localStorage.setItem(draftKey(), JSON.stringify(rows.map(v => ({ ...v, offline: true })))); } catch {}
}
function adoptDraft() {
  try {
    const rows = JSON.parse(localStorage.getItem(draftKey()) || '[]');
    if (!rows.length) return;
    localStorage.setItem(pendingKey(), JSON.stringify([...JSON.parse(localStorage.getItem(pendingKey()) || '[]'), ...rows]));
    localStorage.removeItem(draftKey());
    mergeQueued();
    toast('حُفظ ما سمّعته قبل إغلاق الصفحة.', 'info', 5000);
  } catch {}
}
window.addEventListener('pagehide', keepDraft);
window.addEventListener('beforeunload', e => {
  if (busy || recording && !liveState?.hold) { e.preventDefault(); e.returnValue = ''; }
});

/* ============ إنهاء التسميع ============ */
async function finishCapture(st) {
  if (st.done) return st.promise;
  if (st.accepting && liveCapture?.port) {
    await Promise.race([new Promise(resolve => { st.flushed = resolve; liveCapture.port.postMessage({ type: 'flush' }); }), wait(400)]);
  }
  if (st.accepting) post(st, st.resampler.flush());
  st.accepting = false;
  stopCapture();
  asrWorker?.postMessage({ type: 'live-stop', id: st.id });
  // Slow phones may still have a queue; give up only when the engine goes quiet.
  st.touched = Date.now();
  const watch = setInterval(() => {
    if (Date.now() - st.touched > 90000) resetWorker('توقّف محرك التسميع قبل أن يكمل التحقق.');
  }, 2000);
  try { return await st.promise; } finally { clearInterval(watch); }
}
function closeSession() {
  clearInterval(ticker); stopCapture(); keepAwake(false); hideInit();
  liveState = null; recording = busy = false;
  $('recordBtn').disabled = false;
  setMicIdle();
}
function cancelSession() {
  const st = liveState;
  if (st && !st.done) { st.ending = 'cancel'; asrWorker?.postMessage({ type: 'live-cancel', id: st.id }); settleLive(st, {}); }
  closeSession();
}
async function stopSession(st, cause, message = '') {
  if (!st || st.ending || st !== liveState) return;
  st.ending = cause; busy = true; recording = false;
  clearInterval(ticker);
  document.body.classList.add('controls');
  $('recordBtn').disabled = true; $('timer').textContent = '';
  $('action').textContent = 'يتحقق…'; paint();
  showInit('يتحقق من تلاوتك…');
  let show = null;
  try {
    const value = await finishCapture(st);
    if (value.code === 'limit' && cause !== 'error') cause = 'limit';
    else if (value.error) { cause = 'error'; message ||= value.error; }
    stopCapture();
    const msg = value.error ? st.latest || { text: '' } : value;
    const snap = followPages(st, msg, true);
    await st.writes;
    show = await conclude(st, snap, cause, message);
  } catch (e) {
    console.error(e);
    show = () => showCard({ kind: 'bad', title: 'تعذّر حفظ النتيجة', text: 'أعد تسميع هذا الوجه. الأوجه السابقة محفوظة.', actions: [retryAction()] });
  } finally {
    if (currentStudentId) localStorage.removeItem(draftKey());
    closeSession();
    show?.();
  }
}
// Save the open page and decide what the student sees.
async function conclude(st, snap, cause, message) {
  const count = snap.text ? QuranMatch.words(snap.text).length : 0;
  const empty = !count || count < 3 && !st.prior && !QuranMatch.align(st.planFull, snap.text).matched;
  const note = cause === 'error' ? message : cause === 'limit' ? 'بلغ التسجيل حدّه، وهو عشر دقائق. تابع من حيث توقفت.' : '';
  if (empty && st.turned) return () => showSaved(st.turned, note);
  if (empty && (cause === 'error' || cause === 'limit')) {
    if (cause === 'error' && st.seconds >= 3) await saveResult(resultBody({ status: 'unverified', pct: 0 }, st.plan));
    return () => showCard({ kind: cause === 'error' ? 'bad' : '', title: 'توقّف التسميع', text: note, actions: [retryAction()] });
  }
  if (empty && st.seconds < 1.5) return () => toast('التسميع قصير جدًا.', 'warn');
  // Pressing finish counts as moving on from the last ayah; a cut-off recording does not.
  let result = snap.text ? verifyPage(st, snap, ['user', 'auto'].includes(cause)) :
    joinPrior(st, { status: 'unverified', reason: 'لم يصل إلى المحرك صوت مسموع. قرّب الجوال وأعد التسميع.', pct: 0, items: [] });
  if (st.final && result.status !== 'complete') result = st.final;
  remember(st.plan, result);
  const saved = await saveResult(resultBody(result, st.plan));
  if (saved) showProgress();
  return () => {
    if (result.items?.length) {
      const marks = {};
      result.items.forEach((v, i) => { marks[coordKey(st.full.coords[i])] = v.status; });
      mushafState.highlights = marks;
      MushafView.applyHighlights($('mushafStage'), marks);
    }
    showResult(st, result, note);
    if (result.status === 'complete') confetti();
  };
}

/* ============ بطاقة النتيجة ============ */
const counted = (n, one, two, few, many) => n === 1 ? one : n === 2 ? two : toAr(n) + ' ' + (n % 100 >= 3 && n % 100 <= 10 ? few : many);
const faces = n => counted(n, 'وجه واحد', 'وجهان', 'أوجه', 'وجهًا');
const ayahs = n => counted(n, 'آية واحدة', 'آيتان', 'آيات', 'آية');
function showCard({ kind = '', title, sub = '', text = '', list = '', actions = [] }) {
  const el = $('currentResult');
  el.className = kind;
  el.innerHTML = '<div class="in"><div class="res-head"><b>' + esc(title) + '</b><span>' + esc(sub) + '</span>' +
    '<button class="res-x" aria-label="إغلاق"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>' +
    (text ? '<p>' + esc(text) + '</p>' : '') + list + '<div class="res-acts"></div></div>';
  el.querySelector('.res-x').onclick = () => { el.hidden = true; armDismiss(); };
  actions.forEach(({ label, run }, i) => {
    const button = document.createElement('button');
    button.textContent = label;
    if (!i) button.className = 'primary';
    button.onclick = () => { if (locked()) return; el.hidden = true; run(); };
    el.querySelector('.res-acts').append(button);
  });
  el.hidden = false;
}
const ayahName = (coords, i) => coords.every(v => v.s === coords[i].s) ? 'الآية ' + toAr(coords[i].a) : refText(coords[i]);
function missedList(items, coords, complete) {
  const lines = [];
  for (let i = 0; i < items.length; i++) {
    const v = items[i], words = v.missedWords || [];
    if (v.status !== 'matched' && !v.matched) {
      let j = i;
      while (items[j + 1] && items[j + 1].status !== 'matched' && !items[j + 1].matched && coords[j + 1].s === coords[i].s) j++;
      lines.push('<li><b>' + esc(j > i ? ayahName(coords, i).replace('الآية', 'الآيات') : ayahName(coords, i)) + (j > i ? ' – ' + toAr(coords[j].a) : '') + '</b><span>لم تُسمع</span></li>');
      i = j;
    } else if (words.length) {
      lines.push('<li><b>' + esc(ayahName(coords, i)) + '</b><q>' + esc(drawable(words.slice(0, 10).join(' · '))) + (words.length > 10 ? ' …' : '') + '</q></li>');
    }
  }
  return lines.length ? (complete ? '<small>كلمات لم تُسمع، للتذكير فقط</small>' : '') + '<ul tabindex="0" aria-label="ما لم يُسمع">' + lines.join('') + '</ul>' : '';
}
const retryAction = () => ({ label: 'إعادة المحاولة', run: () => startRecitation(canResume()) });
function resumeLabel() {
  const items = attempts.get(attemptKey(active));
  return 'أكمل من ' + ayahName(QuranHelpers.materializePlan(active).coords, missingFrom(items));
}
// Continue from the open page if it is unfinished, then the pages after it, then what was skipped.
function nextPage() {
  const open = v => assignment.todo.includes(v);
  return assignment.pages.slice(Math.max(0, position)).find(open) || assignment.todo[0];
}
function continueAction() {
  const next = nextPage();
  return next && { label: free ? 'متابعة المقطع' : 'متابعة الورد', run: () => next.page === pageNumber ? startRecitation(canResume()) : goToPage(next.page, true) };
}
function showSaved(n, note) {
  const next = continueAction();
  showCard({ kind: note ? '' : 'ok', title: 'حُفظ ' + faces(n),
    sub: toAr(assignment.done) + ' من ' + toAr(assignment.pages.length), text: note, actions: next ? [next] : [] });
}
function showResult(st, result, note) {
  const { coords } = st.full, items = result.items || [];
  const total = coords.length, verified = result.verified || 0;
  if (result.status === 'complete') {
    const next = continueAction(), whole = free ? 'أتممت المقطع، بارك الله فيك' : 'أتممت ورد اليوم، بارك الله فيك';
    showCard({ kind: 'ok', title: assignment.todo.length ? 'اكتمل الوجه' : whole,
      sub: assignment.todo.length ? ayahs(total) : '', text: note, list: missedList(items, coords, true),
      actions: next ? [next] : free ? [{ label: 'مقطع آخر', run: openFree }, { label: planned().pages.length ? 'العودة إلى وردي' : 'إنهاء', run: leaveFree }] : [] });
    return;
  }
  const partial = result.status === 'incomplete';
  const list = partial ? missedList(items, coords) : '';
  const actions = canResume() ? [{ label: resumeLabel(), run: () => startRecitation(true) }, { label: 'من أول الوجه', run: () => startRecitation() }] :
    [{ label: 'إعادة التسميع', run: () => startRecitation() }];
  showCard({ kind: partial ? 'warn' : '', title: partial ? 'بقي ' + ayahs(total - verified) : result.status === 'wrong' ? 'التلاوة من موضع آخر' : 'لم نتحقق من تلاوتك',
    sub: partial ? 'سُمعت ' + toAr(verified) + ' من ' + toAr(total) : '', text: note || (list ? '' : result.reason), list, actions });
}

/* ============ زر التسميع ============ */
const canResume = () => !!active && assignment.results[active.page]?.status !== 'complete' && attempts.has(attemptKey(active));
function idleLabel() {
  $('action').textContent = !active ? '' : canResume() ? resumeLabel() : assignment.results[active.page]?.status === 'complete' ? 'إعادة التسميع' : 'بدء التسميع';
  $('recordBtn').setAttribute('aria-label', $('action').textContent);
}
function setMicRecording() {
  $('recordBtn').classList.remove('hold');
  $('recordBtn').classList.add('on');
  $('action').textContent = 'إنهاء';
  $('recordBtn').setAttribute('aria-label', 'إنهاء التسميع');
  paint();
}
function setMicIdle() {
  document.body.classList.add('controls');
  $('mushafCard').classList.remove('mus-hide-unread');
  $('recordBtn').classList.remove('on', 'hold');
  $('timer').textContent = '';
  idleLabel(); paint();
}
async function startRecitation(resume = false) {
  if (locked() || !active) return;
  const plan = active, prior = resume ? attempts.get(attemptKey(plan)) : null;
  pager.reset();
  $('currentResult').hidden = true;
  highlightPlace($('mushafStage'), null);
  // Every ayah stays blurred until it is heard, except those verified in the earlier attempt.
  mushafState.highlights = {};
  MushafView.applyHighlights($('mushafStage'), {});
  $('mushafCard').classList.add('mus-hide-unread');
  $('recordBtn').disabled = true;
  let fresh = null;
  const fail = text => {
    cancelSession(); MushafView.applyHighlights($('mushafStage'), mushafState.highlights = {});
    showCard({ kind: 'bad', title: 'لم يبدأ التسميع', text, actions: [retryAction()] });
  };
  try { fresh = await openMic(); }
  catch (e) { fail(micMessage(e)); return; }
  const st = startLiveRecognition(plan, prior);
  try { await startCapture(st, fresh); }
  catch { fresh.getTracks().forEach(t => t.stop()); fail(micMessage()); return; }
  if (st.done) { st.promise.then(v => fail(v.error)); return; }
  recording = true; st.lastPcm = Date.now(); st.accepting = !st.hold;
  $('recordBtn').disabled = false;
  $('recordBtn').classList.add('on');
  keepAwake(true);
  if (st.hold) showHold(); else setMicRecording();
  renderLive(st);
  ticker = setInterval(tick, 250);
}
$('recordBtn').onclick = () => {
  if (!recording) startRecitation(canResume());
  else if (liveState.hold) cancelSession();
  else stopSession(liveState, 'user');
};
$('pauseBtn').onclick = togglePause;

let position=0,currentStudentId,active,assignment,free=null;
const planned=()=>S.status(students[0],date);
const ward=()=>free?S.tally(free.pages,free.results):planned();
const isFree=v=>v.plan.startsWith('free:');
function showMeter(){
  const {pages,done}=assignment;
  $('progress').style.width=100*done/(pages.length||1)+'%';
  $('remaining').textContent=pages.length?toAr(done)+' من '+toAr(pages.length):'';
}
function showDailyRange(){
  progressLine();
  const {pages,todo}=assignment;
  const state=todo.length?'':free?'أتممت المقطع · ':'أتممت ورد اليوم · ';
  $('title').textContent=pages.length?state+QuranHelpers.dailyRange(pages):'لا ورد اليوم';
}
function render(){
  const s=students[0];
  currentStudentId=s.id;
  adoptDraft();
  $('reader').hidden=false;
  $('history').onclick=()=>{if(!locked()){historyFor(students[0]);modalOnClose=armDismiss}};
  $('hello').textContent=s.name+' · '+pretty(date);
  assignment=ward();
  showDailyRange();
  const {pages,todo}=assignment;
  showMeter();
  document.body.classList.add('immersive');
  $('empty').hidden=!!pages.length;
  if(!s.plans.length){
    $('empty').textContent='يمكنك القراءة حتى يحدّد المعلّم وردك.';
  }else if(!pages.length){
    const next=S.upcoming(s,date);
    $('empty').textContent=next?'الورد القادم · '+pretty(next.date)+' · '+ranges(next.pages):'انتهت خطتك. يمكنك القراءة حتى يرسم المعلّم خطة جديدة.';
  }
  const place=readPlace();
  const restore=place&&place.plan===s.plans.findLast(p=>p.start<=date)?.id;
  clearPages();
  if(free)goToPage(pageNumber);
  else if(restore)jump(place);
  else goToPage((todo[0]||pages[0]||S.upcoming(s,date)?.pages[0]||{page:readPlace()?MUSHAF_INDEX[coordKey(readPlace())]:1}).page);
  startOfflineDownload();
  retryPending();
}
const pendingKey=()=> 'mirdad-pending-'+currentStudentId;
const resultBody=(result,plan)=>({date:plan.date,plan:plan.plan,page:plan.page,id:currentStudentId,status:result.status,pct:result.pct||0});
async function saveResult(body){
  if(isFree(body)){
    // An earlier session's page can still be waiting; keep the best result, as the server does.
    const old=free?.id===body.plan?free.results[body.page]:{status:'complete'};
    if(!old||old.status!=='complete'&&(body.status==='complete'||body.pct>=old.pct))free.results[body.page]={status:body.status,pct:body.pct};
    return true;
  }
  try{await api('record',body);return true}
  catch(e){
    if(e.status && e.status!==409 && e.status<500 && e.status!==401){toast(failure(e),'bad');return false}
    const key=pendingKey();
    localStorage.setItem(key,JSON.stringify([...JSON.parse(localStorage.getItem(key)||'[]'),{...body,offline:true}]));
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
setInterval(()=>{if(currentStudentId&&!busy&&!recording&&!$('recordBtn').disabled&&S.today()!==date)enter()},60000);
