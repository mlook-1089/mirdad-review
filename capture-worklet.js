/* Microphone PCM capture; no audio is played back. */
class MirdadCapture extends AudioWorkletProcessor {
 constructor(){
  super();this.buffer=new Float32Array(Math.max(1024,Math.round(sampleRate*.2)));this.offset=0;this.stopped=false;
  this.port.onmessage=e=>{if(e.data?.type==='flush'){this._send();this.stopped=true;this.port.postMessage({type:'flushed'})}};
 }
 _send(){if(!this.offset)return;const data=this.buffer.slice(0,this.offset);this.offset=0;this.port.postMessage({type:'pcm',data:data.buffer},[data.buffer])}
 process(inputs,outputs){
  for(const output of outputs[0]||[])output.fill(0);
  if(this.stopped)return false;const channels=inputs[0];if(!channels?.length)return true;
  const count=channels[0].length;
  for(let i=0;i<count;i++){let v=0;for(const c of channels)v+=c[i]||0;this.buffer[this.offset++]=v/channels.length;if(this.offset===this.buffer.length)this._send()}
  return true;
 }
}
registerProcessor('mirdad-capture',MirdadCapture);
