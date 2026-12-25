/* Streaming resampling and pause-aware segmentation. This module is shared by
   the browser, the recognition worker, and the development tests. */
(function(root){
'use strict';
const RATE=16000;
class Resampler{
 constructor(inputRate,outputRate=RATE){
  if(!Number.isFinite(inputRate)||inputRate<=0||inputRate<outputRate)throw Error('معدل الصوت غير مدعوم.');
  this.ratio=inputRate/outputRate;this.remaining=this.ratio;this.sum=0;
 }
 push(input){
  if(this.ratio===1)return new Float32Array(input);
  const out=new Float32Array(Math.ceil(input.length/this.ratio)+1);let n=0;
  for(let i=0;i<input.length;i++){
   let remaining=1,v=Number.isFinite(input[i])?input[i]:0;
   while(remaining>1e-8){let take=Math.min(remaining,this.remaining);this.sum+=v*take;remaining-=take;this.remaining-=take;
    if(this.remaining<1e-7){out[n++]=this.sum/this.ratio;this.sum=0;this.remaining=this.ratio}
   }
  }
  return out.slice(0,n);
 }
 flush(){if(this.remaining>=this.ratio-.001)return new Float32Array(0);let used=this.ratio-this.remaining,v=this.sum/used;this.sum=0;this.remaining=this.ratio;return Float32Array.of(v)}
}
/* Cuts a live recording into clips for the recognizer, which was trained on
   single ayahs: it is at its best on clips that end at real pauses. A pause cut
   is clean; when none comes in time the clip is cut at its quietest moment and
   both sides keep [overlapSec] around it, for QuranEngine.stitch to merge.
   Clips are Float32Arrays with: start (seconds), join (the cut they continue
   from, or null), cut (where the next one continues) and
   gain (what lifts a faint voice to the level the model is used to). */
const HOP=.02,NOISY=4;
class Segmenter{
 constructor({rate=RATE,minSec=1,maxSec=13,pauseSec=.5,overlapSec=1.5,softSec=9,dipSec=.3}={}){
  this.rate=rate;this.frameSize=Math.round(rate*HOP);this.min=minSec/HOP;this.max=maxSec/HOP;this.soft=softSec/HOP;this.dip=Math.round(dipSec/HOP);this.pause=pauseSec/HOP;this.overlap=Math.round(overlapSec/HOP);this.pad=Math.round(.3/HOP);
  this.pending=new Float32Array(0);this.total=0;
  this.frames=[];this.energy=[];this.first=0;this.join=null;this.trailing=0;this.loud=0;this.faint=0;this.fresh=0;
  const w=2*Math.PI*150/rate,a=Math.sin(w)/Math.SQRT2,c=Math.cos(w);this.hp=[(1+c)/2/(1+a),-2*c/(1+a),(1-a)/(1+a),0,0];
  this.recent=[];this.history=new Float32Array(15/HOP);this.known=0;this.noise=0;this.voice=0;this.calm=0;this.background=null;
 }
 // Voice-band energy, smoothed over 100 ms so that noise does not flicker.
 _energy(frame){
  const f=this.hp;let sum=0;
  for(const v of frame){const y=f[0]*v+f[3];f[3]=-2*f[0]*v-f[1]*y+f[4];f[4]=f[0]*v-f[2]*y;sum+=y*y}
  this.recent.push(sum/frame.length);if(this.recent.length>5)this.recent.shift();
  return Math.sqrt(this.recent.reduce((a,b)=>a+b,0)/this.recent.length);
 }
 // Background and voice levels are ranks over the last 15 s: a knock moves neither.
 _levels(e){
  this.history[this.known++%this.history.length]=e;
  if(this.known%10&&this.known>50)return;
  const s=this.history.slice(0,Math.min(this.known,this.history.length)).sort();
  this.noise=s[Math.floor(s.length*.05)];
  const up=s.findIndex(v=>v>Math.max(.0006,this.noise*1.8));this.voice=up<0?0:s[Math.floor(up+(s.length-up)*.6)];
 }
 get pauseLevel(){return Math.max(.0006,this.noise*1.4,this.noise+.15*(this.voice-this.noise))}
 _clip(end){
  const n=Math.min(end,this.frames.length),clip=new Float32Array(this.frames.slice(0,n).reduce((a,f)=>a+f.length,0));let k=0;
  for(let i=0;i<n;i++){clip.set(this.frames[i],k);k+=this.frames[i].length}
  const s=this.energy.slice(0,n).sort((a,b)=>a-b),level=s[Math.floor(s.length*.8)]||0;
  clip.start=this.first*HOP;clip.join=this.join;clip.gain=level>0&&level<.04?Math.min(40,.1/level):1; // only a faint voice needs it
  return clip;
 }
 _drop(n){if(n<=0)return;this.frames.splice(0,n);this.energy.splice(0,n);this.first+=n}
 _reset(){this.trailing=this.loud=this.faint=this.fresh=0;this.join=null}
 _cut(){ // at a pause
  const keep=this.trailing-Math.min(this.trailing,this.pad),clip=this._clip(this.frames.length-keep);
  this._drop(this.frames.length-this.pad);this._reset();return clip;
 }
 _force(){
  const n=this.frames.length,floor=this.pauseLevel,to=n-this.overlap,from=Math.max(this.overlap*2,Math.floor(n*.6));let at=to,best=Infinity;
  for(let i=from;i<=to;i++){let e=0;for(let j=i-4;j<=i+4;j++)e+=this.energy[j]||0;if(e<=best){best=e;at=i}}
  const clip=this._clip(at+this.overlap);clip.cut=(this.first+at)*HOP;
  this._from(at,floor);return clip;
 }
 _from(at,floor){const back=Math.min(at,this.overlap);this.join=(this.first+at)*HOP;this._drop(at-back);this._recount(floor);this.fresh=this.energy.slice(back).filter(e=>e>=floor).length}
 _recount(floor){this.loud=this.energy.filter(e=>e>=floor).length;this.faint=this.frames.length;this.trailing=0;for(let i=this.energy.length;i--&&this.energy[i]<floor;)this.trailing++}
 _frame(frame,out){
  const e=this._energy(frame);this._levels(e);
  this.frames.push(frame);this.energy.push(e);
  const on=Math.max(.0006,Math.min(this.pauseLevel,this.noise*2));
  if(e>=this.pauseLevel){this.trailing=0;this.loud++;this.fresh++;this.calm=0}else{this.trailing++;if(++this.calm>=this.pause)this.background=this.background==null?e:this.background*.95+e*.05}
  if(e>=on)this.faint++;
  if(!this.faint){this._drop(this.frames.length-this.pad);return}
  const n=this.frames.length;
  if(this.join!=null&&this.fresh<5&&this.trailing>=this.pause){this._drop(n-this.pad);this._reset()} // nothing after the cut but the pause
  else if(n-this.trailing>=this.min&&this.trailing>=this.pause&&this.loud>=10)out.push(this._cut());
  else if(this.trailing>=2/HOP){if(this.loud>=5||this.faint>=.5/HOP)out.push(this._cut());else{this._drop(n-this.pad);this._reset()}}
  else if(n>=this.soft&&this.trailing===this.dip){out.push(this._clip(n));this._from(n-Math.floor(this.dip/2),this.pauseLevel)}
  else if(n>=this.max)out.push(this._force());
 }
 // What to tell the student about the sound: noise is judged in real pauses only.
 level(){
  const e=this.recent.length?Math.sqrt(this.recent.reduce((a,b)=>a+b,0)/this.recent.length):0,noise=this.background??this.noise;
  const state=!this.voice||this.calm*HOP>=4?'silent':this.voice<.006?'quiet':this.background>.002&&this.voice<this.background*NOISY?'noisy':'ok';
  return {rms:+e.toFixed(5),noise:+noise.toFixed(5),state};
 }
 push(input){
  this.total+=input.length;const data=new Float32Array(this.pending.length+input.length);data.set(this.pending);data.set(input,this.pending.length);
  const out=[];let offset=0;while(offset+this.frameSize<=data.length){this._frame(data.slice(offset,offset+this.frameSize),out);offset+=this.frameSize}this.pending=data.slice(offset);return out;
 }
 finish(){
  const out=[];if(this.pending.length){this._frame(this.pending,out);this.pending=new Float32Array(0)}
  if((this.join==null||this.fresh>=4)&&(this.loud>=4||this.faint>=.3/HOP))out.push(this._cut());
  this.frames=[];this.energy=[];this._reset();return out;
 }
}
root.LiveAudio={Resampler,Segmenter,RATE};if(typeof module!=='undefined')module.exports=root.LiveAudio;
})(typeof self!=='undefined'?self:globalThis);
