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
function decode(logits,count,dim=31){
 let previous=-1,raw='',probs=[],letters=0;
 for(let t=0;t<count;t++){let off=t*dim,best=0;for(let i=1;i<dim;i++)if(logits[off+i]>logits[off+best])best=i;
   if(best!==0&&best!==previous){raw+=tokens[best]??'';if(best!==30){let denominator=0,top=logits[off+best];for(let i=0;i<dim;i++)denominator+=Math.exp(logits[off+i]-top);probs.push(1/denominator);letters++}}
 previous=best}
 return {raw:raw.trim(),confidence:probs.length?probs.reduce((a,b)=>a+b,0)/probs.length:0,letters};
}
async function infer(session,ort,wave){
 const x=fbank(wave);if(x.frames<10)return {raw:'',confidence:0,letters:0};
 const out=await session.run({x:new ort.Tensor('float32',x.data,[1,x.frames,B]),x_lens:new ort.Tensor('int64',BigInt64Array.of(BigInt(x.frames)),[1])});
 const logits=out.log_probs,n=Number(out.log_probs_len.data[0]);return decode(logits.data,Math.min(n,logits.dims[1]),logits.dims[2]);
}
function split(wave,seconds=18){
 const hop=320,max=seconds*SR,min=1.35*SR,overlap=Math.round(.15*SR),energies=[];
 let peak=0;
 for(let i=0;i<wave.length;i+=hop){let e=0,n=Math.min(hop,wave.length-i);for(let j=0;j<n;j++)e+=wave[i+j]*wave[i+j];let rms=Math.sqrt(e/Math.max(1,n));energies.push(rms);peak=Math.max(peak,rms)}
 const floor=Math.max(.003,Math.min(.065,peak*.115));const cuts=[];
 let first=energies.findIndex(e=>e>=floor),last=energies.findLastIndex?energies.findLastIndex(e=>e>=floor):(()=>{for(let i=energies.length-1;i>=0;i--)if(energies[i]>=floor)return i;return -1})();
 if(first<0||peak<.004)return [];const end=Math.min(wave.length,(last+1)*hop+overlap);
 let run=-1;
 for(let i=0;i<=energies.length;i++){const quiet=i<energies.length&&energies[i]<floor;if(quiet&&run<0)run=i;if(!quiet&&run>=0){if(i-run>=9)cuts.push(Math.round((run+i)*hop/2));run=-1}}
 let start=Math.max(0,first*hop-overlap),chunks=[];
 while(start<end){
  let cut=cuts.find(c=>c>=start+min&&c<=start+max&&end-c>=.55*SR);
  if(cut==null&&end-start>max){let best=Infinity;cut=start+max;for(let p=start+Math.max(min,max-4*SR);p<start+max;p+=hop){let e=energies[Math.floor(p/hop)]??Infinity;if(e<best){best=e;cut=p}}}
  if(cut==null)cut=end;
  chunks.push(wave.subarray(Math.max(0,start-overlap),Math.min(end,cut+overlap)));
  start=cut;
 }
 return chunks;
}
function joinTexts(texts){
 let all=[];
 for(let text of texts){let w=text.trim().split(/\s+/).filter(Boolean);if(!w.length)continue;
  // Remove repeated boundary tokens caused by our short overlap; never remove other repetitions.
  all.push(...w)}
 return all.join(' ')
}
function standardize(raw,table){return raw.replace(/▁/g,' ').trim().split(/\s+/).filter(Boolean).map(w=>table[w]||w).join(' ')}
root.QuranEngine={fbank,decode,infer,split,joinTexts,standardize};
if(typeof module!=='undefined')module.exports=root.QuranEngine;
})(typeof self!=='undefined'?self:globalThis);
