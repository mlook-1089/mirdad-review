'use strict';
/* =====================================================================
   صورة الخطة: جدول الأيام بشعار الجهة، للمشاركة والتنزيل
   plan: {name,circle,title,amount,reviewAmount,days} كما في الخطة المحفوظة
   ===================================================================== */
const PlanImage=(()=>{
const H=Hifz,AR=n=>QuranHelpers.toArabicNum(n);
const DAY_NAMES=['الأحد','الاثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت'];
const MONTHS=['محرم','صفر','ربيع الأول','ربيع الآخر','جمادى الأولى','جمادى الآخرة','رجب','شعبان','رمضان','شوال','ذو القعدة','ذو الحجة'];
const AMOUNTS=[[.25,'ربع وجه'],[.5,'نصف وجه'],[1,'وجه'],[1.5,'وجه ونصف'],[2,'وجهان']];
const JUZ={20:'جزء',30:'جزء ونصف',40:'جزءان',60:'ثلاثة أجزاء'};
const REVIEWS=[3,4,5,6,8,10,12,15,20,30,40,60].map(v=>[v,JUZ[v]||AR(v)+(v<=10?' أوجه':' وجهًا')]);
const named=(list,v)=>list.find(x=>x[0]===v)?.[1]||AR(v)+' وجه';
const amountText=v=>named(AMOUNTS,v),reviewText=v=>named(REVIEWS,v);

/* ===== التاريخ والتقويم الدراسي ===== */
const hijri=new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn',{day:'numeric',month:'numeric',year:'numeric',timeZone:'UTC'});
function hOf(iso){
  const p=Object.fromEntries(hijri.formatToParts(new Date(iso)).map(x=>[x.type,parseInt(x.value,10)]));
  return {y:p.year,m:p.month,d:p.day};
}
const monthDay=iso=>{const h=hOf(iso);return AR(h.m)+'/'+AR(h.d)};
const sunday=iso=>Schedule.shift(iso,-Schedule.weekday(iso));
/* أسابيع العام الدراسي ١٤٤٨هـ: أحد الأسبوع ورقمه في فصله. أسابيع الإجازات بلا رقم. */
const WEEKS={};
for(const [start,first,count] of [
  ['2026-08-23',1,13],['2026-11-29',14,6],                       // الفصل الأول، تقطعه إجازة الخريف
  ['2027-01-17',1,6],['2027-03-14',7,8],['2027-05-23',15,5],     // الفصل الثاني، يقطعه العيدان
])for(let i=0;i<count;i++)WEEKS[Schedule.shift(start,7*i)]=first+i;
const ORDINALS=['','الأول','الثاني','الثالث','الرابع','الخامس','السادس','السابع','الثامن','التاسع','العاشر','الحادي عشر','الثاني عشر','الثالث عشر','الرابع عشر','الخامس عشر','السادس عشر','السابع عشر','الثامن عشر','التاسع عشر'];

/* ===== القياس ===== */
const SANS="'IBM Plex Sans Arabic', sans-serif",NASKH="Amiri, serif";
const F={day:'700 13.5px '+SANS,md:'400 11px '+SANS,ay:'700 15.5px '+NASKH,sn:'700 16px '+NASKH,pg:'700 12.5px '+SANS,
  rvAy:'400 11px '+SANS,rvSn:'600 11.5px '+SANS,rvDash:'400 10px '+SANS,rvHead:'700 10.5px '+SANS,
  head:'700 12px '+SANS,big:'700 14px '+SANS,small:'400 11px '+SANS};
const width=(x,font,text)=>{x.font=font;return x.measureText(text).width};
const flower=i=>'﴿'+AR(H.ayaOf(i))+'﴾';
const surah=i=>H.NAMES[H.surahOf(i)-1];
// الكشيدة بعد حرف يقبل الوصل فقط، ولا تفكّ اللام ألف
function kashida(t){
  for(let i=t.length-1;i>0;i--)if(!/[اأإآدذرزوؤةءى]/.test(t[i-1])&&!/ل[اأإآ]/.test(t[i-1]+t[i]))return t.slice(0,i)+'ـ'+t.slice(i);
  return null;
}
// تُمدّ أسماء الأيام حتى تتساوى أعراضها
function dayNames(x){
  const most=Math.max(...DAY_NAMES.slice(0,5).map(n=>width(x,F.day,n)));
  return DAY_NAMES.map(n=>{
    for(let k=0;k<10&&width(x,F.day,n)<most-1;k++){
      const t=kashida(n);
      if(!t||width(x,F.day,t)>most+2)break;
      n=t;
    }
    return n;
  });
}
function spine(x,n,room){
  let head='الأسبوع',tail=ORDINALS[n]||AR(n);
  if(width(x,F.small,head+' '+tail)>room)return AR(n);
  for(let k=0;k<40;k++){
    const h=k%2?head:kashida(head),t=k%2?kashida(tail):tail;
    if(!h||!t)continue;
    if(width(x,F.small,h+' '+t)>room)break;
    head=h;tail=t;
  }
  return head+' '+tail;
}
function bands(days){
  const out=[];
  days.forEach(([d],i)=>{
    const k=sunday(d);
    if(out.at(-1)?.k!==k)out.push({k,at:i,n:WEEKS[k]||0});
  });
  return out;
}
// أجزاء خانة المراجعة من اليمين إلى اليسار
function reviewPieces(a,b){
  const out=[[surah(a),F.rvSn,1],[AR(H.ayaOf(a)),F.rvAy],['–',F.rvDash]];
  if(H.surahOf(a)!==H.surahOf(b))out.push([surah(b),F.rvSn,1]);
  out.push([AR(H.ayaOf(b)),F.rvAy]);
  return out;
}
const reviewWidth=(x,d)=>reviewPieces(d[4],d[5]).reduce((w,[t,f],i)=>w+width(x,f,t)+(i?4:0),0);

const pageTotal=days=>{
  const v=days.reduce((t,[,a,b,j])=>t+H.spanOf(j==null?{a,b}:{a,b,j}),0);
  return Math.abs(v-Math.round(v))<.05?AR(Math.round(v)):AR(v.toFixed(1)).replace('.','٫');
};

/* ===== الشعارات والخطوط ===== */
let ready;
function prepare(){
  // Fonts arrive in per-script files, so the sample must be Arabic.
  return ready??=Promise.all([
    Promise.all([F.day,F.md,F.rvSn,F.ay].map(f=>document.fonts.load(f,'خطة ﴿١٢٣﴾ –'))).catch(()=>{}),
    ...['plan-logo-r.png','plan-logo-m.png'].map(async src=>{const im=new Image();im.src=src;try{await im.decode();return im}catch{ready=null;return null}})
  ]).then(([,...logos])=>logos);
}
function white(img,h){
  const c=document.createElement('canvas'),w=Math.round(h*img.naturalWidth/img.naturalHeight),g=c.getContext('2d');
  c.width=w*3;c.height=h*3;
  g.drawImage(img,0,0,c.width,c.height);
  g.globalCompositeOperation='source-in';g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);
  return {c,w};
}

/* ===== الرسم ===== */
async function draw(plan){
  const [right,left]=await prepare();
  const {days}=plan,hasRev=days[0][4]!=null;
  const c=document.createElement('canvas');let x=c.getContext('2d');x.direction='rtl';
  const names=dayNames(x),most=(head,font,of)=>Math.max(width(x,font,head),...days.map(of));
  const cell=i=>width(x,F.ay,flower(i))+5+width(x,F.sn,surah(i));
  const M={
    day:most('اليوم',F.head,d=>width(x,F.day,names[Schedule.weekday(d[0])])+5+width(x,F.md,monthDay(d[0]))),
    from:most('من',F.head,d=>cell(d[1])),to:most('إلى',F.head,d=>cell(d[2])),
    ay1:Math.max(...days.map(d=>width(x,F.ay,flower(d[1])))),ay2:Math.max(...days.map(d=>width(x,F.ay,flower(d[2])))),
    last:hasRev?most('المراجعة',F.rvHead,d=>reviewWidth(x,d)):most('ص',F.head,d=>width(x,F.pg,AR(H.PAGE[d[1]])))
  };
  const gut=16,pad=14,rowH=40,headH=100,sumH=40,tblHead=32,weeks=bands(days),spineW=28;
  // شريط الإجمال قد يكون أعرض من الجدول
  const count='عدد الأيام: '+AR(days.length),daily='('+amountText(plan.amount)+' يوميًّا)',total='المقرَّر: '+pageTotal(days)+' وجه';
  const revNote=hasRev?'مراجعة: '+reviewText(plan.reviewAmount)+' يوميًّا':'';
  const sumW=width(x,F.big,count)+6+width(x,F.small,daily)+12+width(x,F.big,total)+(hasRev?24+width(x,'700 11.5px '+SANS,revNote):0)+2*pad-spineW;
  const W0=Math.max(430,sumW,Math.min(900,Math.ceil(M.day+M.from+M.to+M.last+3*gut+2*pad)));
  const W=Math.ceil(W0+spineW),Ht=headH+sumH+tblHead+days.length*rowH+8;
  // Phones refuse very large canvases; a whole-term plan is drawn at a lower scale.
  const scale=Math.min(3,Math.sqrt(16e6/(W*Ht)));
  c.width=Math.floor(W*scale);c.height=Math.floor(Ht*scale);
  x=c.getContext('2d');x.scale(c.width/W,c.height/Ht);x.textBaseline='middle';x.direction='rtl';
  const ink='#14202B',soft='#5B6B7A',line='#DCE5EC',brand='#013856',accent='#09598E',gold='#8C6C1C';
  const rect=(color,...r)=>{x.fillStyle=color;x.fillRect(...r)};
  const rule=(color,x1,y1,x2,y2)=>{x.strokeStyle=color;x.lineWidth=1;x.beginPath();x.moveTo(x1,y1);x.lineTo(x2,y2);x.stroke()};
  const text=(t,color,font,px,py,align='right')=>{x.textAlign=align;x.fillStyle=color;x.font=font;x.fillText(t,px,py);return x.measureText(t).width};
  rect('#FFFFFF',0,0,W,Ht);

  rect(brand,0,0,W,headH);
  x.fillStyle='rgba(255,255,255,.05)';x.beginPath();x.arc(W/2,-62,120,0,7);x.fill();
  const lh=24,ly=(headH-lh)/2;
  if(right){const t=white(right,lh);x.drawImage(t.c,W-pad-t.w,ly,t.w,lh)}
  if(left){const t=white(left,lh);x.drawImage(t.c,pad,ly,t.w,lh)}
  text(plan.title,'#DCEAF4','700 15px '+NASKH,W/2,24,'center');
  // الاسم الطويل يصغر حتى يبقى بين الشعارين
  let size=22;while(size>12&&width(x,`700 ${size}px ${SANS}`,plan.name)>W-2*(pad+72))size--;
  text(plan.name,'#FFFFFF',`700 ${size}px ${SANS}`,W/2,56,'center');
  if(plan.circle)text(/^حلقة/.test(plan.circle)?plan.circle:'حلقة '+plan.circle,'#A9C6DA','700 12px '+NASKH,W/2,86,'center');

  const g2=gut+Math.max(0,(W0-2*pad-M.day-M.from-M.to-M.last-3*gut)/3);
  const push=hasRev?0:9,nudge=hasRev?0:Math.min(12,g2/4);
  const colDay=W-spineW-pad,colFrom=colDay-M.day-g2+push,colTo=colFrom-M.from-g2+nudge;
  let colPg=colTo-M.to-g2-(hasRev?0:M.last/2+14);
  if(!hasRev)colPg=Math.max(pad+M.last/2,colPg);
  const revMid=colPg-M.last/2;

  rect('#F2F7FA',0,headH,W,sumH);
  const my=headH+sumH/2;
  let cur=W-pad;
  cur-=text(count,accent,F.big,cur,my)+6;
  cur-=text(daily,soft,F.small,cur,my)+12;
  if(hasRev){text(total,accent,F.big,cur,my);text(revNote,accent,'700 11.5px '+SANS,Math.max(pad+width(x,'700 11.5px '+SANS,revNote)/2,Math.min(revMid,cur-width(x,F.big,total)-12-width(x,'700 11.5px '+SANS,revNote)/2)),my,'center')}
  else text(total,accent,F.big,pad,my,'left');

  const top=headH+sumH,mid0=top+tblHead/2;
  rect('#E7EFF5',0,top,W,tblHead);
  text('اليوم',soft,F.head,colDay,mid0);
  text('من',soft,F.head,colFrom-M.ay1/2,mid0,'center');
  text('إلى',soft,F.head,colTo-M.ay2/2,mid0,'center');
  text(hasRev?'المراجعة':'ص',soft,hasRev?F.rvHead:F.head,hasRev?revMid:colPg,mid0,'center');

  const verse=(i,px,mid)=>{const w=text(flower(i),gold,F.ay,px,mid);text(surah(i),ink,F.sn,px-w-5,mid)};
  let y=top+tblHead;
  days.forEach((d,i)=>{
    const mid=y+rowH/2;
    if(i%2)rect('#F7FAFC',0,y,W-spineW,rowH);
    if(i&&weeks.some(g=>g.at===i))rule('#C3D5E3',0,y+.5,W-spineW,y+.5);
    rule(line,0,y+rowH-.5,W-spineW,y+rowH-.5);
    const w=text(names[Schedule.weekday(d[0])],ink,F.day,colDay,mid);
    text(monthDay(d[0]),soft,F.md,colDay-w-5,mid);
    verse(d[1],colFrom,mid);verse(d[2],colTo,mid);
    if(hasRev){
      let px=revMid+reviewWidth(x,d)/2;
      for(const [t,f,name] of reviewPieces(d[4],d[5]))px-=text(t,name?ink:soft,f,px,mid)+4;
    }else text(AR(H.PAGE[d[1]]),accent,F.pg,colPg,mid,'center');
    y+=rowH;
  });

  const sx=W-spineW;
  rect('#F1F5F9',sx,top,spineW,tblHead);
  weeks.forEach((g,i)=>{
    const y0=top+tblHead+g.at*rowH,y1=top+tblHead+(weeks[i+1]?.at??days.length)*rowH;
    rect(i%2?'#F2F7FA':'#F8FAFC',sx,y0,spineW,y1-y0);
    if(i)rule('#E6EDF3',sx,y0+.5,W,y0+.5);
    const room=y1-y0-10,[,m,day]=g.k.split('-').map(Number);
    let label=g.n?spine(x,g.n,room):'أسبوع '+AR(day)+'/'+AR(m);
    if(width(x,F.small,label)>room)label=AR(day)+'/'+AR(m);
    x.save();x.translate(sx+spineW/2,(y0+y1)/2);x.rotate(Math.PI/2);
    text(label,'#2A6390',F.small,0,0,'center');x.restore();
  });
  rule('#E6EDF3',sx+.5,top,sx+.5,y);
  if(hasRev){const dx=Math.round(colPg+g2/2)+.5;rule('rgba(9,89,142,.38)',dx,top,dx,y)}
  return c;
}

/* ===== المشاركة والتنزيل ===== */
async function file(plan){
  const c=await draw(plan),blob=await new Promise(done=>c.toBlob(done,'image/png'));
  if(!blob)throw Error('canvas');
  return new File([blob],(plan.title+'-'+plan.name).replace(/[\\/:*?"<>|\s]+/g,'-')+'.png',{type:'image/png'});
}
function save(f){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(f);a.download=f.name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),4000);
}
async function share(f,title){
  try{if(navigator.canShare?.({files:[f]}))return await navigator.share({files:[f],title})}
  catch(e){if(e.name==='AbortError')return}
  save(f);
}
return {AMOUNTS,REVIEWS,MONTHS,DAY_NAMES,WEEKS,hOf,monthDay,sunday,amountText,reviewText,pageTotal,file,save,share};
})();
