'use strict';
/* Listening: tap any word on the mushaf to hear it from the chosen reciter, or play from it onwards.
   Audio streams from everyayah.com; words-<reciter>.json holds, for every ayah, each word's
   gap from the end of the previous word and its length, in hundredths of a second. */
const Listen=(()=>{
  const reciters={
    husary:['الحصري','Husary_64kbps'],
    muallim:['الحصري · المعلّم','Husary_Muallim_128kbps'],
    minshawy:['المنشاوي','Minshawy_Murattal_128kbps'],
    alafasy:['العفاسي','Alafasy_128kbps']
  };
  const pad=n=>String(n).padStart(3,'0');
  const times={},buffers=new Map();
  let ctx,source,run=0,frame=0,picked=null,mode='',reciter='husary';
  try{const saved=localStorage.getItem('mirdad-reciter');if(reciters[saved])reciter=saved}catch{}
  const on=()=>document.body.classList.contains('listening');

  // [[start,end],…] in seconds, one entry per word of the ayah.
  function spans(flat){
    const out=[];let t=0;
    for(let i=0;i<flat.length;i+=2){const start=t+flat[i],end=start+flat[i+1];out.push([start/100,end/100]);t=end}
    return out;
  }
  function loadTimes(id){
    return times[id]??=fetch('words-'+id+'.json?v=1').then(r=>{if(!r.ok)throw Error('times');return r.json()})
      .catch(e=>{delete times[id];throw e});
  }
  function loadAudio(id,s,a){
    const key=id+':'+s+':'+a;
    let hit=buffers.get(key);
    if(hit)buffers.delete(key);
    else hit=fetch('https://everyayah.com/data/'+reciters[id][1]+'/'+pad(s)+pad(a)+'.mp3',{signal:AbortSignal.timeout(45000)})
      .then(r=>{if(!r.ok)throw Error('audio');return r.arrayBuffer()}).then(b=>ctx.decodeAudioData(b))
      .catch(e=>{buffers.delete(key);throw e});
    buffers.set(key,hit);
    // Decoded audio is large: keep only the last few ayahs.
    while(buffers.size>4)buffers.delete(buffers.keys().next().value);
    return hit;
  }

  // The rub-el-hizb sign is a glyph of its own at the head of its ayah, not a word.
  const wordNodes=v=>[...($('mushafStage')?.querySelectorAll('.ms-seg[data-w][data-s="'+v.s+'"][data-a="'+v.a+'"]:not(.ms-hizb)')||[])];
  function mark(v,w){
    const stage=$('mushafStage');
    if(!stage)return;
    const node=v&&wordNodes(v)[w];
    const old=stage.querySelector('.h-word');
    if(old===node)return;
    document.querySelectorAll('.h-word').forEach(n=>n.classList.remove('h-word'));
    node?.classList.add('h-word');
    MushafView.paintHighlights(stage);
  }
  function show(){
    const text=picked&&QuranHelpers.surahName(picked.s)+' · الآية '+toAr(picked.a);
    $('listenRef').textContent=text||'المس أي كلمة لتسمعها من القارئ';
    for(const [id,name] of [['listenWord','word'],['listenAyah','ayah'],['listenOn','on']]){
      $(id).disabled=!picked||(name==='word'&&picked.w==null);
      $(id).setAttribute('aria-pressed',mode===name);
    }
  }
  function stop(){
    run++;mode='';
    cancelAnimationFrame(frame);
    if(source){source.onended=null;try{source.stop()}catch{}source=null}
    $('listenBar').classList.remove('loading');
    show();
  }
  function sound(buffer,from,to){
    return new Promise(done=>{
      const node=source=ctx.createBufferSource(),gain=ctx.createGain(),at=ctx.currentTime+.02,length=Math.max(.05,to-from);
      node.buffer=buffer;node.connect(gain).connect(ctx.destination);
      // A word is cut out of connected recitation: soften both edges so that they do not click.
      gain.gain.setValueAtTime(0,at);gain.gain.linearRampToValueAtTime(1,at+.012);
      gain.gain.setValueAtTime(1,at+length-.03);gain.gain.linearRampToValueAtTime(0,at+length);
      node.onended=done;node.start(at,from,length);
      node.began=at-from;
    });
  }
  function follow(v,words){
    const node=source,tick=()=>{
      if(source!==node)return;
      const t=ctx.currentTime-node.began,w=words.findLastIndex(x=>x[0]<=t+.03);
      if(w>=0){picked={...v,w};mark(v,w)}
      frame=requestAnimationFrame(tick);
    };
    tick();
  }
  const following=v=>v.a<QuranHelpers.ayahCount(v.s)?{s:v.s,a:v.a+1}:v.s<114?{s:v.s+1,a:1}:null;

  async function play(kind,v,w=0){
    stop();
    const id=run,voice=reciter,mine=()=>id===run;
    mode=kind;picked={...v,w:v.w===null?null:w};show();mark(v,w);
    $('listenBar').classList.add('loading');
    try{
      // Must run inside the tap, or iOS keeps the sound locked.
      ctx??=new (window.AudioContext||window.webkitAudioContext)();
      if(ctx.state!=='running')await ctx.resume();
      while(v){
        const [all,buffer]=await Promise.all([loadTimes(voice),loadAudio(voice,v.s,v.a)]);
        if(!mine())return;
        const words=spans(all[v.s-1][v.a-1]);
        $('listenBar').classList.remove('loading');
        if(kind==='word'){
          await sound(buffer,words[w][0],Math.min(buffer.duration,words[w][1]));
          break;
        }
        if(MUSHAF_INDEX[coordKey(v)]!==pageNumber)goToPage(MUSHAF_INDEX[coordKey(v)]);
        picked={...v,w};show();
        const ended=sound(buffer,w?words[w][0]:0,buffer.duration);
        follow(v,words);
        const next=kind==='on'?following(v):null;
        if(next)loadAudio(voice,next.s,next.a).catch(()=>{});
        await ended;
        if(!mine())return;
        cancelAnimationFrame(frame);
        if(next?.a===1&&next.s!==9){
          const basmala=await loadAudio(voice,1,1);
          if(!mine())return;
          goToPage(MUSHAF_INDEX[coordKey(next)]);mark(null);
          await sound(basmala,0,basmala.duration);
          if(!mine())return;
        }
        if(next)savePlace(next);
        v=next;w=0;
      }
      if(mine())stop();
    }catch(e){
      if(!mine())return;
      console.error(e);stop();
      toast(navigator.onLine?'تعذّر تشغيل التلاوة. أعد المحاولة.':'الاستماع يحتاج اتصالًا بالإنترنت.','bad');
    }
  }

  // Returns true when the tap was used for listening.
  function tap(target){
    if(!on())return false;
    const node=target.closest('.ms-seg');
    if(!node)return true;
    const v={s:+node.dataset.s,a:+node.dataset.a},w=wordNodes(v).indexOf(node);
    savePlace(v);
    // The ayah number, or a page whose word glyphs have not arrived yet: the whole ayah.
    if(w<0)play('ayah',v);
    else play('word',v,w);
    return true;
  }
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      if(on()) $('reading').style.setProperty('--listen-height', $('listenBar').offsetHeight+'px');
    }).observe($('listenBar'));
  }
  function open(){
    if(locked())return;
    closeModal();
    $('currentResult').hidden=true;
    document.body.classList.add('listening');
    highlightPlace($('mushafStage'),null);
    if(navigator.audioSession)navigator.audioSession.type='playback';
    picked=null;show();
    if (!('ResizeObserver' in window)) window.dispatchEvent(new Event('resize'));
    loadTimes(reciter).catch(()=>{});
    $('listenClose').focus({preventScroll:true});
  }
  function close(){
    if(!on())return;
    stop();mark(null);
    // Recitation needs the microphone back.
    if(navigator.audioSession)navigator.audioSession.type='auto';
    document.body.classList.remove('listening');
    document.body.classList.add('controls');
    if (!('ResizeObserver' in window)) window.dispatchEvent(new Event('resize'));
    $('listenBtn').focus({preventScroll:true});
  }

  $('listenReciter').innerHTML=Object.entries(reciters).map(([id,[name]])=>'<option value="'+id+'">'+name+'</option>').join('');
  $('listenReciter').value=reciter;
  $('listenReciter').onchange=e=>{
    reciter=e.target.value;
    try{localStorage.setItem('mirdad-reciter',reciter)}catch{}
    const again=mode||(picked?.w!=null?'word':''),v=picked;
    if(v&&again)play(again,{s:v.s,a:v.a},v.w||0);
    else{stop();loadTimes(reciter).catch(()=>{})}
  };
  $('listenBtn').onclick=open;
  $('listenClose').onclick=close;
  $('listenWord').onclick=()=>play('word',{s:picked.s,a:picked.a},picked.w);
  $('listenAyah').onclick=()=>mode==='ayah'?stop():play('ayah',{s:picked.s,a:picked.a});
  $('listenOn').onclick=()=>mode==='on'?stop():play('on',{s:picked.s,a:picked.a},picked.w||0);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&on()&&$('modalWrap').hidden){e.preventDefault();close()}},true);
  return {tap,spans,reciters};
})();
