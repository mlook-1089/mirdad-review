/* Browser-side audio features and greedy CTC decoding for the pinned Quran ASR model.
   Implements the published Kaldi-compatible fbank recipe (16 kHz, no dither). */
(function(root){
'use strict';
const SR=16000,N=512,L=400,H=160,B=80,EPS=1.1920928955078125e-7;
const tokens=['','ء','ا','ب','ت','ث','ج','ح','خ','د','ذ','ر','ز','س','ش','ص','ض','ط','ظ','ع','غ','ف','ق','ك','ل','م','ن','ه','و','ي',' '];
const win=Float64Array.from({length:L},(_,i)=>Math.pow(.5-.5*Math.cos(2*Math.PI*i/(L-1)),.85));
const rev=Uint16Array.from({length:N},(_,i)=>{let r=0;for(let b=0;b<9;b++)r=r*2+((i>>b)&1);return r});
const cs=Float64Array.from({length:N/2},(_,i)=>Math.cos(-2*Math.PI*i/N));
const sn=Float64Array.from({length:N/2},(_,i)=>Math.sin(-2*Math.PI*i/N));
const mel=f=>1127*Math.log(1+f/700);
const lo=mel(20),step=(mel(7600)-lo)/(B+1);
const banks=Array.from({length:B},(_,b)=>{let a=[];for(let k=0;k<N/2;k++){let m=mel(k*SR/N),left=lo+b*step,center=left+step,right=center+step;let w=m>left&&m<right?(m<=center?(m-left)/step:(right-m)/step):0;if(w>0)a.push([k,w])}return a});
function reflect(i,n){if(i<0)i=-i-1;if(i>=n)i=2*n-1-i;return Math.max(0,Math.min(n-1,i))}
function fbank(wave){
 const frames=Math.floor((wave.length+H/2)/H);
 if(!frames) return {data:new Float32Array(0),frames:0};
 const data=new Float32Array(frames*B),frame=new Float64Array(L),re=new Float64Array(N),im=new Float64Array(N),power=new Float64Array(N/2);
 for(let t=0;t<frames;t++){
   const start=t*H+H/2-L/2;let sum=0;
   for(let i=0;i<L;i++){let v=wave[reflect(start+i,wave.length)];frame[i]=v;sum+=v}
   const mean=sum/L;
   re.fill(0);im.fill(0);
   for(let i=0;i<L;i++){const v=frame[i]-mean,pre=i?v-.97*(frame[i-1]-mean):v*.03;re[rev[i]]=pre*win[i];}
   for(let size=2;size<=N;size*=2){let h=size/2,step=N/size;for(let st=0;st<N;st+=size){for(let j=0;j<h;j++){let a=st+j,b=a+h,k=j*step,rr=cs[k]*re[b]-sn[k]*im[b],ii=sn[k]*re[b]+cs[k]*im[b];re[b]=re[a]-rr;im[b]=im[a]-ii;re[a]+=rr;im[a]+=ii}}}
   for(let k=0;k<N/2;k++)power[k]=re[k]*re[k]+im[k]*im[k];
   for(let b=0;b<B;b++){let v=0;for(const [k,w] of banks[b])v+=power[k]*w;data[t*B+b]=Math.log(Math.max(EPS,v))}
 }
 return {data,frames}
}
const STEP=.04; // seconds per output frame
/* Greedy CTC. Every word keeps its place in time: {text,start,end,conf}. */
function decode(logits,count,dim=31,at=0){
 const words=[],times=[];let previous=-1,word=null;
 for(let t=0;t<count;t++){
  const off=t*dim;let best=0;for(let i=1;i<dim;i++)if(logits[off+i]>logits[off+best])best=i;
  if(best===30)word=null;
  else if(best!==0&&best!==previous){
   let denominator=0;for(let i=0;i<dim;i++)denominator+=Math.exp(logits[off+i]-logits[off+best]);
   const time=at+(t+.5)*STEP;if(!word)words.push(word={text:'',start:time,end:time,sum:0});
   word.text+=tokens[best]??'';word.end=time;times.push(time);word.sum+=1/denominator;
  }
  previous=best;
 }
 return {...summary(words.map(({sum,...w})=>({...w,conf:sum/w.text.length}))),times};
}
function summary(words){
 let letters=0,sum=0;for(const w of words){letters+=w.text.length;sum+=w.conf*w.text.length}
 return {raw:words.map(w=>w.text).join(' '),confidence:letters?sum/letters:0,letters,words};
}
async function infer(session,ort,wave,at=0){
 const x=fbank(wave);if(x.frames<10)return {...summary([]),times:[]};
 const out=await session.run({x:new ort.Tensor('float32',x.data,[1,x.frames,B]),x_lens:new ort.Tensor('int64',BigInt64Array.of(BigInt(x.frames)),[1])});
 const logits=out.log_probs,n=Number(out.log_probs_len.data[0]);return decode(logits.data,Math.min(n,logits.dims[1]),logits.dims[2],at);
}
/* Where a clip is quiet for a moment, and whether the model wrote nothing during a
   voiced stretch of it, between begin and finish. It was trained on single ayahs: given two short ones it may
   skip a part (كلا سيعلمون ثم كلا سيعلمون) that it hears well when alone. */
function inspect(wave,times,at=0,begin=at,finish=at+wave.length/SR){
 const hop=320,energy=[];for(let i=0;i+hop<=wave.length;i+=hop){let e=0;for(let j=i;j<i+hop;j++)e+=wave[j]*wave[j];energy.push(Math.sqrt(e/hop))}
 const s=[...energy].sort((a,b)=>a-b),low=s[Math.floor(s.length*.05)]||0,high=s[Math.floor(s.length*.8)]||0,floor=Math.max(low*1.4,low+.15*(high-low)),dips=[];
 for(let i=0,run=0;i<=energy.length;i++){if(energy[i]<floor){run++;continue}if(run>=8&&i<energy.length)dips.push({from:(i-run)*hop,to:i*hop});run=0}
 const marks=[begin,...times.filter(t=>t>begin&&t<finish),finish];let hole=null;
 for(let i=1;i<marks.length;i++){
  const from=Math.floor((marks[i-1]-at)*50),to=Math.floor((marks[i]-at)*50);if(to-from<50)continue;
  // A held vowel is written at its start, so up to 3 s may pass in silence; a voice
  // that returned after a dip, or that opens the clip, must be written at once.
  const dip=dips.filter(d=>d.from>=from*hop&&d.to<=to*hop).at(-1),voiced=(a,b)=>{let n=0;for(let k=a;k<b;k++)if(energy[k]>=floor)n++;return n/50};
  if(voiced(from,to)>=(i===1?1:3)||dip!=null&&voiced(Math.ceil(dip.to/hop),to)>=.8)hole={from:hole?hole.from:from*hop,to:to*hop};
 }
 return {dips,hole};
}
/* One clip of the Segmenter to timed words. A stretch in which something was skipped
   is heard again in parts, from the dip before it to the dip after it. */
async function hear(session,ort,clip){
 const at=clip.start||0,gain=clip.gain||1,wave=gain===1?clip:clip.map(v=>v*gain),{words,times}=await infer(session,ort,wave,at),{dips,hole}=inspect(wave,times,at,clip.join??at,clip.cut);
 if(!hole)return words;
 let cuts=[0];for(const d of dips){const c=Math.round((d.from+d.to)/2);if(c-cuts.at(-1)>=SR&&wave.length-c>=SR)cuts.push(c)}
 cuts.push(wave.length);
 const first=cuts.filter(c=>c<=hole.from+SR/4).length-1,last=cuts.findIndex(c=>c>=hole.to-SR/4);cuts=cuts.slice(Math.max(0,first),last<0?cuts.length:last+1);
 if(cuts.length===2&&cuts[1]-cuts[0]===wave.length)return words;
 const from=at+cuts[0]/SR,to=at+cuts.at(-1)/SR,again=[],middle=w=>(w.start+w.end)/2,old=words.filter(w=>middle(w)>=from&&middle(w)<to),sure=a=>a.reduce((n,w)=>n+(w.conf>=.7?w.text.length:0),0);
 for(let i=1;i<cuts.length;i++)again.push(...(await infer(session,ort,wave.slice(cuts[i-1],cuts[i]),at+cuts[i-1]/SR)).words);
 return sure(again)>sure(old)?[...words.filter(w=>middle(w)<from),...again,...words.filter(w=>middle(w)>=to)]:words;
}
/* Join the words of a clip to those before it. Around a forced cut both clips heard
   the same seconds: join at a word they agree on; failing that, pair words by time and
   of each pair believe the clip that heard it whole, or with more sound around it. */
function stitch(words,next,join=null,overlap=1.5){
 if(join==null||!words.length||!next.length)return words.concat(next);
 let best=null;
 for(let i=words.length-1;i>=0&&words[i].end>=join-overlap;i--)for(let j=0;j<next.length&&next[j].start<=join+overlap;j++){
  const shift=Math.abs(words[i].start-next[j].start);if(words[i].text!==next[j].text||shift>.6)continue;
  const cost=Math.abs((words[i].start+words[i].end)/2-join)+2*shift;if(!best||cost<best.cost)best={cost,i,j};
 }
 if(best)return words.slice(0,best.i+1).concat(next.slice(best.j+1));
 const from=join-overlap,EDGE=.3,head=words.filter(w=>w.end<from),slots=[];
 const heard=words.slice(head.length).map(w=>({w,side:0,part:w===words.at(-1)&&w.end>join+overlap-EDGE}))
  .concat(next.map(w=>({w,side:1,part:w===next[0]&&w.start<from+EDGE}))).sort((a,b)=>a.w.start-b.w.start);
 for(const h of heard){const s=slots.at(-1);if(s&&h.w.start<s.end+.05){s.items.push(h);s.end=Math.max(s.end,h.w.end)}else slots.push({items:[h],start:h.w.start,end:h.w.end})}
 for(const s of slots){
  const sides=[0,1].map(k=>s.items.filter(h=>h.side===k)),part=sides.map(a=>a.some(h=>h.part));
  let k=(s.start+s.end)/2<join?0:1;
  if(!sides[0].length||!sides[1].length){k=sides[0].length?0:1;if(k?s.items[0].w===next[0]&&s.start<join&&(s.start<from+.45||next[0].conf<.7):part[0])continue}
  else if(part[k]&&!part[1-k])k=1-k;
  // One long word may span several of the other side's: keep what lies beyond them.
  const [a,b]=sides.map(x=>x.map(h=>h.w));
  if(k)head.push(...a.filter(w=>b.length&&w.start<b[0].start-.4),...b);
  else head.push(...a,...b.filter(w=>a.length&&w.start>=join&&w.start>a.at(-1).start+.4));
 }
 return head;
}
root.QuranEngine={fbank,decode,infer,inspect,hear,stitch,summary};
if(typeof module!=='undefined')module.exports=root.QuranEngine;
})(typeof self!=='undefined'?self:globalThis);
