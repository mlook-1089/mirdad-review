'use strict';
/* =====================================================================
   حساب أنصبة خطة الحفظ والمراجعة
   الآية يمثّلها ترتيبها في المصحف من ٠ إلى ٦٢٣٥، والمقدار بالأوجه.
   النصيب {a,b}: من آية إلى آية. وإذا كان له j فهو شطران من سورتين:
   من a إلى آخر سورتها، ثم من j إلى b (في ترتيب السور من آخر المصحف).
   ===================================================================== */
(function(root){
const D=typeof module!=='undefined'?require('./hifz-data'):root.HIFZ_DATA;
const COUNTS=[7,286,200,176,120,165,206,75,129,109,123,111,43,52,99,128,111,110,98,135,112,78,118,64,77,227,93,88,69,60,34,30,73,54,45,83,182,88,75,85,54,53,89,59,37,35,38,29,18,45,60,49,62,55,78,96,29,22,24,13,14,11,11,18,12,12,30,52,52,44,28,28,20,56,40,31,50,40,46,42,29,19,36,25,22,17,19,26,30,20,15,21,11,8,8,19,5,8,8,11,11,8,3,9,5,4,7,3,6,3,5,4,5,6];
const NAMES='الفاتحة|البقرة|آل عمران|النساء|المائدة|الأنعام|الأعراف|الأنفال|التوبة|يونس|هود|يوسف|الرعد|إبراهيم|الحجر|النحل|الإسراء|الكهف|مريم|طه|الأنبياء|الحج|المؤمنون|النور|الفرقان|الشعراء|النمل|القصص|العنكبوت|الروم|لقمان|السجدة|الأحزاب|سبأ|فاطر|يس|الصافات|ص|الزمر|غافر|فصلت|الشورى|الزخرف|الدخان|الجاثية|الأحقاف|محمد|الفتح|الحجرات|ق|الذاريات|الطور|النجم|القمر|الرحمن|الواقعة|الحديد|المجادلة|الحشر|الممتحنة|الصف|الجمعة|المنافقون|التغابن|الطلاق|التحريم|الملك|القلم|الحاقة|المعارج|نوح|الجن|المزمل|المدثر|القيامة|الإنسان|المرسلات|النبأ|النازعات|عبس|التكوير|الانفطار|المطففين|الانشقاق|البروج|الطارق|الأعلى|الغاشية|الفجر|البلد|الشمس|الليل|الضحى|الشرح|التين|العلق|القدر|البينة|الزلزلة|العاديات|القارعة|التكاثر|العصر|الهمزة|الفيل|قريش|الماعون|الكوثر|الكافرون|النصر|المسد|الإخلاص|الفلق|الناس'.split('|');

/* ===== فهرس الآيات ===== */
const OFF=[];let TOT=0;
for(const n of COUNTS){OFF.push(TOT);TOT+=n}
const PAGE=new Uint16Array(TOT),LS=new Uint8Array(TOT),LE=new Uint8Array(TOT);
const PLINES={};                       // أسطر النص في كل صفحة، دون سطر عنوان السورة
for(let i=0;i<TOT;i++){
  const q=parseInt(D.pos.substr(i*4,4),36);
  PAGE[i]=q>>8;LS[i]=(q>>4&15)+1;LE[i]=(q&15)+1;
  const lines=PLINES[PAGE[i]]??=[];
  for(let l=LS[i];l<=LE[i];l++)if(!lines.includes(l))lines.push(l);
}
for(const p in PLINES)PLINES[p].sort((a,b)=>a-b);
// موضع الآية بكسر من الوجه، للترتيب والمقارنة
const POS=new Float64Array(TOT);
for(let i=0;i<TOT;i++)POS[i]=PAGE[i]+Math.max(0,PLINES[PAGE[i]].indexOf(LS[i]))/PLINES[PAGE[i]].length;
const TOPICS=new Set(D.topics.split(' ').flatMap(v=>{const [s,list]=v.split(':');return list.split(',').map(a=>OFF[s-1]+ +a-1)}));

const idxOf=(s,a)=>OFF[s-1]+a-1;
function surahOf(i){let lo=0,hi=113;while(lo<hi){const m=lo+hi+1>>1;if(OFF[m]<=i)lo=m;else hi=m-1}return lo+1}
const ayaOf=i=>i-OFF[surahOf(i)-1]+1;
const lastOf=s=>OFF[s-1]+COUNTS[s-1]-1;
const surahEnd=i=>lastOf(surahOf(i));
const endPos=i=>i+1<TOT?POS[i+1]:605;
const absLine=i=>PAGE[i]*15+LE[i];
const atPageEnd=i=>i+1>=TOT||PAGE[i+1]>PAGE[i];
function pageEnd(i){while(!atPageEnd(i))i++;return i}
// بُعد نهاية الآية عن أقرب آخر وجه أو منتصفه
const offHalf=i=>Math.abs(endPos(i)*2-Math.round(endPos(i)*2))/2;
// عدد أسطر النص بين نهايتي آيتين
function lineGap(i,j){
  const line=k=>PLINES[PAGE[k]].indexOf(LE[k]);
  if(PAGE[i]===PAGE[j])return line(j)-line(i);
  let n=PLINES[PAGE[i]].length-1-line(i);
  for(let p=PAGE[i]+1;p<PAGE[j];p++)n+=PLINES[p].length;
  return n+line(j)+1;
}

/* ===== مواضع الوقوف ===== */
// بقي أقل من سطرين على آخر السورة في الوجه نفسه: تُتمّ السورة
function snapEnd(i,lo){
  const last=surahEnd(i);
  if(last<=i||last<lo||PAGE[last]!==PAGE[i])return i;
  return absLine(last)-absLine(i)<2?last:i;
}
// حد موضوع على مسافة سطر واحد في الوجه نفسه
function snapTopic(i,lo,hi){
  if(i+1<=hi&&TOPICS.has(i+1))return i;
  let best=i,near=2;
  for(let j=Math.max(lo+1,i-6);j<=Math.min(hi,i+6);j++){
    if(!TOPICS.has(j+1)||PAGE[j]!==PAGE[i])continue;
    const d=Math.abs(absLine(j)-absLine(i));
    if(d<near){near=d;best=j}
  }
  return best;
}
// آخر وجه أو منتصفه على مسافة سطرين
function snapHalf(i,lo,hi){
  let best=i,near=2.01;
  for(let j=Math.max(lo,i-6);j<=Math.min(hi,i+6);j++){
    if(offHalf(j)>.05)continue;
    const d=Math.abs(endPos(j)-endPos(i))*15;
    if(d<near){near=d;best=j}
  }
  return best;
}

/* ===== التقسيم بترتيب المصحف ===== */
function portions(amount,a,b,limit=400,surahStop=false){
  const out=[],finish=endPos(b),span=finish-POS[a],q=span/amount,rest=q-Math.floor(q);
  // بقية تقارب نصيب يوم ولا تبلغه: يُوزّع المدى على أيامه بالتساوي
  const A=q>1&&rest>.55&&rest<.95?span/Math.round(q):amount;
  // الحدود تراكمية من أول المقرر، فلا يتراكم خطأ التقريب
  let from=a,mark=POS[a];
  while(from<=b&&out.length<limit){
    mark+=A;
    let to;
    if(mark>=finish-1e-6)to=b;
    else{
      let lo=from,hi=b,first=b+1;
      while(lo<=hi){const m=lo+hi>>1;if(POS[m]>=mark-1e-9){first=m;hi=m-1}else lo=m+1}
      const up=Math.max(from,Math.min(b,first-1)),down=Math.max(from,up-1);
      to=Math.abs(endPos(down)-mark)<Math.abs(endPos(up)-mark)-1e-9?down:up;
    }
    if(to<b){
      const natural=to;
      to=Math.min(b,snapEnd(to,from));
      if(!atPageEnd(to))to=Math.min(b,snapTopic(to,from,b));
      if(to>natural&&POS[to+1]>mark+.1*A)to=natural;     // التقريب لا يخلّ بالمقدار
      to=snapHalf(to,from,b);
      const end=surahEnd(to),extra=endPos(end)-endPos(to);
      if(end>to&&end<=b&&(lineGap(to,end)<=2&&extra<=.2*A||surahStop&&offHalf(end)<=.2&&extra<=.35*A))to=end;
      // جاوز النصيب آخر سورته قليلًا وآخرها عند وقفة: يُردّ إليه
      const own=surahEnd(from);
      if(to>own&&endPos(to)-endPos(own)<=.35*A&&offHalf(own)<=.05)to=own;
      const page=pageEnd(to);
      if(page>to&&page<=b&&lineGap(to,page)<=2&&endPos(page)-endPos(to)<=.25*A)to=page;
    }
    out.push({a:from,b:to});
    if(to>=b)break;
    from=to+1;
  }
  return out;
}
/* ===== التقسيم من آخر المصحف إلى أوله =====
   ينعكس ترتيب السور، وتبقى آيات كل سورة على ترتيبها. */
function descending(amount,start,limit=400,stop){
  const out=[],first=surahOf(start);let debt=0,done=false;
  for(let s=first;s>=1&&out.length<limit&&!done;s--){
    let from=s===first?start:idxOf(s,1),last=lastOf(s);
    if(stop!==undefined&&s===surahOf(stop)){last=Math.min(last,stop);done=true}
    if(from>last)continue;
    if(debt>0&&out.length){              // يُكمّل نصيب أمس من أول هذه السورة
      const page=pageEnd(from);
      const end=page<last&&endPos(page)-POS[from]<=debt+.15*amount?page:portions(debt,from,last,1,true)[0].b;
      Object.assign(out.at(-1),{b:end,j:from});
      from=end+1;debt=0;
      if(from>last)continue;
    }
    const parts=portions(amount,from,last,limit-out.length,true);
    if(!parts.length)continue;
    const got=endPos(parts.at(-1).b)-POS[parts.at(-1).a];
    debt=amount-got>.15*amount?amount-got:0;
    out.push(...parts);
  }
  return out.slice(0,limit);
}
const spanOf=c=>c.j===undefined?endPos(c.b)-POS[c.a]:endPos(surahEnd(c.a))-POS[c.a]+endPos(c.b)-POS[c.j];

/* ===== الحفظ =====  range: {amount,from,to,desc} */
function memorize({amount,from,to,desc},limit){
  if(!desc)return portions(amount,Math.min(from,to),Math.max(from,to),limit);
  return descending(amount,from,limit,surahOf(to)<=surahOf(from)?to:undefined);
}
// آخر المقرر إذا امتد من البداية على عدد من الأيام
function reach({amount,from,desc},days){
  const parts=desc?descending(amount,from,days+2).slice(0,days):portions(amount,from,TOT-1,days);
  return parts.length?parts.at(-1).b:undefined;
}

/* ===== المراجعة ===== */
function review(range){
  if(range.desc)return closeSurahs(memorize(range));
  let parts=memorize(range);
  // قصار السور من الفيل إلى آخر المدى نصيب واحد، إلا في المقدار القليل
  const fil=idxOf(105,1),last=parts.at(-1).b;
  if(range.amount>=5&&parts.length>1&&last>=fil){
    const keep=parts.filter(c=>c.a<=fil).length;
    if(keep<parts.length){parts=parts.slice(0,Math.max(1,keep));parts.at(-1).b=last}
  }
  return closeSurahs(parts);
}
// في جزء عمّ ينتهي نصيب المراجعة عند خاتمة سورة إن قربت بنحو خمسة أسطر
function closeSurahs(parts){
  for(let i=0;i<parts.length-1;i++){
    const {a,b}=parts[i],next=parts[i+1];
    if(PAGE[b]<582||surahOf(b)!==surahOf(b+1))continue;
    let best=-1,near=.32;
    for(let j=a;j<next.b;j++){
      if(surahOf(j)===surahOf(j+1))continue;
      const d=Math.abs(endPos(j)-endPos(b));
      if(d<=near){near=d;best=j}
    }
    if(best>=0){parts[i].b=best;next.a=best+1}
  }
  return parts;
}
// نصيب مراجعة لكل يوم، ويدور المدى من أوله إذا انتهى
function reviewFor(range,days){
  const parts=review(range);
  return Array.from({length:days},(_,i)=>({...parts[i%parts.length]}));
}

root.Hifz={NAMES,COUNTS,TOT,PAGE,idxOf,surahOf,ayaOf,lastOf,surahEnd,spanOf,memorize,reach,review,reviewFor};
if(typeof module!=='undefined')module.exports=root.Hifz;
})(globalThis);
