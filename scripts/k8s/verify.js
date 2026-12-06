const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{setTimeout:delay}=require('node:timers/promises');
const {root,client,portForward,until}=require('./lib'),{deploy,loadState,privateState}=require('./deploy'),{verifyApplication}=require('./workflows');
function assertNewWorkflow(state){if(state.workflow)throw new Error('Financial workflow already completed; use verify-existing.js without issuing new money or overwriting evidence');}
async function main(){
 if(process.env.BANK_K8S_VERIFICATION!=='YES')throw new Error('Explicit BANK_K8S_VERIFICATION=YES required');
 const argument=process.argv.find(a=>a.startsWith('--namespace='));
 const state=argument?loadState(argument.slice('--namespace='.length)):await deploy(),kube=client(state.namespace);kube.own();
 assertNewWorkflow(state);
 const outputDirectory=path.join(root,'.git/kubernetes/verification',state.namespace,`run-${Date.now()}`);fs.mkdirSync(outputDirectory,{recursive:true});
 const summary={namespace:state.namespace,startedAt:new Date().toISOString(),checks:[],images:state.images,sourceFingerprint:state.fingerprint};
 const checkpoint=value=>{summary.checks.push(value);console.log(value);fs.writeFileSync(path.join(outputDirectory,'checkpoint.json'),JSON.stringify(summary,null,2));};
 let forward;
 try{
  for(const role of ['api','worker']){kube.command(['scale',`deployment/${role}`,'--replicas=2']);kube.command(['rollout','status',`deployment/${role}`,'--timeout=240s']);}
  forward=await portForward(kube,'frontend',8080,state.port);
  await until(async()=>assert.equal((await fetch(state.origin+'/api/health')).status,200),'Frontend/API readiness');
  const volumes=kube.json(['get','pvc']).items.map(p=>({name:p.metadata.name,uid:p.metadata.uid,volume:p.spec.volumeName,phase:p.status.phase}));
  assert.equal(volumes.length,2);assert.ok(volumes.every(v=>v.phase==='Bound'));
  for(const volume of volumes)assert.equal(kube.json(['get','pv',volume.volume]).spec.persistentVolumeReclaimPolicy,'Retain');
  summary.volumes=volumes;checkpoint('Retained Mongo/Redis PVCs Bound; API2/worker2 and private frontend Service ready');
  const result=await verifyApplication({origin:state.origin,password:state.password,outputDirectory});
  summary.application=result.summary;
  const runtime=result.runtime;
  state.workflow={customerEmail:runtime.customerEmail,accounts:runtime.accounts,expectedBalancesPaise:runtime.expectedBalancesPaise,expectedCounts:runtime.expectedCounts,receiptCount:runtime.receiptCount};privateState(state);
  checkpoint('Real multi-replica financial/browser acceptance passed; exact counts and unique receipts verified');
  const read=async(route,token=runtime.customerToken)=>{const response=await fetch(state.origin+route,{headers:{Authorization:`Bearer ${token}`,Connection:'close'},signal:AbortSignal.timeout(20000)});assert.equal(response.status,200);return response.json();};
  const certify=async()=>{
   assert.equal((await read(`/api/accounts/balance/${runtime.accounts.a._id||runtime.accounts.a}`)).balancePaise,999);
   assert.equal((await read(`/api/accounts/balance/${runtime.accounts.b._id||runtime.accounts.b}`)).balancePaise,9001);
   const recon=await read('/api/reconciliation',runtime.adminToken);assert.equal(recon.healthy,true);assert.deepEqual(recon.counts,{accounts:4,transactions:15,ledgerEntries:30});
   const notifications=(await read('/api/notifications?limit=100')).notifications;assert.equal(notifications.length,15);assert.equal(new Set(notifications.map(n=>n.eventId)).size,15);
  };
  for(const role of ['api','worker']){kube.command(['scale',`deployment/${role}`,'--replicas=3']);kube.command(['rollout','status',`deployment/${role}`,'--timeout=240s']);}
  await certify();checkpoint('API/worker scaling2→3 preserved exact financial state and15 deduplicated receipts');
  for(const role of ['api','worker']){kube.command(['scale',`deployment/${role}`,'--replicas=2']);kube.command(['rollout','status',`deployment/${role}`,'--timeout=240s']);}
  for(const role of ['api','worker','mongo','redis']){
   const before=kube.json(['get','pods','-l',`app.kubernetes.io/name=${role}`]).items[0];assert.ok(before);
   const started=Date.now();kube.command(['delete','pod',before.metadata.name,'--wait=true','--timeout=90s']);
   await until(()=>{const pods=kube.json(['get','pods','-l',`app.kubernetes.io/name=${role}`]).items;assert.ok(pods.length);assert.ok(pods.every(p=>p.metadata.uid!==before.metadata.uid&&p.status.conditions?.some(c=>c.type==='Ready'&&c.status==='True')));},`${role} replacement`,{timeoutMs:180000});
   await until(certify,`${role} financial recovery`,{timeoutMs:90000});
   summary.recoveryMs={...(summary.recoveryMs||{}),[role]:Date.now()-started};checkpoint(`${role} pod replacement recovered with new UID, healthy reconciliation and preserved balances/receipts`);
  }
  assert.deepEqual(kube.json(['get','pvc']).items.map(p=>({name:p.metadata.name,uid:p.metadata.uid,volume:p.spec.volumeName,phase:p.status.phase})),volumes);
  let stop=false,attempts=0,failures=0;
  const traffic=(async()=>{while(!stop){attempts++;try{await read(`/api/accounts/balance/${runtime.accounts.a._id||runtime.accounts.a}`);}catch{failures++;}await delay(100);}})();
  try{
   kube.command(['patch','deployment','api','--type=merge','-p',JSON.stringify({spec:{template:{metadata:{annotations:{'banking.example/rollout-demo':new Date().toISOString()}}}}})]);
   await kube.commandAsync(['rollout','status','deployment/api','--timeout=240s']);
   kube.command(['rollout','undo','deployment/api']);await kube.commandAsync(['rollout','status','deployment/api','--timeout=240s']);
  }finally{stop=true;await traffic;}
  assert.ok(attempts>3);assert.equal(failures,0);await certify();summary.rolloutReadRequests=attempts;
  checkpoint('Configuration-only rolling update and undo completed under continuous reads with zero failures; compatible image/data retained');
  summary.pods=kube.json(['get','pods','-l','app.kubernetes.io/part-of=banking-simulation']).items.map(p=>({name:p.metadata.name,uid:p.metadata.uid,phase:p.status.phase,ready:p.status.conditions?.some(c=>c.type==='Ready'&&c.status==='True')||false,restarts:p.status.containerStatuses?.reduce((s,c)=>s+c.restartCount,0)||0}));
  summary.success=true;
 }catch(error){summary.success=false;summary.failure=error.message;throw error;}
 finally{await forward?.close();summary.finishedAt=new Date().toISOString();fs.writeFileSync(path.join(outputDirectory,'report.json'),JSON.stringify(summary,null,2));console.log(`Credential-free Kubernetes report: ${path.relative(root,path.join(outputDirectory,'report.json'))}`);}
}
module.exports={assertNewWorkflow};if(require.main===module)main().catch(error=>{console.error(`Kubernetes acceptance stopped: ${error.message}`);process.exitCode=1;});
