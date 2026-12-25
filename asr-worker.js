'use strict';
importScripts('quran-engine.js?v=44','live-audio.js?v=44');
const VERSION='1.22.0';
const CDN='https://cdn.jsdelivr.net/npm/onnxruntime-web@'+VERSION+'/dist/';
const MODEL='https://huggingface.co/Abdou/quran-asr-small/resolve/89fa27a5f643fe6c565725f7869a7312337d9e3c/';
const CACHE='mirdad-quran-asr-89fa27a-v1';
const MODEL_MIN=3e7;
let session,loading;
const MESSAGE={
 load:'تعذر تحميل محرك التسميع. تحقق من الاتصال ثم أعد المحاولة.',
 infer:'توقف محرك التسميع أثناء التحليل. أعد المحاولة.',
 limit:'بلغ التسجيل حده، وهو عشر دقائق.',
 busy:'المحرك مشغول بتسميع آخر. انتظر لحظة ثم أعد المحاولة.',
 short:'التسجيل أقصر من أن يُحلل.'};
const fail=code=>Object.assign(Error(MESSAGE[code]),{code});
const codeOf=error=>MESSAGE[error?.code]?error.code:'infer';
function progress(stage,message,n=null,total=null){postMessage({type:'progress',stage,message,n,total})}
// A download that stops moving is a failure, not a long wait.
function moving(promise,ms=30000){let timer;return Promise.race([promise,new Promise((_,no)=>{timer=setTimeout(()=>no(fail('load')),ms)})]).finally(()=>clearTimeout(timer))}
async function getModel(){
 const url=MODEL+'model.int8.onnx';let cache=null,hit=null;
 try{cache=await caches.open(CACHE);hit=await cache.match(url)}catch(e){}
 if(hit){const bytes=await hit.arrayBuffer();if(bytes.byteLength>MODEL_MIN)return bytes} // a cut-off copy is downloaded again
 const response=await moving(fetch(url,{mode:'cors',cache:'force-cache'}));
 if(!response.ok)throw fail('load');
 const reader=response.body.getReader();const length=Number(response.headers.get('content-length'))||36100000;let received=0,parts=[];
 while(true){const {done,value}=await moving(reader.read());if(done)break;parts.push(value);received+=value.byteLength;progress('download','تحميل المحرك أول مرة…',received,length)}
 if(received<MODEL_MIN||received<Number(response.headers.get('content-length')))throw fail('load');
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
  const weights=await getModel();
  progress('init','جارٍ تجهيز محرك التلاوة…');
  const created=await ort.InferenceSession.create(weights,{executionProviders:['wasm'],graphOptimizationLevel:'all'});
  if(!created.inputNames.includes('x')||!created.inputNames.includes('x_lens'))throw fail('load');
  session=created;
  progress('ready','المحرك جاهز.');
 })();
 // The runtime refuses to start twice, so the next attempt loads it afresh.
 try{await loading}catch(e){
  console.warn(e);session=null;self.ort=undefined;
  if(/protobuf/i.test(e?.message))try{await (await caches.open(CACHE)).delete(MODEL+'model.int8.onnx')}catch{} // a damaged copy
  throw fail('load')}finally{loading=null}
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
 try{
  await init();const wave=new Float32Array(e.data.pcm);if(wave.length<3200)throw fail('short');
  const segmenter=new LiveAudio.Segmenter(),clips=[...segmenter.push(wave),...segmenter.finish()];let words=[];
  for(let i=0;i<clips.length;i++){progress('analysis','تحليل المقطع '+(i+1)+' من '+clips.length,i,clips.length);words=QuranEngine.stitch(words,await QuranEngine.hear(session,ort,clips[i]),clips[i].join)}
  postMessage({type:'result',id,...heard(words),chunks:clips.length});
 }catch(error){console.warn(error);const code=codeOf(error);postMessage({type:'error',id,code,message:MESSAGE[code]})}finally{running=false}
};

// A live session can accept chunks even while the model downloads. One inference
// at a time is run on the same local model; no audio is sent over the network.
let live=null;
const LIMIT=16000*605;
function heard(words){
 const {raw,confidence,letters}=QuranEngine.summary(words);
 return {text:raw,raw,wordConf:words.map(w=>+w.conf.toFixed(3)),confidence,letters};
}
function liveSnapshot(state){
 return {id:state.id,...heard(state.words),chunks:state.chunks,seconds:state.segmenter.total/16000,processedSeconds:state.processed};
}
function failLive(state,error){
 if(state!==live)return;
 console.warn(error);live=null;const code=codeOf(error);postMessage({type:'live-error',id:state.id,code,message:MESSAGE[code]});
}
async function pumpLive(state){
 if(state.pumping||state!==live)return;
 state.pumping=true;
 try{
  await init();if(state!==live)return;
  if(!state.ready){state.ready=true;postMessage({type:'live-ready',id:state.id})}
  while(state.queue.length&&state===live){
   const clip=state.queue.shift(),words=await QuranEngine.hear(session,ort,clip);
   if(state!==live)return;
   state.words=QuranEngine.stitch(state.words,words,clip.join);
   state.chunks++;state.processed=clip.start+clip.length/16000;
   postMessage({type:'live-update',...liveSnapshot(state),queued:state.queue.length});
   await new Promise(done=>setTimeout(done)); // let new sound, a stop or a cancel in
  }
  if(state===live&&state.stopping){
   const final=liveSnapshot(state);final.processedSeconds=final.seconds;
   // At the limit everything heard goes out before the notice that ends the session.
   if(state.limit){postMessage({type:'live-update',...final,queued:0});failLive(state,fail('limit'))}
   else{live=null;postMessage({type:'live-result',...final})}
  }
 }catch(e){failLive(state,e)}
 finally{state.pumping=false;if(state===live&&(state.queue.length||state.stopping))pumpLive(state)}
}
function stopLive(state,limit=false){state.stopping=true;state.limit=limit;state.queue.push(...state.segmenter.finish());pumpLive(state)}
function handleLive(msg){
 const {type,id}=msg;
 if(type==='live-start'){
  if(running||live){postMessage({type:'live-error',id,code:'busy',message:MESSAGE.busy});return}
  live={id,segmenter:new LiveAudio.Segmenter(),queue:[],words:[],chunks:0,processed:0,second:0,pumping:false,ready:false,stopping:false,limit:false};
  pumpLive(live);return;
 }
 const state=live;if(!state||state.id!==id)return;
 if(type==='live-cancel'){live=null;return}
 if(type==='live-chunk'&&!state.stopping){
  try{
   const wave=new Float32Array(msg.pcm),room=LIMIT-state.segmenter.total;
   state.queue.push(...state.segmenter.push(wave.length>room?wave.subarray(0,room):wave));
   const second=Math.floor(state.segmenter.total/16000);
   if(second>state.second){state.second=second;postMessage({type:'live-level',id,...state.segmenter.level()})}
   if(wave.length>=room)stopLive(state,true);else if(state.queue.length)pumpLive(state);
  }catch(e){failLive(state,e)}
 }
 if(type==='live-stop'){if(state.stopping)state.limit=false;else stopLive(state)}
}
