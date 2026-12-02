import {createBridge} from './bridge-core.mjs';

const host = process.env.SMA_HOST || '127.0.0.1';
const port = Number(process.env.SMA_PORT || 4320);
createBridge(process.env.SMA_BEW_URL || 'http://127.0.0.1:4318').listen(port,host,()=>{
  console.log('Pegasus SMA bridge at http://' + host + ':' + port);
});
