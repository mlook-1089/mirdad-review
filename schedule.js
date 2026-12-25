'use strict';
(function (root) {
  const day = 86400000;
  const today = (now = Date.now()) => new Date(now + 10800000).toISOString().slice(0,10);
  const shift = (date,n) => new Date(Date.parse(date)+n*day).toISOString().slice(0,10);
  const weekday = date => new Date(date).getUTCDay();
  // 60 Hizb boundaries, kept in sync with reader-tools.js hizbStarts. Odd-indexed hizbs (0,2,4,…) are juz starts.
  const starts='1:1 2:75 2:142 2:203 2:253 3:15 3:93 3:171 4:24 4:88 4:148 5:27 5:82 6:36 6:111 7:1 7:88 7:171 8:41 9:34 9:93 10:26 11:6 11:84 12:53 13:19 15:1 16:51 17:1 17:99 18:75 20:1 21:1 22:1 23:1 24:21 25:21 26:111 27:56 28:51 29:46 31:22 33:31 34:24 36:28 37:145 39:32 40:41 41:47 43:24 46:1 48:18 51:31 55:1 58:1 62:1 67:1 72:1 78:1 87:1'.split(' ');
  const hizbs=Array.from({length:60},()=>[]);
  let h=-1;
  for (const [key,page] of Object.entries(root.MUSHAF_INDEX)) {
    if (h+1<starts.length && key===starts[h+1]) h++;
    const [s,a]=key.split(':').map(Number);
    const list=hizbs[h];
    if(list.at(-1)?.page!==page) list.push({page,start:{s,a}});
    list.at(-1).end={s,a};
  }
  // Juz partitions (30), each formed by merging two consecutive hizbs; retained for the mushaf index.
  const parts=Array.from({length:30},(_,i)=>{
    const out=[];
    for(const v of [...hizbs[i*2],...hizbs[i*2+1]]){
      if(out.at(-1)?.page===v.page) out.at(-1).end=v.end;
      else out.push({...v});
    }
    return out;
  });
  function valid(p) {
    const set=(a,min,max)=>Array.isArray(a)&&a.length>0&&new Set(a).size===a.length&&a.every(x=>Number.isInteger(x)&&x>=min&&x<=max);
    return p && set(p.hizbs,1,60) && set(p.days,0,6) && Number.isInteger(p.count) && p.count>=1 && p.count<=30 &&
      /^\d{4}-\d\d-\d\d$/.test(p.start) && isFinite(Date.parse(p.start)) && shift(p.start,0)===p.start;
  }
  const cache=new WeakMap(), whole={hizbs:Array.from({length:60},(_,i)=>i+1)};
  function cycle(p) {
    if(!cache.has(p)){
      const pages=[];
      for(const v of [...p.hizbs].sort((a,b)=>a-b).flatMap(n=>hizbs[n-1])){
        if(pages.at(-1)?.page===v.page) pages.at(-1).end=v.end;
        else pages.push({...v});
      }
      cache.set(p,pages);
    }
    return cache.get(p);
  }
  const before=(a,b)=>a.s<b.s||a.s===b.s&&a.a<b.a;
  // The pages of any passage, with the first and last ones cut at the chosen ayahs.
  function passage(start,end) {
    const pages=cycle(whole).filter(v=>!before(v.end,start)&&!before(end,v.start)).map(v=>({...v}));
    if(pages.length){pages[0].start={...start};pages.at(-1).end={...end}}
    return pages;
  }
  /* ===== الخطة المرسومة =====
     drawing.days: [التاريخ، من، إلى، وصل، مراجعة من، مراجعة إلى، وصل المراجعة]
     والآيات بترتيبها في المصحف من ٠. الوصل أول الشطر الثاني إذا كان النصيب من سورتين متباعدتين. */
  const verses=Object.keys(root.MUSHAF_INDEX).map(k=>{const [s,a]=k.split(':').map(Number);return {s,a}});
  const surahEnds=verses.map((v,i)=>i).filter(i=>verses[i+1]?.s!==verses[i].s);
  const endOf=i=>surahEnds[verses[i].s-1];
  const pieces=(a,b,j)=>j==null?[[a,b]]:[[a,endOf(a)],[j,b]];
  function dayPages([,a,b,j,ra,rb,rj]) {
    const out=[];
    const add=(list,kind)=>{
      for(const [x,y] of list)for(const v of passage(verses[x],verses[y])){
        // The log keeps one result per page, so two portions on one page become a single stretch.
        const same=out.find(o=>o.page===v.page);
        if(!same)out.push({...v,kind});
        else{
          if(before(v.start,same.start))same.start=v.start;
          if(before(same.end,v.end))same.end=v.end;
        }
      }
    };
    add(pieces(a,b,j),'hifz');
    if(ra!=null)add(pieces(ra,rb,rj),'review');
    return out;
  }
  const drawn=new WeakMap();
  function drawnPages(p,date) {
    if(!drawn.has(p))drawn.set(p,new Map());
    const cache=drawn.get(p);
    if(!cache.has(date)){
      const row=p.drawing.days.find(d=>d[0]===date);
      cache.set(date,row?dayPages(row):[]);
    }
    return cache.get(date);
  }
  const isDate=d=>/^\d{4}-\d\d-\d\d$/.test(d)&&isFinite(Date.parse(d))&&shift(d,0)===d;
  function validDrawing(w) {
    const verse=i=>Number.isInteger(i)&&i>=0&&i<verses.length;
    const portion=(a,b,j)=>verse(a)&&verse(b)&&(j==null?a<=b:verse(j)&&j<=b&&verses[b].s<verses[a].s);
    return !!w&&typeof w.title==='string'&&w.title.length>0&&w.title.length<=60&&
      typeof w.amount==='number'&&w.amount>0&&w.amount<=30&&
      (w.reviewAmount===null||typeof w.reviewAmount==='number'&&w.reviewAmount>0&&w.reviewAmount<=60)&&
      Array.isArray(w.days)&&w.days.length>0&&w.days.length<=200&&
      w.days.every((d,i)=>Array.isArray(d)&&d.length===7&&isDate(d[0])&&(!i||d[0]>w.days[i-1][0])&&
        portion(d[1],d[2],d[3])&&(d[4]===null&&d[5]===null&&d[6]===null||portion(d[4],d[5],d[6])));
  }
  // The hizbs a drawn plan memorizes, for the lists that describe plans by hizb.
  function drawnHizbs(w) {
    const list=new Set();
    for(const [,a,b,j] of w.days)for(const [x,y] of pieces(a,b,j))
      hizbs.forEach((h,i)=>{if(!before(h.at(-1).end,verses[x])&&!before(verses[y],h[0].start))list.add(i+1)});
    return [...list].sort((a,b)=>a-b);
  }
  // The last day of a plan; the older hizb cycles never end.
  const lastDay=p=>p?.drawing?.days.at(-1)[0];
  // The next day with a portion after the given date, or null once the plan has ended.
  function upcoming(s,date) {
    const last=s.plans.at(-1);
    if(!last)return null;
    const limit=lastDay(last)||shift(date>last.start?date:last.start,8);
    for(let d=shift(date,1);d<=limit;d=shift(d,1)){
      const pages=status(s,d).pages;
      if(pages.length)return {date:d,pages};
    }
    return null;
  }
  function assignment(p,date) {
    if (p?.drawing) return date<p.start?[]:drawnPages(p,date);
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
    return {...tally(pages,results),state:stateOf(pages,results,date)};
  }
  function tally(pages,results){
    const todo=pages.filter(v=>results[v.page]?.status!=='complete');
    return {pages,results,todo,done:pages.length-todo.length};
  }
  function stateOf(pages,results,date){
    const {todo,done}=tally(pages,results);
    return !pages.length?'rest':!todo.length?'complete':done?'partial':Object.keys(results).length?'attempt':date<today()?'missed':'pending';
  }
  root.Schedule={today,shift,valid,validDrawing,drawnHizbs,lastDay,upcoming,cycle,passage,before,tally,assignment,status,weekday,hizbs,parts};
  if(typeof module!=='undefined') module.exports=root.Schedule;
})(globalThis);
