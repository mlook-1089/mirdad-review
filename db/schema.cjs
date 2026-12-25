const {pgTable,jsonb,text,integer,date,timestamp,bigint,primaryKey,unique}=require('drizzle-orm/pg-core');
const classes=pgTable('mirdad_classes',{
  id:text().primaryKey(),name:text().notNull().unique(),
  createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow()
});
const students=pgTable('mirdad_students',{
  id:text().primaryKey(),name:text().notNull(),secret:text().notNull().unique(),
  version:integer().notNull(),revision:integer().notNull().default(0),
  classId:text('class_id').references(()=>classes.id,{onDelete:'set null'}),
  hizbsMemorized:integer('hizbs_memorized').array()
});
const plans=pgTable('mirdad_plans',{
  id:text().primaryKey(),student:text().notNull().references(()=>students.id),
  start:date({mode:'string'}).notNull(),hizbs:integer().array().notNull(),
  days:integer().array().notNull(),count:integer().notNull()
},t=>[unique().on(t.student,t.start)]);
const drawings=pgTable('mirdad_drawings',{
  plan:text().primaryKey().references(()=>plans.id,{onDelete:'cascade'}),data:jsonb().notNull()
});
const results=pgTable('mirdad_results',{
  student:text().notNull().references(()=>students.id),day:date({mode:'string'}).notNull(),
  page:integer().notNull(),status:text().notNull(),pct:integer().notNull(),
  at:bigint({mode:'number'}).notNull()
},t=>[primaryKey({columns:[t.student,t.day,t.page]})]);
const attempts=pgTable('mirdad_attempts',{
  bucket:text().primaryKey(),started:timestamp({withTimezone:true}).notNull(),attempts:integer().notNull()
});
module.exports={classes,students,plans,drawings,results,attempts};
