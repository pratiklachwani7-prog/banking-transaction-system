// Pure application acceptance for the caller's positively owned local cluster.
// No kubectl, Docker, environment files, cluster lifecycle or credential reporting.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto'),{setTimeout:delay}=require('node:timers/promises');
const root=path.resolve(__dirname,'../..');
const uuid=/^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i;
function validateWorkflowOptions({origin,password,outputDirectory}={}){
 const url=new URL(origin);
 if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.pathname!=='/'||url.username||url.password||url.search||url.hash)throw new Error('Owned loopback workflow origin required');
 if(typeof password!=='string'||password.length<12||Buffer.byteLength(password)>72)throw new Error('Explicit fictional workflow password required');
 const directory=path.resolve(outputDirectory||path.join(root,'.git/kubernetes/verification'));
 if(!directory.startsWith(path.join(root,'.git')+path.sep))throw new Error('Workflow artifacts must stay in the private repository artifact directory');
 return{origin:url.origin,password,directory};
}
function privateDirectory(directory){
 const allowed=fs.realpathSync(path.join(root,'.git'));
 let existing=directory;while(!fs.existsSync(existing))existing=path.dirname(existing);
 const ancestor=fs.realpathSync(existing);
 if(ancestor!==allowed&&!ancestor.startsWith(allowed+path.sep))throw new Error('Workflow artifact path escaped private repository directory');
 fs.mkdirSync(directory,{recursive:true});
 const resolved=fs.realpathSync(directory);
 if(!resolved.startsWith(allowed+path.sep))throw new Error('Workflow artifact path escaped private repository directory');
 return resolved;
}
async function verifyApplication(options){
 const {origin,password,directory}=validateWorkflowOptions(options);
 const summary={startedAt:new Date().toISOString(),checks:[]},instanceIds=new Set();
 const checkpoint=message=>summary.checks.push(message);
 async function raw(route,{method='GET',body,token}={}){
  const response=await fetch(origin+route,{method,headers:{Connection:'close',...(body?{'Content-Type':'application/json'}:{}),...(token?{Authorization:`Bearer ${token}`}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(90000)});
  const instance=response.headers.get('x-bank-instance');assert.ok(uuid.test(instance||''),'API instance proof header must be a deployment-generated UUID');instanceIds.add(instance);
  let value;try{value=await response.json();}catch{throw new Error('Application proxy returned a non-JSON API response');}
  return{status:response.status,value};
 }
 async function request(route,options={}){
  const result=await raw(route,options),expected=options.status??200;
  assert.equal(result.status,expected,`${options.method||'GET'} API request: expected ${expected}, got ${result.status} (${result.value.code||'no code'})`);return result.value;
 }
 async function financial(route,token,body,{expected=[201]}={}){
  for(let attempt=0;attempt<5;attempt++){
   const result=await raw(route,{method:'POST',token,body});
   if(result.status===503&&result.value.code==='RETRY_SAME_KEY'){await delay(100*(attempt+1));continue;}
   assert.ok(expected.includes(result.status),`Financial acknowledgement unexpected: ${result.status}/${result.value.code||'no code'}`);return result;
  }
  throw new Error('Same-key financial retry budget exhausted');
 }
 async function until(check,label){
  const deadline=Date.now()+90000;
  while(Date.now()<deadline){try{return await check();}catch{await delay(500);}}
  throw new Error(`${label} acceptance deadline exceeded`);
 }
 const home=await fetch(origin,{headers:{Connection:'close'},signal:AbortSignal.timeout(30000)});assert.equal(home.status,200);assert.match(await home.text(),/id="root"/);assert.ok(home.headers.get('content-security-policy'));
 await request('/api/health');
 const adminToken=(await request('/api/auth/login',{method:'POST',body:{email:'issuer@example.test',password}})).token;assert.ok(adminToken);
 const customerEmail=`kubernetes-${randomUUID()}@example.test`;
 const registered=await request('/api/auth/register',{method:'POST',body:{name:'Fictional Kubernetes Customer',email:customerEmail,password},status:201});
 const customerToken=registered.token;assert.ok(customerToken);
 const createAccount=async()=>(await request('/api/accounts',{method:'POST',token:customerToken,body:{},status:201})).account;
 const a=await createAccount(),b=await createAccount(),empty=await createAccount();
 await financial('/api/transactions/system/initial-funds',adminToken,{toAccount:a._id,amountPaise:10000,idempotencyKey:'kubernetes-funding'});
 const payload={fromAccount:a._id,toAccount:b._id,amountPaise:1000,idempotencyKey:'kubernetes-transfer'};
 const original=(await financial('/api/transactions',customerToken,payload)).value;
 const replay=(await financial('/api/transactions',customerToken,payload,{expected:[200]})).value;assert.equal(replay.replayed,true);assert.equal(replay.transaction._id,original.transaction._id);
 const correction={reason:'Fictional Kubernetes correction',idempotencyKey:'kubernetes-reversal'};
 await financial(`/api/transactions/${original.transaction._id}/reversals`,adminToken,correction);
 assert.equal((await financial(`/api/transactions/${original.transaction._id}/reversals`,adminToken,correction,{expected:[200]})).value.replayed,true);
 const balance=async id=>(await request(`/api/accounts/balance/${id}`,{token:customerToken})).balancePaise;
 assert.equal(await balance(a._id),10000);assert.equal(await balance(b._id),0);
 checkpoint('Private proxy/authentication/accounts/issuance/transfer/key replay/full reversal passed');
 const distinct=await Promise.all(Array.from({length:100},(_,index)=>financial('/api/transactions',customerToken,{fromAccount:a._id,toAccount:b._id,amountPaise:1000,idempotencyKey:`kubernetes-distinct-${index}`},{expected:[200,201,409]})));
 const committed=distinct.filter(result=>[200,201].includes(result.status)),rejected=distinct.filter(result=>result.status===409);
 assert.equal(committed.length,10);assert.equal(new Set(committed.map(result=>result.value.transaction._id)).size,10);assert.equal(rejected.length,90);assert.ok(rejected.every(result=>result.value.code==='INSUFFICIENT_FUNDS'));
 assert.equal(await balance(a._id),0);assert.equal(await balance(b._id),10000);
 const raced=await Promise.all(['one','two'].map(key=>financial(`/api/transactions/${committed[0].value.transaction._id}/reversals`,adminToken,{reason:'Fictional concurrent correction',idempotencyKey:`kubernetes-reversal-race-${key}`},{expected:[200,201,409]})));
 assert.equal(raced.filter(result=>[200,201].includes(result.status)).length,1);assert.equal(raced.filter(result=>result.status===409&&result.value.code==='ALREADY_REVERSED').length,1);
 assert.equal(await balance(a._id),1000);assert.equal(await balance(b._id),9000);
 const samePayload={fromAccount:a._id,toAccount:b._id,amountPaise:1,idempotencyKey:'kubernetes-shared-key'};
 const duplicates=await Promise.all(Array.from({length:10},()=>financial('/api/transactions',customerToken,samePayload,{expected:[200,201]})));
 assert.equal(new Set(duplicates.map(result=>result.value.transaction._id)).size,1);assert.ok(duplicates.filter(result=>result.status===201).length<=1);
 assert.equal(await balance(a._id),999);assert.equal(await balance(b._id),9001);
 summary.distinctDebits={committed:10,rejected:90};summary.competingReversals={committed:1,rejected:1};summary.sharedKey={requests:10,effects:1,replayedAcknowledgements:duplicates.filter(result=>result.status===200).length};
 checkpoint('Across API replicas:100 distinct debits10/90, competing reversal1/1 and10 identical keys with one financial effect');
 await request(`/api/accounts/${empty._id}/settings`,{method:'PATCH',token:customerToken,body:{nickname:'Kubernetes sentinel',expectedRevision:0,idempotencyKey:'kubernetes-settings'}});
 await financial(`/api/admin/accounts/${empty._id}/state`,adminToken,{status:'FROZEN',reason:'Fictional verification',expectedRevision:1,idempotencyKey:'kubernetes-freeze'},{expected:[200]});
 await financial(`/api/admin/accounts/${empty._id}/state`,adminToken,{status:'ACTIVE',reason:'Fictional verification complete',expectedRevision:2,idempotencyKey:'kubernetes-unfreeze'},{expected:[200]});
 await financial(`/api/accounts/${empty._id}/close`,customerToken,{expectedRevision:3,idempotencyKey:'kubernetes-close'},{expected:[200]});
 const history=await request(`/api/accounts/${a._id}/transactions`,{token:customerToken});assert.equal(history.transactions.length,15);
 const statement=await request(`/api/accounts/${a._id}/transactions/statement`,{token:customerToken});assert.equal(statement.openingBalancePaise,'0');assert.equal(statement.closingBalancePaise,'999');assert.equal(statement.entries.length,15);
 const reconciliation=await request('/api/reconciliation',{token:adminToken});assert.equal(reconciliation.healthy,true);assert.deepEqual(reconciliation.counts,{accounts:4,transactions:15,ledgerEntries:30});summary.reconciliation=reconciliation.counts;
 const receipts=await until(async()=>{const result=await request('/api/notifications?limit=100',{token:customerToken});assert.equal(result.notifications.length,15);return result.notifications;},'Durable notification');
 assert.equal(new Set(receipts.map(row=>row.eventId)).size,15);
 await request(`/api/notifications/${receipts[0]._id}/read`,{method:'POST',token:customerToken,body:{}});
 await until(async()=>{const result=await request('/api/admin/jobs?limit=100',{token:adminToken});assert.equal(result.jobs.length,15);assert.ok(result.jobs.every(job=>job.status==='completed'));},'Outbox completion');
 summary.notificationCount=15;summary.balancesPaise={a:999,b:9001};
 checkpoint('Owned history/exact statement/settings/freeze/unfreeze/closure,15 deduplicated receipts and healthy15-transaction/30-journal reconciliation');
 const output=privateDirectory(directory),{chromium,expect}=require(path.join(root,'Frontend/node_modules/@playwright/test'));
 const browser=await chromium.launch({headless:true,channel:process.env.BANK_BROWSER_CHANNEL||(process.platform==='win32'?'msedge':'chromium')});summary.browserVersion=browser.version();
 try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];
  page.on('pageerror',()=>errors.push('PAGE_ERROR'));
  await page.goto(origin+'/login');await page.getByLabel('Email address',{exact:true}).fill(customerEmail);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Sign in securely'}).click();await page.getByRole('heading',{name:/Hello,/}).waitFor();
  await expect(page.locator('.account-card')).toHaveCount(3);await page.goto(`${origin}/accounts/${a._id}`);await page.locator('.account-detail-hero').waitFor();assert.ok((await page.locator('body').innerText()).includes('9.99'));
  await page.screenshot({path:path.join(output,'kubernetes-desktop.png'),fullPage:true});await page.setViewportSize({width:390,height:844});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));await page.screenshot({path:path.join(output,'kubernetes-mobile.png'),fullPage:true});
  await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByRole('heading',{name:'Good to see you again.',exact:true}).waitFor();await context.close();
  const adminContext=await browser.newContext(),adminPage=await adminContext.newPage();adminPage.on('pageerror',()=>errors.push('PAGE_ERROR'));
  await adminPage.goto(origin+'/login');await adminPage.getByLabel('Email address',{exact:true}).fill('issuer@example.test');await adminPage.getByLabel('Password',{exact:true}).fill(password);await adminPage.getByRole('button',{name:'Sign in securely'}).click();await adminPage.getByRole('heading',{name:/Hello,/}).waitFor();await adminPage.goto(origin+'/admin');await adminPage.getByRole('heading',{name:'Financial control room',exact:true}).waitFor();await adminContext.close();assert.deepEqual(errors,[]);
 }finally{await browser.close();}
 assert.ok(instanceIds.size>=2,'Actual Service requests must reach at least two API instances');summary.apiInstances=[...instanceIds];
 checkpoint('Actual cookie-session customer/admin browser paths, persisted balances and desktop/mobile screenshots passed; at least two API UIDs observed');
 summary.finishedAt=new Date().toISOString();summary.success=true;
 const runtime={adminToken,customerToken,password,customerEmail,accounts:{a:a._id,b:b._id,empty:empty._id},expectedBalancesPaise:{a:999,b:9001},expectedCounts:{accounts:4,transactions:15,ledgerEntries:30},receiptCount:15,instanceIds,request};
 Object.defineProperty(runtime,'toJSON',{value:()=>{throw new Error('Runtime workflow credentials must never be serialized');},enumerable:false});
 return{summary,runtime};
}
module.exports={validateWorkflowOptions,verifyApplication};
