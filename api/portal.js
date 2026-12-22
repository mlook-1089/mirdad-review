'use strict';
const {randomBytes,randomInt,createHash,createHmac,timingSafeEqual}=require('node:crypto');
const fs=require('node:fs');
global.window={};
require('../mushaf-index');
global.MUSHAF_INDEX=global.window.MUSHAF_INDEX;
delete global.window;
const S=require('../schedule');
const random=()=>randomBytes(12).toString('base64url');
const hash=s=>createHash('sha256').update(s).digest('hex');
const equal=(a,b)=>timingSafeEqual(Buffer.from(hash(a)),Buffer.from(hash(b)));
function check(ok,message='لا تملك صلاحية هذا الإجراء.',code=403){
  if(!ok)throw Object.assign(Error(message),{http:code});
}
const empty=()=>({students:[]});
async function read(filter,body,conn){
  if(!process.env.VERCEL&&!process.env.DATABASE_URL&&process.env.MIRDAD_DB){
    const path=process.env.MIRDAD_DB;
    const raw=fs.existsSync(path)?fs.readFileSync(path,'utf8'):'';
    return {data:raw?JSON.parse(raw):empty(),save(data){
      check((fs.existsSync(path)?fs.readFileSync(path,'utf8'):'')===raw,'تغيّرت البيانات، أعد المحاولة.',409);
      fs.writeFileSync(path+'.tmp',JSON.stringify(data),{mode:0o600});
      fs.renameSync(path+'.tmp',path);
    }};
  }
  const {Pool}=require('@neondatabase/serverless');
  const {drizzle}=require('drizzle-orm/neon-serverless');
  const {readDb}=require('../db/store.cjs');
  conn.pool=new Pool({connectionString:process.env.DATABASE_URL,max:1});
  return readDb(drizzle(conn.pool),filter,body);
}
module.exports=async function handler(req,res){
  res.setHeader('Cache-Control','private, no-store');
  const send=(v,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(v))};
  const conn={};
  try{
    check(req.method==='POST'&&req.headers['x-mirdad']==='1'&&req.headers['content-type']?.startsWith('application/json'));
    const [key,pin]=(process.env.MIRDAD_AUTH||'').split('.');
    const digest=code=>'v2:'+createHmac('sha256',key).update('student:'+code).digest('hex');
    check(key?.length>=32&&/^\d{5}$/.test(pin),'لم يضبط مدير المنصة رمز المعلّم بعد.',503);
    const b=req.body;
    check(b&&JSON.stringify(b).length<4096,'طلب غير صالح.',400);
    const teacher=b.role==='teacher';
    check(teacher||b.role==='student');
    const name='mirdad_'+b.role;
    const cookie=(v,age)=>res.setHeader('Set-Cookie',name+'='+v+'; Max-Age='+age+'; Path=/api; HttpOnly; SameSite=Strict'+(process.env.VERCEL?'; Secure':''));
    if(b.action==='logout'){cookie('',0);return send({})}
    const sign=value=>createHmac('sha256',key).update(name+'.'+value).digest('base64url');
    const token=(req.headers.cookie||'').split(/; */).find(v=>v.startsWith(name+'='))?.slice(name.length+1)||'';
    const [uid,ver,expiration,mac]=token.split('.');
    const input=String(b.code||'').trim();
    if(b.action!=='login'){
      check(+expiration>Date.now()&&equal(sign([uid,ver,expiration].join('.')),mac||'')&&
        (teacher?uid==='teacher':!!uid),'أدخل رمزك للمتابعة.',401);
    }else{
      check(/^\d{5}$/.test(input),'أدخل خمسة أرقام.',400);
      if(process.env.VERCEL||process.env.DATABASE_URL){
        const {neon}=require('@neondatabase/serverless');
        const sql=neon(process.env.DATABASE_URL);
        const address=req.headers['x-vercel-forwarded-for']||req.headers['x-real-ip']||'local';
        const bucket=sign(address.split(',')[0].trim());
        const [row]=await sql.query(`INSERT INTO mirdad_attempts(bucket,started,attempts) VALUES ($1,now(),1)
          ON CONFLICT(bucket) DO UPDATE SET attempts=CASE WHEN mirdad_attempts.started<now()-interval '10 minutes' THEN 1 ELSE mirdad_attempts.attempts+1 END,
          started=CASE WHEN mirdad_attempts.started<now()-interval '10 minutes' THEN now() ELSE mirdad_attempts.started END RETURNING attempts`,[bucket]);
        check(row.attempts<=8,'كثرت المحاولات. أعد المحاولة بعد عشر دقائق.',429);
        conn.success=()=>sql.query('DELETE FROM mirdad_attempts WHERE bucket=$1',[bucket]);
      }
      if(teacher)check(equal(input,pin),'رمز الدخول غير صحيح.',401);
    }
    const filter=teacher?{}:b.action==='login'?{secret:digest(input)}:{id:uid};
    const {data,save}=await read(filter,b,conn);
    const {students}=data;
    let me;
    if(b.action==='login'){
      const code=String(b.code||'').trim();
      if(!teacher) me=students.find(s=>equal(s.secret,digest(code)));
      check(teacher?equal(code,pin):me,'رمز الدخول غير صحيح.',401);
      await conn.success?.();
      const value=[me?.id||'teacher',me?.version||0,Date.now()+604800000].join('.');
      cookie(value+'.'+sign(value),604800);
    }else{
      me=students.find(s=>s.id===uid);
      check(teacher||me&&me.version===+ver,'أدخل رمزك للمتابعة.',401);
    }
    const date=S.today();
    let code;
    if(!['login','load'].includes(b.action)){
      if(b.action==='record'){
        check(!teacher && me.id===b.id);
        const day=b.date;
        check(Array.from({length:b.offline===true?8:2},(_,i)=>S.shift(date,-i)).includes(day)&&day>=me.plans[0].start,'انتهت مهلة حفظ الورد.',400);
        const plan=me.plans.findLast(p=>p.start<=day);
        check(plan.id===b.plan&&S.assignment(plan,day).some(v=>v.page===b.page),'تغيّر الورد. حدّث الصفحة.',409);
        check(['complete','incomplete','unverified','wrong'].includes(b.status)&&Number.isInteger(b.pct)&&b.pct>=0&&b.pct<=100&&(b.status!=='complete'||b.pct===100));
        const row=me.log[day]??={};
        const prev=row[b.page];
        if(!prev||prev.status!=='complete'&&(b.status==='complete'||b.pct>=prev.pct))
          row[b.page]={status:b.status,pct:b.pct,at:Date.now()};
      }else{
        check(teacher);
        let s=students.find(v=>v.id===b.id);
        if(b.action==='create'){
          s={id:random(),log:{},plans:[],version:0};
          students.push(s);
        }else check(s,'لم نجد الطالب.',404);
        if(['create','plan'].includes(b.action)){
          const p=b.plan;
          check(typeof b.name==='string'&&b.name.trim()&&b.name.length<=60&&S.valid(p)&&p.start>=date&&p.start<=S.shift(date,365)&&p.count<=S.cycle(p).length,'راجع الاسم والأجزاء والمقدار وتاريخ البدء.',400);
          check(p.start>date||!s.log[date],'بدأ الطالب مراجعة اليوم. اختر الغد أو يومًا بعده.',409);
          s.name=b.name.trim();
          s.plans=s.plans.filter(v=>v.start<=date&&v.start<p.start);
          s.plans.push({start:p.start,days:p.days,parts:p.parts,count:p.count,id:random()});
        }else check(b.action==='reset');
        if(b.action!=='plan'){
          do{code=String(randomInt(10000,100000))}while(code===pin||students.some(v=>v.secret===digest(code)));
          s.secret=digest(code);s.version++}
      }
      await save(data);
    }
    send({date,code,students:(teacher?students:[me]).map(({id,name,plans,log})=>({id,name,plans,log}))});
  }catch(e){
    send({error:e.http?e.message:'تعذّر الاتصال بمخزن البيانات. أعد المحاولة.'},e.http||503);
  }finally{if(conn.pool)await conn.pool.end()}
};
