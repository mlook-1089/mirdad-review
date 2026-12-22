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
    $('code').value='';
    $('exit').hidden=false;
    render();
  }catch(e){
    if(role==='student'&&e.status===401)forgetStudent();
    document.body.classList.remove('immersive','controls');
    $('gate').hidden=false;
    $(role==='teacher'?'desk':'reader').hidden=$('exit').hidden=$('history').hidden=true;
    $('error').textContent=!code&&e.status===401?'':failure(e);
    if(!e.status) console.error(e);
  }finally{$('login').querySelector('.primary').disabled=false}
}
$('code').oninput=e=>{
  const input=e.target;
  input.value=input.value.replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15)).replace(/[^0-9]/g,'').slice(0,5);
};
$('login').onsubmit=e=>{e.preventDefault();enter($('code').value.trim())};
$('reveal').onclick=()=>{
  const hide=$('code').type==='text';
  $('code').type=hide?'password':'text';
  $('reveal').textContent=hide?'إظهار':'إخفاء';
};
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
