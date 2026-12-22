const {pgTable,text,integer,date,timestamp,bigint,primaryKey,unique}=require('drizzle-orm/pg-core');
const students=pgTable('mirdad_students',{
  id:text().primaryKey(),name:text().notNull(),secret:text().notNull().unique(),
  version:integer().notNull(),revision:integer().notNull().default(0)
});
const plans=pgTable('mirdad_plans',{
  id:text().primaryKey(),student:text().notNull().references(()=>students.id),
  start:date({mode:'string'}).notNull(),parts:integer().array().notNull(),
  days:integer().array().notNull(),count:integer().notNull()
},t=>[unique().on(t.student,t.start)]);
const results=pgTable('mirdad_results',{
  student:text().notNull().references(()=>students.id),day:date({mode:'string'}).notNull(),
  page:integer().notNull(),status:text().notNull(),pct:integer().notNull(),
  at:bigint({mode:'number'}).notNull()
},t=>[primaryKey({columns:[t.student,t.day,t.page]})]);
const attempts=pgTable('mirdad_attempts',{
  bucket:text().primaryKey(),started:timestamp({withTimezone:true}).notNull(),attempts:integer().notNull()
});
module.exports={students,plans,results,attempts};
