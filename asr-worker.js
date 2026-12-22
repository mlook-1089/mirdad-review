'use strict';
importScripts('quran-engine.js?v=3','live-audio.js?v=31');
const VERSION='1.22.0';
const CDN='https://cdn.jsdelivr.net/npm/onnxruntime-web@'+VERSION+'/dist/';
const MODEL='https://huggingface.co/Abdou/quran-asr-small/resolve/89fa27a5f643fe6c565725f7869a7312337d9e3c/';
const CACHE='mirdad-quran-asr-89fa27a-v1';
let session,table,loading;
function progress(stage,message,n=null,total=null){postMessage({type:'progress',stage,message,n,total})}
async function getAsset(name,progressDownload=false){
 const url=MODEL+name;let cache=null,hit=null;
 try{cache=await caches.open(CACHE);hit=await cache.match(url)}catch(e){}
 if(hit)return hit.arrayBuffer();
 const response=await fetch(url,{mode:'cors',cache:'force-cache'});
 if(!response.ok)throw Error('تعذر تحميل ملف المحرك ('+response.status+').');
 if(!progressDownload||!response.body){const bytes=await response.arrayBuffer();try{if(cache)await cache.put(url,new Response(bytes))}catch(e){}return bytes}
 const reader=response.body.getReader();const length=Number(response.headers.get('content-length'))||36100000;let received=0,parts=[];
 while(true){const {done,value}=await reader.read();if(done)break;parts.push(value);received+=value.byteLength;progress('download','تحميل المحرك أول مرة…',received,length)}
 let bytes=new Uint8Array(received),offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length}parts=null;
 try{if(cache)await cache.put(url,new Response(bytes))}catch(e){}return bytes.buffer
}
async function init(){
 if(session)return;
 if(loading)return loading;
 loading=(async()=>{
  progress('runtime','تهيئة بيئة التحليل على الجهاز…');
  let base=CDN;
  try{
    const c=await caches.open('mirdad-engine-v1');
    const files=await Promise.all(['ort.wasm.min.js','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm'].map(n=>c.match('/mirdad-runtime/'+n)));
    if(files.every(Boolean))base=self.location.origin+'/mirdad-runtime/';
  }catch{}
  if(!self.ort)importScripts(base+'ort.wasm.min.js');
  ort.env.wasm.numThreads=1;ort.env.wasm.wasmPaths=base;ort.env.wasm.proxy=false;
  progress('download','تحميل النموذج القرآني (نحو 36 ميغابايت)…');
  const weights=await getAsset('model.int8.onnx',true);
  try{table=JSON.parse(new TextDecoder().decode(await getAsset('spelling.json')))}catch(e){table={}}
  progress('init','جارٍ تجهيز محرك التلاوة…');
  session=await ort.InferenceSession.create(weights,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
  if(!session.inputNames.includes('x')||!session.inputNames.includes('x_lens'))throw Error('صيغة النموذج غير متوافقة.');
  progress('ready','المحرك جاهز.');
 })();
 try{await loading}catch(e){session=null;throw e}finally{loading=null}
}
let running=false;
self.onmessage=async e=>{
 const {type,id}=e.data;
 if(type==='check'){
   try{await init();postMessage({type:'checked',ok:true})}catch{postMessage({type:'checked',ok:false})}
   return;
 }
 if(type?.startsWith('live-')){handleLive(e.data);return}
 if(type!=='analyze'||running||live)return;
 running=true;
 try{await init();const wave=new Float32Array(e.data.pcm);if(wave.length<3200)throw Error('التسجيل أقصر من أن يُحلل.');
  const chunks=QuranEngine.split(wave),texts=[],conf=[];let letters=0;
  for(let i=0;i<chunks.length;i++){progress('analysis','تحليل المقطع '+(i+1)+' من '+chunks.length,i,chunks.length);let r=await QuranEngine.infer(session,ort,chunks[i]);texts.push(r.raw);conf.push(r.confidence*r.letters);letters+=r.letters}
  const raw=QuranEngine.joinTexts(texts),text=QuranEngine.standardize(raw,table);
  postMessage({type:'result',id,text,raw,confidence:letters?conf.reduce((a,b)=>a+b,0)/letters:0,letters,chunks:chunks.length});
 }catch(error){postMessage({type:'error',id,message:error?.message||'تعذر إجراء التحليل على هذا الجهاز.'})}finally{running=false}
};

// A live session can accept chunks even while the model downloads. One inference
// at a time is run on the same local model; no audio is sent over the network.
let live=null;
function liveSnapshot(state){
 const raw=QuranEngine.joinTexts(state.texts),text=QuranEngine.standardize(raw,table||{});
 return {id:state.id,text,raw,confidence:state.letters?state.confidence/state.letters:0,letters:state.letters,chunks:state.chunks,seconds:state.segmenter.total/16000,processedSeconds:state.processed/16000};
}
async function pumpLive(state){
 if(state.pumping||state!==live)return;
 state.pumping=true;
 try{
  await init();if(state!==live)return;
  if(!state.ready){state.ready=true;postMessage({type:'live-ready',id:state.id})}
  while(state.queue.length&&state===live){
   const wave=state.queue.shift();const r=await QuranEngine.infer(session,ort,wave);
   if(state!==live)return;
   if(r.letters>0){state.texts.push(r.raw);state.letters+=r.letters;state.confidence+=r.confidence*r.letters}
   state.chunks++;state.processed+=wave.length;
   postMessage({type:'live-update',...liveSnapshot(state),queued:state.queue.length});
  }
  if(state===live&&state.stopping){const final=liveSnapshot(state);live=null;postMessage({type:'live-result',...final})}
 }catch(e){if(state===live){live=null;postMessage({type:'live-error',id:state.id,message:e?.message||'تعذر التحليل اللحظي.'})}}
 finally{state.pumping=false;if(state===live&&(state.queue.length||state.stopping))pumpLive(state)}
}
function handleLive(msg){
 const {type,id}=msg;
 if(type==='live-start'){
  if(running||live){postMessage({type:'live-error',id,message:'المحرك مشغول بعملية أخرى.'});return}
  live={id,segmenter:new LiveAudio.Segmenter(),queue:[],texts:[],letters:0,confidence:0,chunks:0,processed:0,pumping:false,ready:false,stopping:false};
  pumpLive(live);return;
 }
 const state=live;if(!state||state.id!==id)return;
 if(type==='live-cancel'){live=null;return}
 if(type==='live-chunk'&&!state.stopping){
  try{const wave=new Float32Array(msg.pcm);if(state.segmenter.total+wave.length>16000*605)throw Error('أقصى مدة تجريبية عشر دقائق.');state.queue.push(...state.segmenter.push(wave));if(state.queue.length)pumpLive(state)}
  catch(e){live=null;postMessage({type:'live-error',id,message:e?.message||'تعذر معالجة المقطع.'})}
 }
 if(type==='live-stop'&&!state.stopping){state.stopping=true;state.queue.push(...state.segmenter.finish());pumpLive(state)}
}
