'use strict';
// Honor ?class=<id> from the admin's share link.
const classFilterId=(new URLSearchParams(location.search)).get('class')||null;
function render(){
  $('desk').hidden=false;
  $('date').textContent=pretty(date);
  const q=$('find').value.trim();
  let pool=students;
  if(classFilterId){
    pool=students.filter(s=>s.classId===classFilterId);
    const cls=(classesList||[]).find(c=>c.id===classFilterId);
    if(cls&&!document.querySelector('.class-filter-badge')){
      const h=document.querySelector('.banner h1');
      if(h)h.insertAdjacentHTML('afterend','<small class="class-filter-badge">'+esc(cls.name)+' · <a href="/teacher">عرض الكل الطلاب</a></small>');
    }
  }
  const group=pool.map(s=>({s,...S.status(s,date)}));
  const due=group.filter(r=>r.pages.length);
  const done=due.filter(r=>!r.todo.length);
  $('stats').innerHTML=[['الطلاب',group.length],['عليهم ورد',due.length],['أتمّوا الورد',done.length],['لم يُتمّوا',due.length-done.length]]
    .map(([key,n])=>'<div><strong>'+toAr(n)+'</strong>'+key+'</div>').join('');
  $('list').innerHTML=group.filter(({s})=>s.name.includes(q)).map(({s,state,done,pages})=>{
    const p=s.plans.at(-1);
    if(!p){
      return `<article data-id="${s.id}"><div class="line"><h2>${esc(s.name)}</h2><b class="tag pending">لا خطة</b></div>
        <p>لم تُضبط خطة بعد — من المدير يصل مستوردًا، اضبط ورده من زر "تعديل الخطة".</p>
        <div class="tools"><button data-do="plan">تعديل الخطة</button><button data-do="reset">تجديد الرمز</button></div></article>`;
    }
    return `<article data-id="${s.id}"><div class="line"><h2>${esc(s.name)}</h2>${p===s.plans[0]&&p.start>date?'لم تبدأ الخطة':badge(state)}</div>
      <p>${pages.length?ranges(pages)+' · '+toAr(done)+' من '+toAr(pages.length):'لا ورد اليوم'}</p>
      <div class="track"><i style="width:${100*done/(pages.length||1)}%"></i></div>
      <small>${p.start>date?'من '+pretty(p.start)+' · ':''}الأحزاب ${p.hizbs.map(toAr).join('، ')} · ${toAr(p.count)} وجهًا · ${p.days.map(n=>days[n]).join('، ')}</small>
      <div class="tools"><button data-do="plan">تعديل الخطة</button><button data-do="log">السجل</button><button data-do="reset">تجديد الرمز</button></div></article>`;
  }).join('')||'<div class="blank">'+(q?'لم نجد طالبًا بهذا الاسم.':'أضف أول طالب وحدّد محفوظه لتظهر هنا متابعة ورد اليوم.')+'</div>';
}
$('find').oninput=render;
$('add').onclick=()=>editor();
$('list').onclick=async e=>{
  const action=e.target.dataset.do;
  if(!action)return;
  const s=students.find(x=>x.id===e.target.closest('article').dataset.id);
  if(action==='plan')editor(s);
  if(action==='log')historyFor(s);
  if(action==='reset'&&confirm('سيُلغى الرمز السابق وتُغلق جلسات '+s.name+'. هل تجدّد الرمز؟')){
    e.target.disabled=true;
    try{const out=await api('reset',{id:s.id});render();invite(s.name,out.code)}
    catch(err){toast(failure(err),'bad');e.target.disabled=false}
  }
};
function invite(name,code){
  openModal('رمز الدخول · '+name,`<p>احفظ الرمز الآن وأرسله إلى الطالب وحده. يمكنك تجديده عند فقده.</p>
    <strong dir="ltr" class="secret">${esc(code)}</strong><button class="primary wide" id="copy">نسخ رسالة الدخول</button>`);
  $('copy').onclick=async()=>{
    try{await navigator.clipboard.writeText('مرحبًا '+name+'، هذا رابط وردك في مِرْداد\n'+location.origin+'/\nرمزك الخاص\n'+code);$('copy').textContent='نُسخت الرسالة'}
    catch{$('copy').textContent='انسخ الرمز الظاهر أعلاه'}
  };
}
function editor(s){
  const p=s?.plans.at(-1)||{days:[0,1,2,3,4],hizbs:[],count:2,start:date};
  const min=s?.log[date]?S.shift(date,1):date;
  const buttons=(arr,selected,name)=>arr.map(([n,label])=>`<label><input type="checkbox" name="${name}" value="${n}" ${selected.includes(n)?'checked':''}><span>${label}</span></label>`).join('');
  openModal(s?'تعديل خطة '+s.name:'إضافة طالب',`
    <form id="editor">
    <label>اسم الطالب<input id="pname" maxlength="60" required value="${esc(s?.name)}"></label>
    <div class="line"><b>الأحزاب المحفوظة</b><button type="button" id="all">تحديد الكل</button></div>
    <div class="choices hizbs">${buttons(S.hizbs.map((_,i)=>[i+1,toAr(i+1)]),p.hizbs,'hizbs')}</div>
    <div class="pair"><label>عدد الأوجه يوميًا<input type="number" min="1" max="30" id="count" required value="${p.count}"></label>
    <label>بدء الخطة<input type="date" id="start" required min="${min}" max="${S.shift(date,365)}" value="${p.start<min?min:p.start}"></label></div>
    <b>أيام المراجعة</b><div class="choices days">${buttons(days.map((d,i)=>[i,d]),p.days,'days')}</div>
    <p>تبدأ الدورة من أول المحفوظ بترتيب المصحف، وتُعاد بعد آخر وجه. قد يقلّ ورد اليوم الأخير.</p>
    ${s?'<p>تحلّ الخطة الجديدة محلّ أي خطة مقبلة، وتبقى السجلات السابقة.</p>':''}
    <div id="preview" class="summary" aria-live="polite"></div><p role="alert" id="issue"></p>
    <button class="primary wide" id="save">اعتماد الخطة</button></form>`);
  const selected=name=>new FormData($('editor')).getAll(name).map(Number);
  const plan=()=>({hizbs:selected('hizbs'),days:selected('days'),count:+$('count').value,start:$('start').value});
  function preview(){
    const p=plan(),box=$('preview');
    $('save').disabled=true;
    $('all').textContent=p.hizbs.length===60?'مسح الاختيار':'تحديد الكل';
    if(!S.valid(p)){box.textContent='اختر الأحزاب والأيام وحدّد المقدار والتاريخ لمعاينة الورد.';return}
    const size=S.cycle(p).length;
    if(p.count>size){box.textContent='يتجاوز المقدار اليومي عدد الأوجه المحفوظة.';return}
    let d=p.start,html='<b>الدورة · '+toAr(size)+' وجهًا في '+toAr(Math.ceil(size/p.count))+' من أيام المراجعة</b>';
    for(let i=0;i<3;d=S.shift(d,1)){
      const pages=S.assignment(p,d);
      if(pages.length){html+='<p>'+pretty(d)+' · '+ranges(pages)+'</p>';i++}
    }
    box.innerHTML=html;$('save').disabled=false;
  }
  $('all').onclick=()=>{
    const check=selected('hizbs').length!==60;
    document.querySelectorAll('[name=hizbs]').forEach(el=>el.checked=check);
    preview();
  };
  $('editor').oninput=preview;preview();
  $('editor').onsubmit=async e=>{
    e.preventDefault();
    const name=$('pname').value.trim();
    $('save').disabled=true;
    try{
      const out=await api(s?'plan':'create',{name,plan:plan(),id:s?.id});
      closeModal();$('find').value='';render();
      if(out.code)invite(name,out.code);else toast('حُفظت الخطة','ok');
    }catch(err){if($('issue')){$('issue').textContent=failure(err);$('save').disabled=false}}
  };
}
$('csv').onclick=()=>{
  const table=[['الطالب','التاريخ','الورد','المطلوب','المكتمل','الحالة'],...students.flatMap(s=>rows(s).map(r=>[s.name,r.d,ranges(r.pages),r.pages.length,r.done,states[r.state]]))];
  const csv=table.map(row=>row.map(x=>'"'+String(x).replace(/^[=+@-]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n');
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));
  a.download='mirdad-'+date+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
};
setInterval(()=>{if(!document.hidden&&!$('desk').hidden&&$('modalWrap').hidden)api('load').then(render).catch(e=>toast(failure(e),'bad'))},60000);
