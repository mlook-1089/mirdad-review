(function(root){
'use strict';
const norm=s=>String(s||'').normalize('NFKC').replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g,'').replace(/[أإآٱ]/g,'ا').replace(/[ؤئ]/g,'ء').replace(/ى/g,'ي').replace(/ة/g,'ه').replace(/[^\u0621-\u063A\u0641-\u064A\s]/g,' ').replace(/\s+/g,' ').trim();
const words=s=>norm(s).split(' ').filter(Boolean);
const isti=words('أعوذ بالله من الشيطان الرجيم'),bism=words('بسم الله الرحمن الرحيم');
function removePhrases(raw,plan,offsets){let input=words(raw),skip=0;const same=(a,b,i)=>b.every((w,j)=>a[i+j]===w);if(same(input,isti,0)){skip=isti.length;input=input.slice(skip)}if(plan.id!=='fatiha'&&plan.start?.s!==1&&!(plan.start?.s===27&&plan.start.a<=30&&plan.end.a>=30)){let t=[];for(let i=0;i<input.length;i++){if(same(input,bism,i)){i+=bism.length-1;continue}offsets.push(i+skip+1);t.push(input[i])}input=t}else input.forEach((_,i)=>offsets.push(i+skip+1));return input}
function align(plan,raw){
 const offsets=[],actual=removePhrases(raw,plan,offsets),reference=plan.verses.flatMap(words);if(actual.length>5000||reference.length>5000)throw Error('ورد طويل لهذه النسخة');
 // The recognizer uses ordinary spelling where the Uthmani text has a dagger alif.
 const spelled=plan.verses.flatMap(v=>words(v.replace(/\u0670/g,'ا')));
 const sameWord=(i,j)=>reference[i]===actual[j]||(spelled.length===reference.length&&spelled[i]===actual[j]);
 const n=reference.length,m=actual.length,dp=Array.from({length:n+1},()=>new Uint16Array(m+1));
 // Suffix LCS, reconstructed from the beginning. On ties, favor the
 // earliest possible verse rather than attributing repeated words to later
 // verses (critical when only the first verse has arrived).
 for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)dp[i][j]=sameWord(i,j)?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1]);
 let i=0,j=0,consumed=0,matched=new Set();while(i<n&&j<m){if(sameWord(i,j)){matched.add(i);consumed=offsets[j];i++;j++}else if(dp[i+1][j]>dp[i][j+1])i++;else j++}
 let offset=0,items=plan.verses.map((v,index)=>{let count=words(v).length,start=offset;offset+=count;let hit=0;for(let k=start;k<offset;k++)if(matched.has(k))hit++;return {verse:v,index:index+1,count,matched:hit,status:hit===count?'matched':hit?'partial':'missing'}});
 const pct=Math.round(100*matched.size/Math.max(n,1)),purity=matched.size/Math.max(m,1),extra=m-matched.size,verified=items.filter(v=>v.status==='matched').length;
 return {consumed,pct,items,purity,extra,verified,total:items.length,matched:matched.size,expected:n,actual:m};
}
function verify(plan,raw,confidence,allPlans,options={}){
 const a=align(plan,raw),c=Number(confidence)||0;
 let status='unverified',match=null,complete=null,reason='لم يتمكن المحرك من التحقق بثقة كافية. أعد تسجيل الورد في مكان هادئ.';
 const sufficient=options.letters>=3&&c>=.72&&a.actual>0;
 if(!sufficient){return {...a,status,match,complete,confidence:c,reason}}
 const other=allPlans.filter(p=>p.id!==plan.id).map(p=>({plan:p,...align(p,raw)})).sort((x,y)=>(y.pct*y.purity)-(x.pct*x.purity))[0];
 const cleanExtra=a.extra<=Math.max(1,Math.floor(a.expected*.18));
 if(a.matched===a.expected&&a.verified===a.total&&cleanExtra){status='complete';match=true;complete=true;reason='تعرّف المحرك على جميع كلمات الورد بالترتيب.';}
 else if(a.matched===a.expected&&a.verified===a.total){reason='ظهر الورد كاملًا، لكن رُصدت كلمات زائدة كثيرة؛ أعد التسميع للتحقق من اقتصارك على الورد.';complete=true;}
 else if(a.verified>=1&&a.purity>=.8&&a.matched<a.expected&&c>=.78){status='incomplete';match=true;complete=false;reason='تعرّف المحرك على جزء من الورد؛ راجع مواضع النقص ثم أعد تسميع الورد المطلوب.';}
 else if(other&&other.pct>=90&&other.purity>=.75&&a.pct<65&&c>=.78){status='wrong';match=false;complete=false;reason='التلاوة أقرب إلى '+other.plan.title+'؛ وليست إلى الورد المطلوب.';}
 else if(a.pct<=20&&c>=.85&&a.actual>=4){status='wrong';match=false;complete=false;reason='لم يتعرف المحرك على المقدار المطلوب في التسجيل.';}
 else if(a.verified>=1&&a.purity>=.65&&a.matched<a.expected&&c>=.78){status='incomplete';match=true;complete=false;reason='تعرّف المحرك على جزء من الورد. راجع مواضع النقص ثم أعد تسجيل الورد المطلوب كاملًا.';}
 return {...a,status,match,complete,confidence:c,reason};
}
// Keep words spoken across the page boundary for the next face.
function splitPage(plan,snapshot){
 const tokens=words(snapshot.text);
 if(!tokens.length||snapshot.letters<3||!(snapshot.confidence>=.72))return null;
 const m=align(plan,snapshot.text);
 if(!m.consumed||m.items.at(-1)?.status!=='matched'||m.pct<70)return null;
 const prefix=tokens.slice(0,m.consumed).join(' ');
 const result=verify(plan,prefix,snapshot.confidence,[plan],{letters:snapshot.letters});
 if(!['complete','incomplete'].includes(result.status))return null;
 return {result,consumed:m.consumed,rest:tokens.slice(m.consumed).join(' ')};
}
root.QuranMatch={norm,words,align,verify,splitPage};
if(typeof module!=='undefined')module.exports=root.QuranMatch;
})(typeof self!=='undefined'?self:globalThis);
