// Read-only financial certification of a positively owned, already completed fixture.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {root,client,portForward,until}=require('./lib'),{loadState}=require('./deploy');
async function certifyExisting(state,{origin=state.origin}={}){
 if(!state.workflow)throw new Error('Completed owned fixture metadata required');
 const login=async email=>{const response=await fetch(origin+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password:state.password}),signal:AbortSignal.timeout(20000)});assert.equal(response.status,200);const data=await response.json();assert.ok(data.token);return data.token;};
 const admin=await login('issuer@example.test'),customer=await login(state.workflow.customerEmail);
 const get=async(route,token=customer)=>{const response=await fetch(origin+route,{headers:{Authorization:`Bearer ${token}`,Connection:'close'},signal:AbortSignal.timeout(20000)});assert.equal(response.status,200);return response.json();};
 for(const role of ['a','b']){const account=state.workflow.accounts[role],id=account._id||account;assert.equal((await get(`/api/accounts/balance/${id}`)).balancePaise,state.workflow.expectedBalancesPaise[role]);}
 const reconciliation=await get('/api/reconciliation',admin);assert.equal(reconciliation.healthy,true);assert.deepEqual(reconciliation.counts,state.workflow.expectedCounts);
 const notifications=(await get('/api/notifications?limit=100')).notifications;assert.equal(notifications.length,state.workflow.receiptCount);assert.equal(new Set(notifications.map(n=>n.eventId)).size,notifications.length);
 return{healthy:true,counts:reconciliation.counts,notificationCount:notifications.length,balancesPaise:state.workflow.expectedBalancesPaise};
}
async function main(){
 const namespace=process.argv.find(a=>a.startsWith('--namespace='))?.slice('--namespace='.length);if(!namespace)throw new Error('Explicit owned namespace required');
 const state=loadState(namespace),kube=client(namespace);kube.own();let forward;
 try{
  forward=await portForward(kube,'frontend',8080,state.port);await until(async()=>assert.equal((await fetch(state.origin+'/api/health')).status,200),'Restored application readiness');
  const summary={namespace,recordedAt:new Date().toISOString(),...(await certifyExisting(state)),volumes:kube.json(['get','pvc']).items.map(p=>({name:p.metadata.name,uid:p.metadata.uid,volume:p.spec.volumeName,phase:p.status.phase})),deployments:kube.json(['get','deployments']).items.map(d=>({name:d.metadata.name,replicas:d.spec.replicas,ready:d.status.readyReplicas||0}))};
  const file=path.join(root,'.git/kubernetes/verification',namespace,`resume-${Date.now()}.json`);fs.writeFileSync(file,JSON.stringify(summary,null,2));console.log(JSON.stringify(summary));
 }finally{await forward?.close();}
}
module.exports={certifyExisting};if(require.main===module)main().catch(()=>{console.error('Existing owned fixture certification failed; no bootstrap or financial replay was performed');process.exitCode=1;});
