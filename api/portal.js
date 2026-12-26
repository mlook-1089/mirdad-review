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
const empty=()=>({students:[],classes:[]});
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
    check(b&&JSON.stringify(b).length<(b.action==='draw'?15000:4096),'طلب غير صالح.',400);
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
      if(teacher)check(/^\d{5}$/.test(input),'أدخل خمسة أرقام.',400);
      else check(/^\d{4,5}$/.test(input),'أدخل أربعة أو خمسة أرقام.',400);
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
    const classList=data.classes||(data.classes=[]);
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
        check(Array.from({length:b.offline===true?8:2},(_,i)=>S.shift(date,-i)).includes(day)&&me.plans.length&&day>=me.plans[0].start,'انتهت مهلة حفظ الورد.',400);
        const plan=me.plans.findLast(p=>p.start<=day);
        check(plan.id===b.plan&&S.assignment(plan,day).some(v=>v.page===b.page),'تغيّر الورد. حدّث الصفحة.',409);
        check(['complete','incomplete','unverified','wrong'].includes(b.status)&&Number.isInteger(b.pct)&&b.pct>=0&&b.pct<=100&&(b.status!=='complete'||b.pct===100));
        const row=me.log[day]??={};
        const prev=row[b.page];
        if(!prev||prev.status!=='complete'&&(b.status==='complete'||b.pct>=prev.pct))
          row[b.page]={status:b.status,pct:b.pct,at:Date.now()};
      }else if(b.action==='classCreate'){
        check(teacher);
        const name=String(b.name||'').trim();
        check(name&&name.length<=60,'اسم الحلقة إلزامي.',400);
        check(!classList.some(c=>c.name===name),'يوجد حلقة بهذا الاسم.',409);
        classList.push({id:random(),name});
      }else if(b.action==='classRename'){
        check(teacher);
        const c=classList.find(v=>v.id===b.classId);
        check(c,'الحلقة غير موجودة.',404);
        const name=String(b.name||'').trim();
        check(name&&name.length<=60,'اسم الحلقة إلزامي.',400);
        check(!classList.some(x=>x.id!==c.id&&x.name===name),'يوجد حلقة بهذا الاسم.',409);
        c.name=name;
      }else if(b.action==='classDelete'){
        check(teacher);
        const idx=classList.findIndex(v=>v.id===b.classId);
        check(idx>=0,'الحلقة غير موجودة.',404);
        for(const s of students)if(s.classId===classList[idx].id)s.classId=null;
        classList.splice(idx,1);
      }else if(b.action==='moveStudent'){
        check(teacher);
        const s=students.find(v=>v.id===b.id);
        check(s,'لم نجد الطالب.',404);
        const target=b.classId||null;
        check(!target||classList.some(c=>c.id===target),'الحلقة غير موجودة.',404);
        s.classId=target;
      }else if(b.action==='delete'){
        check(teacher);
        const idx=students.findIndex(v=>v.id===b.id);
        check(idx>=0,'لم نجد الطالب.',404);
        students.splice(idx,1);
      }else if(b.action==='importRoster'){
        check(teacher);
        const rows=Array.isArray(b.rows)?b.rows:[];
        check(rows.length<=500,'الحد الأقصى ٥٠٠ صفًا في المرة.',400);
        const existingNames=new Map(classList.map(c=>[c.name,c.id]));
        const newClasses=[];
        const newStudents=[];
        const summary={added:0,createdClasses:0,duplicates:0,errors:[]};
        const seenCodes=new Set(students.map(s=>s.secret));
        for(let i=0;i<rows.length;i++){
          const r=rows[i]||{};
          const name=String(r.name||'').trim();
          const className=String(r.className||'').trim();
          if(!name||!className||name.length>60||className.length>60){
            summary.errors.push({row:i+1,reason:'الاسم أو الحلقة مفقود/طويل'});continue;
          }
          let hizbsMem=null;
          if(Array.isArray(r.hizbsMemorized)){
            hizbsMem=r.hizbsMemorized.map(Number).filter(n=>Number.isInteger(n)&&n>=1&&n<=60);
            if(hizbsMem.length!==r.hizbsMemorized.length){
              summary.errors.push({row:i+1,reason:'قائمة الأحزاب تحوي قيمًا خارج ١–٦٠'});continue;
            }
            hizbsMem=Array.from(new Set(hizbsMem)).sort((a,b)=>a-b);
            if(!hizbsMem.length)hizbsMem=null;
          }
          let classId=existingNames.get(className);
          if(!classId){
            classId=random();
            const nc={id:classId,name:className};
            newClasses.push(nc);classList.push(nc);
            existingNames.set(className,classId);
            summary.createdClasses++;
          }
          if(students.some(s=>s.name===name&&s.classId===classId)
            ||newStudents.some(s=>s.name===name&&s.classId===classId)){
            summary.duplicates++;continue;
          }
          let codeAttempts=0,sCode;
          do{sCode=String(randomInt(10000,100000));codeAttempts++;
            if(codeAttempts>200){summary.errors.push({row:i+1,reason:'تعذّر توليد رمز.'});sCode=null;break}
          }while(sCode===pin||seenCodes.has(digest(sCode)));
          if(!sCode)continue;
          seenCodes.add(digest(sCode));
          const ns={
            id:random(),name,secret:digest(sCode),version:0,revision:0,
            classId,hizbsMemorized:hizbsMem,log:{},plans:[],_code:sCode
          };
          newStudents.push(ns);students.push(ns);
          summary.added++;
        }
        // Keep raw codes only in local variables; never persist.
        const createdCodes=newStudents.map(s=>({id:s.id,name:s.name,classId:s.classId,code:s._code}));
        for(const s of newStudents)delete s._code;
        b._newClasses=newClasses;
        b._newStudents=newStudents;
        if(newStudents.length||newClasses.length)await save(data);
        return send({date,summary,createdCodes,
          students:students.map(({id,name,plans,log,classId,hizbsMemorized})=>({id,name,plans,log,classId,hizbsMemorized})),
          classes:classList.map(({id,name})=>({id,name}))
        });
      }else{
        check(teacher);
        let s=students.find(v=>v.id===b.id);
        if(b.action==='create'){
          s={id:random(),log:{},plans:[],version:0};
          if(b.classId)s.classId=b.classId;
          if(Array.isArray(b.hizbsMemorized))s.hizbsMemorized=b.hizbsMemorized;
          students.push(s);
        }else check(s,'لم نجد الطالب.',404);
        if(b.action==='draw'){
          const w=b.drawing;
          check(S.validDrawing(w)&&JSON.stringify(w.form??null).length<1000,'راجع المقرَّر والأيام ثم أعد الحفظ.',400);
          // Days already recited or gone stay with the plan they were recited under.
          const first=w.days.find(([d])=>d>date||d===date&&!s.log[date])?.[0];
          check(first&&w.days.at(-1)[0]<=S.shift(date,365),'لا يوم متبقٍّ في هذه الخطة. اختر أسابيع قادمة.',400);
          s.plans=s.plans.filter(v=>v.start<=date&&v.start<first);
          s.plans.push({start:first,days:[...new Set(w.days.map(([d])=>S.weekday(d)))].sort(),hizbs:S.drawnHizbs(w),
            count:Math.max(1,Math.ceil(w.amount)),id:random(),
            drawing:{title:w.title,amount:w.amount,reviewAmount:w.reviewAmount,days:w.days,form:w.form??null}});
        // A student can be added first; the plan is drawn afterwards.
        }else if(b.action==='edit'||b.action==='create'&&b.plan===undefined){
          check(typeof b.name==='string'&&b.name.trim()&&b.name.trim().length<=60,'اكتب اسم الطالب.',400);
          check(!b.classId||classList.some(c=>c.id===b.classId),'الحلقة غير موجودة.',404);
          check(b.hizbsMemorized===undefined||Array.isArray(b.hizbsMemorized)&&b.hizbsMemorized.length<=60&&
            b.hizbsMemorized.every((n,i,a)=>Number.isInteger(n)&&n>=1&&n<=60&&a.indexOf(n)===i),'راجع الأحزاب المحفوظة.',400);
          s.name=b.name.trim();
          if(b.classId!==undefined)s.classId=b.classId||null;
          if(b.hizbsMemorized!==undefined)s.hizbsMemorized=b.hizbsMemorized;
        }else if(['create','plan'].includes(b.action)){
          const p=b.plan;
          check(typeof b.name==='string'&&b.name.trim()&&b.name.length<=60&&S.valid(p)&&p.start>=date&&p.start<=S.shift(date,365)&&p.count<=S.cycle(p).length,'راجع الاسم والأحزاب والمقدار وتاريخ البدء.',400);
          check(p.start>date||!s.log[date],'بدأ الطالب مراجعة اليوم. اختر الغد أو يومًا بعده.',409);
          s.name=b.name.trim();
          if(b.classId!==undefined)s.classId=b.classId||null;
          if(b.hizbsMemorized!==undefined){
            const arr=Array.isArray(b.hizbsMemorized)?b.hizbsMemorized.map(Number).filter(n=>Number.isInteger(n)&&n>=1&&n<=60):null;
            s.hizbsMemorized=arr&&arr.length?Array.from(new Set(arr)).sort((a,b)=>a-b):null;
          }
          s.plans=s.plans.filter(v=>v.start<=date&&v.start<p.start);
          s.plans.push({start:p.start,days:p.days,hizbs:p.hizbs,count:p.count,id:random()});
        }else check(b.action==='reset');
        if(['create','reset'].includes(b.action)){
          do{code=String(randomInt(10000,100000))}while(code===pin||students.some(v=>v.secret===digest(code)));
          s.secret=digest(code);s.version++}
      }
      await save(data);
    }
    const studentsOut=(teacher?students:[me]).map(({id,name,plans,log,classId,hizbsMemorized})=>
      teacher?{id,name,plans,log,classId,hizbsMemorized}:{id,name,plans,log,circle:classList.find(c=>c.id===classId)?.name||''});
    send({date,code,students:studentsOut,classes:teacher?classList.map(({id,name})=>({id,name})):undefined});
  }catch(e){
    send({error:e.http?e.message:'تعذّر الاتصال بمخزن البيانات. أعد المحاولة.'},e.http||503);
  }finally{if(conn.pool)await conn.pool.end()}
};
