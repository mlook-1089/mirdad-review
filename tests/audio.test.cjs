const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {Segmenter,Resampler}=require('../live-audio');
const Engine=require('../quran-engine');
const RATE=16000;
let seed=5;
const rnd=()=>(seed=(seed*48271)%2147483647)/2147483647*2-1;
// A hum that swells three times a second stands in for the voice: [seconds, level] pairs, over a noise floor.
function sound(parts,floor=.0002){
  const out=[];
  for(const [sec,level] of parts)for(let i=0;i<sec*RATE;i++){const t=out.length/RATE;out.push(level*(1.41+.8*Math.sin(6*Math.PI*t))*Math.sin(600*Math.PI*t)+floor*rnd())}
  return Float32Array.from(out);
}
function cut(x,options){
  const s=new Segmenter(options),clips=[];
  for(let i=0;i<x.length;i+=3200)clips.push(...s.push(x.slice(i,i+3200)));
  clips.push(...s.finish());
  return {clips,s};
}
const end=c=>c.start+c.length/RATE;
// Every moment of [from,to] is inside some clip.
const covered=(clips,from,to)=>{let at=from;for(const c of clips)if(c.start<=at+.05)at=Math.max(at,end(c));return at>=to-.05};
const words=list=>list.map(([text,start,finish,conf=.99])=>({text,start,end:finish,conf}));
const texts=list=>list.map(w=>w.text).join(' ');

test('clips end at real pauses, not at short dips',()=>{
  const {clips}=cut(sound([[.5,0],[3,.1],[.25,0],[3,.1],[.8,0],[3,.1],[.8,0]]));
  assert.equal(clips.length,2);
  assert.ok(clips.every(c=>c.join===null));
  assert.ok(covered(clips.slice(0,1),.6,6.7)&&covered(clips.slice(1),7.6,10.5));
});
test('steady noise does not hide the pauses',()=>{
  const {clips}=cut(sound([[.6,0],[4,.1],[.8,0],[4,.1],[.8,0],[4,.1],[.8,0]],.05));
  assert.equal(clips.length,3);
  assert.ok(clips.every(c=>c.join===null));
});
test('a minute without a pause is cut with overlap and nothing is lost',()=>{
  const {clips}=cut(sound([[60,.1]]));
  assert.ok(covered(clips,.1,60));
  for(const [i,c] of clips.entries()){
    assert.ok(c.length<=13.1*RATE);
    if(i){assert.ok(c.start<c.join-1&&end(clips[i-1])>c.join+1);assert.equal(c.join,clips[i-1].cut)}
  }
});
test('a knock does not make a quiet voice disappear',()=>{
  const x=sound([[.5,0],[28,.02],[.6,0]]);
  for(let i=0;i<.15*RATE;i++)x[5*RATE+i]+=.9*rnd();
  assert.ok(covered(cut(x).clips,.6,28.4));
});
test('a very faint voice is kept, lifted, and reported',()=>{
  const {clips,s}=cut(sound([[.5,0],[5,.003],[.8,0],[3,.003]],.00005));
  assert.equal(clips.length,2);
  assert.ok(clips[0].gain>10);
  assert.equal(s.level().state,'quiet');
});
test('a short last word survives',()=>{
  const {clips}=cut(sound([[.5,0],[3,.1],[1,0],[.3,.1]]));
  assert.equal(clips.length,2);
  assert.ok(covered(clips.slice(1),4.5,4.8));
});
test('silence and steady noise produce no clips',()=>{
  for(const floor of [0,.0005,.05]){
    const {clips,s}=cut(sound([[20,0]],floor));
    assert.equal(clips.length,0);
    assert.equal(s.level().state,'silent');
  }
});
test('loud background is reported, a clean voice is not',()=>{
  const parts=[[1,0],[4,.1],[.8,0],[4,.1],[.8,0],[2,.1]];
  assert.equal(cut(sound(parts,.09)).s.level().state,'noisy');
  assert.equal(cut(sound(parts)).s.level().state,'ok');
});
test('buffered sound stays bounded',()=>{
  const s=new Segmenter(),x=sound([[1,.1]]);
  for(let i=0;i<120;i++){s.push(x);assert.ok(s.frames.length<=13*50)}
});
test('decode gives every word its time and confidence',()=>{
  // Frames: ب ب _ _ space ت _ ت
  const frames=[3,3,0,0,30,4,0,4],logits=new Float32Array(frames.length*31).fill(-20);
  frames.forEach((k,t)=>{logits[t*31+k]=0});
  const r=Engine.decode(logits,frames.length,31,10);
  assert.equal(r.raw,'ب تت');
  assert.equal(r.letters,3);
  assert.deepEqual(r.words.map(w=>[+w.start.toFixed(2),+w.end.toFixed(2)]),[[10.02,10.02],[10.22,10.3]]);
  assert.ok(r.words.every(w=>w.conf>.99&&w.conf<=1));
});
test('clips are joined at a word both heard',()=>{
  const a=words([['ذلك',1,1.5],['الكتب',2,2.6],['لا',3,3.2],['ري',3.6,3.7,.4]]);
  const b=words([['كتب',2.3,2.6,.5],['لا',3.02,3.2],['ريب',3.6,4],['فيه',4.4,4.8]]);
  assert.equal(texts(Engine.stitch(a,b,2.9,.9)),'ذلك الكتب لا ريب فيه');
});
test('a word cut by one clip is taken from the other',()=>{
  const a=words([['هدي',1,1.5],['للمسون',2,3.9]]);
  const b=words([['طمين',2.2,3,.6],['الذين',4.5,5]]);
  assert.equal(texts(Engine.stitch(a,b,3.5,1.5)),'هدي للمسون الذين');
  assert.equal(texts(Engine.stitch(words([['هدي',1,1.5],['لل',2.2,2.4]]),words([['للمتقين',2.2,3.6]]),2,.5)),'هدي للمتقين');
});
test('a repeated phrase is not swallowed by joining',()=>{
  const a=words([['كلا',1,1.4],['سيعلمون',1.8,3]]);
  const b=words([['ثم',4,4.3],['كلا',4.6,5],['سيعلمون',5.4,6.5]]);
  assert.equal(texts(Engine.stitch(a,b)),'كلا سيعلمون ثم كلا سيعلمون');
  assert.equal(texts(Engine.stitch(a,b,3.5,1.5)),'كلا سيعلمون ثم كلا سيعلمون');
});
test('a voiced stretch without words is noticed',()=>{
  const x=sound([[3,.1],[.4,0],[3,.1],[.4,0],[2,.1]]);
  const times=(...spans)=>spans.flatMap(([a,b])=>Array.from({length:Math.round((b-a)*4)},(_,i)=>a+i/4));
  assert.equal(Engine.inspect(x,times([.1,3],[3.5,6.4],[6.9,8.8])).hole,null);
  const {hole}=Engine.inspect(x,times([.1,3],[6.9,8.8]));
  assert.ok(hole.from<=3*RATE&&hole.to>=6.5*RATE);
});
test('resampling keeps length and level',()=>{
  const r=new Resampler(48000),out=r.push(new Float32Array(48000).fill(.5));
  assert.ok(Math.abs(out.length-16000)<=1);
  assert.ok(Math.abs(out[100]-.5)<1e-5);
});

// The real worker with a stub runtime: every run "hears" one word at each second.
function worker({fetch,run,create}={}){
  const root=path.join(__dirname,'..'),messages=[],waiting=[];
  const frame=(n)=>{const d=new Float32Array(n*31).fill(-20);for(let t=0;t<n;t++)d[t*31+(t%25===5?3:t%25===8?30:0)]=0;return d};
  const context={console:{warn(){}},setTimeout,clearTimeout,Response,navigator:{},location:{origin:'http://localhost'},
    caches:{open:async()=>({match:async()=>undefined,put:async()=>{}})},
    fetch:fetch||(async()=>new Response(new Uint8Array(30000001))),
    postMessage(m){messages.push(m);waiting.splice(0).forEach(f=>f())}};
  context.self=context;vm.createContext(context);
  context.importScripts=(...urls)=>{for(const url of urls){
    if(!url.startsWith('http')){vm.runInContext(fs.readFileSync(path.join(root,url.split('?')[0]),'utf8'),context);continue}
    context.ort={env:{wasm:{}},Tensor:class{constructor(type,data,dims){Object.assign(this,{type,data,dims})}},InferenceSession:{create:create||(async()=>({inputNames:['x','x_lens'],
      run:run||(async f=>{const n=Math.floor(f.x.dims[1]/4);return {log_probs:{data:frame(n),dims:[1,n,31]},log_probs_len:{data:[BigInt(n)]}}})}))}};
  }};
  vm.runInContext(fs.readFileSync(path.join(root,'asr-worker.js'),'utf8'),context);
  const send=data=>context.onmessage({data});
  return {messages,send,
    speak(id,x){for(let i=0;i<x.length;i+=RATE)send({type:'live-chunk',id,pcm:x.slice(i,i+RATE).buffer})},
    async until(match){for(;;){const m=messages.find(match);if(m)return m;await new Promise(f=>waiting.push(f))}}};
}
const is=type=>m=>m.type===type;
test('worker: result carries one confidence per word and levels arrive each second',async()=>{
  const w=worker();
  w.send({type:'live-start',id:1});
  w.speak(1,sound([[.5,0],[4,.1],[.8,0],[4,.1],[.7,0]]));
  w.send({type:'live-stop',id:1});
  const r=await w.until(is('live-result'));
  assert.ok(r.text);
  assert.equal(r.wordConf.length,r.text.split(' ').length);
  assert.ok(r.wordConf.every(c=>c>=0&&c<=1));
  assert.equal(w.messages.filter(is('live-level')).length,10);
  assert.ok(w.messages.some(is('live-update')));
});
test('worker: failures are Arabic and coded, and a later start works',async()=>{
  let online=false;
  const w=worker({fetch:async()=>{if(!online)throw new TypeError('Failed to fetch');return new Response(new Uint8Array(30000001))}});
  w.send({type:'live-start',id:1});
  const e=await w.until(is('live-error'));
  assert.equal(e.code,'load');
  assert.doesNotMatch(e.message,/[a-z]/i);
  online=true;
  w.send({type:'live-start',id:2});
  assert.equal((await w.until(is('live-ready'))).id,2);
  w.send({type:'live-start',id:3});
  assert.equal((await w.until(m=>m.id===3)).code,'busy');
});
test('worker: a failed inference never shows the raw exception',async()=>{
  const w=worker({run:async()=>{throw new RangeError('Out of memory')}});
  w.send({type:'live-start',id:1});w.speak(1,sound([[3,.1]]));w.send({type:'live-stop',id:1});
  const e=await w.until(is('live-error'));
  assert.equal(e.code,'infer');
  assert.doesNotMatch(e.message,/[a-z]/i);
});
test('worker: reaching the limit sends everything heard before the notice',async()=>{
  const w=worker();
  w.send({type:'live-start',id:1});
  w.speak(1,sound(Array.from({length:62},()=>[[9,.1],[1,0]]).flat()));
  const e=await w.until(is('live-error')),last=w.messages.filter(is('live-update')).at(-1);
  assert.equal(e.code,'limit');
  assert.ok(last.text&&last.queued===0&&last.processedSeconds===605);
});
test('worker: check and analyze still work',async()=>{
  const w=worker();
  w.send({type:'check'});
  assert.equal((await w.until(is('checked'))).ok,true);
  w.send({type:'analyze',id:7,pcm:sound([[.3,0],[4,.1],[.7,0]]).buffer});
  const r=await w.until(is('result'));
  assert.ok(r.text&&r.confidence>.9&&r.letters);
});
