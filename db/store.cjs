'use strict';
const {eq,and,gte,inArray,sql}=require('drizzle-orm');
const {classes,students,plans,drawings,results}=require('./schema.cjs');

async function hasDrawings(tx){
  const out=await tx.execute(sql`SELECT to_regclass('mirdad_drawings') IS NOT NULL AS ready`);
  return out.rows[0].ready;
}
async function readDb(db,filter,body){
  const where=filter.secret?eq(students.secret,filter.secret):filter.id?eq(students.id,filter.id):undefined;
  const data=await db.transaction(async tx=>{
    const people=await tx.select().from(students).where(where).orderBy(students.name);
    const map=new Map(people.map(row=>[row.id,{...row,plans:[],log:{}}]));
    const ids=Array.from(map.keys());
    if(ids.length){
      for(const {student,...p} of await tx.select().from(plans).where(inArray(plans.student,ids)).orderBy(plans.start))
        map.get(student).plans.push(p);
      // Drawn plans live in their own table, so the site keeps working until it is created.
      if(await hasDrawings(tx)){
        const drawn=new Map((await tx.select({plan:drawings.plan,data:drawings.data}).from(drawings)
          .innerJoin(plans,eq(plans.id,drawings.plan)).where(inArray(plans.student,ids))).map(r=>[r.plan,r.data]));
        for(const s of map.values())for(const p of s.plans)if(drawn.has(p.id))p.drawing=drawn.get(p.id);
      }
      for(const {student,day,page,...r} of await tx.select().from(results).where(inArray(results.student,ids)))
        (map.get(student).log[day]??={})[page]=r;
    }
    const classRows=filter.secret||filter.id?[]:await tx.select().from(classes).orderBy(classes.name);
    return {students:Array.from(map.values()),classes:classRows};
  },{isolationLevel:'repeatable read',accessMode:'read only'});
  async function save(data){
    await db.transaction(async tx=>{
      if(body.action==='classCreate'){
        const c=data.classes.at(-1);
        await tx.insert(classes).values({id:c.id,name:c.name});
      }else if(body.action==='classRename'){
        const c=data.classes.find(x=>x.id===body.classId);
        await tx.update(classes).set({name:c.name}).where(eq(classes.id,c.id));
      }else if(body.action==='classDelete'){
        await tx.update(students).set({classId:null}).where(eq(students.classId,body.classId));
        await tx.delete(classes).where(eq(classes.id,body.classId));
      }else if(body.action==='moveStudent'){
        const s=data.students.find(x=>x.id===body.id);
        await tx.update(students).set({classId:s.classId||null,revision:sql`${students.revision}+1`})
          .where(eq(students.id,s.id));
      }else if(body.action==='importRoster'){
        for(const c of body._newClasses||[])await tx.insert(classes).values({id:c.id,name:c.name});
        for(const s of body._newStudents||[])await tx.insert(students).values({
          id:s.id,name:s.name,secret:s.secret,version:s.version,
          classId:s.classId||null,hizbsMemorized:s.hizbsMemorized??null
        });
      }else if(body.action==='delete'){
        const id=body.id;
        await tx.delete(results).where(eq(results.student,id));
        await tx.delete(plans).where(eq(plans.student,id));
        await tx.delete(students).where(eq(students.id,id));
      }else{
        const s=body.action==='create'?data.students.at(-1):data.students.find(x=>x.id===body.id);
        const {id,name,secret,version,revision,classId,hizbsMemorized}=s;
        if(body.action==='create')await tx.insert(students).values({id,name,secret,version,classId:classId||null,hizbsMemorized:hizbsMemorized??null});
        else{
          const patch={name,secret,version,revision:sql`${students.revision}+1`};
          if(classId!==undefined)patch.classId=classId||null;
          if(hizbsMemorized!==undefined)patch.hizbsMemorized=hizbsMemorized??null;
          const updated=await tx.update(students).set(patch)
            .where(and(eq(students.id,id),eq(students.revision,revision))).returning({id:students.id});
          if(!updated.length)throw Object.assign(Error('تغيّرت البيانات أثناء الحفظ. أعد المحاولة.'),{http:409});
        }
        if(['create','plan','draw'].includes(body.action)&&s.plans.length){
          const {drawing,...p}=s.plans.at(-1);
          if(drawing&&!await hasDrawings(tx))throw Object.assign(Error('لم يُهيّأ جدول الخطط المرسومة بعد. شغّل npm run db:migrate.'),{http:503});
          await tx.delete(plans).where(and(eq(plans.student,id),gte(plans.start,p.start)));
          // A rescheduled future plan supersedes the previous pending date.
          const keep=s.plans.map(row=>row.id);
          const old=await tx.select({id:plans.id}).from(plans).where(eq(plans.student,id));
          for(const row of old)if(!keep.includes(row.id))await tx.delete(plans).where(eq(plans.id,row.id));
          await tx.insert(plans).values({...p,student:id});
          if(drawing)await tx.insert(drawings).values({plan:p.id,data:drawing});
        }else if(body.action==='record'){
          const r=s.log[body.date][body.page];
          await tx.insert(results).values({...r,student:id,page:body.page,day:body.date})
            .onConflictDoUpdate({target:[results.student,results.day,results.page],set:r});
        }
      }
    });
  }
  return {data,save};
}
module.exports={readDb};
