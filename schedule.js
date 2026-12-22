'use strict';
(function (root) {
  const day = 86400000;
  const today = (now = Date.now()) => new Date(now + 10800000).toISOString().slice(0,10);
  const shift = (date,n) => new Date(Date.parse(date)+n*day).toISOString().slice(0,10);
  const weekday = date => new Date(date).getUTCDay();
  const starts = '1:1 2:142 2:253 3:93 4:24 4:148 5:82 6:111 7:88 8:41 9:93 11:6 12:53 15:1 17:1 18:75 21:1 23:1 25:21 27:56 29:46 33:31 36:28 39:32 41:47 46:1 51:31 58:1 67:1 78:1'.split(' ');
  const parts = Array.from({length:30},()=>[]);
  let part = -1;
  for (const [key,page] of Object.entries(root.MUSHAF_INDEX)) {
    if (key===starts[part+1]) part++;
    const [s,a]=key.split(':').map(Number);
    const list=parts[part];
    if(list.at(-1)?.page!==page) list.push({page,start:{s,a}});
    list.at(-1).end={s,a};
  }
  function valid(p) {
    const set=(a,min,max)=>Array.isArray(a)&&a.length>0&&new Set(a).size===a.length&&a.every(x=>Number.isInteger(x)&&x>=min&&x<=max);
    return p && set(p.parts,1,30) && set(p.days,0,6) && Number.isInteger(p.count) && p.count>=1 && p.count<=30 &&
      /^\d{4}-\d\d-\d\d$/.test(p.start) && isFinite(Date.parse(p.start)) && shift(p.start,0)===p.start;
  }
  const cache=new WeakMap();
  function cycle(p) {
    if(!cache.has(p)){
      const pages=[];
      for(const v of [...p.parts].sort((a,b)=>a-b).flatMap(n=>parts[n-1])){
        if(pages.at(-1)?.page===v.page) pages.at(-1).end=v.end;
        else pages.push({...v});
      }
      cache.set(p,pages);
    }
    return cache.get(p);
  }
  function assignment(p,date) {
    if (!p || date<p.start || !p.days.includes(weekday(date))) return [];
    const n=(Date.parse(date)-Date.parse(p.start))/day;
    let idx=Math.floor(n/7)*p.days.length;
    for(let i=0;i<n%7;i++) if(p.days.includes((weekday(p.start)+i)%7)) idx++;
    const pages=cycle(p), offset=(idx%Math.ceil(pages.length/p.count))*p.count;
    return pages.slice(offset,offset+p.count);
  }
  function status(s,date){
    const plan=s.plans.findLast(p=>p.start<=date);
    const pages=assignment(plan,date);
    const results=s.log[date]||{};
    const todo=pages.filter(v=>results[v.page]?.status!=='complete');
    const done=pages.length-todo.length;
    const state=!pages.length?'rest':!todo.length?'complete':done?'partial':Object.keys(results).length?'attempt':date<today()?'missed':'pending';
    return {pages,results,todo,done,state};
  }
  root.Schedule={today,shift,valid,cycle,assignment,status,weekday,parts};
  if(typeof module!=='undefined') module.exports=root.Schedule;
})(globalThis);
