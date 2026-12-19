import {spawn,spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'trackfit-failure-audit-'));
const log=fs.openSync('tmp/three-failure-server.txt','w');
const env={...process.env,PYTHONPATH:process.cwd(),TRACKFIT_DATA_DIR:data,TRACKFIT_FRONTEND_DIST:path.resolve('frontend/dist'),TRACKFIT_COOKIE_SECURE:'false',TRACKFIT_COMMIT_SHA:'d1eb807548fd52ca2e4408efd8fd3dd782bc72f7'};
const seed=spawnSync('./tmp/integration-venv/Scripts/python.exe',['-m','server.seed'],{env,stdio:['ignore',log,log]});
if(seed.status!==0)throw Error('seed failed');
const child=spawn('./tmp/integration-venv/Scripts/python.exe',['-m','uvicorn','three_failure_app:app','--app-dir','tmp','--host','127.0.0.1','--port','8767'],{env,stdio:['ignore',log,log]});
try {
  let ready=false;
  for(let i=0;i<100;i++){
    try{const r=await fetch('http://127.0.0.1:8767/api/health');if(r.ok){ready=true;break;}}catch{}
    await new Promise(r=>setTimeout(r,150));
  }
  if(!ready)throw Error('server startup unavailable');
  await new Promise((resolve,reject)=>{
    const ui=spawn(process.execPath,['tmp/three_failure_ui.mjs'],{stdio:'inherit'});
    ui.on('exit',code=>code===0?resolve():reject(Error('browser exit '+code)));
  });
}finally{
  child.kill();
  await Promise.race([new Promise(r=>(child.exitCode!==null||child.signalCode!==null)?r():child.once('exit',r)),new Promise((_,reject)=>setTimeout(()=>reject(Error('audit server did not exit; scratch retained')),3000))]);
  fs.closeSync(log);
  const resolved=fs.realpathSync(data);
  if(path.dirname(resolved)!==fs.realpathSync(os.tmpdir())||!path.basename(resolved).startsWith('trackfit-failure-audit-'))throw Error('scratch path guard');
  fs.rmSync(resolved,{recursive:true,force:true});
}
