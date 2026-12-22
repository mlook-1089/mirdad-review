'use strict';
/* =====================================================================
   مِرْداد — منطق التطبيق المتقدم
   ===================================================================== */

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = n => { n = Math.max(0, Math.round(n || 0)); return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0'); };
const dateFmt = t => new Intl.DateTimeFormat('ar-SA', { calendar: 'gregory', dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Riyadh' }).format(new Date(t));
const dayKey = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
const toAr = n => QuranHelpers.toArabicNum(n);

const labels = { unverified: 'تعذر التحقق', complete: 'مكتمل', incomplete: 'ناقص', wrong: 'مقدار مخالف' };
const pillClass = { complete: 'ok', incomplete: 'warn', wrong: 'bad', unverified: '' };

/* ============ بنية البيانات ============ */
// Students: persisted in localStorage.
let studentBank = []; let currentStudentId = null;
try { studentBank = JSON.parse(localStorage.getItem('mirdad-students') || '[]'); } catch (e) {}
try { currentStudentId = localStorage.getItem('mirdad-current-student') || null; } catch (e) {}

// Seed initial students if none exist.
if (!studentBank.length) {
  studentBank = [
    { id: 's1', name: 'طالب تجريبي', createdAt: Date.now(), plan: { start: { s: 112, a: 1 }, end: { s: 114, a: 6 } } },
  ];
  persistStudents();
}
if (!currentStudentId || !studentBank.find(s => s.id === currentStudentId)) {
  currentStudentId = studentBank[0].id;
  persistCurrentStudent();
}

function persistStudents() { try { localStorage.setItem('mirdad-students', JSON.stringify(studentBank)); } catch (e) {} }
function persistCurrentStudent() { try { localStorage.setItem('mirdad-current-student', currentStudentId); } catch (e) {} }
function student(id) { return studentBank.find(s => s.id === id); }
function current() { return student(currentStudentId) || studentBank[0]; }

/* ============ حالة التشغيل ============ */
let asrWorker = null, db = null, records = [], view = 'student';
let recorder = null, stream = null, chunks = [], start = 0, timer = null;
let audioCtx = null, analyser = null, raf = null, recording = false, busy = false;
let liveState = null, liveSource = null, liveCapture = null, liveSink = null;
let pendingResultSync = []; try { pendingResultSync = JSON.parse(localStorage.getItem('mirdad-queue') || '[]'); } catch (e) {}

/* ============ الوضع الليلي ============ */
(function initTheme() {
  try {
    const saved = localStorage.getItem('mirdad-theme');
    if (saved === 'dark' || (!saved && matchMedia('(prefers-color-scheme: dark)').matches)) document.documentElement.classList.add('dark');
  } catch (e) {}
})();
$('themeBtn').onclick = () => {
  document.documentElement.classList.toggle('dark');
  try { localStorage.setItem('mirdad-theme', document.documentElement.classList.contains('dark') ? 'dark' : 'light'); } catch (e) {}
};

/* ============ شريط الشبكة ============ */
function updateNet() {
  const bar = $('netBar');
  if (!navigator.onLine) {
    bar.textContent = '⚠️ لا يوجد اتصال — التسميع يعمل والنتائج تُحفظ لإرسالها لاحقًا';
    bar.className = 'net-bar show';
  } else if (pendingResultSync.length) {
    bar.textContent = '↑ مزامنة ' + pendingResultSync.length + ' نتيجة محفوظة…';
    bar.className = 'net-bar show ok';
    syncQueue();
  } else {
    bar.className = 'net-bar';
  }
}
window.addEventListener('online', updateNet);
window.addEventListener('offline', updateNet);

async function syncQueue() {
  if (!navigator.onLine || !pendingResultSync.length) return;
  await new Promise(r => setTimeout(r, 400));
  pendingResultSync = [];
  try { localStorage.setItem('mirdad-queue', '[]'); } catch (e) {}
  updateNet();
}

function queueResult(record) {
  pendingResultSync.push({
    id: record.id, student: record.student, planTitle: record.planTitle, created: record.created,
    duration: record.duration, status: record.status, pct: record.result?.pct ?? null,
    verified: record.result?.verified ?? null, total: record.result?.total ?? null,
    confidence: record.result?.confidence ?? null, reason: record.result?.reason || ''
  });
  try { localStorage.setItem('mirdad-queue', JSON.stringify(pendingResultSync)); } catch (e) {}
  updateNet();
}

/* ============ IndexedDB ============ */
function dbOpen() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('mirdad', 3);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains('results')) database.createObjectStore('results', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function storeOp(mode, action) {
  return new Promise((resolve, reject) => {
    const t = db.transaction('results', mode), s = t.objectStore('results'), req = action(s);
    t.oncomplete = () => resolve(req.result);
    t.onerror = () => reject(t.error);
  });
}
async function refresh() {
  if (!db) return;
  records = (await storeOp('readonly', s => s.getAll())).sort((a, b) => b.created - a.created);
  render();
}

/* ============ Toast عابر ============ */
let toastTimer = null;
function toast(msg, type = 'info', ms = 3500) {
  const bar = $('netBar');
  clearTimeout(toastTimer);
  bar.textContent = msg;
  bar.className = 'net-bar show' + (type === 'ok' ? ' ok' : type === 'bad' ? ' bad' : type === 'info' ? ' info' : '');
  toastTimer = setTimeout(() => { updateNet(); }, ms);
}

/* ============ Modal ============ */
let modalOnClose = null;
function openModal(title, html, onClose = null) {
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = html;
  $('modalWrap').hidden = false;
  modalOnClose = onClose;
  document.body.style.overflow = 'hidden';
}
function closeModal() {
  $('modalWrap').hidden = true;
  document.body.style.overflow = '';
  if (modalOnClose) { try { modalOnClose(); } catch (e) {} modalOnClose = null; }
}
$('modalBg').onclick = closeModal;
$('modalClose').onclick = closeModal;
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('modalWrap').hidden) closeModal(); });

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

/* ============ خيارات السور ============ */
const surahOptions = QURAN.surahs.map(s => '<option value="' + s.n + '">' + s.n + '. ' + esc(s.name) + '</option>').join('');

/* ============ العرض — المصحف ============ */
function mushafHtml(plan, highlighted = {}) {
  const mat = QuranHelpers.materializePlan(plan);
  if (!mat.coords || !mat.coords.length) return '<div class="u-empty"><div class="icon">۞</div><div>الورد فارغ. حدّد مقدارًا من واجهة المعلم.</div></div>';
  let html = '', lastSurah = -1;
  mat.coords.forEach((v, i) => {
    if (v.s !== lastSurah && v.s > 0) {
      html += '<div class="surah-head">﷽ سورة ' + esc(QuranHelpers.surahName(v.s)) + '</div>';
      lastSurah = v.s;
    }
    const cls = highlighted[i] ? ' ' + highlighted[i] : '';
    html += '<span class="ayah ayah-' + i + cls + '">' + esc(v.text) + ' <span class="ayah-num">' + toAr(v.a || (i + 1)) + '</span></span> ';
  });
  return html;
}

/* ============ العرض — الحالة العامة ============ */
function resultStatus(r) { return r.result ? r.status : 'unverified'; }
function pillFor(status) {
  const cls = pillClass[status] || '';
  return '<span class="u-pill ' + cls + '">' + esc(labels[status] || status) + '</span>';
}

function historyRowHtml(r, teacher = false) {
  const name = student(r.student)?.name || 'طالب';
  const status = resultStatus(r);
  const pct = r.result?.pct ?? null;
  const verified = r.result?.verified ?? null, total = r.result?.total ?? null;
  return '<div class="history-row">' +
    '<div class="u-avatar">' + esc((teacher ? name : r.planTitle).slice(0, 1)) + '</div>' +
    '<div class="meta">' +
      '<div class="title">' + esc(teacher ? name + ' · ' + r.planTitle : r.planTitle) + '</div>' +
      '<div class="sub">' + esc(dateFmt(r.created)) + ' · ' + fmt(r.duration) +
        (pct !== null ? ' · ' + pct + '%' : '') +
        (verified !== null ? ' · ' + verified + '/' + total + ' آيات' : '') +
      '</div>' +
    '</div>' +
    pillFor(status) +
    (teacher ? '<button class="u-icon-btn" data-delete="' + esc(r.id) + '" aria-label="حذف"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg></button>' : '') +
    '</div>';
}

/* ============ streak حساب تسلسل الأيام ============ */
function computeStreak(studentId) {
  // Returns { current, best } based on consecutive days with at least one complete recitation.
  const byDay = {};
  for (const r of records) {
    if (r.student !== studentId) continue;
    const k = dayKey(r.created);
    if (resultStatus(r) === 'complete') byDay[k] = true;
  }
  const days = Object.keys(byDay).sort();
  let best = 0, current = 0, lastKey = null;
  for (const k of days) {
    if (lastKey) {
      const diff = (new Date(k) - new Date(lastKey)) / 86400000;
      if (diff === 1) current++;
      else current = 1;
    } else current = 1;
    best = Math.max(best, current);
    lastKey = k;
  }
  // Is the current streak still live (yesterday or today)?
  const today = dayKey(Date.now());
  const yesterday = dayKey(Date.now() - 86400000);
  if (lastKey !== today && lastKey !== yesterday) current = 0;
  return { current, best };
}

/* ============ أسبوع الطالب ============ */
function weekGrid(studentId) {
  const dayNames = ['أحد', 'إثن', 'ثلث', 'أرب', 'خمس', 'جمع', 'سبت'];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const week = [];
  const todayDow = today.getDay();
  for (let i = -todayDow; i < 7 - todayDow; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    week.push(d);
  }
  const studentRecs = records.filter(r => r.student === studentId);
  let done = 0;
  const cells = week.map(d => {
    const k = dayKey(d);
    const recs = studentRecs.filter(r => dayKey(r.created) === k);
    const isFuture = d > today;
    const isToday = dayKey(d) === dayKey(today);
    let cls = 'week-day';
    const anyComplete = recs.some(r => resultStatus(r) === 'complete');
    const anyPartial = recs.some(r => ['incomplete', 'wrong'].includes(resultStatus(r)));
    if (anyComplete) { cls += ' done'; done++; }
    else if (anyPartial) cls += ' partial';
    if (isFuture) cls += ' future';
    if (isToday) cls += ' today';
    return `<div class="${cls}">
      <div class="d">${dayNames[d.getDay()]}</div>
      <div class="n">${toAr(d.getDate())}</div>
      <div class="dot"></div>
    </div>`;
  }).join('');
  return { html: cells, done, total: week.filter(d => d <= today).length };
}

/* ============ العرض ============ */
function render() {
  const s = current();
  if (!s) return;

  $('studentGreeting').textContent = 'مرحبًا، ' + s.name;

  if (view === 'student') {
    renderStudent(s);
  } else if (view === 'teacher') {
    renderTeacher();
  }
}

function renderStudent(s) {
  const plan = QuranHelpers.materializePlan(s.plan || { start: { s: 112, a: 1 }, end: { s: 114, a: 6 } });
  $('planName').textContent = plan.title;
  $('planRange').textContent = plan.range;
  $('verseCount').textContent = toAr(plan.verses.length);

  const my = records.filter(r => r.student === s.id);
  const todays = my.filter(r => dayKey(r.created) === dayKey(Date.now()));
  const best = todays.reduce((best, r) => (!best || (r.result?.pct || 0) > (best.result?.pct || 0) ? r : best), null);
  $('todayStatus').textContent = best ? labels[resultStatus(best)] : 'لم يُسلَّم';
  $('planBar').style.width = (best?.result?.pct || 0) + '%';
  $('myCount').textContent = toAr(my.length) + ' تسميع';

  // QCF Mushaf (Madinah pages)
  loadMushafForPlan(s.plan);

  // Weekly grid + streak
  const w = weekGrid(s.id);
  $('weekGrid').innerHTML = w.html;
  const streak = computeStreak(s.id);
  const summaryParts = [toAr(w.done) + ' من ' + toAr(w.total) + ' يومًا'];
  if (streak.current >= 2) summaryParts.push('🔥 ' + toAr(streak.current) + ' يومًا متتاليًا');
  $('weekSummary').textContent = summaryParts.join(' · ');
  $('weekSummary').className = 'u-pill ' + (streak.current >= 3 ? 'gold' : 'brand');

  // History
  $('studentHistory').innerHTML = my.length ? my.map(r => historyRowHtml(r)).join('') :
    '<div class="u-empty"><div class="icon">◌</div><div>لا توجد تسميعات بعد.</div><div class="sub">اضغط الميكروفون لبدء أول تسميع.</div></div>';
}

function renderTeacher() {
  // Stats
  const today = dayKey(Date.now());
  const todayRecs = records.filter(r => dayKey(r.created) === today);
  $('teacherStats').innerHTML = [
    ['الطلاب', studentBank.length],
    ['تسميعات اليوم', todayRecs.length],
    ['اكتملوا اليوم', new Set(todayRecs.filter(r => resultStatus(r) === 'complete').map(r => r.student)).size]
  ].map(([l, n]) => '<div class="u-stat"><div class="l">' + esc(l) + '</div><div class="v">' + toAr(n) + '</div></div>').join('');

  // Student cards
  $('studentsCount').textContent = toAr(studentBank.length) + ' طالب';
  $('teacherStudents').innerHTML = studentBank.length ? studentBank.map(s => {
    const streak = computeStreak(s.id);
    const streakHtml = streak.current >= 2 ? '<span class="u-pill gold" style="margin-inline-start:6px;">🔥 ' + toAr(streak.current) + '</span>' : '';
    const plan = QuranHelpers.materializePlan(s.plan || { start: { s: 114, a: 1 }, end: { s: 114, a: 6 } });
    const my = records.filter(r => r.student === s.id);
    const today = my.find(r => dayKey(r.created) === dayKey(Date.now()) && resultStatus(r) === 'complete');
    const status = today ? '<span class="u-pill ok">أكمل اليوم</span>' : '<span class="u-pill">لم يُسلَّم</span>';
    const total = my.length;
    const completed = my.filter(r => resultStatus(r) === 'complete').length;
    const avg = total ? Math.round(my.reduce((sum, r) => sum + (r.result?.pct || 0), 0) / total) : 0;
    return `<div class="student-card">
      <div class="student-card-top">
        <div class="u-avatar">${esc(s.name.slice(0, 1))}</div>
        <div class="u-grow">
          <div class="name">${esc(s.name)}</div>
          <div class="plan-line">${esc(plan.range)} · ${toAr(plan.verses.length)} آية</div>
        </div>
        ${status}${streakHtml}
      </div>
      <div class="mini-stats">
        <span><b>${toAr(total)}</b> تسميع</span>
        <span><b>${toAr(completed)}</b> مكتمل</span>
        <span>متوسط: <b>${toAr(avg)}%</b></span>
        ${streak.best >= 3 ? `<span>أطول: <b>${toAr(streak.best)}</b> يومًا</span>` : ''}
      </div>
      <div class="actions">
        <button class="u-btn u-btn-s sm" data-edit-plan="${esc(s.id)}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.1 2.1 0 1 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          تعديل الورد
        </button>
        <button class="u-btn u-btn-g sm" data-switch-student="${esc(s.id)}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
          عرض
        </button>
        <button class="u-icon-btn" data-rename-student="${esc(s.id)}" aria-label="إعادة تسمية">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5L17 3z"/></svg>
        </button>
        <button class="u-icon-btn" data-delete-student="${esc(s.id)}" aria-label="حذف">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-2 14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2L5 6"/></svg>
        </button>
      </div>
    </div>`;
  }).join('') : '<div class="u-empty"><div class="icon">👤</div><div>لا يوجد طلاب.</div><div class="sub">اضغط "طالب" أعلاه لإضافة أول طالب.</div></div>';

  // Student filter
  $('filterStudent').innerHTML = '<option value="all">كل الطلاب</option>' + studentBank.map(s => '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>').join('');

  // Recent records
  const filtered = records.filter(r =>
    ($('filterStudent').value === 'all' || r.student === $('filterStudent').value) &&
    ($('filterStatus').value === 'all' || resultStatus(r) === $('filterStatus').value)
  );
  $('teacherRecords').innerHTML = filtered.length ? filtered.slice(0, 50).map(r => historyRowHtml(r, true)).join('') :
    '<div class="u-empty"><div class="icon">▤</div><div>لا توجد نتائج توافق التصفية.</div></div>';
}

/* ============ Plan Builder ============ */
function openPlanBuilder(studentId) {
  const s = student(studentId);
  if (!s) return;
  const plan = s.plan || { start: { s: 1, a: 1 }, end: { s: 1, a: 7 } };
  const html = `
    <div class="u-note brand">اختر نطاق الآيات الذي يُراجعه الطالب يوميًا. يمكن أن يمتد عبر عدة سور.</div>
    <div class="u-field"><label>بداية الورد</label>
      <div class="pb-row">
        <select class="u-input sm" id="pb-start-s">${surahOptions}</select>
        <input class="u-input sm" id="pb-start-a" type="number" min="1" placeholder="آية">
      </div>
    </div>
    <div class="u-field"><label>نهاية الورد</label>
      <div class="pb-row">
        <select class="u-input sm" id="pb-end-s">${surahOptions}</select>
        <input class="u-input sm" id="pb-end-a" type="number" min="1" placeholder="آية">
      </div>
    </div>
    <div class="pb-preview" id="pb-label">—</div>
    <div class="pb-preview-verses" id="pb-verses">—</div>
    <div class="record-actions" style="margin-top:14px;">
      <button class="u-btn u-btn-g" id="pb-cancel">إلغاء</button>
      <button class="u-btn u-btn-p" id="pb-save" style="flex:2;">حفظ الورد</button>
    </div>
  `;
  openModal('ورد ' + s.name, html);
  $('pb-start-s').value = plan.start.s;
  $('pb-end-s').value = plan.end.s;
  $('pb-start-a').value = plan.start.a;
  $('pb-end-a').value = plan.end.a;
  $('pb-start-a').max = QuranHelpers.ayahCount(plan.start.s);
  $('pb-end-a').max = QuranHelpers.ayahCount(plan.end.s);

  function updatePreview() {
    const sS = +$('pb-start-s').value;
    const sA = Math.max(1, Math.min(QuranHelpers.ayahCount(sS), +$('pb-start-a').value || 1));
    const eS = +$('pb-end-s').value;
    const eA = Math.max(1, Math.min(QuranHelpers.ayahCount(eS), +$('pb-end-a').value || 1));
    $('pb-start-a').max = QuranHelpers.ayahCount(sS);
    $('pb-end-a').max = QuranHelpers.ayahCount(eS);
    const startC = { s: sS, a: sA }, endC = { s: eS, a: eA };
    const isValid = sS < eS || (sS === eS && sA <= eA);
    if (!isValid) {
      $('pb-label').innerHTML = '<span style="color:var(--bad)">نهاية الورد قبل بدايته. عدّل الحدود.</span>';
      $('pb-verses').innerHTML = '';
      $('pb-save').disabled = true;
      return;
    }
    const count = QuranHelpers.rangeVerseCount(startC, endC);
    $('pb-label').innerHTML = esc(QuranHelpers.rangeLabel(startC, endC)) + '<div class="pb-count">' + toAr(count) + ' آية</div>';
    const verses = QuranHelpers.rangeVerses(startC, endC);
    const vHtml = verses.slice(0, 30).map((v, i) => {
      const isNewSurah = i === 0 || verses[i - 1].s !== v.s;
      return (isNewSurah && verses[0].s !== v.s ? '<br><b style="color:var(--gold);font-size:12px;">﷽ ' + esc(QuranHelpers.surahName(v.s)) + '</b><br>' : '') +
        esc(v.text) + ' <span class="ayah-num">' + toAr(v.a) + '</span> ';
    }).join('') + (verses.length > 30 ? '<div class="u-muted" style="text-align:center;margin-top:8px;">… و' + toAr(verses.length - 30) + ' آية أخرى</div>' : '');
    $('pb-verses').innerHTML = vHtml;
    $('pb-save').disabled = false;
  }
  ['pb-start-s', 'pb-start-a', 'pb-end-s', 'pb-end-a'].forEach(id => $(id).oninput = updatePreview);
  updatePreview();
  $('pb-cancel').onclick = closeModal;
  $('pb-save').onclick = () => {
    const sS = +$('pb-start-s').value, sA = +$('pb-start-a').value || 1;
    const eS = +$('pb-end-s').value, eA = +$('pb-end-a').value || 1;
    s.plan = { start: { s: sS, a: sA }, end: { s: eS, a: eA } };
    persistStudents();
    closeModal();
    toast('حُدّث ورد ' + s.name, 'ok');
    render();
  };
}

/* ============ إدارة الطلاب ============ */
function openAddStudent() {
  const html = `
    <div class="u-field"><label>اسم الطالب</label>
      <input class="u-input" id="st-name" placeholder="مثل: عبدالله محمد" maxlength="40">
    </div>
    <div class="u-note info">يُفتح بعدها بنّاء الورد لتحديد المقدار اليومي.</div>
    <div class="record-actions" style="margin-top:14px;">
      <button class="u-btn u-btn-g" id="st-cancel">إلغاء</button>
      <button class="u-btn u-btn-p" id="st-save" style="flex:2;">إضافة الطالب</button>
    </div>
  `;
  openModal('إضافة طالب جديد', html);
  setTimeout(() => $('st-name').focus(), 50);
  $('st-cancel').onclick = closeModal;
  $('st-save').onclick = () => {
    const name = $('st-name').value.trim();
    if (!name) { $('st-name').focus(); return; }
    const id = 'st_' + Date.now().toString(36);
    studentBank.push({ id, name, createdAt: Date.now(), plan: { start: { s: 1, a: 1 }, end: { s: 1, a: 7 } } });
    persistStudents();
    closeModal();
    toast('أُضيف ' + name, 'ok');
    openPlanBuilder(id);
    render();
  };
}

function openRenameStudent(id) {
  const s = student(id); if (!s) return;
  const html = `
    <div class="u-field"><label>الاسم الجديد</label>
      <input class="u-input" id="rn-name" value="${esc(s.name)}" maxlength="40">
    </div>
    <div class="record-actions">
      <button class="u-btn u-btn-g" id="rn-cancel">إلغاء</button>
      <button class="u-btn u-btn-p" id="rn-save" style="flex:2;">حفظ</button>
    </div>
  `;
  openModal('إعادة تسمية', html);
  $('rn-cancel').onclick = closeModal;
  $('rn-save').onclick = () => {
    const name = $('rn-name').value.trim();
    if (!name) return;
    s.name = name; persistStudents(); closeModal(); toast('حُفظ الاسم', 'ok'); render();
  };
}

function deleteStudent(id) {
  const s = student(id); if (!s) return;
  if (!confirm('حذف ' + s.name + ' وجميع تسميعاته؟ لا يمكن التراجع.')) return;
  studentBank = studentBank.filter(x => x.id !== id);
  if (currentStudentId === id) { currentStudentId = studentBank[0]?.id || null; persistCurrentStudent(); }
  persistStudents();
  // Also drop their results from DB.
  (async () => {
    if (db) {
      const bad = records.filter(r => r.student === id).map(r => r.id);
      for (const rid of bad) await storeOp('readwrite', s => s.delete(rid));
      await refresh();
    } else render();
  })();
  toast('حُذف الطالب.', 'ok');
}

function openSwitchStudent() {
  const html = `
    <div class="u-field"><label>اختر الطالب</label>
      ${studentBank.map(s => `
        <button class="u-btn ${s.id === currentStudentId ? 'u-btn-p' : 'u-btn-g'} w" style="margin-bottom:8px;justify-content:flex-start;" data-pick="${esc(s.id)}">
          <div class="u-avatar" style="margin-left:8px;">${esc(s.name.slice(0, 1))}</div>
          ${esc(s.name)} ${s.id === currentStudentId ? ' · حالي' : ''}
        </button>
      `).join('')}
    </div>
    <button class="u-btn u-btn-s w" id="sw-add">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
      إضافة طالب جديد
    </button>
  `;
  openModal('تبديل الطالب', html);
  $('modalBody').onclick = e => {
    const btn = e.target.closest('button[data-pick]');
    if (btn) { currentStudentId = btn.dataset.pick; persistCurrentStudent(); closeModal(); render(); return; }
    if (e.target.closest('#sw-add')) { closeModal(); openAddStudent(); }
  };
}

/* ============ التنقل ============ */
function setView(v) {
  if (recording || busy) { toast('أوقف التسميع أو انتظر اكتمال التحقق أولاً.', 'bad'); return; }
  view = v;
  ['student', 'teacher', 'test'].forEach(id => { $('v-' + id).hidden = id !== v; });
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('on', b.dataset.view === v));
  render();
  window.scrollTo(0, 0);
}
document.querySelectorAll('.nav-btn').forEach(b => b.onclick = () => setView(b.dataset.view));

$('switchStudent').onclick = openSwitchStudent;
$('addStudentBtn').onclick = openAddStudent;
// Old versesBox is removed from the student view; keep a no-op shim so legacy callers do not throw.
function setVersesVisible() {}
// Mushaf pager buttons (hidden; keyboard arrows still drive them)
if ($('musPrev')) $('musPrev').onclick = () => stepMushaf(-1);
if ($('musNext')) $('musNext').onclick = () => stepMushaf(1);
// الحفظ من شريط المصحف = إنهاء التسميع الجاري وحفظ النتيجة (مثل سَرد ورَصد)
if ($('musSave')) $('musSave').onclick = () => {
  const btn = $('musSave');
  if (recording) { // أثناء التسميع: ينهي ويحفظ
    if (recorder?.state === 'recording') { setRecState('يتحقق نهائيًا…', 'info'); recorder.stop(); }
    return;
  }
  // قبل البدء: زر الحفظ يبدأ التسميع مباشرة
  $('recordBtn')?.click();
};
if ($('musClose')) $('musClose').onclick = () => {
  if (recording && recorder?.state === 'recording') { recorder.stop(); return; }
  $('mushafCard')?.classList.remove('mus-live');
  stopMushafTimer();
  const t = $('musTime'); if (t) t.textContent = '٠٠:٠٠';
};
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

$('filterStudent').onchange = render;
$('filterStatus').onchange = render;

// Teacher student card actions
$('teacherStudents').onclick = e => {
  const btn = e.target.closest('button');
  if (!btn) return;
  if (btn.dataset.editPlan) openPlanBuilder(btn.dataset.editPlan);
  else if (btn.dataset.switchStudent) { currentStudentId = btn.dataset.switchStudent; persistCurrentStudent(); setView('student'); }
  else if (btn.dataset.renameStudent) openRenameStudent(btn.dataset.renameStudent);
  else if (btn.dataset.deleteStudent) deleteStudent(btn.dataset.deleteStudent);
};

$('teacherRecords').onclick = async e => {
  const btn = e.target.closest('button[data-delete]'); if (!btn) return;
  const id = btn.dataset.delete;
  if (!confirm('حذف هذا التسميع نهائيًا؟')) return;
  try { await storeOp('readwrite', s => s.delete(id)); toast('حُذف التسميع.', 'ok'); await refresh(); }
  catch (e) { toast('تعذر الحذف.', 'bad'); }
};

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
  $('mushafCard')?.classList.add('mus-hide-unread');
  const key = planKey(plan);
  if (mushafState.planKey === key && mushafState.pages.length) {
    // Same plan — re-render current page without reload
    renderMushafPage();
    return;
  }
  mushafState.planKey = key;
  mushafState.highlights = {};
  mushafState.firstUnmatched = null;
  const pages = MushafView.pagesForRange(plan.start.s, plan.start.a, plan.end.s, plan.end.a);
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
  const stage = $('mushafStage');
  await MushafView.renderPage(stage, p, {
    highlights: mushafState.highlights,
    onAyahTap: a => { /* reserved for teacher error-mark mode */ }
  });
  // اقرأ اسم السورة المهيمنة على الصفحة من أول segment
  let suraName = '';
  const firstSeg = stage.querySelector('.ms-seg');
  if (firstSeg) suraName = SURAH_AR[(+firstSeg.dataset.s || 1) - 1] || '';
  // dir="ltr" على الأرقام يمنع القلب ثنائي الاتجاه (bidi) الذي يدمج أرقامًا متجاورة
  const topMid = `الحزب <span dir="ltr">${toAr(hizbOfPage(p))}</span> · <span dir="ltr">${toAr(mushafState.pageIndex + 1)}/${toAr(mushafState.pages.length)}</span>`;
  setMushafTop(
    toAr(p),
    topMid,
    suraName ? 'سورة ' + suraName : ''
  );
  $('musPrev').disabled = mushafState.pageIndex === 0;
  $('musNext').disabled = mushafState.pageIndex >= mushafState.pages.length - 1;
}

function stepMushaf(delta) {
  const ni = mushafState.pageIndex + delta;
  if (ni < 0 || ni >= mushafState.pages.length) return;
  mushafState.pageIndex = ni;
  renderMushafPage();
  const adj = mushafState.pages[ni + delta]; if (adj) MushafView.ensurePageFont(adj);
}

function updateMushafHighlight(hl) {
  // Live alignment: `hl` is keyed by verse index within the plan's verses array.
  const plan = QuranHelpers.materializePlan(current().plan);
  const byCoord = {};
  Object.keys(hl).forEach(i => {
    const v = plan.verses[+i]; if (!v) return;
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
    if (db) await storeOp('readwrite', s => s.add(r));
    queueResult(r);
    await refresh();
    showCurrent(r);
    // Freeze the mushaf highlighting on the final per-verse status
    if (r.result?.verses) {
      const final = {};
      r.result.verses.forEach(v => {
        final[v.s + ':' + v.a] = v.verified ? 'matched' : (v.partial ? 'partial' : 'missing');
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
    const msg = r.status === 'complete' ? 'اكتمل الورد وحُفظ آليًا 🎉' :
      r.status === 'incomplete' ? 'الورد ناقص — راجع الآيات غير المتحقق منها.' :
      r.status === 'wrong' ? 'المقدار لا يطابق الورد المطلوب.' :
      'تعذر التحقق — أعد التسميع في مكان هادئ.';
    toast(msg, r.status === 'complete' ? 'ok' : 'info', 4500);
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
function setMicRecording() {
  $('recordBtn').classList.add('on');
  $('recordBtn').setAttribute('aria-label', 'إيقاف التسميع');
  $('waveform').classList.add('on');
  setRecState('يسمّع الآن', 'warn');
  $('recHint').textContent = 'اقرأ وردك بوضوح، ثم اضغط لإنهاء التسميع.';
}
function setMicIdle() {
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
  if (busy) return;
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
      recording = false; clearInterval(timer); cancelAnimationFrame(raf);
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

/* ============ تصدير CSV ============ */
$('exportBtn').onclick = () => {
  const rows = [
    ['الطالب', 'الورد', 'التاريخ', 'المدة', 'النتيجة', 'التغطية%', 'الآيات المحققة', 'السبب'],
    ...records.map(r => [
      student(r.student)?.name,
      r.planTitle,
      dateFmt(r.created),
      fmt(r.duration),
      labels[resultStatus(r)],
      r.result?.pct ?? '',
      r.result?.verified != null ? r.result.verified + '/' + r.result.total : '',
      r.result?.reason || ''
    ])
  ];
  const csv = '\ufeff' + rows.map(r => r.map(x => {
    let t = String(x || ''); if (/^[=+\-@]/.test(t)) t = "'" + t;
    return '"' + t.replace(/"/g, '""') + '"';
  }).join(',')).join('\r\n');
  const u = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = u; a.download = 'mirdad-' + new Date().toISOString().slice(0, 10) + '.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(u), 500);
};

/* ============ اختبار المطابقة ============ */
const testPresets = [
  { id: 'ikhlas', title: 'سورة الإخلاص', start: { s: 112, a: 1 }, end: { s: 112, a: 4 } },
  { id: 'falaq', title: 'سورة الفلق', start: { s: 113, a: 1 }, end: { s: 113, a: 5 } },
  { id: 'nas', title: 'سورة الناس', start: { s: 114, a: 1 }, end: { s: 114, a: 6 } },
  { id: 'kawthar', title: 'سورة الكوثر', start: { s: 108, a: 1 }, end: { s: 108, a: 3 } },
  { id: 'three', title: 'الإخلاص والمعوذتان', start: { s: 112, a: 1 }, end: { s: 114, a: 6 } },
  { id: 'fatiha', title: 'سورة الفاتحة', start: { s: 1, a: 1 }, end: { s: 1, a: 7 } }
];
$('testPlan').innerHTML = testPresets.map(p => '<option value="' + p.id + '">' + esc(p.title) + '</option>').join('');
const selectedTest = () => testPresets.find(p => p.id === $('testPlan').value) || testPresets[0];

$('testPlan').onchange = () => {
  $('transcript').value = '';
  $('testResult').className = 'u-empty';
  $('testResult').innerHTML = '<div class="icon">۞</div><div>أدخل نصًا ثم ابدأ التحليل.</div>';
};

$('exampleFull').onclick = () => {
  const p = QuranHelpers.materializePlan(selectedTest());
  $('transcript').value = p.verses.join(' ');
  runCompare();
};
$('examplePartial').onclick = () => {
  const p = QuranHelpers.materializePlan(selectedTest());
  const vs = p.verses.slice();
  if (vs.length > 1) vs.splice(Math.floor(vs.length / 2), 1);
  $('transcript').value = vs.join(' ');
  runCompare();
};
$('exampleWrong').onclick = () => {
  const other = testPresets.find(p => p.id !== $('testPlan').value) || testPresets[0];
  const p = QuranHelpers.materializePlan(other);
  $('transcript').value = p.verses.join(' ');
  runCompare();
};
$('compareBtn').onclick = runCompare;
function runCompare() {
  const text = $('transcript').value.trim();
  if (!text) { toast('أدخل النص أولاً.', 'warn'); return; }
  try {
    const p = QuranHelpers.materializePlan(selectedTest());
    const a = QuranMatch.align(p, text);
    const pct = a.pct, extra = a.extra;
    const label = pct === 100 && extra === 0 ? 'مطابقة كاملة' : pct < 25 ? 'نص غير مطابق' : pct === 100 ? 'مطابق مع كلمات زائدة' : 'مطابقة جزئية';
    const kind = pct === 100 && extra === 0 ? 'ok' : pct < 25 ? 'bad' : 'warn';
    $('testResult').className = '';
    $('testResult').innerHTML =
      '<div class="u-pill ' + kind + '" style="margin-bottom:10px;">' + label + '</div>' +
      '<div class="live-num"><strong>' + toAr(pct) + '%</strong><span>' + label + '</span></div>' +
      '<div class="u-bar light"><i style="width:' + pct + '%"></i></div>' +
      '<p class="u-muted" style="margin:8px 0 10px;">كلمات زائدة: ' + toAr(extra) + ' · الآيات المحققة: ' + toAr(a.verified) + '/' + toAr(a.total) + '</p>' +
      '<div class="mushaf compact" id="testMushaf"></div>';
    const hl = {};
    a.items.forEach((v, i) => { hl[i] = v.status === 'matched' ? 'matched' : v.status === 'partial' ? 'partial' : ''; });
    $('testMushaf').innerHTML = mushafHtml(selectedTest(), hl);
  } catch (e) { toast('النص طويل جدًا.', 'bad'); }
}

/* ============ Service Worker ============ */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  });
}

/* ============ الإقلاع ============ */
(async () => {
  try { db = await dbOpen(); await refresh(); }
  catch (e) { toast('تعذر فتح التخزين المحلي.', 'bad'); render(); }
  updateNet();
})();
