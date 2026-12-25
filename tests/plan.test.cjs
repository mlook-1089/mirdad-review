delete process.env.DATABASE_URL; delete process.env.VERCEL;
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const handler=require('../api/portal'), S=require('../schedule');
require('../hifz-data.js');
const H=require('../hifz-engine.js');
const date=S.today(),at=n=>S.shift(date,n);
const row=(d,a,b,j=null,ra=null,rb=null,rj=null)=>[d,a,b,j,ra,rb,rj];
const drawing=(days,extra)=>({title:'خطة الأسبوع',amount:1,reviewAmount:null,days,form:null,...extra});
const mulk=H.idxOf(67,1);

test('daily portions cover the range once, in order, and reach matches them',()=>{
  for(const amount of [.25,.5,1,1.5,2]){
    const list=H.memorize({amount,from:0,to:H.TOT-1,desc:false},9999);
    assert.equal(list[0].a,0);assert.equal(list.at(-1).b,H.TOT-1);
    list.forEach((p,i)=>{assert.ok(p.a<=p.b);if(i)assert.equal(p.a,list[i-1].b+1)});
    assert.equal(H.reach({amount,from:mulk,desc:false},7),H.memorize({amount,from:mulk,to:H.TOT-1,desc:false})[6].b);
  }
});
test('walking up the mushaf reads each surah forwards and covers every verse once',()=>{
  const seen=[];
  for(const {a,b,j} of H.memorize({amount:1,from:H.idxOf(114,1),to:H.surahEnd(H.idxOf(78,1)),desc:true}))
    for(const [x,y] of j==null?[[a,b]]:[[a,H.surahEnd(a)],[j,b]])for(let i=x;i<=y;i++)seen.push(i);
  assert.equal(new Set(seen).size,seen.length);
  assert.deepEqual([...seen].sort((a,b)=>a-b),Array.from({length:H.TOT-H.idxOf(78,1)},(_,i)=>H.idxOf(78,1)+i));
});
test('review starts again from its first verse',()=>{
  const list=H.reviewFor({amount:3,from:mulk,to:H.idxOf(68,52),desc:false},6);
  assert.equal(list.length,6);assert.equal(list[0].a,mulk);
  assert.ok(list.slice(1).some(p=>p.a===mulk));
});
test('a drawn day becomes pages, with one stretch for a shared page',()=>{
  const plan={start:date,days:[0],drawing:drawing([
    row(date,mulk,H.idxOf(67,12)),
    row(at(1),mulk,H.idxOf(67,12),null,H.idxOf(67,13),H.idxOf(68,16)),
    row(at(2),H.idxOf(114,1),H.idxOf(112,4),H.idxOf(112,1))
  ])};
  const [first]=S.assignment(plan,date);
  assert.deepEqual([first.page,first.start,first.end,first.kind],[562,{s:67,a:1},{s:67,a:12},'hifz']);
  const both=S.assignment(plan,at(1));
  assert.equal(new Set(both.map(v=>v.page)).size,both.length);
  assert.deepEqual(both.at(-1).end,{s:68,a:16});
  const joined=S.assignment(plan,at(2));
  assert.equal(joined.length,1);
  assert.deepEqual([joined[0].page,joined[0].start,joined[0].end],[604,{s:112,a:1},{s:114,a:6}]);
  assert.deepEqual(S.assignment(plan,at(3)),[]);
  assert.equal(S.upcoming({plans:[plan],log:{}},at(2)),null);
  assert.equal(S.upcoming({plans:[plan],log:{}},date).date,at(1));
});
test('drawings with broken days or portions are refused',()=>{
  const ok=row(date,0,6);
  assert.ok(S.validDrawing(drawing([ok])));
  for(const days of [[],[ok,ok],[row(at(1),0,6),ok],[row('2026-02-30',0,6)],[row(date,6,0)],[row(date,0,6236)],[row(date,0,6.5)],
    [row(date,mulk,H.idxOf(68,5),H.idxOf(68,1))],[row(date,0,6,null,5)],[ok.slice(0,4)]])
    assert.ok(!S.validDrawing(drawing(days)),JSON.stringify(days));
  for(const extra of [{title:''},{amount:0},{amount:'1'},{reviewAmount:-1}])assert.ok(!S.validDrawing(drawing([ok],extra)));
  assert.ok(!S.validDrawing(null));
});
test('drawing a plan: teacher only, becomes the ward, keeps recited days',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mirdad-'));
  process.env.MIRDAD_DB=path.join(dir,'test.db');
  process.env.MIRDAD_AUTH='x'.repeat(32)+'.41920';
  const call=async(role,action,body={},cookie='')=>{
    const res={setHeader(k,v){if(k==='Set-Cookie')this.cookie=v.split(';')[0]},writeHead(n){this.status=n},end(str){this.out=JSON.parse(str)}};
    await handler({method:'POST',headers:{'x-mirdad':'1','content-type':'application/json',cookie},body:{role,action,...body}},res);
    return res;
  };
  const t=(await call('teacher','login',{code:'41920'})).cookie;
  const admin=(action,body)=>call('teacher',action,body,t);
  assert.equal((await admin('create',{name:' '})).status,400);
  const made=await admin('create',{name:' سعد '});
  assert.equal(made.status,200);assert.match(made.out.code,/^\d{5}$/);
  const {id,name,plans}=made.out.students[0];
  assert.equal(name,'سعد');assert.deepEqual(plans,[]);
  const me=(await call('student','login',{code:made.out.code})).cookie;
  const load=async()=>(await call('student','load',{},me)).out.students[0];
  // no plan yet, so nothing can be recorded
  assert.equal((await call('student','record',{id,page:1,date,plan:'x',status:'complete',pct:100},me)).status,400);

  const week=drawing([row(date,mulk,H.idxOf(67,12)),row(at(1),H.idxOf(67,13),H.idxOf(67,26)),row(at(2),H.idxOf(67,27),H.idxOf(68,16))]);
  assert.equal((await call('student','draw',{id,drawing:week},me)).status,403);
  assert.equal((await admin('draw',{id:'none',drawing:week})).status,404);
  assert.equal((await admin('draw',{id,drawing:drawing([row(date,6,0)])})).status,400);
  assert.equal((await admin('draw',{id,drawing:drawing([row(at(-1),0,6)])})).status,400);
  assert.equal((await admin('draw',{id,drawing:{...week,form:{x:'y'.repeat(1200)}}})).status,400);
  const drew=await admin('draw',{id,drawing:week});
  assert.equal(drew.status,200);assert.equal(drew.out.code,undefined);
  let s=await load();
  assert.equal(s.plans.length,1);assert.equal(s.plans[0].start,date);assert.equal(s.plans[0].drawing.title,'خطة الأسبوع');
  const first=s.plans[0].id;
  assert.deepEqual(S.status(s,date).pages.map(v=>v.page),[562]);
  const record=(page,plan)=>call('student','record',{id,page,date,plan,status:'complete',pct:100},me);
  assert.equal((await record(563,first)).status,409);
  assert.equal((await record(562,first)).status,200);
  assert.equal(S.status(await load(),date).state,'complete');

  // today was recited, so a new drawing takes over from tomorrow
  assert.equal((await admin('draw',{id,drawing:drawing([row(date,0,6)])})).status,400);
  const next=drawing([row(date,0,6),row(at(1),0,6)],{title:'خطة أسبوعين'});
  assert.equal((await admin('draw',{id,drawing:next})).status,200);
  s=await load();
  assert.deepEqual(s.plans.map(p=>p.start),[date,at(1)]);
  assert.equal(s.plans[0].id,first);
  assert.equal(S.status(s,date).state,'complete');
  assert.deepEqual(S.status(s,at(1)).pages.map(v=>v.page),[1]);
  assert.deepEqual(S.status(s,at(2)).pages,[]);
  // drawing again replaces the plan that had not started
  assert.equal((await admin('draw',{id,drawing:drawing([row(at(3),0,6)])})).status,200);
  assert.deepEqual((await load()).plans.map(p=>p.start),[date,at(3)]);

  // editing the account leaves the plan and the code alone
  assert.equal((await admin('edit',{id,name:'سعد',hizbsMemorized:[61]})).status,400);
  assert.equal((await admin('edit',{id,name:'سعد',classId:'none'})).status,404);
  assert.equal((await call('student','edit',{id,name:'x'},me)).status,403);
  const cls=(await admin('classCreate',{name:'حلقة نافع'})).out.classes[0].id;
  const edited=await admin('edit',{id,name:'سعد بن علي',classId:cls,hizbsMemorized:[60]});
  assert.equal(edited.status,200);assert.equal(edited.out.code,undefined);
  s=await load();
  assert.equal(s.name,'سعد بن علي');assert.equal(s.circle,'حلقة نافع');assert.equal(s.plans.length,2);
});
