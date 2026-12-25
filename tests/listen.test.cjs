const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
global.window=global;
require('../quran-data');
const reciters=['husary','muallim','minshawy','alafasy'];
const data=Object.fromEntries(reciters.map(id=>[id,JSON.parse(fs.readFileSync(require.resolve('../words-'+id+'.json'),'utf8'))]));
test('every reciter has a time for every word of every ayah',()=>{
 for(const id of reciters){
  assert.equal(data[id].length,114);
  let words=0;
  for(const [i,sura] of data[id].entries()){
   assert.equal(sura.length,QURAN.surahs[i].verses,id+' '+(i+1));
   for(const [j,flat] of sura.entries()){
    const at=id+' '+(i+1)+':'+(j+1);
    assert.equal(flat.length,data.husary[i][j].length,at);
    let t=0;
    for(let k=0;k<flat.length;k+=2){
     assert.ok(flat[k+1]>=8,at+' word '+k/2);
     assert.ok(t+flat[k]>=0,at);
     t+=flat[k]+flat[k+1];words++;
    }
   }
  }
  assert.equal(words,77432,id);
 }
});
test('words that the mushaf writes together or apart keep their own count',()=>{
 const count=(s,a)=>data.husary[s-1][a-1].length/2;
 // The hizb sign of 2:26 is not a word; 37:130 joins إل ياسين; 2:181 splits بعد ما.
 assert.equal(count(2,26),39);assert.equal(count(37,130),3);assert.equal(count(2,181),14);assert.equal(count(1,1),4);
});
test('the reciters offered are the ones that have word times',()=>{
 const source=fs.readFileSync(require.resolve('../listen.js'),'utf8');
 for(const id of reciters)assert.match(source,new RegExp('\\b'+id+":\\['"));
});
