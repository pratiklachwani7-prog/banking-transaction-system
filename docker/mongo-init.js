// Runs only against this Compose project's private MongoDB service.
const target=new Mongo('mongodb://mongo:27017/?directConnection=true');
const admin=target.getDB('admin');
let status;
try { status=admin.runCommand({replSetGetStatus:1}); }
catch { status={ok:0}; }
if(status.ok!==1){
  const result=admin.runCommand({replSetInitiate:{_id:'bankRs',members:[{_id:0,host:'mongo:27017'}]}});
  if(result.ok!==1 && result.codeName!=='AlreadyInitialized')throw new Error('Replica-set initialization failed');
}
let ready=false;
for(let attempt=0;attempt<60;attempt++){
  const hello=admin.runCommand({hello:1});
  if(hello.isWritablePrimary && hello.setName==='bankRs'){ready=true;break;}
  sleep(1000);
}
if(!ready)throw new Error('Replica set did not become writable primary');
print('Owned Compose replica set is writable; no user or financial data was seeded');
