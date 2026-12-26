delete process.env.DATABASE_URL; delete process.env.VERCEL;
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const handler=require('../api/portal'), S=require('../schedule');
const date=S.today(),plan={hizbs:[1,60],days:[0,1,2,3,4,5,6],count:2,start:date};
test('604 pages, every verse exactly once',()=>{
 const pages=S.cycle({hizbs:Array.from({length:60},(_,i)=>i+1)});
 assert.equal(pages.length,604);
 const keys=Object.keys(global.MUSHAF_INDEX);
 const pos=v=>keys.indexOf(v.s+':'+v.a);
 let index=0;
 for(const hz of S.hizbs) for(const v of hz){
   assert.equal(pos(v.start),index);index=pos(v.end)+1;
 }
 assert.equal(index,6236);
 assert.equal(S.hizbs[6][0].start.a,93);
});
test('non-contiguous selections, rest days, short final day and restart',()=>{
 const p={...plan,hizbs:[1,2,59,60],start:'2026-12-20',days:[0,2],count:20};
 assert.equal(S.assignment(p,'2026-12-21').length,0);
 assert.deepEqual(S.assignment(p,'2026-12-22').slice(0,2).map(v=>v.page),[21,582]);
 assert.equal(S.assignment(p,'2026-12-27').length,4);
 assert.equal(S.assignment(p,'2026-12-29')[0].page,1);
 assert.equal(S.today(Date.parse('2026-12-20T21:00:00Z')),'2026-12-21');
});
test('only scheduled days without attempts are missed',()=>{
 const start=S.shift(date,-2),s={plans:[{...plan,start}],log:{}};
 assert.equal(S.status(s,start).state,'missed');
 assert.equal(S.status(s,date).state,'pending');
 s.log[start]={1:{status:'unverified'}};
 assert.equal(S.status(s,start).state,'attempt');
 s.log[start][1].status='complete';
 assert.equal(S.status(s,start).state,'partial');
});
test('independent accounts, authorization, revision, record and revocation',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mirdad-'));
 process.env.MIRDAD_DB=path.join(dir,'test.db');
 process.env.MIRDAD_AUTH='x'.repeat(32)+'.41920';
 const call=async(role,action,body={},cookie='')=>{
   const res={setHeader(k,v){if(k==='Set-Cookie')this.cookie=v.split(';')[0]},writeHead(n){this.status=n},end(str){this.out=JSON.parse(str)}};
   await handler({method:'POST',headers:{'x-mirdad':'1','content-type':'application/json',cookie},body:{role,action,...body}},res);
   return res;
 };
 const t=(await call('teacher','login',{code:'41920'})).cookie;
 assert.ok(t);
 assert.equal((await call('teacher','login',{code:'419200'})).status,400);
 const admin=(action,body)=>call('teacher',action,body,t);
 assert.equal((await admin('create',{name:'a',plan:{...plan,days:[]}})).status,400);
 const a=await admin('create',{name:'a',plan});
 assert.equal(a.status,200);
 const b=await admin('create',{name:'b',plan});
 assert.match(a.out.code,/^\d{5}$/);assert.notEqual(a.out.code,b.out.code);assert.notEqual(a.out.code,'41920');
 const student=await call('student','login',{code:a.out.code});
 assert.equal(student.out.students.length,1);
 const s=student.out.students[0];
 assert.ok(!s.secret);
 assert.equal((await call('teacher','load',{},student.cookie)).status,401);
 const record={id:s.id,page:1,date,plan:s.plans[0].id,status:'complete',pct:100};
 const submit=body=>call('student','record',{...record,...body},student.cookie);
 assert.equal((await submit({id:b.out.students[1].id})).status,403);
 assert.equal((await submit({page:32})).status,409);
 assert.equal((await submit({})).status,200);
 assert.equal((await submit({status:'incomplete',pct:52})).out.students[0].log[date][1].status,'complete');
 assert.equal((await admin('plan',{id:s.id,name:s.name,plan})).status,409);
 assert.equal((await admin('plan',{id:s.id,name:s.name,plan:{...plan,start:S.shift(date,1)}})).out.students[0].plans.length,2);
 await admin('reset',{id:s.id});
 assert.equal((await submit({})).status,401);
 assert.equal((await call('student','login',{code:a.out.code})).status,401);
 // A shorter code is valid only for the student whose stored digest matches.
 const data=JSON.parse(fs.readFileSync(process.env.MIRDAD_DB));
 const account=data.students.find(row=>row.id===s.id);
 const code='6472';
 account.secret='v2:'+require('node:crypto').createHmac('sha256','x'.repeat(32)).update('student:'+code).digest('hex');
 fs.writeFileSync(process.env.MIRDAD_DB,JSON.stringify(data));
 const short=await call('student','login',{code});
 assert.equal(short.status,200);
 assert.deepEqual(short.out.students.map(v=>v.id),[s.id]);
 assert.equal((await call('student','login',{code:'6473'})).status,401);
 assert.equal((await call('student','login',{code:'647'})).status,400);
 assert.equal((await call('teacher','login',{code})).status,400);
 assert.equal((await call('student','login',{code:b.out.code})).status,200);
 await admin('reset',{id:s.id});
 assert.equal((await call('student','load',{},short.cookie)).status,401);
 assert.equal((await call('student','login',{code})).status,401);
 fs.unlinkSync(process.env.MIRDAD_DB);fs.rmdirSync(dir);
});
