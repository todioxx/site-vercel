// Local-only entry point. The app never imports this module in Vercel.
import {registerHooks} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve,extname,sep} from 'node:path';
import {seed,engine} from './database.mjs';

const root=fileURLToPath(new URL('../../frontend/',import.meta.url));
const realDB=new URL('../../backend/lib/db.js',import.meta.url).href;
const mockDB=new URL('database.mjs',import.meta.url).href;
registerHooks({resolve(name,ctx,next){
  if(name==='bcryptjs')return next(name,{...ctx,parentURL:import.meta.url});
  const result=next(name,ctx);
  return result.url===realDB?{url:mockDB,shortCircuit:true}:result;
}});
Object.assign(process.env,{NODE_ENV:'development',DATABASE_URL:'',VERCEL_ENV:'development',
  CORITAN_ACCESS_KEY_ID:'demo',CORITAN_SECRET_ACCESS_KEY:'demo',CORITAN_BUCKET_NAME:'demo',
  CORITAN_REGION:'iad',CORITAN_ENDPOINT:'https://s3.iad.coritan.com:7337',
  B2_KEY_ID:'demo',B2_APPLICATION_KEY:'demo',B2_BUCKET_NAME:'demo',
  B2_REGION:'us-east-005',B2_ENDPOINT:'https://s3.us-east-005.backblazeb2.com'});
const dispatch=(await import('../../api/dispatch.js')).default;
const allowed = new Set(['auth/login','auth/logout','me','favorites','books','book-download','pdf-file','admin/pdf-limits']);
const extra={'presence/heartbeat':{},'discussions':{count:0},notes:{notes:[],count:0},curiosities:{},
  'admin/moderation':{},'admin/presence':{users:[]},'admin/users':{users:[],allUsers:[],userStats:{total:3,admins:1,members:2}}};
const grants=new Map();
function temporary(attachment){
  const path='/sample/'+randomUUID();
  grants.set(path,attachment);
  setTimeout(()=>grants.delete(path),60000).unref();
  return path;
}
const mime={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.wasm':'application/wasm','.ttf':'font/ttf'};
export async function start(port=3000){
  await seed();
  const server=createServer(async(req,res)=>{
    try{
      const host=req.headers.host;
      if(!['localhost','127.0.0.1'].some(h=>host===h+':'+server.address().port) ||
         (req.headers.origin && req.headers.origin!=='http://'+host))return res.writeHead(403).end();
      res.setHeader('Cache-Control','no-store');
      res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self' blob:; form-action 'self'; frame-ancestors 'none'");
      const url=new URL(req.url,'http://'+host);
      const path=url.pathname;
      if(grants.has(path)){
        res.setHeader('Content-Type','application/pdf');
        if(grants.get(path))res.setHeader('Content-Disposition','attachment; filename="livro-local.pdf"');
        return res.end(await readFile(new URL('demo.pdf',import.meta.url)));
      }
      if(path.startsWith('/api/')){
        let route=path.slice(5);
        if(Object.hasOwn(extra,route)) return res.end(JSON.stringify(extra[route]));
        if(route==='admin/books')route='books';
        if(!allowed.has(route) || (route==='pdf-file' && req.method!=='GET'))return res.writeHead(404).end();
        req.query=Object.fromEntries(url.searchParams);
        for(const k of url.searchParams.keys())if(url.searchParams.getAll(k).length>1)req.query[k]=url.searchParams.getAll(k);
        req.query.__route=route;
        res.status=code=>{res.statusCode=code;return res;};
        const set=res.setHeader.bind(res),end=res.end.bind(res);
        res.setHeader=(key,value)=>set(key,key==='Location' && /^https:/.test(value)?temporary(req.query.download==='1'):value);
        res.end=body=>{
          if(typeof body==='string'&&body.startsWith('{"url":')){
            const data=JSON.parse(body);
            data.url=temporary(true);
            body=JSON.stringify(data);
          }
          return end(body);
        };
        return await dispatch(req,res);
      }
      const file=resolve(root,'.'+(path==='/'?'/index.html':decodeURIComponent(path)));
      if(!file.startsWith(root) || !mime[extname(file)])return res.writeHead(404).end();
      res.setHeader('Content-Type',mime[extname(file)]);
      res.end(await readFile(file));
    }catch(e){console.error(e.message);if(!res.headersSent)res.writeHead(500);res.end();}
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(port,'127.0.0.1',ok));
  return server;
}
if(process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])){
  const server=await start(Number(process.env.LOCAL_PORT||3000));
  console.log('Todiox DEV local · http://localhost:'+server.address().port+'/login.html');
  console.log('Contas fictícias: admin, leitor e leitor2. Senha local: teste123');
  console.log('Use Ctrl+C para encerrar e descartar os dados de teste.');
  const cleanup=async()=>{await engine.exec('SELECT pdf_limit_cleanup()');};
  setInterval(cleanup,3600000).unref();
}
