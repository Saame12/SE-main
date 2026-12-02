import {createServer,request} from 'node:http';
const upstream=new URL(process.env.SMW_BEW_URL||'http://127.0.0.1:4318');
const server=createServer((req,res)=>{
  if(req.method!=='GET'&&req.headers.origin){let valid=false;try{valid=new URL(req.headers.origin).host===req.headers.host;}catch{}if(!valid){res.writeHead(403,{'Content-Type':'application/json; charset=utf-8'});return res.end(JSON.stringify({error:'Nguồn yêu cầu không hợp lệ'}));}}
  let path=req.url;
  if(path.startsWith('/api/')&&!path.startsWith('/api/manager/'))path='/api/smw/'+path.slice(5);
  else if(path==='/'||path==='/index.html')path='/smw/';
  else if(['/app.js','/style.css'].includes(path))path='/smw'+path;
  const call=request(new URL(path,upstream),{method:req.method,headers:{...req.headers,host:upstream.host,origin:upstream.origin,'x-session-scope':'manager'}},reply=>{res.writeHead(reply.statusCode,reply.headers);reply.pipe(res);});
  call.on('error',()=>{if(!res.headersSent)res.writeHead(502,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({error:'Không kết nối được backend chung. Hãy chạy npm start từ thư mục SE.'}));});req.pipe(call);
});
server.listen(Number(process.env.SMW_PORT||4317),process.env.SMW_HOST||'127.0.0.1',()=>console.log('SMW dùng chung MySQL: http://127.0.0.1:'+(process.env.SMW_PORT||4317)));
export {server};
