'use strict';
delete process.env.DATABASE_URL; delete process.env.VERCEL;
const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const handler=require('../api/portal'), S=require('../schedule');

test('admin: class CRUD, roster import, move and delete',async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mirdad-admin-'));
  process.env.MIRDAD_DB=path.join(dir,'test.db');
  process.env.MIRDAD_AUTH='x'.repeat(32)+'.41920';
  const date=S.today();

  const call=async(role,action,body={},cookie='')=>{
    const res={setHeader(k,v){if(k==='Set-Cookie')this.cookie=v.split(';')[0]},writeHead(n){this.status=n},end(str){this.out=JSON.parse(str)}};
    await handler({method:'POST',headers:{'x-mirdad':'1','content-type':'application/json',cookie},body:{role,action,...body}},res);
    return res;
  };
  const t=(await call('teacher','login',{code:'41920'})).cookie;
  const admin=(action,body)=>call('teacher',action,body,t);

  // Create a class
  const c1=await admin('classCreate',{name:'حلقة ابن كثير'});
  assert.equal(c1.status,200);
  assert.equal(c1.out.classes.length,1);
  assert.equal(c1.out.classes[0].name,'حلقة ابن كثير');

  // Duplicate class name is rejected
  assert.equal((await admin('classCreate',{name:'حلقة ابن كثير'})).status,409);

  // Rename
  const c2=await admin('classRename',{classId:c1.out.classes[0].id,name:'حلقة نافع'});
  assert.equal(c2.status,200);
  assert.equal(c2.out.classes[0].name,'حلقة نافع');

  // Import roster: creates classes and students with unique codes
  const imp=await admin('importRoster',{rows:[
    {name:'عبدالله',className:'حلقة نافع',hizbsMemorized:[1,2,3,4,10]},
    {name:'أحمد',className:'حلقة عاصم',hizbsMemorized:[1,2,3]},
    {name:'',className:'حلقة عاصم'}, // error row
    {name:'عبدالله',className:'حلقة نافع'}, // duplicate of the first row
    {name:'فيصل',className:'حلقة جديدة',hizbsMemorized:[1,99]} // hizb out of range
  ]});
  assert.equal(imp.status,200);
  assert.equal(imp.out.summary.added,2,'two valid new rows');
  assert.equal(imp.out.summary.duplicates,1,'one duplicate row');
  assert.equal(imp.out.summary.errors.length,2,'two error rows');
  assert.equal(imp.out.classes.length,2,'two classes total (ابن كثير renamed to نافع, عاصم created)');
  assert.equal(imp.out.createdCodes.length,2);
  imp.out.createdCodes.forEach(c=>assert.match(c.code,/^\d{5}$/));
  // Codes are unique
  assert.notEqual(imp.out.createdCodes[0].code,imp.out.createdCodes[1].code);

  // Imported students can log in with their code
  const abd=imp.out.createdCodes.find(c=>c.name==='عبدالله');
  const st=await call('student','login',{code:abd.code});
  assert.equal(st.status,200);
  assert.equal(st.out.students[0].name,'عبدالله');

  // Move student to a different class
  const otherClass=imp.out.classes.find(c=>c.name==='حلقة عاصم');
  const mv=await admin('moveStudent',{id:abd.id,classId:otherClass.id});
  assert.equal(mv.status,200);
  assert.equal(mv.out.students.find(s=>s.id===abd.id).classId,otherClass.id);

  // Delete the class — students detach but stay
  const nafiClass=imp.out.classes.find(c=>c.name==='حلقة نافع');
  const del=await admin('classDelete',{classId:nafiClass.id});
  assert.equal(del.status,200);
  assert.equal(del.out.classes.find(c=>c.id===nafiClass.id),undefined,'class is gone');
  assert.equal(del.out.students.length,2,'students are kept');

  // Delete a student — gone entirely
  const d2=await admin('delete',{id:abd.id});
  assert.equal(d2.status,200);
  assert.equal(d2.out.students.length,1);
  // The deleted student's code is invalidated
  assert.equal((await call('student','login',{code:abd.code})).status,401);

  fs.unlinkSync(process.env.MIRDAD_DB);fs.rmdirSync(dir);
});
