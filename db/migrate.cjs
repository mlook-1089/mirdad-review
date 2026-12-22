const {neon}=require('@neondatabase/serverless');
const fs=require('node:fs');
const sql=neon(process.env.DATABASE_URL_UNPOOLED||process.env.DATABASE_URL);
const statements=fs.readFileSync(require.resolve('./001.sql'),'utf8').split(';').filter(s=>s.trim());
sql.transaction(statements.map(s=>sql.query(s))).then(()=>console.log('Mirdad tables ready')).catch(e=>{
 console.error('Migration failed',e.code||e.name);process.exitCode=1;
});
