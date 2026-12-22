'use strict';
const http=require('node:http'), fs=require('node:fs'),path=require('node:path');
const handler=require('./api/portal');
const root=__dirname;
const dir=process.env.MIRDAD_HOME||path.join(root,'.local');
fs.mkdirSync(dir,{recursive:true});
process.env.MIRDAD_DB=path.join(dir,'data.json');
const file=path.join(dir,'teacher.txt');
if(!fs.existsSync(file))fs.writeFileSync(file,require('node:crypto').randomBytes(18).toString('base64url'),{mode:0o600});
process.env.MIRDAD_TEACHER_CODE||=fs.readFileSync(file,'utf8').trim();
const mime={'.js':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json'};
const port=Number(process.env.PORT||8765);
http.createServer(async(req,res)=>{
  if(!['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host)){res.writeHead(403);return res.end()}
  const url=req.url.split('?')[0];
  if(url==='/api/portal'){
    try{
      let str='';
      for await(const chunk of req){str+=chunk;if(str.length>16384)throw Error()}
      req.body=JSON.parse(str);
      return handler(req,res);
    }catch{res.writeHead(400);return res.end()}
  }
  const f=url==='/'?'index.html':url==='/teacher'?'teacher.html':url.slice(1);
  if(!/^(index\.html|teacher\.html|manifest\.json|[a-z-]+\.(js|css))$/.test(f)||f==='serve.js'||!fs.existsSync(path.join(root,f))){
    res.writeHead(404);return res.end()
  }
  res.writeHead(200,{'Content-Type':mime[path.extname(f)]+'; charset=utf-8','Cache-Control':'no-store','Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'credentialless'});
  fs.createReadStream(path.join(root,f)).pipe(res)
}).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port+'/teacher  |  '+file));
