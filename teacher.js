'use strict';
// Honor ?class=<id> from the admin's share link.
const classFilterId=(new URLSearchParams(location.search)).get('class')||null;
let toDraw=(new URLSearchParams(location.search)).get('student');
function render(){
  const asked=toDraw&&students.find(s=>s.id===toDraw);toDraw=null;
  if(asked)return Planner.open(asked);
  $('desk').hidden=false;
  $('date').textContent=pretty(date);
  const q=$('find').value.trim();
  let pool=students;
  if(classFilterId){
    pool=students.filter(s=>s.classId===classFilterId);
    const cls=(classesList||[]).find(c=>c.id===classFilterId);
    document.querySelector('.mast h1').textContent=cls?.name||'الحلقة غير متاحة';
  }
  const group=pool.map(s=>({s,...S.status(s,date)}));
  const due=group.filter(r=>r.pages.length);
  const done=due.filter(r=>!r.todo.length);
  metrics([['الطلاب',group.length,'people'],['عليهم ورد',due.length,'book'],['أتمّوا الورد',done.length,'check'],['لم يُتمّوا',due.length-done.length,'clock']]);
  const filter=$('progressFilter').value;
  const result=group.filter(({s,state,todo})=>s.name.includes(q)&&(!filter||filter===(!s.plans.length||S.lastDay(s.plans.at(-1))<date?'waiting':todo.length?'unfinished':state)));
  $('resultCount').textContent='عدد الطلاب · '+toAr(result.length);
  if(!result.length){
    $('list').innerHTML=q||filter
      ?emptyState('search','لا توجد نتائج','جرّب اسمًا آخر أو غيّر حالة الورد.')
      :emptyState('people','لم يُضَف طلاب بعد','أضف طالبًا ثم ارسم خطته لمتابعة ورده اليومي.');
    return;
  }
  $('list').innerHTML='<div class="columns" aria-hidden="true"><span>الطالب</span><span>المقرّر</span><span>حالة الورد</span><span>الإجراءات</span></div>'+result.map(({s,state,done,pages})=>{
    const p=s.plans.at(-1);
    const ended=S.lastDay(p)<date;
    const info=!p?'بانتظار رسم الخطة':ended&&!pages.length?'انتهت الخطة '+pretty(S.lastDay(p)):pages.length?ranges(pages):p===s.plans[0]&&p.start>date?'تبدأ الخطة '+pretty(p.start):'لا ورد اليوم';
    return `<article data-id="${s.id}" class="pupil">
    ${person(s.name)}<small class="required-range">${esc(info)}</small>
    <div class="coverage">${!p?'<b class="tag pending">بلا خطة</b>':pages.length?badge(state)+' <small>'+toAr(done)+' من '+toAr(pages.length)+'</small><div class="track"><i style="width:'+100*done/pages.length+'%"></i></div>':ended?'<b class="tag pending">انتهت الخطة</b>':'<small>لا ورد اليوم</small>'}</div>
    <div class="tools"><button data-do="plan" class="soft">${glyph("plan")}${!p?'رسم الخطة':ended?'رسم خطة جديدة':p.drawing?'الخطة':'رسم الخطة'}</button><button data-do="log">${glyph("history")}السجل</button><button data-do="reset" title="تجديد الرمز" aria-label="تجديد الرمز">${glyph("key")}<span>تجديد الرمز</span></button></div></article>`;
  }).join('');
}
$('progressFilter').onchange=render;
$('find').oninput=render;
$('add').onclick=addStudent;
$('list').onclick=async e=>{
  const button=e.target.closest('button[data-do]');
  const action=button?.dataset.do;
  if(!action)return;
  const s=students.find(x=>x.id===button.closest('article').dataset.id);
  if(action==='plan')Planner.open(s);
  if(action==='log')historyFor(s);
  if(action==='reset'&&await ask('سيُلغى الرمز السابق وتُغلق جلسات '+s.name+'. هل تجدّد الرمز؟')){
    button.disabled=true;
    try{const out=await api('reset',{id:s.id});render();invite(s.name,out.code)}
    catch(err){toast(failure(err),'bad');button.disabled=false}
  }
};
function invite(name,code,added){
  openModal('رمز الدخول · '+name,`<p>احفظ الرمز الآن وأرسله إلى الطالب وحده. يمكنك تجديده عند فقده.</p>
    <strong dir="ltr" class="secret">${esc(code)}</strong><button class="primary wide" id="copy">نسخ رسالة الدخول</button>${added?'<button class="wide" id="drawNow">رسم الخطة</button>':''}`);
  if(added)$('drawNow').onclick=()=>{closeModal();Planner.open(added)};
  $('copy').onclick=async()=>{
    try{await navigator.clipboard.writeText('مرحبًا '+name+'، هذا رابط وردك في مِرْداد\n'+location.origin+'/\nرمزك الخاص\n'+code);$('copy').textContent='نُسخت الرسالة'}
    catch{$('copy').textContent='انسخ الرمز الظاهر أعلاه'}
  };
}
// يُضاف الطالب باسمه، ثم تُرسم خطته
function addStudent(){
  openModal('إضافة طالب','<form id="editor"><label>اسم الطالب<input id="pname" maxlength="60" required autocomplete="off"></label><p role="alert" id="issue"></p><button class="primary wide" id="save">إضافة الطالب</button></form>');
  $('pname').focus();
  $('editor').onsubmit=async e=>{
    e.preventDefault();
    const name=$('pname').value.trim(),known=new Set(students.map(s=>s.id));
    $('save').disabled=true;
    try{
      const out=await api('create',{name,...(classFilterId?{classId:classFilterId}:{})});
      const added=students.find(s=>!known.has(s.id));
      closeModal();$('find').value='';$('progressFilter').value='';render();
      invite(name,out.code,added);
    }catch(err){if($('issue')){$('issue').textContent=failure(err);$('save').disabled=false}}
  };
}
$('csv').onclick=()=>{
  const table=[['الطالب','التاريخ','الورد','المطلوب','المكتمل','الحالة'],...students.filter(s=>!classFilterId||s.classId===classFilterId).flatMap(s=>rows(s).map(r=>[s.name,r.d,ranges(r.pages),r.pages.length,r.done,states[r.state]]))];
  const csv=table.map(row=>row.map(x=>'"'+String(x).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
  a.download='mirdad-'+date+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
setInterval(()=>{if(!document.hidden&&!$('desk').hidden&&$('modalWrap').hidden)api('load').then(render).catch(e=>toast(failure(e),'bad'))},60000);
