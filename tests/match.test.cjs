const {test}=require('node:test');
const assert=require('node:assert/strict');
global.window=global;
require('../quran-data');
require('../quran-helpers');
require('../mushaf-index');
const S=require('../schedule');
const match=require('../quran-match');
const pages=S.cycle({hizbs:Array.from({length:60},(_,i)=>i+1)});
const P=pages.map(p=>QuranHelpers.materializePlan(p));
// What the recognizer writes when it hears everything: bare Uthmani letters.
const model=v=>match.words(v.replace(/ؤ/g,'و').replace(/ئ/g,'ي'));
const heard=n=>P[n-1].verses.map(model);
const read=n=>heard(n).flat();
const verify=(n,text,options={})=>match.verify(P[n-1],Array.isArray(text)?text.join(' '):text,options.c??.95,[P[n-1]],{letters:500,boundary:true,...options});
const split=(n,text,extra={},next=P[n])=>match.splitPage(P[n-1],{text:text.join(' '),confidence:.95,letters:500,...extra},next);
const some=Array.from({length:61},(_,i)=>i*10+2).filter(n=>n<604);

test('flawless recitation in the model spelling completes every page',()=>{
 assert.deepEqual(P.map((_,i)=>i+1).filter(n=>verify(n,read(n)).pct!==100||verify(n,read(n)).status!=='complete'),[]);
});
test('ordinary and Uthmani spelling are both heard',()=>{
 const one=(verse,text)=>match.align({verses:[verse]},text).matched===match.words(verse).length;
 const v=QURAN.verses;
 assert.ok(one(v['2:3'],'الذين يؤمنون بالغيب ويقيمون الصلاة ومما رزقناهم ينفقون'));
 assert.ok(one(v['2:3'],'الذين يومنون بالغيب ويقيمون الصلوه ومما رزقنهم ينفقون'));
 assert.ok(one(v['2:104'],'يا أيها الذين آمنوا لا تقولوا راعنا وقولوا انظرنا واسمعوا وللكافرين عذاب أليم'));
 assert.ok(one(v['92:1'],'والليل إذا يغشى'));
 assert.ok(one(v['53:37'],'وإبراهيم الذي وفى'));
 assert.ok(one(v['53:37'],'وابرهيم الذي وفي'));
 assert.ok(one(v['1:2'],'الحمد لله رب العلمين'));
});
test('norm and words keep their meaning for the other files',()=>{
 assert.equal(match.norm('المُؤۡمِنُونَ'),'المءمنون');
 assert.deepEqual(match.words(' ٱلصَّلَوٰةَ  ۖ على '),['الصلوه','علي']);
});
test('a slip of the recognizer passes, another word of the Quran does not',()=>{
 const plan={verses:['قُلۡ هُوَ ٱللَّهُ أَحَدٌ','ٱللَّهُ ٱلصَّمَدُ']};
 assert.equal(match.align(plan,'قل هو الله احد الله الصبد').verified,2);
 assert.equal(match.align(plan,'قل هو الله احد الله ال صمد').verified,2);
 assert.equal(match.align(plan,'قل هو اللهاحد الله الصمد').verified,2);
 assert.deepEqual(match.align(plan,'قال هو الله احد الله الصمد').items[0].missedWords,['قُلۡ']);
 for(const [verse,other] of [['إِنَّ رَبَّكَ','انا ربك'],['سَوۡفَ يَعۡلَمُونَ','سوف تعلمون'],['قَالُواْ رَبَّنَا','قال ربنا']])
  assert.equal(match.align({verses:[verse]},other).verified,0,other);
});
test('a random word of the Quran in place of a word is never heard as it',()=>{
 const all=some.flatMap(read);let k=1,wrong=0;
 for(let q=0;q<1500;q++){
  k=(k*48271)%2147483647;const n=some[k%some.length],w=read(n),i=(k>>5)%w.length,other=all[(k>>3)%all.length];
  if(w[i]===other)continue;
  w[i]=other;const a=match.align(P[n-1],w.join(' '));if(a.matched===a.expected)wrong++;
 }
 assert.ok(wrong<=3,wrong+' accepted');
});
test('80% of any verse is credited in full after moving on, and the unheard words are reported',()=>{
 for(const n of some){
  const v=heard(n),k=v.findIndex((x,i)=>x.length>=5&&i<v.length-1);if(k<0)continue;
  const drop=Math.floor(v[k].length/5),cut=v[k].slice(0,v[k].length-drop);
  const a=verify(n,[...v.slice(0,k),cut,...v.slice(k+1)].flat());
  assert.equal(a.status,'complete','page '+n);assert.equal(a.pct,100);assert.ok(a.heardPct<100||a.expected>200);
  assert.equal(a.items[k].missedWords.length,drop);
  assert.ok(P[n-1].verses[k].endsWith(a.items[k].missedWords.at(-1)));
 }
});
test('the last verse is credited by finishing, or by the next page, not before',()=>{
 const plan=P[47],w=read(48),cut=w.slice(0,Math.ceil(w.length*.8));
 assert.equal(match.verify(plan,cut.join(' '),.95,[plan],{letters:500}).status,'incomplete');
 assert.equal(match.verify(plan,cut.join(' '),.95,[plan],{letters:500,boundary:true}).status,'complete');
 assert.equal(match.verify(plan,cut.slice(0,-1).join(' '),.95,[plan],{letters:500,boundary:true}).status,'incomplete');
 assert.equal(split(48,cut),null);
 assert.equal(split(48,[...cut,...read(49).slice(0,8)]).result.status,'complete');
});
test('a misheard last word turns the page once the next has begun, keeping all its words',()=>{
 for(const n of some){
  const w=read(n),next=read(n+1).slice(0,8);w[w.length-1]='كلممم';
  assert.equal(split(n,w),null,'page '+n);
  const s=split(n,[...w,...next]);
  assert.ok(s,'page '+n);assert.equal(s.rest,next.join(' '));assert.equal(s.consumed,w.length);
  next[0]='ضظغ';
  assert.equal(split(n,[...w,...next])?.rest,next.join(' '),'slip on both sides, page '+n);
 }
});
test('no early turn at any pause, nor while repeating verses',()=>{
 for(const n of [2,10,48,301,369,532,582,601]){
  const w=read(n),twice=heard(n).slice(0,-1).flatMap(v=>[...v,...v]);
  for(let k=1;k<w.length;k++)assert.equal(split(n,w.slice(0,k)),null,n+' word '+k);
  for(let k=1;k<=twice.length;k+=2)assert.equal(split(n,twice.slice(0,k)),null,n+' repeating, word '+k);
 }
});
test('one or two chance words of the next page do not leave a page mostly unread',()=>{
 for(const n of some)assert.equal(split(n,[...read(n).slice(0,Math.floor(read(n).length*.3)),...read(n+1).slice(0,2)]),null,'page '+n);
});
test('repeating, correcting and going past the end stay complete',()=>{
 for(const n of some){
  const v=heard(n),w=v.flat();
  assert.equal(verify(n,[...w,...w]).status,'complete','page twice '+n);
  assert.equal(verify(n,v.flatMap(x=>[...x,...x])).status,'complete','verses twice '+n);
  assert.equal(verify(n,v.flatMap(x=>[...x.slice(0,Math.ceil(x.length/2)),...x])).status,'complete','restarts '+n);
  assert.equal(verify(n,[...w,...read(n+1),...(n<603?read(n+2):[])]).status,'complete','past the end '+n);
  assert.equal(verify(n,[...read(n-1),...w]).status,'complete','page before '+n);
  assert.equal(verify(n,'أعوذ بالله من الشيطان الرجيم بسم الله الرحمن الرحيم '+w.join(' ')+' صدق الله العظيم').status,'complete','formulas '+n);
 }
});
test('a skipped verse, another page or a talker is never complete',()=>{
 for(const n of some){
  const v=heard(n),k=Math.floor(v.length/2);
  if(v.length>2){const r=verify(n,v.filter((_,i)=>i!==k).flat());assert.equal(r.status,'incomplete');assert.match(r.reason,/لم تُسمع|نقصت/)}
  assert.equal(verify(n,read((n+300)%604+1)).status,'wrong','page '+n);
  const others=read((n+200)%604+1);
  assert.equal(verify(n,v.flat().flatMap((x,i)=>i%2?[x,others[i%others.length]]:[x])).status,'unverified','talker '+n);
 }
});
test('verses must come in order, but a forgotten verse may be recovered',()=>{
 for(const n of some){
  const v=heard(n);if(v.length<5)continue;
  assert.notEqual(verify(n,v.slice().reverse().flat()).status,'complete','reversed '+n);
  // 1 2 4, then back to 3 and on.
  assert.equal(verify(n,[...v.slice(0,2),v[3],...v.slice(2)].flat()).status,'complete','recovered '+n);
 }
 const v=heard(2),r=verify(2,[v[0],v[1],v[3],v[2],v[4]].flat());
 assert.equal(r.status,'incomplete');assert.match(r.reason,/غير موضعها/);
});
test('reasons state the true cause',()=>{
 const w=read(48);
 const stop=verify(48,w.slice(0,60),{boundary:false});
 assert.equal(stop.status,'incomplete');assert.equal(stop.reason,'توقفت التلاوة في أثناء الآية ٢٨٢ قبل إتمام الورد.');
 assert.equal(verify(2,heard(2).slice(0,2).flat()).reason,'توقفت التلاوة بعد الآية ٢ قبل إتمام الورد.');
 assert.equal(verify(2,heard(2).filter((_,i)=>i!==2).flat()).reason,'لم تُسمع الآية ٣.');
 assert.match(verify(2,read(2),{c:.4}).reason,/غير واضح/);
 assert.match(verify(2,read(300)).reason,/لا يطابق/);
 assert.match(verify(2,'').reason,/لم تُسمع تلاوة/);
 assert.match(verify(604,heard(604).filter((_,i)=>i!==5).flat()).reason,/الفلق ٢/);
});
test('confidence is judged on the words of the page itself',()=>{
 const w=read(2),next=read(3).slice(0,8),conf=[...w.map(()=>.95),...next.map(()=>.2)];
 assert.equal(split(2,[...w,...next],{confidence:.5,wordConf:conf}).result.status,'complete');
 assert.equal(split(2,[...w,...next],{confidence:.5}),null);
 // A noisy page does not hold back a clear one after it, and is not approved.
 const noisy=split(2,[...w,...next],{confidence:.8,wordConf:[...w.map(()=>.4),...next.map(()=>.95)]});
 assert.equal(noisy.result.status,'unverified');assert.match(noisy.result.reason,/غير واضح/);
 assert.equal(noisy.rest,next.join(' '));
});
test('the last page finishes by itself only when read to its end',()=>{
 for(const n of [2,48,582,604]){
  const w=read(n),snap=t=>({text:t.join(' '),confidence:.95,letters:500});
  for(let k=1;k<w.length;k++)assert.equal(match.finished(P[n-1],snap(w.slice(0,k))),null,n+' word '+k);
  const end=match.finished(P[n-1],snap([...w,'صدق','الله','العظيم']));
  assert.equal(end.result.status,'complete');assert.equal(end.consumed,w.length);
  assert.equal(match.finished(P[n-1],{...snap(w),confidence:.4}),null);
 }
 assert.equal(match.finished(P[1],{text:heard(2).slice(1).flat().join(' '),confidence:.95,letters:500}),null);
});
test('a streamed ward of several pages keeps every page and every word',()=>{
 const from=580,to=584,all=[];
 for(let n=from;n<=to;n++){const w=read(n);w[w.length-1]=n===to?w.at(-1):'كلممم';all.push(...w)}
 let page=from,offset=0;const seen=[];
 for(let k=7;k<all.length+7;k+=7){
  for(let s;page<to&&(s=split(page,all.slice(offset,k)));){seen.push([page,s.result.rawPct>=95]);offset+=s.consumed;page++}
 }
 assert.deepEqual(seen,[580,581,582,583].map(n=>[n,true]));
 assert.equal(offset,[580,581,582,583].reduce((a,n)=>a+read(n).length,0));
});
test('fast enough for every live update',()=>{
 const text=[100,101,102,103,104,105,106,107,108,109,110,111].flatMap(read).slice(0,1500);
 match.align(P[99],text.join(' '));
 const start=performance.now();
 for(let i=0;i<20;i++)match.align(P[99],text.join(' ')+' كلمة'+'ا'.repeat(i+1));
 const each=(performance.now()-start)/20;
 assert.ok(each<60,each+' ms'); // about 6 ms on a desktop; the wide margin is for busy machines
});
