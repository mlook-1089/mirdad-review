'use strict';
// First ayah of each hizb, from the quarter-hizb metadata at api.alquran.cloud/v1/meta.
const hizbStarts='1:1 2:75 2:142 2:203 2:253 3:15 3:93 3:171 4:24 4:88 4:148 5:27 5:82 6:36 6:111 7:1 7:88 7:171 8:41 9:34 9:93 10:26 11:6 11:84 12:53 13:19 15:1 16:51 17:1 17:99 18:75 20:1 21:1 22:1 23:1 24:21 25:21 26:111 27:56 28:51 29:46 31:22 33:31 34:24 36:28 37:145 39:32 40:41 41:47 43:24 46:1 48:18 51:31 55:1 58:1 62:1 67:1 72:1 78:1 87:1'.split(' ');
const coordKey=v=>v.s+':'+v.a;
const coord=k=>{const [s,a]=k.split(':').map(Number);return {s,a}};
const refText=v=>QuranHelpers.surahName(v.s)+' '+toAr(v.a);
const toDigits=s=>s.replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15));
const placeKey=()=> 'mirdad-place-'+currentStudentId;
let lastPlace=null;
function savePlace(v){
  // A free passage must not move the student's place in the daily reading.
  if(free||!currentStudentId||!v||!MUSHAF_INDEX[coordKey(v)])return;
  lastPlace={s:v.s,a:v.a};
  try{localStorage.setItem(placeKey(),JSON.stringify({...lastPlace,date,plan:students[0].plans.findLast(p=>p.start<=date)?.id}))}catch{}
}
function readPlace(){
  try{
    const v=JSON.parse(localStorage.getItem(placeKey()));
    return v&&MUSHAF_INDEX[coordKey(v)]?v:null;
  }catch{return null}
}
function targetWords(stage,v){
  return stage.querySelectorAll('.ms-seg[data-s="'+v.s+'"][data-a="'+v.a+'"]');
}
function highlightPlace(stage,v){
  stage.querySelectorAll('.located').forEach(n=>n.classList.remove('located'));
  if(!v)return;
  const words=targetWords(stage,v);
  // A jump to the start of a page needs no highlight.
  if(coordKey(v)!==coordKey(bookPages[pageNumber-1].start)){
    for(const word of words)word.classList.add('located');
  }
  const plain=stage.querySelector('.plain');
  if(plain&&words.length)plain.scrollTop=words[0].offsetTop-plain.clientHeight/3;
}
function decoratePage(stage,p){
  const pages=assignment.pages;
  // Ayahs around a free passage are not being recited, so they are never blurred.
  const part=free&&pages.find(v=>v.page===p);
  if(part)for(const el of stage.querySelectorAll('.ms-seg')){
    const v={s:+el.dataset.s,a:+el.dataset.a};
    el.classList.toggle('outside',S.before(v,part.start)||S.before(part.end,v));
  }
  const mark=(v,first)=>{
    if(!v||MUSHAF_INDEX[coordKey(v)]!==p)return;
    const nodes=targetWords(stage,v);
    const el=nodes[first?0:nodes.length-1];
    if(!el)return;
    el.classList.add(first?'ward-start':'ward-end');
    el.title=first?(free?'بداية المقطع':'بداية الورد'):free?'نهاية المقطع':'نهاية الورد';
  };
  mark(pages[0]?.start,true);mark(pages.at(-1)?.end,false);
  if(p===pageNumber&&!recording&&lastPlace&&MUSHAF_INDEX[coordKey(lastPlace)]===p)highlightPlace(stage,lastPlace);
}
function jump(v){
  if(locked())return;
  const p=MUSHAF_INDEX[coordKey(v)];
  if(!p)return;
  closeModal();
  goToPage(p);
  savePlace(v);
  highlightPlace($('mushafStage'),v);
  document.body.classList.remove('controls');
}
function openIndex(){
  if(locked())return;
  closeModal();
  const prev=readPlace();
  openModal('فهرس المصحف',`
    <form id="jumpForm"><input id="pageInput" type="text" inputmode="numeric" maxlength="3" aria-label="رقم الصفحة" placeholder="صفحة من ١ إلى ٦٠٤" required><button class="primary">انتقال</button></form>
    <div id="shortcuts">${assignment.pages.length?'<button id="todayJump">'+(free?'المقطع المختار':'وردي اليوم')+'</button>':''}${prev?'<button id="lastJump">آخر موضع · '+refText(prev)+'</button>':''}</div>
    <div id="categories"><button data-kind="sura">السور</button><button data-kind="part">الأجزاء</button><button data-kind="hizb">الأحزاب</button></div>
    <input id="indexSearch" type="search" aria-label="بحث في الفهرس">
    <div id="indexRows"></div>`);
  $('pageInput').oninput=e=>e.target.setCustomValidity('');
  $('jumpForm').onsubmit=e=>{
    e.preventDefault();
    const f=$('pageInput'),n=toDigits(f.value.trim());
    if(!/^\d+$/.test(n)||!bookPages[+n-1]){f.setCustomValidity('اختر صفحة من ١ إلى ٦٠٤');f.reportValidity();return}
    jump(bookPages[+n-1].start);
  };
  if(prev)$('lastJump').onclick=()=>jump(prev);
  if($('todayJump'))$('todayJump').onclick=()=>jump((assignment.todo[0]||assignment.pages[0]).start);
  let kind='sura';
  const search=$('indexSearch');
  function draw(){
    const list=kind==='sura'?QURAN.surahs.map(x=>({s:x.n,a:1})):kind==='part'?S.parts.map(v=>v[0].start):hizbStarts.map(coord);
    const q=QuranMatch.norm(toDigits(search.value).trim().replace(/^سورة\s+/,''));
    const html=list.map((v,i)=>{
      const name=kind==='sura'?QuranHelpers.surahName(v.s):(kind==='part'?'الجزء ':'الحزب ')+toAr(i+1)+' · '+refText(v);
      const page=MUSHAF_INDEX[coordKey(v)];
      const number=toDigits(search.value.trim());
      if(number&&(/^\d+$/.test(number)?+number!==i+1:!QuranMatch.norm(name).includes(q)))return '';
      return '<button data-jump="'+coordKey(v)+'"><span>'+ (kind==='sura'?'<b>'+toAr(i+1)+'</b>':'')+name+'</span><small>صفحة '+toAr(page)+'</small></button>';
    }).join('');
    $('indexRows').innerHTML=html||'<p>لا توجد نتائج.</p>';
    $('indexRows').scrollTop=0;
  }
  function choose(k){
    kind=k;search.value='';
    search.placeholder=k==='sura'?'اسم السورة أو رقمها':k==='part'?'رقم الجزء أو اسم السورة':'رقم الحزب أو اسم السورة';
    for(const b of $('categories').children)b.setAttribute('aria-pressed',b.dataset.kind===kind);
    draw();
  }
  $('categories').onclick=e=>{if(e.target.dataset.kind)choose(e.target.dataset.kind)};
  $('indexRows').onclick=e=>{const item=e.target.closest('[data-jump]');if(item)jump(coord(item.dataset.jump))};
  search.oninput=draw;choose(kind);
}
/* ============ التسميع الحر ============ */
// Any passage the student picks. It lives on this screen only: nothing reaches the plan or the teacher.
function openFree(){
  if(locked())return;
  closeModal();
  const page=bookPages[pageNumber-1];
  let start=free?.start||page.start;
  let end=free?.end||page.end;
  const field=(id,name)=>`<fieldset>
    <legend>${name}</legend>
    <select id="${id}Surah" aria-label="${name}، السورة"></select>
    <select id="${id}Ayah" aria-label="${name}، الآية"></select>
  </fieldset>`;
  openModal('التسميع الحر',`<form id="freeForm">
    <p>تدرّب على أي مقطع دون أن يُحسب من وردك أو يظهر في سجلّك.</p>
    <div class="presets">
      <button type="button" id="fullPage">${glyph('page')}الصفحة ${toAr(pageNumber)}</button>
      <button type="button" id="fullSurah">${glyph('book')}السورة كاملة</button>
    </div>
    <div class="passage">${field('from','البداية')}${field('to','النهاية')}</div>
    <div id="freeCount" role="status"></div>
    <button class="primary">${glyph('mic')}بدء التسميع</button>
  </form>`,armDismiss);
  const options=(id,from,to,value,name)=>{
    let html='';
    for(let n=from;n<=to;n++)html+='<option value="'+n+'"'+(n===value?' selected':'')+'>'+name(n)+'</option>';
    $(id).innerHTML=html;
  };
  const surah=n=>toAr(n)+' · '+QuranHelpers.surahName(n),ayah=n=>'الآية '+toAr(n);
  function draw(preferSurah=false){
    options('fromSurah',1,114,start.s,surah);
    options('fromAyah',1,QuranHelpers.ayahCount(start.s),start.a,ayah);
    options('toSurah',start.s,114,end.s,surah);
    options('toAyah',end.s===start.s?start.a:1,QuranHelpers.ayahCount(end.s),end.a,ayah);
    const onPage=coordKey(start)===coordKey(page.start)&&coordKey(end)===coordKey(page.end);
    const fullSurah=start.s===end.s&&start.a===1&&end.a===QuranHelpers.ayahCount(start.s);
    // A short surah can also be exactly one page. Respect the user's last choice.
    const showSurah=fullSurah&&(!onPage||preferSurah);
    $('fullPage').setAttribute('aria-pressed',onPage&&!showSurah);
    $('fullSurah').setAttribute('aria-pressed',showSurah);
    $('freeCount').textContent=ayahs(QuranHelpers.rangeVerseCount(start,end))+' · '+faces(S.passage(start,end).length);
  }
  const lastOf=s=>({s,a:QuranHelpers.ayahCount(s)});
  $('fullPage').onclick=()=>{start=page.start;end=page.end;draw()};
  $('fullSurah').onclick=()=>{start={s:start.s,a:1};end=lastOf(start.s);draw(true)};
  $('fromSurah').onchange=e=>{start={s:+e.target.value,a:1};end=lastOf(start.s);draw()};
  $('fromAyah').onchange=e=>{start={s:start.s,a:+e.target.value};if(S.before(end,start))end=lastOf(start.s);draw()};
  $('toSurah').onchange=e=>{end=lastOf(+e.target.value);draw()};
  $('toAyah').onchange=e=>{end={s:end.s,a:+e.target.value};draw()};
  $('freeForm').onsubmit=e=>{
    e.preventDefault();
    closeModal();
    setFree({id:'free:'+Date.now(),start,end,pages:S.passage(start,end),results:{}});
    startRecitation();
  };
  draw();
}
function setFree(value){
  free=value;
  assignment=ward();
  showDailyRange();showMeter();
  // Page marks belong to the previous passage; draw them again.
  for(const n of readyPages)sheets[n-1].replaceChildren();
  readyPages.clear();
  goToPage((assignment.todo[0]||assignment.pages[0])?.page||pageNumber);
  // Moving to another page hides the buttons; the student needs them right away.
  document.body.classList.add('controls');armDismiss();
}
const leaveFree=()=>{if(locked())return;$('currentResult').hidden=true;setFree(null)};
function progressLine(){
  const {pages,done}=assignment;
  $('dailyLine').hidden=!pages.length;
  $('dailyLine').setAttribute('aria-label',free?'إنجاز التسميع الحر':'إنجاز ورد اليوم');
  $('dailyLine').max=pages.length||1;
  $('dailyLine').value=done;
}
