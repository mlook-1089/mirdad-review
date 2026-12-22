const test=require('node:test');
const assert=require('node:assert/strict');
global.window=global;
require('../quran-data');
require('../quran-helpers');
require('../mushaf-index');
const S=require('../schedule');
test('daily range keeps both endpoints after partial and full completion',()=>{
  const date='2026-12-22';
  const s={plans:[{start:date,parts:[26],days:[2],count:20}],log:{[date]:{}}};
  const label=()=>QuranHelpers.dailyRange(S.status(s,date).pages);
  const expected='من الأحقاف ١ إلى الذاريات ٣٠';
  assert.equal(label(),expected);
  for(const page of S.status(s,date).pages){
    s.log[date][page.page]={status:'complete'};
    assert.equal(label(),expected);
  }
  assert.equal(S.status(s,date).todo.length,0);
});
test('disjoint parts are labeled separately',()=>{
  const pages=[S.parts[0].at(-1),S.parts[29][0]];
  assert.match(QuranHelpers.dailyRange(pages),/، ثم من النبإ ١/);
});
