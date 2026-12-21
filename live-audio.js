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
class Segmenter{
 constructor({rate=RATE,minSec=1.25,maxSec=10,pauseSec=.25}={}){
  this.rate=rate;this.frameSize=Math.round(rate*.02);this.minSamples=Math.round(rate*minSec);this.maxSamples=Math.round(rate*maxSec);this.stopAfter=Math.ceil(pauseSec/.02);this.maxQuietKeep=Math.round(rate*.16);
  this.frames=[];this.samples=0;this.trailing=0;this.peak=0;this.seen=0;this.pending=new Float32Array(0);this.speech=false;this.total=0;
 }
 _emit(){
  if(!this.samples){return null}
  let n=this.samples;
  if(this.trailing>0)n=Math.max(0,n-this.trailing*this.frameSize+Math.min(this.trailing*this.frameSize,this.maxQuietKeep));
  const clip=new Float32Array(n);let offset=0;
  for(const f of this.frames){if(offset>=n)break;const part=f.subarray(0,n-offset);clip.set(part,offset);offset+=part.length}
  const eligible=this.speech&&clip.length>=this.rate*.55;
  this.frames=[];this.samples=0;this.trailing=0;this.speech=false;
  return eligible?clip:null;
 }
 _frame(frame,emitted){
  let sum=0;for(const v of frame)sum+=v*v;const rms=Math.sqrt(sum/Math.max(1,frame.length));
  this.peak=Math.max(rms,this.peak*.998);const floor=Math.max(.004,Math.min(.055,this.peak*.12)),quiet=rms<floor;
  if(!this.speech&&quiet){
   this.frames.push(frame);this.samples+=frame.length;
   while(this.samples>this.maxQuietKeep&&this.frames.length>1){this.samples-=this.frames.shift().length}
   return;
  }
  if(!quiet){this.speech=true;this.trailing=0}else this.trailing++;
  this.frames.push(frame);this.samples+=frame.length;
  if((this.samples>=this.minSamples&&this.trailing>=this.stopAfter)||this.samples>=this.maxSamples){
   const clip=this._emit();if(clip)emitted.push(clip);
  }
 }
 push(input){
  this.total+=input.length;let data=new Float32Array(this.pending.length+input.length);data.set(this.pending);data.set(input,this.pending.length);
  const emitted=[];let offset=0;while(offset+this.frameSize<=data.length){this._frame(data.slice(offset,offset+this.frameSize),emitted);offset+=this.frameSize}this.pending=data.slice(offset);return emitted;
 }
 finish(){const emitted=[];if(this.pending.length){this._frame(this.pending,emitted);this.pending=new Float32Array(0)}const clip=this._emit();if(clip)emitted.push(clip);return emitted}
}
root.LiveAudio={Resampler,Segmenter,RATE};if(typeof module!=='undefined')module.exports=root.LiveAudio;
})(typeof self!=='undefined'?self:globalThis);
