// Owned local cluster only: configure bankRs, never seed financial/user records.
let target;
for(let attempt=0;attempt<90;attempt++){
  try{const candidate=new Mongo('mongodb://mongo-0.mongo:27017/?directConnection=true&serverSelectionTimeoutMS=2000&connectTimeoutMS=2000');if(candidate.getDB('admin').runCommand({ping:1}).ok===1){target=candidate;break;}}
  catch{target=undefined;}
  sleep(1000);
}
if(!target)throw new Error('Owned MongoDB service readiness deadline exceeded');
const admin=target.getDB('admin');
let status;
try{status=admin.runCommand({replSetGetStatus:1});}
catch(error){if(error.code===94)status={ok:0,code:94};else throw new Error('Replica-set status could not be verified');}
if(status.ok!==1){
  if(status.code!==94&&status.codeName!=='NotYetInitialized')throw new Error('Unexpected replica-set state; refusing automatic reconfiguration');
  const result=admin.runCommand({replSetInitiate:{_id:'bankRs',members:[{_id:0,host:'mongo-0.mongo:27017'}]}});
  if(result.ok!==1&&result.codeName!=='AlreadyInitialized')throw new Error('Replica-set initialization failed');
}
let ready=false;
for(let attempt=0;attempt<90;attempt++){
  const hello=admin.runCommand({hello:1});
  if(hello.isWritablePrimary&&hello.setName==='bankRs'){ready=true;break;}
  sleep(1000);
}
if(!ready)throw new Error('Owned replica set did not become writable primary');
print('Owned Kubernetes bankRs is writable; no user or financial data was seeded');
