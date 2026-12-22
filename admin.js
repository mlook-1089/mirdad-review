'use strict';

function classLink(id){return location.origin+'/teacher?class='+id}
function copyText(text,label){
  navigator.clipboard.writeText(text).then(()=>toast('نُسخ '+label,'ok')).catch(()=>toast('تعذّر النسخ.','bad'));
}
function pluralAr(n,singular,dual,plural){
  if(n===1)return singular;if(n===2)return dual;if(n>=3&&n<=10)return plural;return singular;
}

/* ============ Render ============ */
function render(){
  $('desk').hidden=false;
  $('date').textContent=pretty(date);
  renderStats();
  renderClasses();
  renderClassFilterOptions();
  renderStudents();
}

function renderStats(){
  const totalH=students.reduce((n,s)=>n+((s.hizbsMemorized||[]).length),0);
  const assigned=students.filter(s=>s.plans&&s.plans.length).length;
  metrics([['الحلقات',classesList.length,'class'],['الطلاب',students.length,'people'],['بلا خطة',students.length-assigned,'clock'],['الأحزاب المحفوظة',totalH,'book']]);
}
function view(id){
 for(const el of $('sections').children){
   $(el.dataset.view).hidden=el.dataset.view!==id;
   el.setAttribute('aria-pressed',String(el.dataset.view===id));
 }
}
$('sections').onclick=e=>{const el=e.target.closest('[data-view]');if(el)view(el.dataset.view)};
$('sample').onclick=()=>{
 const wb=XLSX.utils.book_new(),ws=XLSX.utils.aoa_to_sheet([['اسم الطالب','اسم الحلقة','الأحزاب المحفوظة']]);
 ws['!cols']=[{wch:32},{wch:24},{wch:36}];
 XLSX.utils.book_append_sheet(wb,ws,'الطلاب');XLSX.writeFile(wb,'نموذج مِرداد.xlsx');
};
function renderClasses(){
  const q=($('findClass').value||'').trim();
  const list=classesList.filter(c=>!q||c.name.includes(q));
  if(!list.length){
    $('classList').innerHTML=`<div class="empty"><b>${q?'لا حلقة بهذا الاسم':'لم تُنشَأ حلقات بعد'}</b>${q?'':'أضف حلقة جديدة أو استورد قائمة الطلاب.'}</div>`;
    return;
  }
  $('classList').innerHTML=list.map(c=>{
    const members=students.filter(s=>s.classId===c.id);
    const planned=members.filter(s=>s.plans.length).length;
    return `<article data-cls="${c.id}">
     <div class="class-title"><i>${glyph('class')}</i><div><h3>${esc(c.name)}</h3><small>عدد الطلاب ${toAr(members.length)}</small></div></div>
     <div class="coverage"><small>لديهم خطة · ${toAr(planned)} من ${toAr(members.length)}</small><div class="track"><i style="width:${planned*100/(members.length||1)}%"></i></div></div>
     <div class="tools"><button data-act="members">الطلاب</button><button data-act="copy">${glyph('copy')}نسخ الرابط</button><button data-act="open" class="soft">فتح ${glyph('arrow')}</button><button data-act="manage" aria-label="إدارة حلقة ${esc(c.name)}" title="إدارة الحلقة">•••</button></div></article>`;
  }).join('');
}

function renderClassFilterOptions(){
  const sel=$('classFilter'),current=sel.value;
  sel.innerHTML=`<option value="">كل الحلقات</option><option value="__none">بلا حلقة</option>`+
    classesList.map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
  sel.value=current||'';
}

function renderStudents(){
  const q=$('find').value.trim();
  const filter=$('classFilter').value;
  let pool=students;
  if(filter==='__none')pool=pool.filter(s=>!s.classId);
  else if(filter)pool=pool.filter(s=>s.classId===filter);
  if(q)pool=pool.filter(s=>s.name.includes(q));
  $('studentsCount').textContent=pool.length?toAr(pool.length)+' '+pluralAr(pool.length,'طالب','طالبان','طلاب'):'';
  if(!pool.length){
    $('list').innerHTML=`<div class="empty"><b>${q||filter?'لا طالب يطابق التصفية':'لم يُضَف طلاب بعد'}</b>${q||filter?'':'ابدأ بإضافة طالب أو استيراد ملف Excel.'}</div>`;
    return;
  }
  const rows=pool.map(s=>{
    const cls=s.classId?classesList.find(c=>c.id===s.classId):null;
    const p=s.plans.at(-1);
    const hizbs=s.hizbsMemorized||[];
    const classCell=cls?`<span class="chip soft">${esc(cls.name)}</span>`:`<span class="chip">بلا حلقة</span>`;
    const hzCell=hizbs.length
      ?`<span class="hz-count">${toAr(hizbs.length)}</span> <small class="muted">من ٦٠</small>`
      :`<span class="hz-none">لا محفوظ</span>`;
    const planCell=p
      ?`<span class="chip ok">${toAr(p.count)} وجه · ${toAr(p.hizbs.length)} حزب</span>`
      :`<span class="chip warn">بلا خطة</span>`;
    return `<tr data-id="${s.id}">
      <td data-label="الطالب">${person(s.name)}</td>
      <td data-label="الحلقة">${classCell}</td>
      <td data-label="الأحزاب المحفوظة">${hzCell}</td>
      <td data-label="الخطة">${planCell}</td>
      <td class="row-tools" data-label=""><div class="row-tools-inner">
        <button data-do="edit" class="soft sm">تعديل</button>
        <button data-do="log" class="sm">السجل</button>
        <button data-do="reset" class="sm icon-btn" title="تجديد الرمز" aria-label="تجديد الرمز">تجديد الرمز</button>
        <button data-do="delete" class="sm icon-btn danger" title="حذف" aria-label="حذف">حذف</button>
      </div></td></tr>`;
  }).join('');
  $('list').innerHTML=`<div class="table-wrap"><table class="u-tbl">
    <thead><tr><th>الطالب</th><th>الحلقة</th><th>الأحزاب المحفوظة</th><th>الخطة</th><th></th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;
}

/* ============ Events ============ */
$('find').oninput=renderStudents;
$('findClass').oninput=renderClasses;
$('classFilter').onchange=renderStudents;
$('add').onclick=()=>studentEditor();
$('newClass').onclick=()=>classDialog();
$('toggleImport').onclick=()=>{$('importCard').hidden=false;$('importCard').scrollIntoView({behavior:'smooth',block:'start'});};
$('closeImport').onclick=()=>{$('importCard').hidden=true;$('importPreview').hidden=true;$('xlFile').value='';importStaged=null;};

$('classList').onclick=async e=>{
  const btn=e.target.closest('button[data-act]');if(!btn)return;
  const art=btn.closest('article');const id=art.dataset.cls;
  const c=classesList.find(x=>x.id===id);if(!c)return;
  const act=btn.dataset.act;
  if(act==='members'){
    $('classFilter').value=id;$('find').value='';renderStudents();view('studentsSection');
  }else if(act==='manage'){
    openModal(c.name,'<div class="tools"><button id="ren">تغيير الاسم</button><button class="danger" id="del">حذف الحلقة</button></div>');
    for(const [el,key] of [['ren','rename'],['del','delete']])$(el).onclick=()=>{closeModal();btn.dataset.act=key;btn.click();btn.dataset.act='manage'};
  }else if(act==='copy')copyText(classLink(id),'الرابط');
  else if(act==='open')window.open(classLink(id),'_blank','noopener');
  else if(act==='rename'){
    const name=await ask('اسم الحلقة الجديد',c.name);
    if(name&&name.trim()&&name.trim()!==c.name){
      try{await api('classRename',{classId:id,name:name.trim()});toast('حُدّث اسم الحلقة.','ok');render();}
      catch(err){toast(failure(err),'bad');}
    }
  }else if(act==='delete'){
    const members=students.filter(s=>s.classId===id).length;
    const msg='سيُحذف "'+c.name+'". '+(members?toAr(members)+' طالب سيبقى بلا حلقة.':'لا طلاب فيها.')+' هل تتابع؟';
    if(await ask(msg)){
      try{await api('classDelete',{classId:id});toast('حُذفت الحلقة.','ok');render();}
      catch(err){toast(failure(err),'bad');}
    }
  }
};

$('list').onclick=async e=>{
  const btn=e.target.closest('button[data-do]');if(!btn)return;
  const s=students.find(x=>x.id===btn.closest('tr').dataset.id);if(!s)return;
  const act=btn.dataset.do;
  if(act==='edit')studentEditor(s);
  else if(act==='log')historyFor(s);
  else if(act==='reset'){
    if(!await ask('سيُلغى الرمز السابق وتُغلق جلسات '+s.name+'. هل تجدّد الرمز؟'))return;
    btn.disabled=true;
    try{const out=await api('reset',{id:s.id});render();invite(s.name,out.code);}
    catch(err){toast(failure(err),'bad');btn.disabled=false;}
  }else if(act==='delete'){
    if(!await ask('سيُحذف "'+s.name+'" وكل سجلّه نهائيًا. هل تتابع؟'))return;
    try{await api('delete',{id:s.id});toast('حُذف الطالب.','ok');render();}
    catch(err){toast(failure(err),'bad');}
  }
};

/* ============ Invite modal ============ */
function invite(name,code){
  openModal('رمز الدخول · '+name,`<p>احفظ الرمز الآن وأرسله إلى الطالب وحده. يمكنك تجديده عند فقده.</p>
    <strong dir="ltr" class="secret">${esc(code)}</strong><button class="primary wide" id="copy">نسخ رسالة الدخول</button>`);
  $('copy').onclick=async()=>{
    try{await navigator.clipboard.writeText('مرحبًا '+name+'، هذا رابط وردك في مِرْداد\n'+location.origin+'/\nرمزك الخاص\n'+code);$('copy').textContent='نُسخت الرسالة'}
    catch{$('copy').textContent='انسخ الرمز الظاهر أعلاه'}
  };
}

/* ============ Class dialog ============ */
function classDialog(){
  openModal('إضافة حلقة',`<form id="classForm">
    <label>اسم الحلقة<input id="clsName" maxlength="60" required placeholder="مثل: حلقة ابن كثير"></label>
    <p role="alert" id="issue"></p>
    <button class="primary wide" type="submit">إنشاء الحلقة</button></form>`);
  $('classForm').onsubmit=async e=>{
    e.preventDefault();
    const name=$('clsName').value.trim();if(!name)return;
    const btn=$('classForm').querySelector('button[type=submit]');btn.disabled=true;
    try{await api('classCreate',{name});closeModal();toast('أُنشئت الحلقة.','ok');$('findClass').value='';view('classesSection');render();}
    catch(err){$('issue').textContent=failure(err);btn.disabled=false;}
  };
}

/* ============ Student editor — mirrors teacher's editor() ============ */
function studentEditor(s){
  const existingHizbs=s?.plans.at(-1)?.hizbs||s?.hizbsMemorized||[];
  const p=s?.plans.at(-1)||{days:[0,1,2,3,4],count:2,start:date};
  const classId=s?.classId||(!s&&$('classFilter').value!=='__none'?$('classFilter').value:'');
  const min=s?.log[date]?S.shift(date,1):date;
  const choices=(arr,selected,name)=>arr.map(([n,lab])=>`<label><input type="checkbox" name="${name}" value="${n}" ${selected.includes(n)?'checked':''}><span>${lab}</span></label>`).join('');
  const classOpts=`<option value="">— بلا حلقة —</option>`+
    classesList.map(c=>`<option value="${esc(c.id)}" ${classId===c.id?'selected':''}>${esc(c.name)}</option>`).join('');
  openModal(s?'تعديل '+s.name:'إضافة طالب',`
    <form id="editor">
    <label>اسم الطالب<input id="pname" maxlength="60" required value="${esc(s?.name)}"></label>
    <label>الحلقة<select id="pclass">${classOpts}</select></label>
    <div class="line"><b>الأحزاب المحفوظة</b><button type="button" id="all">تحديد الكل</button></div>
    <div class="choices hizbs">${choices(S.hizbs.map((_,i)=>[i+1,toAr(i+1)]),existingHizbs,'hizbs')}</div>
    <div class="pair"><label>عدد الأوجه يوميًا<input type="number" min="1" max="30" id="count" required value="${p.count}"></label>
    <label>بدء الخطة<input type="date" id="start" required min="${min}" max="${S.shift(date,365)}" value="${p.start<min?min:p.start}"></label></div>
    <b>أيام المراجعة</b><div class="choices days">${choices(days.map((d,i)=>[i,d]),p.days,'days')}</div>
    <p>تبدأ الدورة من أول المحفوظ بترتيب المصحف، وتُعاد بعد آخر وجه. قد يقلّ ورد اليوم الأخير.</p>
    ${s?'<p>تحلّ الخطة الجديدة محلّ أي خطة مقبلة، وتبقى السجلات السابقة.</p>':''}
    <div id="preview" class="summary" aria-live="polite"></div><p role="alert" id="issue"></p>
    <button class="primary wide" id="save">اعتماد</button></form>`);
  const sel=name=>new FormData($('editor')).getAll(name).map(Number);
  const plan=()=>({hizbs:sel('hizbs'),days:sel('days'),count:+$('count').value,start:$('start').value});
  function preview(){
    const p=plan(),box=$('preview');
    $('save').disabled=true;
    $('all').textContent=p.hizbs.length===60?'مسح الاختيار':'تحديد الكل';
    if(!S.valid(p)){box.textContent='اختر الأحزاب والأيام وحدّد المقدار والتاريخ لمعاينة الورد.';return;}
    const size=S.cycle(p).length;
    if(p.count>size){box.textContent='يتجاوز المقدار اليومي عدد الأوجه المحفوظة.';return;}
    let d=p.start,html='<b>الدورة · '+toAr(size)+' وجهًا في '+toAr(Math.ceil(size/p.count))+' من أيام المراجعة</b>';
    for(let i=0;i<3;d=S.shift(d,1)){
      const pages=S.assignment(p,d);
      if(pages.length){html+='<p>'+pretty(d)+' · '+ranges(pages)+'</p>';i++;}
    }
    box.innerHTML=html;$('save').disabled=false;
  }
  $('all').onclick=()=>{
    const check=sel('hizbs').length!==60;
    document.querySelectorAll('[name=hizbs]').forEach(el=>el.checked=check);
    preview();
  };
  $('editor').oninput=preview;preview();
  $('editor').onsubmit=async e=>{
    e.preventDefault();
    const name=$('pname').value.trim();
    const cls=$('pclass').value||null;
    const hizbs=sel('hizbs');
    $('save').disabled=true;
    try{
      const body={name,plan:plan(),id:s?.id,classId:cls,hizbsMemorized:hizbs};
      const out=await api(s?'plan':'create',body);
      closeModal();$('find').value='';$('classFilter').value='';view('studentsSection');render();
      if(out.code)invite(name,out.code);else toast('حُفظت البيانات','ok');
    }catch(err){if($('issue')){$('issue').textContent=failure(err);$('save').disabled=false;}}
  };
}

/* ============ Export ============ */
$('csv').onclick=()=>{
  if(!window.XLSX){toast('لم تُحمّل مكتبة التصدير بعد.','bad');return;}
  const wb=XLSX.utils.book_new();
  const stRows=[['الطالب','الحلقة','الأحزاب المحفوظة','خطة الورد','بدء الخطة']];
  for(const s of students){
    const c=s.classId?classesList.find(x=>x.id===s.classId):null;
    const p=s.plans.at(-1);
    stRows.push([
      s.name,
      c?c.name:'—',
      (s.hizbsMemorized||[]).join('، '),
      p?('الأحزاب '+p.hizbs.join('، ')+' · '+p.count+' وجه'):'—',
      p?p.start:'—'
    ]);
  }
  const ws1=XLSX.utils.aoa_to_sheet(stRows);
  ws1['!cols']=[{wch:22},{wch:22},{wch:30},{wch:40},{wch:14}];
  XLSX.utils.book_append_sheet(wb,ws1,'الطلاب');
  const clRows=[['الحلقة','عدد الطلاب','مجموع الأحزاب','رابط المشاركة']];
  for(const c of classesList){
    const m=students.filter(s=>s.classId===c.id);
    clRows.push([c.name,m.length,m.reduce((n,s)=>n+((s.hizbsMemorized||[]).length),0),classLink(c.id)]);
  }
  const ws2=XLSX.utils.aoa_to_sheet(clRows);
  ws2['!cols']=[{wch:22},{wch:14},{wch:18},{wch:50}];
  XLSX.utils.book_append_sheet(wb,ws2,'الحلقات');
  XLSX.writeFile(wb,'mirdad-'+date+'.xlsx');
};

/* ============ Excel import ============ */
const COL_ALIASES={
  name:['اسم الطالب','الطالب','الاسم','الاسم الكامل','name','student','full name'],
  className:['اسم الحلقة','الحلقة','الفصل','المجموعة','class','halaqa'],
  hizbs:['الأحزاب المحفوظة','الأحزاب','المحفوظ','الحفظ','hizbs','hizb','memorized']
};
function detectCols(headers){
  const map={};
  const norm=s=>String(s||'').trim().toLowerCase();
  for(const [key,aliases] of Object.entries(COL_ALIASES)){
    for(let i=0;i<headers.length;i++){
      const h=norm(headers[i]);
      if(aliases.some(a=>norm(a)===h||h.includes(norm(a)))){map[key]=i;break;}
    }
  }
  return map;
}
function parseHizbList(cell){
  if(cell==null||cell==='')return [];
  const s=String(cell).replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15));
  const out=new Set();
  for(const piece of s.split(/[،,;\s]+/).filter(Boolean)){
    const m=piece.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if(!m)return null;
    const a=+m[1],b=m[2]?+m[2]:a;
    if(a<1||b<1||a>60||b>60||b<a)return null;
    for(let n=a;n<=b;n++)out.add(n);
  }
  return Array.from(out).sort((a,b)=>a-b);
}

let importStaged=null;

$('xlFile').addEventListener('change',e=>{
  const f=e.target.files[0];if(f)readWorkbook(f);
});
document.addEventListener('DOMContentLoaded',()=>{
  const drop=document.querySelector('.drop');if(!drop)return;
  ['dragenter','dragover'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.add('drag');}));
  ['dragleave','drop'].forEach(ev=>drop.addEventListener(ev,e=>{e.preventDefault();drop.classList.remove('drag');}));
  drop.addEventListener('drop',e=>{const f=e.dataTransfer.files[0];if(f)readWorkbook(f);});
});

async function readWorkbook(file){
  if(!window.XLSX){toast('لم تُحمّل مكتبة الاستيراد بعد.','bad');return;}
  try{
    const buf=await file.arrayBuffer();
    const wb=XLSX.read(buf,{type:'array'});
    const ws=wb.Sheets[wb.SheetNames[0]];
    const rows=XLSX.utils.sheet_to_json(ws,{header:1,defval:''});
    if(!rows.length){toast('الملف فارغ.','bad');return;}
    stageRows(rows);
  }catch(err){toast('تعذّرت قراءة الملف.','bad');}
}

function stageRows(raw){
  const headers=raw[0].map(x=>String(x||'').trim());
  const map=detectCols(headers);
  if(map.name==null||map.className==null){
    $('importPreview').hidden=false;
    $('importPreview').innerHTML='<p class="muted">لم أعثر على عمودي "اسم الطالب" و"اسم الحلقة". راجع العناوين وأعد الرفع.</p>';
    return;
  }
  const newRows=[],dupRows=[],errRows=[];
  const seen=new Map();
  for(let i=1;i<raw.length;i++){
    const r=raw[i]||[];
    const name=String(r[map.name]||'').trim();
    const className=String(r[map.className]||'').trim();
    const hizbsCell=map.hizbs!=null?r[map.hizbs]:'';
    const row={row:i+1,name,className,hizbsRaw:hizbsCell,hizbs:[]};
    if(!name||!className||name.length>60||className.length>60){
      row.error='الاسم أو الحلقة مفقود/طويل';errRows.push(row);continue;
    }
    if(map.hizbs!=null){
      const parsed=parseHizbList(hizbsCell);
      if(parsed==null){row.error='قائمة الأحزاب غير صالحة (استخدم أرقامًا ١-٦٠ بفواصل أو نطاقات)';errRows.push(row);continue;}
      row.hizbs=parsed;
    }
    const key=name+'|'+className;
    const existing=students.find(s=>{
      const cls=s.classId?classesList.find(c=>c.id===s.classId):null;
      return s.name===name&&cls&&cls.name===className;
    });
    if(seen.has(key)||existing){dupRows.push(row);continue;}
    seen.set(key,row);newRows.push(row);
  }
  importStaged={newRows,dupRows,errRows,headers,columnMap:map};
  drawPreview('new');
}

function drawPreview(tab){
  if(!importStaged)return;
  const {newRows,dupRows,errRows,columnMap}=importStaged;
  const counts={new:newRows.length,dup:dupRows.length,err:errRows.length};
  const rows=tab==='new'?newRows:tab==='dup'?dupRows:errRows;
  const hasHizbCol=columnMap.hizbs!=null;
  const header=hasHizbCol
    ?`<tr><th>#</th><th>الاسم</th><th>الحلقة</th><th>الأحزاب</th>${tab==='err'?'<th>السبب</th>':''}</tr>`
    :`<tr><th>#</th><th>الاسم</th><th>الحلقة</th>${tab==='err'?'<th>السبب</th>':''}</tr>`;
  const trCls=tab==='new'?'row-new':tab==='dup'?'row-dup':'row-err';
  const body=rows.map(r=>{
    const h=hasHizbCol?'<td>'+(r.hizbs&&r.hizbs.length?r.hizbs.map(toAr).join('، '):'<span class="muted">—</span>')+'</td>':'';
    const reason=tab==='err'?'<td class="muted">'+esc(r.error||'')+'</td>':'';
    return `<tr class="${trCls}"><td>${toAr(r.row)}</td><td>${esc(r.name||'—')}</td><td>${esc(r.className||'—')}</td>${h}${reason}</tr>`;
  }).join('')||`<tr><td colspan="5" class="muted">لا صفوف.</td></tr>`;
  $('importPreview').hidden=false;
  $('importPreview').innerHTML=`
    <div class="line"><span>معاينة الاستيراد</span></div>
    <div class="xl-tabs">
      <button class="${tab==='new'?'on':''}" data-tab="new">جديد (${toAr(counts.new)})</button>
      <button class="${tab==='dup'?'on':''}" data-tab="dup">مكرر (${toAr(counts.dup)})</button>
      <button class="${tab==='err'?'on':''}" data-tab="err">خطأ (${toAr(counts.err)})</button>
    </div>
    <div class="xl-table-wrap"><table class="xl-table">${header}${body}</table></div>
    <div class="xl-actions">
      <button id="xlCancel">إلغاء</button>
      <button class="primary" id="xlCommit"${!counts.new?' disabled':''}>اعتماد (${toAr(counts.new)})</button>
    </div>`;
  $('importPreview').querySelector('.xl-tabs').onclick=e=>{
    const t=e.target.dataset.tab;if(t)drawPreview(t);
  };
  $('xlCancel').onclick=()=>{importStaged=null;$('importPreview').hidden=true;$('xlFile').value='';};
  $('xlCommit').onclick=commitImport;
}

async function commitImport(){
  if(!importStaged||!importStaged.newRows.length)return;
  const btn=$('xlCommit');btn.disabled=true;
  const rows=importStaged.newRows.map(r=>({name:r.name,className:r.className,hizbsMemorized:r.hizbs}));
  try{
    const out=await api('importRoster',{rows});
    const added=out.summary.added,errs=out.summary.errors.length;
    toast('استيراد: '+toAr(added)+(errs?' · '+toAr(errs)+' خطأ':''),'ok');
    $('importCard').hidden=true;view('studentsSection');
    showCreatedCodes(out.createdCodes||[]);
    importStaged=null;$('importPreview').hidden=true;$('xlFile').value='';
    render();
  }catch(err){toast(failure(err),'bad');btn.disabled=false;}
}

function showCreatedCodes(codes){
  if(!codes.length)return;
  const rows=codes.map(c=>{
    const cls=classesList.find(x=>x.id===c.classId);
    return `<tr><td>${esc(c.name)}</td><td>${esc(cls?cls.name:'—')}</td><td class="code-cell" dir="ltr">${esc(c.code)}</td></tr>`;
  }).join('');
  openModal('رموز الدخول الجديدة ('+toAr(codes.length)+')',`
    <p>احفظ هذه الرموز الآن — لن تظهر بعد إغلاق النافذة.</p>
    <div class="xl-table-wrap"><table class="xl-table">
      <tr><th>الطالب</th><th>الحلقة</th><th>الرمز</th></tr>${rows}
    </table></div>
    <button class="primary wide" id="codesCopy">نسخ كل الرموز</button>`);
  $('codesCopy').onclick=()=>{
    const text=codes.map(c=>{
      const cls=classesList.find(x=>x.id===c.classId);
      return c.name+(cls?' ('+cls.name+')':'')+': '+c.code;
    }).join('\n');
    copyText(text,'الرموز');
    $('codesCopy').textContent='نُسخت الرموز';
  };
}
