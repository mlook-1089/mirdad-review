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
/* ============ الوضع الليلي ============ */
$('themeBtn').onclick = () => {
  document.documentElement.classList.toggle('dark');
  try { localStorage.setItem('mirdad-theme', document.documentElement.classList.contains('dark') ? 'dark' : 'light'); } catch (e) {}
};


const role=document.body.dataset.role;
let students=[],classesList=[],date='';
function updateNet(){ $('netBar').className='net-bar' }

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
let modalOnClose = null, previousFocus;
function openModal(title, html, onClose = null) {
  if($('modalWrap').hidden)previousFocus=document.activeElement;
  $('modalTitle').textContent = title;
  $('modalBody').innerHTML = html;
  const icon=$('panelIcon');
  if(icon)icon.innerHTML=glyph($('freeForm')?'mic':$('jumpForm')?'list':$('modalBody').querySelector('.journal')?'history':'book');
  $('modalWrap').hidden = false;
  $('modalBody').scrollTop=0;
  $('modalClose').focus({preventScroll:true});
  modalOnClose = onClose;
  document.body.style.overflow = 'hidden';
}
function closeModal() {
  $('modalWrap').hidden = true;
  previousFocus?.focus({preventScroll:true});
  document.body.style.overflow = '';
  if (modalOnClose) { try { modalOnClose(); } catch (e) {} modalOnClose = null; }
}
$('modalBg').onclick = closeModal;
$('modalClose').onclick = closeModal;
document.addEventListener('keydown', e => {
  if(e.key==='Tab'&&!$('modalWrap').hidden){
    const nodes=[...$('modalWrap').querySelectorAll('a[href],button,input,select,summary')].filter(el=>!el.disabled&&el.getClientRects().length);
    if(document.activeElement===(e.shiftKey?nodes[0]:nodes.at(-1))){e.preventDefault();(e.shiftKey?nodes.at(-1):nodes[0])?.focus()}
  }
  if (e.key === 'Escape' && !$('modalWrap').hidden) closeModal(); });

function resultStatus(r) { return r.result ? r.status : 'unverified'; }
function pillFor(status) {
  const cls = pillClass[status] || '';
  return '<span class="u-pill ' + cls + '">' + esc(labels[status] || status) + '</span>';
}

const S=Schedule;
const days=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
const pretty=d=>new Date(d).toLocaleDateString('ar-SA-u-ca-gregory',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
const states={complete:'مكتمل',partial:'ناقص',pending:'لم يبدأ',attempt:'لم يجتز',rest:'راحة',missed:'تفريط'};
const label=v=>QuranHelpers.rangeLabel(v.start,v.end);
function ranges(pages){
  const groups=[];
  for(const v of pages){
    if(groups.at(-1)?.page===v.page-1) Object.assign(groups.at(-1),{page:v.page,end:v.end});
    else groups.push({...v});
  }
  return groups.map(label).join('، ثم ');
}
async function api(action,fields={}){
  const res=await fetch('/api/portal',{method:'POST',headers:{'Content-Type':'application/json','X-Mirdad':'1'},body:JSON.stringify({action,role,...fields}),signal:AbortSignal.timeout(15000)});
  const out=await res.json();
  if(!res.ok) throw Object.assign(Error(out.error),{status:res.status});
  if(out.students){
    students=out.students;date=out.date;
    if(Array.isArray(out.classes))classesList=out.classes;
    if(role==='student'){
      try{
        if(localStorage.getItem(offlineEnabled)!==students[0].id)forgetStudent();
        mergeQueued();rememberStudent();
      }catch{}
    }
  }
  return out;
}
function failure(e){return e.status?e.message:'تعذّر الاتصال بالمنصة. تحقّق من الشبكة وأعد المحاولة.'}
async function enter(code){
  $('login').querySelector('.primary').disabled=true;
  try{
    try{await api(code?'login':'load',code?{code}:{})}
    catch(err){
      if(role!=='student'||code||err.status||!resumeOffline())throw err;
      mergeQueued();
    }
    $('gate').hidden=true;
    $('login').reset();
    $('exit').hidden=false;
    render();
  }catch(e){
    if(role==='student'&&e.status===401)forgetStudent();
    document.body.classList.remove('immersive','controls');
    $('gate').hidden=false;
    $(role==='teacher'?'desk':'reader').hidden=$('exit').hidden=$('history').hidden=true;
    $('error').textContent=!code&&e.status===401?'':failure(e);
    if(code&&e.status===401){$('code').focus();$('code').select()}
    if(!e.status) console.error(e);
  }finally{$('login').querySelector('.primary').disabled=false}
}
$('login').onsubmit=e=>{e.preventDefault();enter($('code').value.trim())};
$('exit').onclick=async()=>{
  if(role==='student'&&(busy||recording||$('recordBtn').disabled)) return toast('أنهِ التسجيل أولًا.');
  try{await api('logout');if(role==='student')forgetStudent();location.reload()}catch(e){toast(failure(e),'bad')}
};
function rows(s){
  const out=[];
  if(!s.plans||!s.plans.length)return out;
  for(let d=date;d>=s.plans[0].start;d=S.shift(d,-1)){
    const row=S.status(s,d);
    if(row.pages.length)out.push({...row,d});
  }
  return out;
}
function badge(state){return '<b class="tag '+state+'">'+states[state]+'</b>'}
function historyFor(s){
  const all=rows(s);
  const n=state=>toAr(all.filter(r=>r.state===state).length);
  const total=all.reduce((a,r)=>a+r.pages.length,0),done=all.reduce((a,r)=>a+r.done,0);
  if(role==='student'){
    openModal('سجل المراجعة',`
      <section class="journal">
        <small>${esc(s.name)}</small>
        <h2>الأوجه المُراجَعة · ${toAr(done)} من ${toAr(total)}</h2>
        <div class="track"><i style="width:${100*done/(total||1)}%"></i></div>
        <div class="tally">${['complete','partial','missed'].map(k=>'<div><b>'+n(k)+'</b>'+states[k]+'</div>').join('')}</div>
        <p class="note">يُحسب التفريط إذا انقضى يوم المراجعة بلا محاولة مسجّلة.</p>
        ${all.map(r=>`<details><summary><span>${pretty(r.d)}<small>${toAr(r.done)} من ${toAr(r.pages.length)}</small></span>${badge(r.state)}</summary>
        ${r.pages.map(v=>{
          const a=r.results[v.page];
          return '<p class="record"><span>ص '+toAr(v.page)+' · '+esc(label(v))+'</span><small>'+(a?esc(labels[a.status])+' '+toAr(a.pct)+'٪':'لم يُسمّع')+'</small></p>';
        }).join('')}</details>`).join('')||'<p class="note">لم يحن أول ورد بعد.</p>'}
      </section>`);
    return;
  }
  openModal('سجل المراجعة · '+s.name,`
  <div class="summary"><b>التقدّم · ${toAr(done)} من ${toAr(total)} وجهًا</b>
  <div class="track"><i style="width:${100*done/(total||1)}%"></i></div>
  ${n('complete')} مكتمل · ${n('partial')} ناقص · ${n('missed')} تفريط</div>
  <p>يُحسب التفريط إذا انقضى يوم المراجعة بلا محاولة مسجّلة.</p>
  ${all.map(r=>`<details><summary><span>${pretty(r.d)} · ${toAr(r.done)}/${toAr(r.pages.length)}</span>${badge(r.state)}</summary>
  ${r.pages.map(v=>{const a=r.results[v.page];return '<p>ص '+toAr(v.page)+' · '+label(v)+' — '+(a?labels[a.status]+' '+toAr(a.pct)+'٪':'لم يُسمّع')+'</p>'}).join('')}</details>`).join('')||'<p>لم يحن أول ورد بعد.</p>'}`);
}
window.addEventListener('DOMContentLoaded',()=>enter());
if('serviceWorker'in navigator) navigator.serviceWorker.register('/sw.js').catch(()=>{});

const pillClass={complete:'ok',incomplete:'warn',wrong:'bad',unverified:''};

const paths={"moon":"M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11Z","logout":"M10 4H4v16h6m-1-8h12m-4-4 4 4-4 4","add":"M12 5v14M5 12h14","upload":"M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5","download":"M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5","class":"M4 21V10Q4 6 12 2q8 4 8 8v11ZM9 21v-7q0-2 3-4 3 2 3 4v7","people":"M15 20v-2a6 6 0 0 0-12 0v2M9 3a4 4 0 1 0 .01 0M16 4a4 4 0 0 1 0 7m1 2q5 1 5 7","check":"M4 12l5 5L20 6","book":"M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14","copy":"M9 9h11v12H9zM15 6V3H4v12h2","arrow":"M19 12H4m6-6-6 6 6 6","clock":"M12 3a9 9 0 1 0 .01 0M12 7v5l4 2"};
Object.assign(paths, {
  history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2',
  key: 'M21 8a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 12l-9 9m2-2 2 2m0-5 2 2',
  edit: 'M4 16 17 3l4 4L8 20l-5 1ZM14 6l4 4',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
  more: 'M5 12h.2m6.7 0h.2m6.7 0h.2',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM15 15l6 6',
  plan: 'M9 5H5v16h14V5h-4M9 3h6v4H9zM9 12h6m-6 4h4',
  bookmark: 'M6 4h12v17l-6-5-6 5z',
  list: 'M4 6h11M4 12h11M4 18h11M19 6h1m-1 6h1m-1 6h1',
  mic: 'M9 6a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v4',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l1.5 1.5m13 13L20 20M4 20l1.5-1.5m13-13L20 4'
});
function emptyState(icon, title, text=''){
  return '<div class="empty">'+glyph(icon)+'<b>'+esc(title)+'</b>'+esc(text)+'</div>';
}
function glyph(k){return '<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[k]+'"/></svg>'}
function metrics(items){
 $('stats').innerHTML=items.map(([label,value,k])=>'<div>'+glyph(k)+'<span>'+label+'</span><strong>'+toAr(value)+'</strong></div>').join('');
}
function person(name){return '<div class="person"><i aria-hidden="true">'+esc(name.trim().slice(0,1))+'</i><b>'+esc(name)+'</b></div>'}
function ask(message,initial){
 return new Promise(resolve=>{
   const input=initial!==undefined;
   openModal(input?'تغيير الاسم':'تأكيد الإجراء','<form id="askForm"><label>'+esc(message)+(input?'<input id="rename" required maxlength="60" value="'+esc(initial)+'">':'')+'</label><div class="tools"><button class="primary">'+(input?'حفظ':'تأكيد')+'</button><button id="cancelAsk" type="button">إلغاء</button></div></form>',()=>resolve(null));
   $('askForm').onsubmit=e=>{e.preventDefault();resolve(input?$('rename').value:true);closeModal()};
   $('cancelAsk').onclick=closeModal;
   $(input?'rename':'cancelAsk').focus();
 });
}
