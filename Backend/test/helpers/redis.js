// Owns one private Redis process. No existing URI, service or database is accepted.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const {spawn,execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {randomUUID}=require('node:crypto');
const {setTimeout:delay}=require('node:timers/promises');
const run=promisify(execFile);
const {createRedisConnection,closeRedis}=require('../../src/config/redis');
function findBinary(){
 const explicit=process.env.REDIS_TEST_BINARY;
 if(explicit){const file=path.resolve(explicit);if(fs.existsSync(file)&&fs.statSync(file).isFile())return file;throw new Error('REDIS_TEST_BINARY does not identify a local Redis executable');}
 const name=process.platform==='win32'?'redis-server.exe':'redis-server';
 for(const dir of(process.env.PATH||'').split(path.delimiter)){const file=path.join(dir,name);if(fs.existsSync(file)&&fs.statSync(file).isFile())return file;}
 throw Object.assign(new Error('Real Redis integration blocked: provide a trusted local redis-server binary via REDIS_TEST_BINARY or an owned test image; no existing Redis URL is accepted'),{code:'REDIS_RUNTIME_UNAVAILABLE'});
}
async function freePort(){const server=net.createServer();await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;}
async function startNativeRedis(){
 const binary=findBinary(),directory=fs.mkdtempSync(path.join(os.tmpdir(),'banking-redis-test-')),port=await freePort();
 let child,spawnError;function launch(){child=spawn(binary,['--port',String(port),'--bind','127.0.0.1','--protected-mode','yes','--save','','--appendonly','no','--dir',directory],{stdio:['ignore','pipe','pipe'],windowsHide:true});child.on('error',error=>{spawnError=error;});child.stdout.resume();child.stderr.resume();}launch();
 const url=`redis://127.0.0.1:${port}/0`;let client,stopped=false;
 async function stop(){
  if(stopped)return;stopped=true;
  await closeRedis(client);
  if(child.pid&&child.exitCode===null){const exited=new Promise(resolve=>child.once('exit',resolve));child.kill('SIGTERM');let timer;await Promise.race([exited,new Promise(resolve=>{timer=setTimeout(()=>{child.kill('SIGKILL');resolve();},2000);})]);clearTimeout(timer);}
  const resolved=fs.realpathSync(directory),base=fs.realpathSync(os.tmpdir());
  if(path.dirname(resolved)!==base||!path.basename(resolved).startsWith('banking-redis-test-'))throw new Error('Refusing unexpected Redis fixture cleanup');
  fs.rmSync(resolved,{recursive:true,force:true});
 }
 async function restart({downtimeMs=2500}={}){if(stopped||!child.pid||child.exitCode!==null)throw new Error('Owned Redis fixture is not running');const exited=new Promise(resolve=>child.once('exit',resolve));child.kill('SIGTERM');await exited;await delay(downtimeMs);launch();}
 try{
  const deadline=Date.now()+15000;
  while(Date.now()<deadline){
   if(spawnError||child.exitCode!==null)throw spawnError||new Error('Owned Redis process exited before readiness');
   client=createRedisConnection({url});
   try{await client.connect();if(await client.ping()==='PONG')return{url,client,port,stop,restart,runtime:'native'};}
   catch{await closeRedis(client);client=undefined;await delay(100);}
  }
  throw new Error('Owned Redis process readiness deadline exceeded');
 }
 catch{await stop();throw Object.assign(new Error('Owned Redis process could not start'),{code:'REDIS_RUNTIME_UNAVAILABLE'});}
}
async function docker(args){return run('docker',args,{windowsHide:true,timeout:120000,maxBuffer:1024*1024});}
// Docker is a fallback fixture factory, never a connection to an existing Redis URL.
async function startDockerRedis(){
 const token=randomUUID(),name=`banking-redis-test-${token}`,network=`banking-redis-net-${token}`;
 const label='com.banking.redis-fixture',image=process.env.REDIS_TEST_IMAGE||'redis:8.12.1-alpine@sha256:87c61606a75b9881ae72965b6c1e3a6d676294877cad108035812c34b06b7434';
 if(!/^redis:\d[A-Za-z0-9_.-]*(?:@sha256:[a-f0-9]{64})?$/.test(image))throw new Error('Redis fixture image must be an official versioned Redis image');
 let client,networkCreated=false,containerCreated=false,stopped=false;
 async function launch(binding){await docker(['run','--detach','--rm','--name',name,'--label',`${label}=${token}`,'--network',network,'--memory','128m','--cpus','0.5','--pids-limit','64',
   '--publish',binding,'--tmpfs','/data:rw,noexec,nosuid,size=64m',image,
   'redis-server','--bind','0.0.0.0','--protected-mode','no','--save','','--appendonly','no','--maxmemory','64mb','--maxmemory-policy','noeviction']);}
 async function owned(kind,resource){
  try{const {stdout}=await docker([kind,'inspect',resource,'--format','{{json .Labels}}']);return JSON.parse(stdout)?.[label]===token;}
  catch{return false;}
 }
 async function ownedContainer(){
  try{const {stdout}=await docker(['inspect',name,'--format','{{json .Config.Labels}}']);return JSON.parse(stdout)?.[label]===token;}
  catch{return false;}
 }
 async function stop(){
  if(stopped)return;stopped=true;await closeRedis(client);
  // Only the positively labelled fixture is stopped; it has tmpfs, no persistent volume.
  if((containerCreated||networkCreated)&&await ownedContainer())await docker(['stop','--time','3',name]);
  if(networkCreated&&await owned('network',network))await docker(['network','rm',network]);
 }
 try{
  await docker(['info','--format','{{.ServerVersion}}']);
  networkCreated=true;await docker(['network','create','--label',`${label}=${token}`,network]);
  containerCreated=true;
  await launch('127.0.0.1::6379');
  const {stdout}=await docker(['port',name,'6379/tcp']);
  const match=/^127\.0\.0\.1:(\d+)\s*$/.exec(stdout);
  if(!match)throw new Error('Owned Redis fixture did not bind exclusively to loopback');
  const port=Number(match[1]),url=`redis://127.0.0.1:${port}/0`;
  async function restart({downtimeMs=2500}={}){
   if(stopped||!await ownedContainer())throw new Error('Refusing unowned Redis fixture restart');
   await docker(['stop','--time','3',name]);await delay(downtimeMs);await launch(`127.0.0.1:${port}:6379`);
  }
  const deadline=Date.now()+15000;
  while(Date.now()<deadline){
   client=createRedisConnection({url});
   try{await client.connect();if(await client.ping()==='PONG')return{url,client,port,stop,restart,runtime:'docker',image};}
   catch{await closeRedis(client);client=undefined;await delay(100);}
  }
  throw new Error('Owned Redis container readiness deadline exceeded');
 }catch(error){await stop().catch(()=>{});throw Object.assign(new Error('Owned Docker Redis fixture could not start; verify Docker runtime/image availability'),{code:'REDIS_RUNTIME_UNAVAILABLE',cause:error});}
}
async function startRedis(){
 try{findBinary();return await startNativeRedis();}
 catch(error){if(error.code!=='REDIS_RUNTIME_UNAVAILABLE'||process.env.REDIS_TEST_BINARY)throw error;}
 return startDockerRedis();
}
module.exports={startRedis,findBinary,startDockerRedis};
