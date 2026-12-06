// Creates a new synthetic Compose project. Never accepts an existing project/URI.
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {randomBytes,randomUUID}=require('node:crypto');
const {writeFileSync,mkdirSync}=require('node:fs');
const path=require('node:path');
const net=require('node:net');
const {setTimeout:delay}=require('node:timers/promises');
const root=path.resolve(__dirname,'..');
function validateTarget(project,origin){
 if(!/^banking-verification-[a-z0-9-]+$/.test(project))throw new Error('Owned verification project required');
 const url=new URL(origin);
 if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.pathname!=='/'||url.username||url.password||url.search||url.hash)throw new Error('Loopback verification origin required');
}
async function freePort(){const server=net.createServer();await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;}
function assertGracefulStops(logs){
 const records=String(logs).split(/\r?\n/).flatMap(line=>{
  const start=line.indexOf('{');if(start<0)return[];
  try{return[JSON.parse(line.slice(start))];}catch{return[];}
 });
 for(const event of ['api_stopped','relay_stopped','worker_stopped'])assert.ok(records.some(record=>record?.level==='info'&&record.event===event),`Missing successful structured ${event} event`);
}
async function main(){
 if(process.env.BANK_DOCKER_VERIFICATION!=='YES')throw new Error('Explicit BANK_DOCKER_VERIFICATION=YES is required');
 const project=`banking-verification-${Date.now()}-${randomBytes(4).toString('hex')}`;
 const port=await freePort(),origin=`http://127.0.0.1:${port}`;validateTarget(project,origin);
 const password=randomBytes(24).toString('hex');
 const env={...process.env,JWT_SECRET:randomBytes(48).toString('hex'),BANK_WEB_PORT:String(port),BANK_APP_ORIGIN:origin,SYSTEM_ACCOUNT_ID:'',AUTH_RATE_LIMIT_MODE:'redis',AUTH_RATE_LIMIT_MAX:'10',FICTIONAL_BOOTSTRAP:'YES',FICTIONAL_BOOTSTRAP_URI:'mongodb://mongo:27017/banking_simulation_v2?replicaSet=bankRs',FICTIONAL_ISSUER_PASSWORD:password};
 const summary={project,origin,startedAt:new Date().toISOString(),checks:[]};
 const compose=(args,options={})=>execFileSync('docker',['compose','--project-name',project,'--env-file','docker/compose.env.example','-f','compose.yaml',...args],{cwd:root,env,encoding:'utf8',maxBuffer:16*1024*1024,timeout:600000,...options});
 const checkpoint=message=>{summary.checks.push(message);console.log(message);};
 async function request(route,{method='GET',body,token,status=200}={}){
  const response=await fetch(origin+route,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(90000)});
  const value=await response.json();assert.equal(response.status,status,`${method} ${route}: expected ${status}, got ${response.status} (${value.code||'no code'})`);return value;
 }
 async function until(check,label){const deadline=Date.now()+90000;let last;while(Date.now()<deadline){try{return await check();}catch(error){last=error;await delay(500);}}throw new Error(`${label}: ${last?.message||'deadline exceeded'}`);}
 try{
  compose(['config','--quiet']);checkpoint('Compose configuration validated');
  if(!process.argv.includes('--skip-build')){compose(['build'],{stdio:'inherit'});checkpoint('Application images built');}
  compose(['up','-d','--no-build','--wait','--wait-timeout','180']);
  const bootstrap=JSON.parse(compose(['exec','-T','-e','FICTIONAL_BOOTSTRAP','-e','FICTIONAL_BOOTSTRAP_URI','-e','FICTIONAL_ISSUER_PASSWORD','api','node','scripts/bootstrap-fictional.js']));
  assert.match(bootstrap.accountId,/^[a-f0-9]{24}$/);env.SYSTEM_ACCOUNT_ID=bootstrap.accountId;
  compose(['up','-d','--no-build','--wait','--wait-timeout','180']);checkpoint('All services started; guarded empty-database bootstrap completed');
  const home=await fetch(origin);assert.equal(home.status,200);assert.match(await home.text(),/id="root"/);assert.ok(home.headers.get('content-security-policy'));await request('/api/health');
  const admin=(await request('/api/auth/login',{method:'POST',body:{email:'issuer@example.test',password}})).token;
  const registered=await request('/api/auth/register',{method:'POST',body:{name:'Fictional Container Customer',email:`customer-${randomUUID()}@example.test`,password},status:201});
  const customer=registered.token;assert.ok(customer);
  const a=(await request('/api/accounts',{method:'POST',token:customer,body:{},status:201})).account;
  const b=(await request('/api/accounts',{method:'POST',token:customer,body:{},status:201})).account;
  const empty=(await request('/api/accounts',{method:'POST',token:customer,body:{},status:201})).account;
  const financial=(route,token,body,status=201)=>request(route,{method:'POST',token,body,status});
  await financial('/api/transactions/system/initial-funds',admin,{toAccount:a._id,amountPaise:10000,idempotencyKey:'compose-funding'});
  const payload={fromAccount:a._id,toAccount:b._id,amountPaise:1000,idempotencyKey:'compose-transfer'};
  const original=await financial('/api/transactions',customer,payload);
  const replay=await financial('/api/transactions',customer,payload,200);assert.equal(replay.replayed,true);assert.equal(replay.transaction._id,original.transaction._id);
  const reversal={reason:'Fictional container correction',idempotencyKey:'compose-reversal'};
  await financial(`/api/transactions/${original.transaction._id}/reversals`,admin,reversal);
  assert.equal((await financial(`/api/transactions/${original.transaction._id}/reversals`,admin,reversal,200)).replayed,true);
  const balance=async(id)=>(await request(`/api/accounts/balance/${id}`,{token:customer})).balancePaise;
  assert.equal(await balance(a._id),10000);assert.equal(await balance(b._id),0);
  checkpoint('Frontend proxy, register/login, accounts, fictional issuance, transfer, key replay and reversal passed');
  const results=await Promise.all(Array.from({length:100},async(_,index)=>{
   const body={fromAccount:a._id,toAccount:b._id,amountPaise:1000,idempotencyKey:`compose-concurrent-${index}`};
   for(let retry=0;retry<5;retry++){
    const response=await fetch(origin+'/api/transactions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${customer}`},body:JSON.stringify(body),signal:AbortSignal.timeout(90000)});const value=await response.json();
    if(response.status===503&&value.code==='RETRY_SAME_KEY'){await delay(100*(retry+1));continue;}
    assert.ok(response.status===201||(response.status===409&&value.code==='INSUFFICIENT_FUNDS'),`Concurrent debit ${index}: ${response.status}/${value.code}`);return{status:response.status,value};
   }throw new Error('Concurrent debit retry exhausted');
  }));
  const successful=results.filter(result=>result.status===201);assert.equal(successful.length,10);assert.equal(await balance(a._id),0);assert.equal(await balance(b._id),10000);
  const tx=successful[0].value.transaction._id;
  const raced=await Promise.all(['one','two'].map(async key=>{const response=await fetch(`${origin}/api/transactions/${tx}/reversals`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${admin}`},body:JSON.stringify({reason:'Fictional concurrent correction',idempotencyKey:`compose-race-${key}`}),signal:AbortSignal.timeout(90000)});return{status:response.status,body:await response.json()};}));
  assert.equal(raced.filter(result=>result.status===201).length,1);assert.equal(raced.filter(result=>result.status===409&&result.body.code==='ALREADY_REVERSED').length,1);
  assert.equal(await balance(a._id),1000);assert.equal(await balance(b._id),9000);
  checkpoint('100 distinct concurrent debits:10 committed/90 insufficient; concurrent reversal:1 committed/1 rejected; exact balances preserved');
  compose(['stop','redis']);
  const outage=await financial('/api/transactions',customer,{fromAccount:a._id,toAccount:b._id,amountPaise:1,idempotencyKey:'compose-redis-outage'});
  assert.equal(await balance(a._id),999);assert.equal(await balance(b._id),9001);
  await request('/api/auth/login',{method:'POST',body:{email:registered.user.email,password},status:503});
  const pending=await request('/api/admin/jobs?limit=100',{token:admin});
  assert.ok(pending.jobs.some(job=>job.transaction===outage.transaction._id&&['pending','dispatched'].includes(job.status)));
  compose(['start','redis']);
  await until(async()=>{const data=await request('/api/notifications?limit=100',{token:customer});assert.equal(data.notifications.filter(item=>item.transaction===outage.transaction._id).length,1);},'Redis-outage receipt recovery');
  checkpoint('Owned Redis outage:1-paise financial commit preserved with pending durable outbox; login failed503; Redis restart recovered exactly1 receipt');
  await request(`/api/accounts/${empty._id}/settings`,{method:'PATCH',token:customer,body:{nickname:'Container sentinel',expectedRevision:0,idempotencyKey:'compose-settings'}});
  await financial(`/api/admin/accounts/${empty._id}/state`,admin,{status:'FROZEN',reason:'Fictional verification',expectedRevision:1,idempotencyKey:'compose-freeze'},200);
  await financial(`/api/admin/accounts/${empty._id}/state`,admin,{status:'ACTIVE',reason:'Fictional verified',expectedRevision:2,idempotencyKey:'compose-unfreeze'},200);
  await financial(`/api/accounts/${empty._id}/close`,customer,{expectedRevision:3,idempotencyKey:'compose-close'},200);
  await request(`/api/accounts/${a._id}/transactions`,{token:customer});
  const reconciliation=await request('/api/reconciliation',{token:admin});assert.equal(reconciliation.healthy,true);
  assert.deepEqual(reconciliation.counts,{accounts:4,transactions:15,ledgerEntries:30});summary.reconciliation=reconciliation.counts;
  const receipts=await until(async()=>{const data=await request('/api/notifications?limit=100',{token:customer});assert.equal(data.notifications.length,15);return data.notifications;},'Notification receipts');
  assert.equal(new Set(receipts.map(item=>item.eventId)).size,15);
  await financial(`/api/notifications/${receipts[0]._id}/read`,customer,{},200);
  const jobs=await request('/api/admin/jobs?limit=100',{token:admin});assert.equal(jobs.jobs.length,15);assert.ok(jobs.jobs.every(job=>job.status==='completed'));
  checkpoint('Owned history, settings/freeze/unfreeze/closure,15 deduplicated durable notifications and healthy reconciliation passed');
  const sentinel=randomUUID();compose(['exec','-T','redis','redis-cli','SET','bank:verification:sentinel',sentinel]);
  compose(['restart','api','relay','worker','mongo','redis']);compose(['up','-d','--no-build','--wait','--wait-timeout','180']);
  const workerLogs=compose(['logs','--no-color','api','relay','worker']);assertGracefulStops(workerLogs);
  await until(async()=>{assert.equal(await balance(a._id),999);assert.equal(await balance(b._id),9001);},'Mongo persistence');
  assert.equal(compose(['exec','-T','redis','redis-cli','GET','bank:verification:sentinel']).trim(),sentinel);
  assert.equal((await request('/api/notifications?limit=100',{token:customer})).notifications.length,15);
  assert.equal((await request('/api/reconciliation',{token:admin})).healthy,true);
  checkpoint('Mongo balances/15 receipts and Redis sentinel persisted across all application/database/queue service restarts; API/relay/worker graceful-stop logs verified');
  const {chromium,expect}=require(path.join(root,'Frontend/node_modules/@playwright/test'));
  const browser=await chromium.launch({headless:true,channel:process.env.BANK_BROWSER_CHANNEL||'msedge'});summary.browserVersion=browser.version();
  try{
   const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
   page.on('pageerror',error=>errors.push(error.message));
   await page.goto(origin+'/login');
   await page.getByLabel('Email address',{exact:true}).fill(registered.user.email);
   await page.getByLabel('Password',{exact:true}).fill(password);
   await page.getByRole('button',{name:'Sign in securely'}).click();
   await page.getByRole('heading',{name:/Hello,/}).waitFor();
   await expect(page.locator('.account-card')).toHaveCount(3);
   await page.goto(`${origin}/accounts/${a._id}`);await page.locator('.account-detail-hero').waitFor();
   assert.ok((await page.locator('body').innerText()).includes('9.99'));
   const directory=path.join(root,'.git','banking-verification');mkdirSync(directory,{recursive:true});
   await page.screenshot({path:path.join(directory,`${project}-desktop.png`),fullPage:true});
   await page.setViewportSize({width:390,height:844});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
   await page.screenshot({path:path.join(directory,`${project}-mobile.png`),fullPage:true});
   assert.deepEqual(errors,[]);
  }finally{await browser.close();}
  checkpoint('Actual Chromium-based browser loaded built Compose frontend, logged in with cookie session, rendered persisted accounts/balance at desktop/mobile widths without page errors');
  await request('/api/auth/logout',{method:'POST',token:customer,body:{}});await request('/api/auth/me',{token:customer,status:401});
  checkpoint('Mongo balances/receipts and Redis sentinel survived service restarts; reconciliation and logout/revocation passed');
  const status=compose(['ps','--format','json']).trim();
  let containers;try{containers=JSON.parse(status);}catch{containers=status.split('\n').filter(Boolean).map(line=>JSON.parse(line));}
  if(!Array.isArray(containers))containers=[containers];
  summary.containers=containers.map(item=>({service:item.Service,state:item.State,health:item.Health}));
  assert.equal(summary.containers.length,6);
  assert.ok(summary.containers.every(item=>item.state==='running'&&item.health==='healthy'));
  summary.success=true;
 }catch(error){summary.success=false;summary.failure=error.message;throw error;}
 finally{
  // Stop only our newly generated project; retain all named synthetic volumes.
  try{compose(['stop']);summary.stopped=true;}catch{summary.stopped=false;}
  summary.finishedAt=new Date().toISOString();
  const directory=path.join(root,'.git','banking-verification');mkdirSync(directory,{recursive:true});
  const report=path.join(directory,`${project}.json`);writeFileSync(report,JSON.stringify(summary,null,2));console.log(`Synthetic verification report: ${report}`);
 }
}
module.exports={validateTarget,assertGracefulStops};
if(require.main===module)main().catch(error=>{console.error(`Container acceptance failed: ${error.message}`);process.exitCode=1;});
