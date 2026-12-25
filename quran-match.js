(function(root){
'use strict';
const norm=s=>String(s||'').normalize('NFKC').replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/[ؤئ]/g,'ء').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[^\u0621-\u063A\u0641-\u064A\s]/g,' ').replace(/\s+/g,' ').trim();
const words=s=>norm(s).split(' ').filter(Boolean);
const digits=n=>String(n).replace(/\d/g,d=>'٠١٢٣٤٥٦٧٨٩'[d]);

/* ---- Spelling. The model writes the bare Uthmani letters (يومنون، الصلوه، يايها);
   other sources write ordinary spelling. Both sides meet in fold(). ---- */
const fold=w=>w.replace(/اا+/g,'ا');
const seats=s=>s.replace(/ؤ/g,'و').replace(/ئ/g,'ي');
// Every accepted spelling of one display word, the model's own first.
function spellings(token){
 const t=String(token),list=[t];
 const add=f=>{for(const x of list.slice()){const y=f(x);if(y!==x)list.push(y)}};
 add(x=>x.replace(/و\u0670/g,'ا').replace(/ى\u0670(?=[\u064B-\u065F\u06D6-\u06ED]*[\u0621-\u064A])/g,'ا').replace(/ى\u0670/g,'ى').replace(/\u0670/g,'ا'));
 // Small waw and yeh are letters inside a word, but only a long vowel after a final pronoun.
 add(x=>x.replace(/\u06E5(?=[^\u0621-\u064A]*[\u0621-\u064A])/g,'و').replace(/[\u06E6\u06E7](?=[^\u0621-\u064A]*[\u0621-\u064A])/g,'ي').replace(/(ي[\u064B-\u0652]*)\u06E6/,'$1ي'));
 // A hamza carried by no letter in the Uthmani text has a seat in ordinary spelling.
 if(t.includes('\u0654')){const bare=list.slice();for(const seat of 'اي')list.push(...bare.map(x=>x.replace(/\u0654/g,seat)))}
 add(x=>x.replace(/ٱل[\u064B-\u0652]*\u0651/,m=>m+'ل')); // اليل / الليل
 add(x=>/^(?:و|ف)?(?:رحم|نعم|سن|امرا|كلم|لعن|شجر|معصي|بقي|فطر|قر|جن|ابن)ت$/.test(norm(x))?norm(x).replace(/ت$/,'ه'):x);
 const out=new Set();
 for(const x of list)for(const y of [norm(seats(x)),norm(x)]){
  // ءامن and آمن, مستهزءون and مستهزئون, يدعوا and يدعو.
  out.add(fold(y));out.add(fold(y.replace(/ءا/g,'ا')));out.add(fold(y.replace(/([^ا])ء(?=[وي])/g,'$1ي')));out.add(fold(y.replace(/اء(?=[وي])/g,'اي')));out.add(fold(y.replace(/وا$/,'و')));
 }
 return [...out].filter(Boolean);
}
// Words that exist in the Quran: hearing one of them in place of another is a
// change by the reader, not a slip of the recognizer.
let vocab=null;
function vocabulary(){
 if(vocab?.size)return vocab;
 vocab=new Set();
 const all=root.QURAN?.verses;
 if(all){
  const text=[...new Set(Object.values(all).join(' ').split(' '))].join(' ');
  for(const t of [text,text.replace(/و\u0670/g,'ا').replace(/ى\u0670(?=[\u064B-\u065F]*[\u0621-\u064A])/g,'ا').replace(/ى\u0670/g,'ى').replace(/\u0670/g,'ا')])for(const w of new Set(norm(seats(t)).split(' '))){vocab.add(fold(w));vocab.add(fold(w.replace(/ءا/g,'ا')))}
 }
 return vocab;
}
// Edit distance, given up once it passes max.
function distance(a,b,max){
 if(Math.abs(a.length-b.length)>max)return max+1;
 let prev=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){
  const row=[i];let low=i;
  for(let j=1;j<=b.length;j++){row[j]=Math.min(prev[j]+1,row[j-1]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));if(row[j]<low)low=row[j]}
  if(low>max)return max+1;
  prev=row;
 }
 return prev[b.length];
}
const slack=n=>n<4?0:n<7?1:2;
const close=(a,b)=>{const max=slack(Math.min(a.length,b.length));return max>0&&distance(a,b,max)<=max};

/* ---- The passage, with the words that come after it. ---- */
const TAIL=40;
function following(plan,nextPlan){
 if(nextPlan?.verses?.length)return nextPlan.verses;
 const h=root.QuranHelpers,out=[];
 if(!plan.end||!h)return out;
 let {s,a}=plan.end,n=0;
 while(n<TAIL){let text=h.verseText(s,++a);if(!text){a=1;text=h.verseText(++s,a)}if(!text)break;out.push(text);n+=words(text).length}
 return out;
}
const compiled=new Map();
function compile(plan,nextPlan){
 const next=following(plan,nextPlan),id=plan.verses.join('\n')+'\n\n'+next.slice(0,TAIL).join('\n');
 let c=compiled.get(id);
 if(c){compiled.delete(id);compiled.set(id,c);return c}
 const display=[],starts=[],counts=[];
 const push=verse=>{const t=String(verse).split(/\s+/).filter(w=>norm(w));starts.push(display.length);counts.push(t.length);display.push(...t)};
 plan.verses.forEach(push);
 const n=display.length;
 for(const verse of next){if(display.length-n>=TAIL)break;push(verse)}
 if(display.length>n+TAIL){counts[counts.length-1]-=display.length-n-TAIL;display.length=n+TAIL}
 const forms=display.map(spellings),exact=new Map(),pairs=new Map();
 const put=(map,key,i)=>map.has(key)?map.get(key).push(i):map.set(key,[i]);
 forms.forEach((f,i)=>{for(const w of f)put(exact,w,i);if(i+1<forms.length&&i+1!==n)for(const w of new Set(f.slice(0,4).flatMap(x=>forms[i+1].slice(0,4).map(y=>fold(x+y)))))put(pairs,w,i)});
 // Little words are everywhere, so they prove little about the place.
 const weight=forms.map(f=>f[0].length<=3||/^(?:و|ف|ب)?(?:الله|لله|الذين|الذي)$/.test(f[0])?10:20);
 const same=new Map(),verseKey=k=>forms.slice(starts[k],starts[k]+counts[k]).map(f=>f[0]).join(' ');
 const twins=plan.verses.map((_,k)=>{const key=verseKey(k);if(!same.has(key))same.set(key,[]);same.get(key).unshift(k);return same.get(key)});
 c={n,twins,total:display.length,display,starts,counts,verses:plan.verses.length,forms,exact,pairs,weight,rows:new Map()};
 compiled.set(id,c);
 if(compiled.size>6)compiled.delete(compiled.keys().next().value);
 return c;
}
// Where a heard word (or two heard words joined) fits: [index, score, how many reference words].
function fits(c,word,joined){
 const key=(joined?'+':'')+word;
 let row=c.rows.get(key);
 if(row!==undefined)return row;
 row=[];
 const seen=new Set();
 for(const i of c.exact.get(word)||[]){seen.add(i);row.push(i,c.weight[i]-(joined?2:0),1)}
 if(!joined)for(const i of c.pairs.get(word)||[])row.push(i,c.weight[i]+c.weight[i+1]-2,2);
 if(word.length>=4&&!vocabulary().has(word)){
  for(let i=0;i<c.total;i++){
   if(!seen.has(i)&&c.forms[i].some(f=>close(f,word)))row.push(i,c.weight[i]*.6-(joined?2:0),1);
   if(!joined&&word.length>=6&&i+1<c.total&&i+1!==c.n){const pair=c.forms[i][0]+c.forms[i+1][0];if(Math.min(c.forms[i][0].length,c.forms[i+1][0].length)>1&&fold(pair)!==word&&close(pair,word))row.push(i,(c.weight[i]+c.weight[i+1])*.6-2,2)}
  }
 }
 if(!row.length)row=null;
 if(c.rows.size>6000)c.rows.clear();
 c.rows.set(key,row);
 return row;
}

/* ---- What was heard. Formulas around the recitation are set aside. ---- */
const like=(a,b)=>a===b||(!!a&&close(a,b));
function formulas(tokens,plan){
 const skip=new Uint8Array(tokens.length),own=plan.id==='fatiha'||plan.start?.s===1||(plan.start?.s===27&&plan.start.a<=30&&(plan.end.s>27||plan.end.a>=30));
 const mark=(i,first,rest,need)=>{
  if(!first.every((w,k)=>like(tokens[i+k],w)))return 0;
  let j=i+first.length,got=0;
  for(const w of rest)if(like(tokens[j],w)){j++;got++}
  if(got<need)return 0;
  skip.fill(1,i,j);return j-i;
 };
 for(let i=0;i<tokens.length;)i+=mark(i,['اعوذ','بالله'],['السميع','العليم','من','الشيطن','الرجيم'],2)||mark(i,['صدق','الله'],['العلي','العظيم'],1)||(!own&&mark(i,['بسم','الله'],['الرحمن','الرحيم'],1))||1;
 return skip;
}

/* ---- Following the reader. The best path through the passage: words in order,
   with words added or dropped, and jumps back (repeating) or ahead (skipping),
   each at a cost, so a chance word does not count as a place. ---- */
const ADD=5,DROP=8,SWAP=8,SKIP=8,JUMP=25,INSIDE=42,LATER=8,LOW=-1e8;
let memo=[];
function track(plan,raw,nextPlan){
 const text=String(raw||''),old=memo.find(m=>m.text===text&&m.verses===plan.verses&&m.next===nextPlan?.verses);
 if(old)return old;
 const c=compile(plan,nextPlan),spoken=words(text);
 if(spoken.length>5000||c.n>5000)throw Error('ورد طويل لهذه النسخة');
 const folded=words(seats(text)).map(fold),skip=formulas(folded,plan),at=[],heard=[];
 folded.forEach((w,i)=>{if(!skip[i]){at.push(i);heard.push(w)}});
 const N=c.total,m=heard.length,W=N+1,V=c.starts.length,op=new Uint8Array((m+1)*W),size=new Uint8Array((m+1)*W),from=new Int16Array((m+1)*V),hub=new Int16Array(m+1);
 const enter=new Int32Array(W).fill(INSIDE);
 c.starts.forEach((s,k)=>{enter[s]=JUMP});enter[0]=12;enter[N]=1e6;
 for(let i=c.n;i<N;i++)enter[i]+=LATER;
 let s0=new Int32Array(W).fill(LOW),s1=new Int32Array(W),s2=new Int32Array(W),H=0;
 s0[0]=0;hub[0]=-1;
 const settle=(s,j)=>{
  const base=j*W;
  if(j){let best=LOW,arg=0;for(let i=0;i<W;i++)if(s[i]>best){best=s[i];arg=i}if(best>H){H=best;hub[j]=arg}else hub[j]=-1}
  let k=0,top=LOW,topAt=0;
  for(let i=0;i<W;i++){
   if(i&&s[i-1]-DROP>s[i]){s[i]=s[i-1]-DROP;op[base+i]=5}
   while(k<V&&c.starts[k]===i){if(k&&top-SKIP>s[i]){s[i]=top-SKIP;op[base+i]=6;from[j*V+k]=topAt}k++;top=LOW}
   if(H-enter[i]>s[i]){s[i]=H-enter[i];op[base+i]=7}
   if(s[i]>top){top=s[i];topAt=i}
  }
 };
 settle(s0,0);
 // s0 is the layer before word j, s1 the one after it, s2 the one after the next word.
 s1.fill(LOW);s2.fill(LOW);
 const op2=new Uint8Array(W);
 for(let j=0;j<m;j++){
  const base=(j+1)*W;
  for(let i=0;i<W;i++){
   if(op2[i])op[base+i]=3;
   const stay=s0[i]-ADD;if(stay>s1[i]){s1[i]=stay;op[base+i]=1}
   if(i){const swap=s0[i-1]-SWAP;if(swap>s1[i]){s1[i]=swap;op[base+i]=2}}
  }
  op2.fill(0);
  const row=fits(c,heard[j],false);
  if(row)for(let r=0;r<row.length;r+=3){const i=row[r],to=i+row[r+2],v=s0[i]+row[r+1];if(v>s1[to]){s1[to]=v;op[base+to]=4;size[base+to]=row[r+2]}}
  if(j+1<m){
   const a=heard[j],b=heard[j+1],row=vocabulary().has(a)&&vocabulary().has(b)&&!c.exact.has(fold(a+b))?null:fits(c,fold(a+b),true);
   if(row)for(let r=0;r<row.length;r+=3){const i=row[r],v=s0[i]+row[r+1];if(v>s2[i+1]){s2[i+1]=v;op2[i+1]=1}}
  }
  settle(s1,j+1);
  const free=s0;s0=s1;s1=s2;s2=free;s2.fill(LOW);
 }
 // Walk back: hits are [reference word, first heard word, last heard word].
 let j=m,i=-1;const hits=[];
 while(j>0||i>0){
  if(i<0){while(j>0&&hub[j]<0)j--;if(!j)break;i=hub[j];
   if(op[j*W+i]===7){i=-1;j--;continue}}
  const o=op[j*W+i];
  if(o===4){for(let q=size[j*W+i];q;q--)hits.push([--i,j-1,j-1]);j--}
  else if(o===3){hits.push([--i,j-2,j-1]);j-=2}
  else if(o===1)j--;
  else if(o===2){
   i--;j--;
   // One garbled short word standing exactly between its two neighbours.
   const f=c.forms[i],w=heard[j];
   if(f[0].length===3&&w.length>=2&&op[j*W+i]===4&&!vocabulary().has(w)&&f.some(x=>distance(x,w,1)<=1)&&(i===c.n-1||hits.at(-1)?.[0]===i+1&&hits.at(-1)[1]===j+1))hits.push([i,j,j]);
  }
  else if(o===5)i--;
  else if(o===6)i=from[j*V+c.starts.indexOf(i)];
  else if(o===7)i=-1;
  else break;
 }
 hits.reverse();
 const t={text,verses:plan.verses,next:nextPlan?.verses,c,spoken,heard,at,hits};
 memo=[t,memo[0]].filter(Boolean);
 return t;
}

/* ---- What was heard of each verse. ---- */
// Verses heard out of their place: those outside the longest run in ayah order.
// Going back to a forgotten verse and carrying on from it is in order.
function misplaced(c,hits){
 const visits=[],best=[];let k=0,before=-1;
 for(const [i] of hits){
  if(i>=c.n)continue;
  while(i<c.starts[k])k--;
  while(k+1<c.verses&&i>=c.starts[k+1])k++;
  if(visits.at(-1)?.k!==k||i<=before)visits.push({k,n:0});
  before=i;
  visits.at(-1).n++;best[k]=Math.max(best[k]||0,visits.at(-1).n);
 }
 // A refrain heard once more may stand for any of its identical verses, one at a time.
 const order=visits.filter(v=>v.n*2>=best[v.k]).flatMap(v=>c.twins[v.k].filter(q=>best[q]).map(q=>({k:q}))),ends=[];
 for(const v of order){let q=ends.findIndex(e=>e.k>=v.k);if(q<0)q=ends.length;v.back=ends[q-1];ends[q]=v}
 const out=new Set(order.map(v=>v.k));
 for(let v=ends.at(-1);v;v=v.back)out.delete(v.k);
 return out;
}
const count80=v=>v.matched*5>=v.count*4;
function measure(t,plan,boundary=false){
 const {c,hits,spoken,heard,at}=t,n=c.n,got=new Uint8Array(c.total),used=new Uint8Array(heard.length);
 let consumed=0,after=0,kinds=0;
 for(const [i,a,b] of hits){
  used.fill(1,a,b+1);
  if(i<n){consumed=Math.max(consumed,at[b]+1);if(!got[i])kinds++}else after+=b-a+1;
  got[i]=1;
 }
 // The shortest stretch that holds everything heard of the passage; repeats and
 // other pages before or after it are not held against the reader.
 let first=0,last=-1,seen=new Uint8Array(n),held=0,left=0;
 const own=hits.filter(h=>h[0]<n);
 for(const [i,,b] of own){
  if(!seen[i]++)held++;
  while(held===kinds){const [q,a]=own[left];if(last<0||b-a<last-first){first=a;last=b}left++;if(!--seen[q])held--}
 }
 const items=plan.verses.map((verse,k)=>{
  const start=c.starts[k],count=c.counts[k],missedWords=[];let matched=0;
  for(let i=start;i<start+count;i++)got[i]?matched++:missedWords.push(c.display[i]);
  return {verse,index:k+1,count,matched,first:!!got[start],status:matched===count?'matched':matched?'partial':'missing',missedWords};
 });
 for(const k of misplaced(c,hits)){items[k].misplaced=true;if(items[k].status==='matched')items[k].status='partial'}
 const begun=v=>v.first||v.matched>=2||(v.matched&&v.count<=2);
 const tail=c.counts.slice(c.verses).map((count,k)=>{const start=c.starts[c.verses+k];let matched=0;for(let i=start;i<start+count;i++)matched+=got[i];return {count,matched,first:!!got[start]}});
 const chain=[...items,...tail];
 let credited=0;
 items.forEach((item,k)=>{
  if(item.status!=='partial'||item.misplaced||!count80(item))return;
  let q=k+1;
  // A verse of a word or two can be lost to the recognizer altogether.
  while(chain[q]&&!chain[q].matched&&chain[q].count<=2)q++;
  if(!(chain[q]&&begun(chain[q]))&&!(boundary&&k===items.length-1))return;
  item.status='matched';item.acceptedPartial=true;credited+=item.count-item.matched;
 });
 const matched=items.reduce((a,v)=>a+v.matched,0),verified=items.filter(v=>v.status==='matched').length;
 // Speech of others: words inside the recitation that are nowhere in the passage.
 let foreign=0;
 for(let j=first;j<=last;j++)if(!used[j]&&!fits(c,heard[j],false))foreign++;
 const m=heard.length,rawPct=Math.round(100*matched/Math.max(n,1)),fit=used.reduce((a,b)=>a+b,0);
 return {consumed,pct:verified===items.length?100:Math.min(99,Math.round(100*(matched+credited)/Math.max(n,1))),rawPct,heardPct:rawPct,credited,items,purity:fit/Math.max(m,1),extra:m-fit,foreign:Math.max(0,foreign-(n-matched)),verified,total:items.length,matched,expected:n,actual:m,share:(fit-after)/Math.max(m-after,1)};
}
// A partial verse earns credit only after the next verse has actually begun.
function align(plan,raw,boundary=false,nextPlan){return measure(track(plan,raw,nextPlan),plan,boundary)}

/* ---- The verdict, and its true cause. ---- */
const CLEAR=.72;
function verseList(plan,items){
 const at=v=>plan.coords?.[v.index-1]?.s?plan.coords[v.index-1]:{s:0,a:v.index};
 // Verse numbers alone are ambiguous on a page that holds several surahs.
 const many=plan.start&&plan.start.s!==plan.end.s,out=[];
 for(let i=0,surah=0;i<items.length;){
  let j=i;const from=at(items[i]);
  while(items[j+1]?.index===items[j].index+1&&at(items[j+1]).s===from.s)j++;
  if(j===i+1)j=i;
  const name=many&&from.s!==surah&&root.QuranHelpers?root.QuranHelpers.surahName(from.s)+' ':'';
  surah=from.s;out.push(name+digits(from.a)+(j>i?'–'+digits(at(items[j]).a):''));i=j+1;
 }
 return (items.length>1?'الآيات ':'الآية ')+out.slice(0,6).join('، ')+(out.length>6?' وغيرها':'');
}
function shortfall(plan,a){
 const {items}=a,lastHeard=items.findLastIndex(v=>v.matched),gaps=items.slice(0,lastHeard).filter(v=>v.status!=='matched');
 const end=items[lastHeard],stopped=lastHeard<items.length-1||(end.status!=='matched'&&!end.misplaced&&!a.ended);
 const parts=[];
 if(stopped)parts.push((end.status==='matched'?'توقفت التلاوة بعد ':'توقفت التلاوة في أثناء ')+verseList(plan,[end])+' قبل إتمام الورد.');
 else if(end.status!=='matched')gaps.push(end);
 const missing=gaps.filter(v=>!v.matched),moved=gaps.filter(v=>v.misplaced),partial=gaps.filter(v=>v.matched&&!v.misplaced);
 if(missing.length)parts.push('لم تُسمع '+verseList(plan,missing)+'.');
 if(partial.length)parts.push('نقصت كلمات من '+verseList(plan,partial)+'.');
 if(moved.length)parts.push('قُرئت '+verseList(plan,moved)+' في غير موضعها من الترتيب.');
 return parts.join(' ');
}
function verify(plan,raw,confidence,allPlans,options={}){
 const t=track(plan,raw,options.nextPlan),a=measure(t,plan,options.boundary),c=options.wordConf?ownConfidence({confidence,wordConf:options.wordConf},t.spoken,a.consumed||t.spoken.length):Number(confidence)||0;
 a.ended=t.hits.some(h=>h[0]>=t.c.n-2);
 let status='unverified',match=null,complete=null,reason;
 const done=()=>{const {ended,share,...rest}=a;return {...rest,status,match,complete,confidence:c,reason}};
 if(!a.actual||!(options.letters>=3)){reason='لم تُسمع تلاوة كافية في التسجيل.';return done()}
 if(c<CLEAR){reason='الصوت غير واضح بما يكفي للتحقق. قرّب الجهاز وأعد التسميع في مكان أهدأ.';return done()}
 if(a.verified===a.total){
  complete=true;
  if(a.foreign<=Math.max(3,Math.floor(a.expected*.2))){status='complete';match=true;reason=a.credited?'احتُسبت الآيات التي سُمع منها ٨٠٪ فأكثر بعد الانتقال إلى ما بعدها.':'تعرّف المحرك على جميع كلمات الورد.'}
  else reason='سُمعت آيات الورد كلها، لكن معها كلامًا كثيرًا من غيره. أعد التسميع بعيدًا عن المتحدثين.';
  return done();
 }
 complete=false;
 // How much of what was said belongs to this passage, and how much of the passage was said.
 const mine=a.matched>=2&&(a.share>=.5||a.rawPct>=50||(a.rawPct>=(a.verified?15:30)&&nextBegins(t).some(v=>v.level>1)));
 if(mine&&(a.matched>=4||a.verified)){status='incomplete';match=true;reason=shortfall(plan,a);return done()}
 if(a.actual<4){complete=null;reason='لم يُسمع من الورد إلا كلمات قليلة. أعد التسميع من أوله.';return done()}
 const other=(allPlans||[]).filter(p=>p.id!==plan.id).map(p=>({plan:p,...align(p,raw)})).sort((x,y)=>(y.pct*y.purity)-(x.pct*x.purity))[0];
 if(other&&other.pct>=50&&other.purity>=.6){status='wrong';match=false;reason='التلاوة أقرب إلى '+other.plan.title+'، وليست من الورد المطلوب.'}
 else if(a.share<.35&&a.rawPct<=25&&c>=.85){status='wrong';match=false;reason='المسموع لا يطابق الورد المطلوب. تأكد من الموضع ثم أعد التسميع.'}
 else{complete=null;reason='اختلط ما سُمع من الورد بكلام أو آيات من غيره، فتعذّر التحقق. أعد تسميع الورد وحده بعيدًا عن المتحدثين.'}
 return done();
}

/* ---- Turning the page. ---- */
// Confidence of the page's own words when the engine gives it for each word.
function ownConfidence(snapshot,tokens,to,from=0){
 const w=snapshot.wordConf;
 if(!Array.isArray(w)||w.length!==tokens.length)return Number(snapshot.confidence)||0;
 let sum=0,size=0;
 for(let i=from;i<to;i++){sum+=(Number(w[i])||0)*tokens[i].length;size+=tokens[i].length}
 return size?sum/size:0;
}
// The first place where the words after the passage are clearly being read.
function nextBegins(t){
 const {c,hits,at}=t,runs=[];
 let run=null,own=-1;
 for(const [i,a,b] of hits){
  if(i<c.n){run=null;own=b;continue}
  if(!run||a-run.b>8||i<=run.at)runs.push(run={ref:i-c.n,a,own,n:0,weight:0,b});
  run.n++;run.weight+=c.weight[i];run.b=b;run.at=i;
 }
 return runs.map(r=>{
  const spread=r.b-r.a+1,single=r.ref===0&&c.counts[c.verses]===1;
  // A slip on the opening words of the next page still belongs to it.
  const from=Math.max(r.own+1,r.a-(r.ref<=3?r.ref:0));
  return {...r,level:r.ref>6||r.n*2<spread?0:r.n>=12?3:r.n>=4&&r.weight>=60?2:r.n>=2&&r.weight>=30||single?1:0,cut:from<t.at.length?at[from]:t.spoken.length};
 });
}
// The opening of the next page may resemble a verse of this one that is merely being repeated.
function echoes(t,run){
 const {c}=t,rows=[];
 for(let j=run.a;j<=run.b;j++){const row=fits(c,t.heard[j],false)||[],set=new Set();for(let r=0;r<row.length;r+=3)set.add(row[r]);rows.push(set)}
 for(let k=0;k<c.verses;k++){
  let line=new Uint16Array(c.counts[k]+1);
  for(const set of rows){const now=line.slice();for(let i=0;i<c.counts[k];i++)now[i+1]=Math.max(now[i],set.has(c.starts[k]+i)?line[i]+1:line[i+1]);line=now}
  if(line.at(-1)*4>=run.n*3)return true;
 }
 return false;
}
function closing(plan,snapshot,tokens,cut,nextPlan){
 const prefix=tokens.slice(0,cut).join(' ');
 return verify(plan,prefix,ownConfidence(snapshot,tokens,cut),[plan],{letters:snapshot.letters,boundary:true,nextPlan});
}
// Keep words spoken across the page boundary for the next face.
function splitPage(plan,snapshot,nextPlan){
 const tokens=words(snapshot.text);
 if(!tokens.length||!(snapshot.letters>=3))return null;
 const t=track(plan,snapshot.text,nextPlan),m=measure(t,plan),out=(cut,result)=>({result,consumed:cut,rest:tokens.slice(cut).join(' ')});
 for(const run of nextBegins(t)){
  if(!run.level)continue;
  if(ownConfidence(snapshot,tokens,t.at[run.b]+1,run.cut)<CLEAR)continue;
  const result=closing(plan,snapshot,tokens,run.cut,nextPlan),last=result.items.at(-1);
  // The weaker the page, the more of the next one it takes to leave it.
  const need=last.status==='matched'&&result.rawPct>=50?1:result.rawPct>=50?2:3;
  if(run.level<need||result.rawPct<25||(last.status!=='matched'&&echoes(t,run)))continue;
  if(result.status==='wrong')continue;
  return out(run.cut,result);
 }
 // The last word was read: no need to wait for the next page.
 // The verse before it must have been heard too: a refrain said twice looks like the last verse.
 const [before,last]=[m.items.at(-2),m.items.at(-1)];
 if(!m.consumed||last.matched<last.count||(before&&!before.matched)||m.rawPct<70)return null;
 const result=closing(plan,snapshot,tokens,m.consumed,nextPlan);
 return ['complete','incomplete'].includes(result.status)?out(m.consumed,result):null;
}
// The last page of the ward: every verse counts and the final one was read to its end.
function finished(plan,snapshot){
 const tokens=words(snapshot.text);
 if(!tokens.length||!(snapshot.letters>=3))return null;
 const t=track(plan,snapshot.text);
 let consumed=0;
 for(const [i,,b] of t.hits)if(i===t.c.n-1)consumed=t.at[b]+1;
 const next=nextBegins(t).find(r=>r.level);
 if(!consumed&&!next)return null;
 consumed=next?next.cut:measure(t,plan).consumed;
 const result=closing(plan,snapshot,tokens,consumed);
 return result.status==='complete'?{result,consumed}:null;
}
root.QuranMatch={norm,words,align,verify,splitPage,finished};
if(typeof module!=='undefined')module.exports=root.QuranMatch;
// Prepare the vocabulary before the first recitation, off the critical path.
if(root.document)(root.requestIdleCallback||(f=>setTimeout(f,1500)))(()=>vocabulary());
})(typeof self!=='undefined'?self:globalThis);
