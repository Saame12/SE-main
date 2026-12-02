import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
for(const [folder,args] of [['SMW',['--test','tests/*.test.mjs']],['SMA',['--test']],['BEW',['--test','--test-concurrency=1','tests/*.test.js']]]){
  const result=spawnSync(process.execPath,args,{cwd:fileURLToPath(new URL('../'+folder+'/',import.meta.url)),env:process.env,stdio:'inherit',windowsHide:true});
  if(result.status!==0)process.exit(result.status||1);
}
