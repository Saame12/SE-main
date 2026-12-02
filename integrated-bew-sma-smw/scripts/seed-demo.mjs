import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const result=spawnSync(process.execPath,['scripts/seed-demo.mjs'],{cwd:fileURLToPath(new URL('../BEW/',import.meta.url)),env:process.env,stdio:'inherit',windowsHide:true});
process.exitCode=result.status||0;
