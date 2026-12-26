'use strict';
/* =====================================================================
   رسم خطة الطالب: المقرَّر، ثم المدّة من التقويم الدراسي، ثم جدول يُعدَّل ويُحفظ وردًا
   ===================================================================== */
const Planner=(()=>{
const H=Hifz,P=PlanImage;
const I=k=>$('pl-'+k);
const read=(key,other)=>{try{return JSON.parse(localStorage.getItem('mirdad-plan-'+key))??other}catch{return other}};
const write=(key,v)=>{try{localStorage.setItem('mirdad-plan-'+key,JSON.stringify(v))}catch{}};

let student,min;                      // min: أول يوم يمكن أن يتغيّر ورده
let form,weeks=[],autoWeek=false,anchor,offMode=false;
let plan=null,saved=true,done=null;   // plan.days كما في الخطة المحفوظة

/* ===== الإجازات =====  من التقويم الدراسي ١٤٤٨هـ، وللمعلّم أن يزيد عليها أو يلغي منها */
const HOLIDAYS={};
for(const [name,from,to=from] of [
  ['اليوم الوطني','2026-09-23','2026-09-24'],['إجازة إضافية','2026-10-25'],['إجازة الخريف','2026-11-22','2026-11-26'],
  ['إجازة إضافية','2026-11-29'],['منتصف العام','2027-01-10','2027-01-14'],['يوم التأسيس','2027-02-21','2027-02-22'],
  ['عيد الفطر','2027-02-28','2027-03-11'],['عيد الأضحى','2027-05-09','2027-05-20']
])for(let d=from;d<=to;d=S.shift(d,1))HOLIDAYS[d]=name;
const edits=read('holidays',{});      // {التاريخ: true إجازة أو false دراسة}
const holiday=d=>edits[d]===false?'':HOLIDAYS[d]||(edits[d]?'إجازة':'');
function toggleHoliday(d){
  const off=!holiday(d);
  if(off===!!HOLIDAYS[d])delete edits[d];else edits[d]=off;
  write('holidays',edits);
}

/* ===== القوائم المنسدلة ===== */
let menu=null;
const plain=t=>t.replace(/[أإآٱ]/g,'ا').replace(/ة/g,'ه').replace(/ى/g,'ي').replace(/[ًٌٍَُِّْـ]/g,'').trim();
function closeMenu(){
  if(!menu)return;
  menu.el.remove();menu.btn.setAttribute('aria-expanded','false');menu=null;
}
// تتبع القائمة زرّها إذا تحركت الصفحة، كما يحدث عند ظهور لوحة المفاتيح
function placeMenu(){
  const {el,btn,up}=menu,r=btn.getBoundingClientRect();
  el.style.top=(up?Math.max(8,r.top-el.offsetHeight-5):r.bottom+5)+'px';
  el.style.left=Math.max(8,Math.min(innerWidth-el.offsetWidth-8,r.right-el.offsetWidth))+'px';
}
// items: [[القيمة، النص]]
function openMenu(btn,items,value,pick,near=value){
  const again=menu?.btn===btn;
  closeMenu();
  if(again)return;
  const el=document.createElement('div');
  el.className='pl-menu';
  el.innerHTML=(items.length>10?'<input type="search" placeholder="بحث" aria-label="بحث" autocomplete="off">':'')+
    '<div role="listbox">'+items.map(([v,t])=>'<button type="button" role="option" data-v="'+v+'" aria-selected="'+(v===value)+'">'+esc(t)+'</button>').join('')+'</div>';
  document.body.append(el);
  menu={el,btn};btn.setAttribute('aria-expanded','true');
  const list=el.lastChild,search=el.querySelector('input'),r=btn.getBoundingClientRect();
  el.style.minWidth=Math.max(r.width,96)+'px';
  const below=innerHeight-r.bottom-10;
  menu.up=below<el.offsetHeight&&below<r.top-10;
  placeMenu();
  const at=list.querySelector('[data-v="'+near+'"]');
  if(at)list.scrollTop=at.offsetTop-list.clientHeight/2;
  if(search){
    search.oninput=()=>{
      const q=plain(search.value.replace(/\d/g,d=>toAr(d)));
      for(const b of list.children){const t=plain(b.textContent);b.hidden=q&&!t.startsWith(q)&&!t.includes(' '+q)}
      placeMenu();
    };
    if(!matchMedia('(pointer: coarse)').matches)search.focus({preventScroll:true});
  }else (at||list.firstChild)?.focus({preventScroll:true});
  list.onclick=e=>{const b=e.target.closest('button');if(!b)return;closeMenu();btn.focus({preventScroll:true});pick(+b.dataset.v)};
  el.onkeydown=e=>{
    if(!['ArrowDown','ArrowUp'].includes(e.key))return;
    e.preventDefault();
    const shown=[...list.children].filter(b=>!b.hidden),i=shown.indexOf(document.activeElement);
    shown[Math.max(0,Math.min(shown.length-1,i+(e.key==='ArrowDown'?1:-1)))]?.focus();
  };
}
document.addEventListener('click',e=>{if(menu&&!menu.el.contains(e.target)&&!menu.btn.contains(e.target))closeMenu()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&menu){const {btn}=menu;closeMenu();btn.focus()}});
document.addEventListener('scroll',e=>{if(menu&&!menu.el.contains(e.target))placeMenu()},true);
let lastWidth=innerWidth;             // ظهور لوحة المفاتيح ليس تغيّر قياس
addEventListener('resize',()=>{if(Math.abs(innerWidth-lastWidth)>40){lastWidth=innerWidth;closeMenu()}});

const drop=(id,small)=>`<button type="button" class="pl-drop${small?' sm':''}" id="pl-${id}" aria-haspopup="listbox" aria-expanded="false"><span></span></button>`;
const surahs=(lo=0,hi=H.TOT-1)=>H.NAMES.map((n,i)=>[i+1,n]).filter(([s])=>H.lastOf(s)>=lo&&H.idxOf(s,1)<=hi);
const ayahs=(s,lo=0,hi=H.TOT-1)=>Array.from({length:H.COUNTS[s-1]},(_,i)=>[i+1,toAr(i+1)]).filter(([a])=>H.idxOf(s,a)>=lo&&H.idxOf(s,a)<=hi);
function fill(id,text,label){I(id).firstChild.textContent=text;I(id).setAttribute('aria-label',label+' '+text)}

/* ===== الشاشة ===== */
const arrow='<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4.5v11M6 11.5l4 4 4-4"/></svg>';
const range=(k,note='')=>`<div class="pl-range">
  <div><label>من<button type="button" class="pl-dir" id="pl-${k}dir" title="ترتيب السور">${arrow}<small></small></button></label><div class="pl-pair">${drop(k+'s1')}${drop(k+'a1',1)}</div></div>
  <div><label>إلى</label><div class="pl-pair">${drop(k+'s2')}${drop(k+'a2',1)}</div>${note}</div></div>`;
$('planner').innerHTML=`
<div class="pl-top"><div><small>خطة الحفظ<span id="pl-circle"></span></small><h1 id="pl-name"></h1><button type="button" id="pl-rename">${glyph("edit")}تعديل الاسم</button></div><button type="button" id="pl-close">${glyph("people")}قائمة الطلاب</button></div>
<div id="pl-form">
 <section class="pl-panel"><header><h2><i>١</i> المقرَّر</h2></header><div class="pl-body">
  <div class="pl-field"><label>المقدار اليومي</label>${drop('amount')}</div>${range('','<small id="pl-auto"></small>')}</div></section>
 <section class="pl-panel"><header><h2><i>٢</i> المراجعة</h2><label class="pl-switch"><input type="checkbox" id="pl-rev" aria-label="إضافة المراجعة"><i></i></label><span id="pl-revsaid"></span></header>
  <p class="pl-hint pl-rev-info">أضف وردًا للمراجعة إلى جانب الحفظ اليومي.</p>
  <div class="pl-fold" id="pl-revfold"><div><div class="pl-body"><div class="pl-field"><label>المقدار اليومي</label>${drop('ramount')}</div>${range('r')}
  <p class="pl-hint">تدور المراجعة في هذا المدى، فإذا بلغت آخره عادت إلى أوله.</p></div></div></div></section>
 <section class="pl-panel"><header><h2><i>٣</i> المدّة</h2><span id="pl-period"></span></header><div class="pl-body">
  <p class="pl-wait" id="pl-wait">اختر بداية المقرَّر أولًا، ثم حدّد أسابيع الخطة من التقويم.</p>
  <div class="pl-fold" id="pl-calfold"><div>
   <div class="pl-bar"><span></span><div><button type="button" id="pl-prev" aria-label="الشهر السابق"><svg viewBox="0 0 20 20"><path d="M8 4.5 14 10l-6 5.5"/></svg></button><b id="pl-month"></b><button type="button" id="pl-next" aria-label="الشهر التالي"><svg viewBox="0 0 20 20"><path d="M12 4.5 6 10l6 5.5"/></svg></button></div>
   <button type="button" id="pl-off" aria-pressed="false" aria-label="تحديد الإجازات" title="تحديد الإجازات"><svg viewBox="0 0 20 20"><rect x="3" y="4.5" width="14" height="12" rx="2.2"/><path d="M3 8.5h14M6.5 2.5v3M13.5 2.5v3"/><path class="x" d="M7.7 10.7l4.6 3.8M12.3 10.7l-4.6 3.8"/></svg></button></div>
   <div id="pl-cal"></div><p class="pl-hint" id="pl-calhint" role="status"></p></div></div></div>
  <footer><button type="button" class="primary wide" id="pl-make">معاينة الخطة ${glyph("arrow")}</button></footer></section>
</div>
<div id="pl-out" hidden>
 <section class="pl-panel"><header><h2 id="pl-title"></h2><button type="button" id="pl-back">تعديل المقرَّر</button></header>
  <div id="pl-sum"></div><p id="pl-note"></p><div class="pl-scroll"><table><thead></thead><tbody id="pl-rows"></tbody></table></div>
  <p class="pl-hint" id="pl-edit">اضغط اسم السورة أو رقم الآية لتغييره.</p><p role="alert" id="pl-issue"></p>
  <footer><button type="button" class="primary" id="pl-save"></button><button type="button" id="pl-share">مشاركة كصورة</button><button type="button" id="pl-load">تحميل الصورة</button></footer></section>
 <section class="pl-panel" id="pl-shot" hidden><header><h2>معاينة الصورة</h2></header><div class="pl-body"><img id="pl-img" alt="صورة الخطة"></div></section>
</div>`;

/* ===== المقرَّر والمراجعة ===== */
const portion=k=>k==='r'?form.rev:form;
const studyDates=()=>weeks.flatMap(w=>[0,1,2,3,4].map(g=>S.shift(w,g))).filter(d=>d>=min&&!holiday(d));
function wireRange(k){
  const set=(end,s,a)=>{portion(k)[end]=H.idxOf(s,a);if(end==='from')extend(k);paintForm()};
  for(const [n,end] of [[1,'from'],[2,'to']]){
    I(k+'s'+n).onclick=e=>{
      const v=portion(k)[end];
      openMenu(e.currentTarget,surahs(),v==null?0:H.surahOf(v),s=>set(end,s,n===1?1:H.COUNTS[s-1]),v==null?78:undefined);
    };
    I(k+'a'+n).onclick=e=>{
      const v=portion(k)[end];
      if(v!=null)openMenu(e.currentTarget,ayahs(H.surahOf(v)),H.ayaOf(v),a=>set(end,H.surahOf(v),a));
    };
  }
  I(k+'dir').onclick=()=>{portion(k).desc=!portion(k).desc;extend(k);paintForm()};
}
// «إلى» تُحسب من المدّة والمقدار، ويبقى للمعلّم تغييرها
function extend(k){
  const p=portion(k),n=studyDates().length;
  if(p.from==null||!n)return;
  p.to=H.reach(p,n)??p.to;
}
function extendAll(){extend('');extend('r')}
wireRange('');wireRange('r');
I('amount').onclick=e=>openMenu(e.currentTarget,P.AMOUNTS,form.amount,v=>{form.amount=v;extend('');paintForm()});
I('ramount').onclick=e=>openMenu(e.currentTarget,P.REVIEWS,form.rev.amount,v=>{form.rev.amount=v;extend('r');paintForm()});
I('rev').onchange=e=>{form.rev.on=e.target.checked;extend('r');paintForm()};
function paintForm(){
  fill('amount',P.amountText(form.amount),'المقدار اليومي');fill('ramount',P.reviewText(form.rev.amount),'مقدار المراجعة');
  for(const k of ['','r']){
    const p=portion(k);
    for(const [n,end,name] of [[1,'from','من'],[2,'to','إلى']]){
      const v=p[end];
      fill(k+'s'+n,v==null?'السورة':H.NAMES[H.surahOf(v)-1],name+' سورة');fill(k+'a'+n,v==null?'الآية':toAr(H.ayaOf(v)),name+' آية');
    }
    // السهم على اتجاه السير في المصحف
    I(k+'dir').setAttribute('aria-pressed',p.desc);
    I(k+'dir').lastChild.textContent=p.desc?'تصاعدي':'تنازلي';
  }
  I('rev').checked=form.rev.on;I('revsaid').textContent=form.rev.on?'مُفعَّلة':'اختيارية';
  I('revfold').classList.toggle('open',form.rev.on);
  I('revfold').inert=!form.rev.on;
  const ready=form.from!=null;
  I('wait').hidden=ready;I('calfold').classList.toggle('open',ready);
  I('calfold').inert=!ready;
  I('make').disabled=!ready;
  const n=studyDates().length;
  I('auto').textContent=ready&&n?'تُحسب من '+dayCount(n)+' × '+P.amountText(form.amount):'';
  paintCalendar();
}
const dayCount=n=>n===1?'يوم واحد':n===2?'يومين':toAr(n)+(n<=10?' أيام':' يومًا');

/* ===== التقويم =====  الأسبوع يُنسب إلى الشهر الهجري الذي يبدأ فيه */
const sameMonth=(a,b)=>{const x=P.hOf(a),y=P.hOf(b);return x.m===y.m&&x.y===y.y};
const monthStart=d=>S.shift(d,1-P.hOf(d).d);
function monthWeeks(){
  const first=monthStart(anchor),out=[];
  for(let w=S.shift(first,(7-S.weekday(first))%7);sameMonth(w,first);w=S.shift(w,7))out.push(w);
  return out;
}
const TITLES=['','خطة الأسبوع','خطة أسبوعين','خطة ثلاثة أسابيع','خطة الشهر','خطة خمسة أسابيع','خطة ستة أسابيع','خطة سبعة أسابيع','خطة ثمانية أسابيع','خطة تسعة أسابيع','خطة عشرة أسابيع','خطة أحد عشر أسبوعًا','خطة الفصل'];
function titleOf(){
  const n=new Set(studyDates().map(P.sunday)).size||1;   // أسابيع الإجازات لا تُعدّ
  return TITLES[n]||'خطة '+toAr(n)+' أسبوعًا';
}
function paintCalendar(){
  const h=P.hOf(monthStart(anchor));
  I('month').innerHTML=P.MONTHS[h.m-1]+' <i>('+toAr(h.m)+')</i> '+toAr(h.y);
  I('cal').classList.toggle('off-mode',offMode);I('off').setAttribute('aria-pressed',offMode);
  I('cal').innerHTML='<div class="pl-week head"><i>الأسبوع<br>الدراسي</i>'+P.DAY_NAMES.slice(0,5).map(n=>'<span>'+n+'</span>').join('')+'</div>'+
    monthWeeks().map(w=>{
      const list=[0,1,2,3,4].map(g=>S.shift(w,g)),name=holiday(w),whole=name&&!offMode&&list.every(d=>holiday(d)===name);
      const on=weeks.includes(w),gone=list[4]<min,icon=/خريف/.test(name)?'🍂':'🌴';
      const cells=list.map(d=>{
        const x=P.hOf(d),off=holiday(d),[,m,day]=d.split('-').map(Number);
        const cls=['pl-day',d===date&&'today',off&&'off',d<min&&'past',x.d===1&&'first'].filter(Boolean).join(' ');
        const body=(x.d===1?toAr(x.m)+'/'+toAr(1):toAr(x.d))+'<small>'+(whole?icon:off?esc(off):toAr(day)+'/'+toAr(m))+'</small>';
        return offMode?`<button type="button" class="${cls}" data-day="${d}" aria-pressed="${!!off}">${body}</button>`:`<span class="${cls}">${body}</span>`;
      }).join('');
      const label=whole?'<i class="name">'+esc(name)+'</i>':'<i>'+(P.WEEKS[w]?toAr(P.WEEKS[w]):'')+'</i>';
      return offMode?'<div class="pl-week">'+label+cells+'</div>':
        `<button type="button" class="pl-week${on?' on':''}" data-week="${w}" aria-pressed="${on}" ${gone?'disabled':''} aria-label="أسبوع ${pretty(w)}">${label}${cells}</button>`;
    }).join('');
  I('period').textContent=titleOf();
  const n=studyDates().length;
  I('calhint').classList.remove('bad');
  I('calhint').textContent=offMode?'اضغط اليوم لتجعله إجازة أو لتلغيها عنه.':!weeks.length?'لم تُحدَّد أسابيع.':'الأيام الدراسية المحدَّدة: '+toAr(n)+'.';
}
I('cal').onclick=e=>{
  const day=e.target.closest('[data-day]')?.dataset.day,week=e.target.closest('[data-week]')?.dataset.week;
  if(day)toggleHoliday(day);
  else if(week){
    // التحديد الأول اقتراح، فأول ضغطة تحلّ محلّه
    const had=weeks.includes(week);
    weeks=autoWeek?had?[]:[week]:had?weeks.filter(w=>w!==week):[...weeks,week].sort();
    autoWeek=false;
  }else return;
  extendAll();paintForm();
  I('cal').querySelector(day?'[data-day="'+day+'"]':'[data-week="'+week+'"]')?.focus({preventScroll:true});
};
I('off').onclick=()=>{offMode=!offMode;paintCalendar()};
I('prev').onclick=()=>{anchor=S.shift(monthStart(anchor),-1);paintCalendar()};
I('next').onclick=()=>{anchor=monthStart(S.shift(monthStart(anchor),32));paintCalendar()};
// أسبوع اليوم، فإذا مضى أكثره فالذي يليه. وتُتجاوز أسابيع الإجازات.
function suggestWeek(){
  let w=P.sunday(date);
  if(S.weekday(date)>2)w=S.shift(w,7);
  for(let i=0;i<20;i++,w=S.shift(w,7)){weeks=[w];if(studyDates().length)break}
  autoWeek=true;anchor=w;
}

/* ===== التوليد ===== */
I('make').onclick=()=>{
  const dates=studyDates();
  if(form.from==null){I('s1').focus();return toast('اختر بداية المقرَّر أولًا.','bad')}
  if(!dates.length){I('calhint').textContent='اختر من التقويم أسبوعًا فيه أيام دراسية قادمة.';I('calhint').classList.add('bad');return}
  const parts=H.memorize(form),days=dates.slice(0,parts.length);
  const rev=form.rev.on&&form.rev.from!=null&&form.rev.to!=null?H.reviewFor(form.rev,days.length):null;
  write('last',{amount:form.amount,review:form.rev.amount,on:form.rev.on});
  plan={title:titleOf(),amount:form.amount,reviewAmount:rev?form.rev.amount:null,left:parts.length-days.length,
    days:days.map((d,i)=>[d,parts[i].a,parts[i].b,parts[i].j??null,...rev?[rev[i].a,rev[i].b,rev[i].j??null]:[null,null,null]]),
    form:{...form,rev:{...form.rev},weeks}};
  saved=false;
  showPlan();scrollTo({top:0});
};

/* ===== جدول الخطة ===== */
function showPlan(){
  I('form').hidden=true;I('out').hidden=false;I('shot').hidden=true;done=null;
  const {days}=plan,rev=days[0][4]!=null,last=days.at(-1)[0];
  I('title').textContent=plan.title;
  I('sum').innerHTML=`<span>اليومي <b>${P.amountText(plan.amount)}</b></span><span>الأيام <b>${toAr(days.length)}</b></span><span>المقرَّر <b>${P.pageTotal(days)} وجه</b></span>`+
    (rev?`<span>المراجعة <b>${P.reviewText(plan.reviewAmount)}</b> يوميًّا</span>`:'');
  I('note').classList.toggle('bad',plan.left>0);
  I('note').textContent=plan.left>0?'لا تكفي أيام المدّة. يبقى من المقرَّر نصيب '+dayCount(plan.left)+'.':
    (last<date?'انتهت الخطة يوم ':'تنتهي الخطة يوم ')+P.DAY_NAMES[S.weekday(last)]+' '+P.monthDay(last)+'.';
  $('planner').querySelector('thead').innerHTML='<tr><th>اليوم</th><th>من</th><th>إلى</th>'+(rev?'<th class="rv">المراجعة</th>':'<th class="pg">ص</th>')+'</tr>';
  I('rows').innerHTML=days.map((d,i)=>{
    const fixed=d[0]<min;
    const cell=k=>{
      const v=d[k],at=`data-i="${i}" data-k="${k}"`,tag=fixed?'span':'button type="button"',end=fixed?'span':'button';
      const aya=`<${tag} class="ay" ${at} data-p="a">${k<3?'﴿'+toAr(H.ayaOf(v))+'﴾':toAr(H.ayaOf(v))}</${end}>`,name=`<${tag} class="sn" ${at} data-p="s">${H.NAMES[H.surahOf(v)-1]}</${end}>`;
      return k<3?aya+name:name+aya;
    };
    return `<tr class="${fixed?'fixed':''}${i&&P.sunday(d[0])!==P.sunday(days[i-1][0])?' week':''}"><td class="dy"><b>${P.DAY_NAMES[S.weekday(d[0])]}</b><small>${P.monthDay(d[0])}</small></td><td>${cell(1)}</td><td>${cell(2)}</td>`+
      (rev?`<td class="rv"><div>${cell(4)}</div><i>–</i><div>${cell(5)}</div></td>`:`<td class="pg">${toAr(H.PAGE[d[1]])}</td>`)+'</tr>';
  }).join('');
  I('edit').hidden=last<min;
  paintSave();
}
function paintSave(){
  I('issue').textContent='';
  I('save').disabled=saved||plan.days.at(-1)[0]<min;
  I('save').textContent=saved?'الخطة محفوظة':'اعتماد الخطة وردًا للطالب';
}
// البداية لا تتجاوز نهايتها، والنصيب الموصول يبقى كل شطر منه في سورته
function limits(d,k){
  const [a,b,j]=k<3?d.slice(1,4):d.slice(4,7),first=k===1||k===4;
  if(j!=null)return first?[H.idxOf(H.surahOf(a),1),H.surahEnd(a)]:[j,H.surahEnd(b)];
  return first?[0,b]:[a,H.TOT-1];
}
function change(i,k,v){
  const {days}=plan,first=k<3?1:4,old=days[i][k];
  days[i][k]=v;
  // تغيير النهاية يحرّك بداية اليوم التالي إذا كان متصلًا به
  if(k===first+1)for(let n=i+1,end=old;n<days.length&&days[n][first]===end+1&&days[n-1][k]+1<H.TOT;n++){
    end=days[n][k];
    days[n][first]=days[n-1][k]+1;
    if(days[n][first+2]!=null||days[n][first]<=end)break;
    days[n][k]=days[n][first];
  }
  saved=false;
  const y=scrollY;showPlan();scrollTo({top:y});
}
I('rows').onclick=e=>{
  const btn=e.target.closest('button');if(!btn)return;
  const i=+btn.dataset.i,k=+btn.dataset.k,v=plan.days[i][k],[lo,hi]=limits(plan.days[i],k),s=H.surahOf(v),a=H.ayaOf(v);
  if(btn.dataset.p==='a')openMenu(btn,ayahs(s,lo,hi),a,x=>change(i,k,H.idxOf(s,x)));
  else openMenu(btn,surahs(lo,hi),s,x=>change(i,k,Math.min(hi,Math.max(lo,H.idxOf(x,Math.min(a,H.COUNTS[x-1]))))));
};
I('save').onclick=async()=>{
  const {left,...drawing}=plan;
  if(!S.validDrawing(drawing)){I('issue').textContent='في الجدول نصيب بدايته بعد نهايته. صحّحه ثم احفظ.';return}
  I('save').disabled=true;I('issue').textContent='';
  try{
    await api('draw',{id:student.id,drawing});
    student=students.find(s=>s.id===student.id)||student;
    saved=true;paintSave();
    toast('حُفظت الخطة، وصارت ورد '+student.name+'.','ok');
  }catch(e){I('issue').textContent=failure(e);I('save').disabled=false}
};
const picture=()=>done??=P.file({...plan,name:student.name,circle:circleOf(student)}).catch(e=>{done=null;throw e});
const circleOf=s=>classesList.find(c=>c.id===s.classId)?.name||'';
for(const id of ['share','load'])I(id).onclick=async e=>{
  const btn=e.currentTarget;btn.disabled=true;
  try{
    const file=await picture();
    URL.revokeObjectURL(I('img').src);I('img').src=URL.createObjectURL(file);I('shot').hidden=false;
    if(id==='load')P.save(file);else await P.share(file,plan.title);
  }catch{toast('تعذّر رسم الصورة. أعد المحاولة.','bad')}finally{btn.disabled=false}
};

/* ===== الفتح والإغلاق ===== */
function showForm(){I('form').hidden=false;I('out').hidden=true;paintForm();scrollTo({top:0})}
I('back').onclick=()=>{
  if(plan.form)restore(plan.form);
  // ما مضى من الخطة لا يُعاد، فتبدأ من أول يوم باقٍ
  const next=plan.days.find(([d])=>d>=min);
  if(next&&plan.days[0][0]<min)form.from=next[1];
  showForm();
};
function restore(f){
  form={...f,rev:{...f.rev}};
  weeks=f.weeks.filter(w=>S.shift(w,4)>=min);autoWeek=false;
  if(weeks.length)anchor=weeks[0];else suggestWeek();
}
// ما بعد آخر آية في الخطة السابقة، على اتجاهها
function following(f,b){
  if(!f.desc||H.surahEnd(b)!==b)return b+1<H.TOT?b+1:null;
  return H.surahOf(b)>1?H.idxOf(H.surahOf(b)-1,1):null;
}
function open(s){
  student=s;min=s.log[date]?S.shift(date,1):date;offMode=false;
  I('name').textContent=s.name;I('circle').textContent=circleOf(s)?' · '+circleOf(s):'';
  $('desk').hidden=true;$('planner').hidden=false;
  const last=read('last',{amount:1,review:5,on:false}),old=s.plans.at(-1)?.drawing;
  form={amount:last.amount,from:null,to:null,desc:false,rev:{on:last.on,amount:last.review,from:null,to:null,desc:false}};
  suggestWeek();
  saved=true;plan=null;
  if(!old)return showForm();
  if(old.days.at(-1)[0]>=min){
    plan={...structuredClone(old),left:0};
    showPlan();scrollTo({top:0});
    return;
  }
  // انتهت الخطة: ابدأ من حيث وقفت
  if(old.form){
    const f=old.form;
    form={...f,from:following(f,old.days.at(-1)[2]),to:null,rev:{...f.rev}};delete form.weeks;
    if(form.from!=null)extendAll();
  }
  showForm();
}
I('rename').onclick=async()=>{
  const name=(await ask('اسم الطالب',student.name))?.trim();
  if(!name||name===student.name)return;
  try{
    await api('edit',{id:student.id,name});
    student=students.find(s=>s.id===student.id)||student;done=null;
    I('name').textContent=student.name;
  }catch(e){toast(failure(e),'bad')}
};
I('close').onclick=async()=>{
  if(!saved&&!await ask('لم تُحفظ الخطة بعد. هل تخرج دون حفظها؟'))return;
  closeMenu();$('planner').hidden=true;saved=true;
  render();scrollTo({top:0});
};
addEventListener('beforeunload',e=>{if(!saved)e.preventDefault()});
return {open};
})();
