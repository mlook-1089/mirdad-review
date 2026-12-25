const test=require('node:test');
const assert=require('node:assert/strict');
global.window=global;
require('../quran-data');
require('../quran-helpers');
require('../mushaf-index');
const S=require('../schedule');
test('daily range keeps both endpoints after partial and full completion',()=>{
  const date='2026-12-22';
  const s={plans:[{start:date,hizbs:[51,52],days:[2],count:20}],log:{[date]:{}}};
  const label=()=>QuranHelpers.dailyRange(S.status(s,date).pages);
  const expected='من الأحقاف ١ إلى الذاريات ٣٠';
  assert.equal(label(),expected);
  for(const page of S.status(s,date).pages){
    s.log[date][page.page]={status:'complete'};
    assert.equal(label(),expected);
  }
  assert.equal(S.status(s,date).todo.length,0);
});
test('disjoint hizbs are labeled separately',()=>{
  const pages=[S.hizbs[1].at(-1),S.hizbs[58][0]];
  assert.match(QuranHelpers.dailyRange(pages),/، ثم من النبإ ١/);
});
test('a free passage starts and ends at the chosen ayahs and covers every ayah once',()=>{
  const start={s:2,a:255},end={s:3,a:20};
  const pages=S.passage(start,end);
  assert.deepEqual(pages[0].start,start);
  assert.deepEqual(pages.at(-1).end,end);
  assert.deepEqual(pages.flatMap(v=>QuranHelpers.rangeVerses(v.start,v.end)),QuranHelpers.rangeVerses(start,end));
  assert.deepEqual(S.passage(start,start),[{page:MUSHAF_INDEX['2:255'],start,end:start}]);
  assert.equal(S.passage({s:1,a:1},{s:114,a:6}).length,604);
  // Cutting a passage must not change the pages used by the daily plan.
  assert.notDeepEqual(S.cycle({hizbs:Array.from({length:60},(_,i)=>i+1)})[pages[0].page-1].start,start);
});
