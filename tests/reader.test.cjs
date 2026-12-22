const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
global.window=global;
require('../quran-data');
require('../quran-helpers');
require('../mushaf-index');
const S=require('../schedule');
const match=require('../quran-match');
const pages=S.cycle({hizbs:Array.from({length:60},(_,i)=>i+1)});
const material=p=>QuranHelpers.materializePlan(pages[p-1]);
test('all index targets are valid, odd hizbs line up with juz starts',()=>{
 const starts=fs.readFileSync(require.resolve('../reader-tools.js'),'utf8').match(/hizbStarts='([^']+)'/)[1].split(' ');
 assert.equal(new Set(starts).size,60);
 for(const [i,key] of starts.entries()){
   assert.ok(MUSHAF_INDEX[key]);
   if(!(i%2)){const a=S.parts[i/2][0].start;assert.equal(key,a.s+':'+a.a)}
 }
});
test('preserve the beginning of the next page, including after an invocation',()=>{
 for(const n of [1,2,61,120,382,502,582,603]){
  const plan=material(n),next=material(n+1).verses[0];
  const text='أعوذ بالله من الشيطان الرجيم '+plan.verses.join(' ')+' '+next;
  const split=match.splitPage(plan,{text,confidence:.99,letters:500});
  assert.equal(split?.result.status,'complete','page '+n);
  assert.equal(split.rest,match.norm(next));
 }
});
test('do not turn for low confidence or missing final verse',()=>{
 const plan=material(582);
 for(const [verses,confidence] of [[plan.verses,.3],[plan.verses.slice(0,-1),.98],[plan.verses.slice(-1),.99]])
   assert.equal(match.splitPage(plan,{text:verses.join(' '),confidence,letters:200}),null);
});

test('ordinary spelling of the dagger alif allows a turn without awarding missed verses',()=>{
 const plan=material(1);
 const text=plan.verses.slice(1).join(' ').replace(/\u0670/g,'ا');
 const split=match.splitPage(plan,{text,confidence:.96,letters:120});
 assert.equal(split.result.status,'incomplete');
 assert.equal(split.result.verified,6);
});

test('four out of five words count only once the next verse starts',()=>{
 const plan={verses:['نور علم صدق خير حب','فجر شمس قمر','بر بحر']};
 const raw='نور علم صدق خير';
 assert.equal(match.align(plan,raw).verified,0);
 assert.equal(match.align(plan,raw+' فجر').verified,1);
 assert.equal(match.align(plan,raw+' بر بحر').items[0].status,'partial');
 assert.equal(match.align(plan,'نور علم صدق فجر شمس قمر').items[0].status,'partial');
 const result=match.verify(plan,raw+' فجر شمس قمر بر بحر',.96,[plan],{letters:40});
 assert.equal(result.status,'complete');
 assert.equal(result.pct,100);
 assert.equal(result.rawPct,90);
 assert.equal(result.verified,3);
 assert.equal(match.verify(plan,raw+' فجر شمس قمر بر بحر',.3,[plan],{letters:40}).status,'unverified');
});
test('threshold uses exact word counts, not a rounded percent',()=>{
 const plan={verses:[Array(44).fill('نور').join(' '),'فجر']};
 assert.equal(match.align(plan,'نور '.repeat(35)+'فجر').items[0].status,'partial');
 assert.equal(match.align(plan,'نور '.repeat(36)+'فجر').items[0].status,'matched');
});
test('partial last verse waits for the next page and preserves the following words',()=>{
 const plan=material(1),last=match.words(plan.verses.at(-1));
 const prefix=plan.verses.slice(0,-1).join(' ')+' '+last.slice(0,-1).join(' ');
 const snapshot=text=>({text,confidence:.99,letters:300});
 assert.equal(match.splitPage(plan,snapshot(prefix)),null);
 assert.equal(match.splitPage(plan,snapshot(prefix+' كلمة')),null);
 const next=material(2).verses[0];
 const split=match.splitPage(plan,snapshot(prefix+' '+next));
 assert.equal(split?.result.status,'complete');
 assert.equal(split?.result.items.at(-1).acceptedPartial,true);
 assert.equal(split?.rest,match.norm(next));
});
