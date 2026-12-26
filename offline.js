'use strict';
const offlineSnapshot='mirdad-reader-snapshot';
const offlineEnabled='mirdad-reader-download';
function rememberStudent(){
  if(role!=='student'||!students.length||localStorage.getItem(offlineEnabled)!==students[0].id)return;
  localStorage.setItem(offlineSnapshot,JSON.stringify({student:students[0],expires:Date.now()+7*86400000}));
}
function forgetStudent(){
  stopOfflineDownload();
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
    const w=new Worker('asr-worker.js?v=44');
    const timer=setTimeout(()=>finish(false),120000);
    function finish(ok){clearTimeout(timer);w.terminate();ok?resolve():reject(Error('engine'))}
    w.onerror=()=>finish(false);
    w.onmessage=e=>{if(e.data.type==='checked')finish(e.data.ok)};
    w.postMessage({type:'check'});
  });
}

let offlineJob=null, offlineTimer, retryDelay=15000;
const readyLabel='المصحف والتسميع جاهزان دون اتصال';
const bookReadyLabel='المصحف جاهز دون اتصال. سيُستأنف تجهيز التسميع تلقائيًا.';
const readyMarker='/mirdad-runtime/reader-ready-v53';
const fontCache='mirdad-mushaf-v2';
function stopOfflineDownload(){
  clearTimeout(offlineTimer);
  offlineJob?.abort();
  offlineJob=null;
}
function startOfflineDownload(){
  clearTimeout(offlineTimer);
  if(!currentStudentId||$('reader').hidden||offlineJob)return;
  if(!navigator.serviceWorker||!window.caches){
    $('downloadState').textContent='هذا المتصفح لا يدعم الحفظ دون اتصال.';
    return;
  }
  const filesToSave=[...MushafView.fontUrls,MushafView.headingUrl];
  const missingFiles=async cache=>{
    const saved=new Set((await cache.keys()).map(req=>req.url));
    return filesToSave.filter(url=>!saved.has(url));
  };
  if(!navigator.onLine){
    $('downloadState').textContent='سيُستأنف التنزيل عند الاتصال.';
    Promise.all([caches.match(readyMarker),caches.open(fontCache).then(missingFiles)]).then(([hit,missing])=>{
      if(!missing.length&&!navigator.onLine)$('downloadState').textContent=hit?readyLabel:bookReadyLabel;
    }).catch(()=>{});
    return;
  }
  let bookReady=false;
  const id=currentStudentId;
  const job=offlineJob=new AbortController();
  const run=async()=>{
    if(job.signal.aborted||currentStudentId!==id||$('reader').hidden)return;
    const status=$('downloadState');
    status.textContent='جارٍ تجهيز المصحف دون اتصال…';
    const wait=async()=>{
      while(locked()&&!job.signal.aborted)await new Promise(resolve=>setTimeout(resolve,1200));
      job.signal.throwIfAborted();
      if(!navigator.onLine||id!==currentStudentId||$('reader').hidden)throw Error('paused');
    };
    const get=async(url,ms=35000)=>{
      await wait();
      const signal=typeof AbortSignal.any==='function'?AbortSignal.any([job.signal,AbortSignal.timeout(ms)]):job.signal;
      const response=await fetch(url,{signal,priority:'low'});
      if(!response.ok)throw Error('asset');
      return response;
    };
    await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>setTimeout(()=>reject(Error('worker')),30000))]);
    if(!navigator.serviceWorker.controller){
      await new Promise((resolve,reject)=>{
        const ready=()=>{clearTimeout(timer);resolve()};
        const timer=setTimeout(()=>{navigator.serviceWorker.removeEventListener('controllerchange',ready);reject(Error('controller'))},10000);
        navigator.serviceWorker.addEventListener('controllerchange',ready,{once:true});
      });
    }
    const shell=await caches.open('mirdad-app-v53');
    const files=['/','/manifest.json','/surah-frame.svg','/quran-engine.js?v=44','/asr-worker.js?v=44','/capture-worklet.js?v=44',
      '/plan-logo-r.png','/plan-logo-m.png',...Array.from(document.scripts,s=>s.src).filter(Boolean),...Array.from(document.querySelectorAll('link[rel=stylesheet]'),el=>el.href)];
    for(const file of files)if(!(await shell.match(file)))await shell.put(file,await get(file));
    await wait();
    localStorage.setItem(offlineEnabled,id);
    rememberStudent();
    const prepareEngine=async()=>{
      const runtime=await caches.open('mirdad-engine-v1');
      const model=await caches.open('mirdad-quran-asr-89fa27a-v1');
      const verified='/mirdad-runtime/ready-89fa27a-1.22.0';
      let updated=false;
      for(const file of ['ort.wasm.min.js','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm']){
        const key='/mirdad-runtime/'+file;
        if(await runtime.match(key))continue;
        updated=true;
        status.textContent='جارٍ حفظ محرّك التسميع…';
        const res=await get('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/'+file,180000);
        await runtime.put(key,new Response(res.body,{headers:{'Content-Type':file.endsWith('.wasm')?'application/wasm':'text/javascript'}}));
      }
      const url='https://huggingface.co/Abdou/quran-asr-small/resolve/89fa27a5f643fe6c565725f7869a7312337d9e3c/model.int8.onnx';
      if(!await model.match(url)){
        updated=true;
        status.textContent='جارٍ حفظ نموذج التلاوة…';
        const res=await get(url,300000);
        const bytes=await res.arrayBuffer();
        if(bytes.byteLength!==36081762)throw Error('model');
        await model.put(url,new Response(bytes));
      }
      if(updated||!await runtime.match(verified)){
        await wait();
        status.textContent='جارٍ التحقق من محرّك التسميع…';
        await checkEngine();
        await runtime.put(verified,new Response('ok'));
      }
    };
    // The full layout is already in the app shell. Cache the shared typefaces
    // before downloading the much larger speech model. Keep compressed files
    // on disk and let the renderer decode only the packs needed on screen.
    const cache=await caches.open(fontCache);
    const runtime=await caches.open('mirdad-engine-v1');
    const missing=await missingFiles(cache);
    if(missing.length)await runtime.delete(readyMarker);
    let done=filesToSave.length-missing.length, failed=0;
    const progress=()=>{status.textContent='حفظ خطوط المصحف · '+toAr(done)+' من '+toAr(filesToSave.length)};
    if(missing.length)progress();
    async function worker(){
      while(missing.length&&failed<6&&!job.signal.aborted&&navigator.onLine){
        await wait();
        if(!missing.length)return;
        // Re-evaluate after every file, including when the user jumps in the index.
        const center=MushafView.fontUrls.indexOf(MushafView.fontUrl(pageNumber));
        const distance=url=>url===MushafView.headingUrl?0:Math.abs(MushafView.fontUrls.indexOf(url)-center);
        missing.sort((a,b)=>distance(a)-distance(b));
        const url=missing.shift();
        try{
          if(!await cache.match(url)){
            const response=await get(url);
            if(!await cache.match(url))await cache.put(url,response);
            else await response.arrayBuffer();
          }
          retryPrintedPages(url);
          done++;
          progress();
        }catch{failed++}
      }
    }
    await Promise.all([worker(),worker(),worker()]);
    bookReady=done===filesToSave.length;
    await wait();
    let engineReady=false;
    try{await prepareEngine();engineReady=true}catch(e){job.signal.throwIfAborted()}
    if(!bookReady||!engineReady){
      await runtime.delete(readyMarker);
      throw Error('partial');
    }
    if(!await runtime.match(readyMarker))await runtime.put(readyMarker,new Response('ok'));
    status.textContent=readyLabel;
    retryDelay=15000;
  };
  const task=()=>navigator.locks?navigator.locks.request('mirdad-offline',{signal:job.signal},run):run();
  Promise.resolve().then(task).catch(e=>{
    if(job.signal.aborted)return;
    $('downloadState').textContent=bookReady?bookReadyLabel:e.name==='QuotaExceededError'?'المساحة المتاحة لا تكفي.':'التنزيل غير مكتمل. سيُستأنف تلقائيًا.';
    offlineTimer=setTimeout(startOfflineDownload,retryDelay);
    retryDelay=Math.min(600000,retryDelay*2);
  }).finally(()=>{if(offlineJob===job)offlineJob=null});
}
window.addEventListener('online',startOfflineDownload);
