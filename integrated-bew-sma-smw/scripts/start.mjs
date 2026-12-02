import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const children=[];
let stopping=false;
function stop(code=0){if(stopping)return;stopping=true;for(const child of children)child.kill();process.exitCode=code;}
for(const [folder,script] of [['BEW','server.js'],['SMW','shared-server.mjs'],['SMA','server/bridge.mjs']]){
  if(folder==='BEW'&&!existsSync(path.join(root,'BEW/.env'))&&!process.env.DB_NAME){console.error('Chưa có BEW/.env. Sao chép .env.example và cấu hình MySQL trước.');stop(1);break;}
  const child=spawn(process.execPath,[script],{cwd:path.join(root,folder),env:process.env,stdio:'inherit',windowsHide:true});children.push(child);
  child.on('error',e=>{console.error(folder+': '+e.message);stop(1);});
  child.on('exit',code=>{if(!stopping){console.error(folder+' đã dừng ('+code+').');stop(code||1);}});
}
process.on('SIGINT',()=>stop());process.on('SIGTERM',()=>stop());
console.log('Mở http://127.0.0.1:4318/portal sau khi backend báo sẵn sàng.');
