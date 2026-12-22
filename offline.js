'use strict';
const offlineSnapshot='mirdad-reader-snapshot';
const offlineEnabled='mirdad-reader-download';
function rememberStudent(){
  if(role!=='student'||!students.length||localStorage.getItem(offlineEnabled)!==students[0].id)return;
  localStorage.setItem(offlineSnapshot,JSON.stringify({student:students[0],expires:Date.now()+7*86400000}));
}
function forgetStudent(){
  localStorage.removeItem(offlineSnapshot);
  localStorage.removeItem(offlineEnabled);
}
function resumeOffline(){
  try{
    const data=JSON.parse(localStorage.getItem(offlineSnapshot));
    if(data&&data.expires<Date.now()){forgetStudent();return false}
    if(!data||localStorage.getItem(offlineEnabled)!==data.student.id)return false;
    students=[data.student];date=S.today();
    return true;
  }catch{return false}
}
function mergeQueued(){
  const s=students[0];
  if(!s)return;
  for(const r of JSON.parse(localStorage.getItem('mirdad-pending-'+s.id)||'[]')){
    if(s.plans.findLast(p=>p.start<=r.date)?.id!==r.plan)continue;
    const log=s.log[r.date]??={};
    if(log[r.page]?.status!=='complete')log[r.page]={status:r.status,pct:r.pct,queued:true};
  }
}
function checkEngine(){
  return new Promise((resolve,reject)=>{
    const w=new Worker('asr-worker.js?v=31');
    const timer=setTimeout(()=>finish(false),120000);
    function finish(ok){clearTimeout(timer);w.terminate();ok?resolve():reject(Error('engine'))}
    w.onerror=()=>finish(false);
    w.onmessage=e=>{if(e.data.type==='checked')finish(e.data.ok)};
    w.postMessage({type:'check'});
  });
}
let downloading=false;
async function downloadReader(){
  if(downloading)return;
  const button=$('download'),status=$('downloadState');
  const id=currentStudentId;
  downloading=true;button.disabled=true;
  try{
    if(!navigator.serviceWorker||!window.caches)throw Error('support');
    status.textContent='جارٍ حفظ المصحف…';
    await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('support')),12000))]);
    if(!navigator.serviceWorker.controller){
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('support')),8000);
        navigator.serviceWorker.addEventListener('controllerchange',()=>{clearTimeout(timer);resolve()},{once:true});
      });
    }
    const shell=await caches.open('mirdad-app-v32');
    const files=['/','/manifest.json','/quran-engine.js?v=3','/asr-worker.js?v=31','/capture-worklet.js?v=31',
      ...Array.from(document.scripts,s=>s.src).filter(Boolean),...Array.from(document.querySelectorAll('link[rel=stylesheet]'),el=>el.href)];
    for(const file of files)if(!(await shell.match(file)))await shell.add(file);
    const runtime=await caches.open('mirdad-engine-v1');
    const cdn='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/';
    for(const file of ['ort.wasm.min.js','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm']){
      const key='/mirdad-runtime/'+file;
      if(await runtime.match(key))continue;
      status.textContent='جارٍ تنزيل مكتبة التسميع…';
      const res=await fetch(cdn+file);
      if(!res.ok)throw Error('runtime');
      await runtime.put(key,new Response(await res.arrayBuffer(),{headers:{'Content-Type':file.endsWith('.wasm')?'application/wasm':'text/javascript'}}));
    }
    const model=await caches.open('mirdad-quran-asr-89fa27a-v1');
    for(const file of ['model.int8.onnx','spelling.json']){
      const url='https://huggingface.co/Abdou/quran-asr-small/resolve/89fa27a5f643fe6c565725f7869a7312337d9e3c/'+file;
      if(await model.match(url))continue;
      status.textContent='جارٍ تنزيل نموذج التلاوة…';
      const res=await fetch(url);
      if(!res.ok)throw Error('model');
      const reader=res.body.getReader(),chunks=[];
      let size=0;
      while(true){
        const {done,value}=await reader.read();
        if(done)break;
        chunks.push(value);size+=value.length;
        if(file.endsWith('onnx'))status.textContent='تنزيل نموذج التلاوة · '+toAr(Math.min(100,Math.floor(size/36081762*100)))+'٪';
      }
      if(file.endsWith('onnx')&&size!==36081762)throw Error('model');
      await model.put(url,new Response(new Blob(chunks)));
    }
    status.textContent='جارٍ اختبار المحرك على جهازك…';
    await checkEngine();
    if(id!==currentStudentId||$('reader').hidden)return;
    localStorage.setItem(offlineEnabled,id);
    rememberStudent();
    status.textContent='المصحف كاملًا والمحرك جاهزان. تُعرض الصفحات غير المحمّلة بالنص القرآني.';
    button.textContent='تحديث التنزيل';
    $('downloadPrint').hidden=false;
  }catch(e){
    status.textContent=e.message==='support'?'تعذّر حفظ الملفات في هذا المتصفح.':'لم يكتمل التنزيل. تحقّق من الاتصال والمساحة ثم أعد المحاولة.';
    button.textContent='استئناف التنزيل';
  }finally{downloading=false;button.disabled=false}
}
let printing=false;
async function downloadPrint(){
  if(printing)return;
  const button=$('downloadPrint'),status=$('downloadState');
  printing=true;button.disabled=true;
  try{
    const cache=await caches.open('mirdad-mushaf-v1');
    let next=1,done=0,failed=0;
    async function job(){
      while(next<=604){
        const n=next++;
        try{
          for(const url of [MushafView.pageUrl(n),MushafView.fontUrl(n)]){
            if(await cache.match(url))continue;
            const res=await fetch(url);
            if(!res.ok)throw Error('page');
            await cache.put(url,res);
          }
          done++;
        }catch{failed++}
        status.textContent='تنزيل رسم المصحف · '+toAr(done)+' من ٦٠٤';
        if(!navigator.onLine||failed>12)break;
      }
    }
    await Promise.all(Array.from({length:4},job));
    if(done!==604)throw Error('partial');
    status.textContent='اكتمل تنزيل رسم المصحف وخطوط الصفحات الـ٦٠٤.';
    button.textContent='فحص ملفات الرسم';
  }catch{button.textContent='استئناف تنزيل الرسم';status.textContent='بقيت صفحات. أعد المحاولة لاستكمالها.'}
  finally{printing=false;button.disabled=false}
}
