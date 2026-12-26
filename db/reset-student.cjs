'use strict';
// One production maintenance run. Never persist or log the supplied code.
const {createHmac}=require('node:crypto');
const {neon}=require('@neondatabase/serverless');

async function changeStudentCode(env){
  if(env.VERCEL_ENV!=='production'||!env.MIRDAD_STUDENT_RESET)return;
  const {id,version,code}=JSON.parse(env.MIRDAD_STUDENT_RESET);
  const [key,pin]=env.MIRDAD_AUTH.split('.');
  if(key.length<32||!/^\d{5}$/.test(pin)||!/^\d{4}$/.test(code)||!id||!Number.isInteger(version))throw Error();
  const digest='v2:'+createHmac('sha256',key).update('student:'+code).digest('hex');
  const sql=neon(env.DATABASE_URL);
  const updated=await sql.query(
    'UPDATE mirdad_students SET secret=$1,version=version+1,revision=revision+1 WHERE id=$2 AND version=$3 AND (SELECT count(*) FROM mirdad_students)=1 RETURNING version',
    [digest,id,version]);
  const verified=await sql.query('SELECT version FROM mirdad_students WHERE secret=$1 AND id=$2',[digest,id]);
  if(updated.length>1||verified.length!==1||verified[0].version!==version+1)throw Error();
  console.log('Student credential verified');
}

changeStudentCode(process.env).catch(()=>{
  console.error('Student update could not be confirmed');
  process.exitCode=1;
});
