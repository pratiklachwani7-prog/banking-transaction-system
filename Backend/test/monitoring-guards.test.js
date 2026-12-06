const {test}=require('node:test'),assert=require('node:assert/strict');
const helper=()=>require('../../scripts/k8s/monitoring');
const namespace='banking-verification-example';
const state=()=>({namespace,context:'kind-banking-lab',deployed:true,systemAccountId:'a'.repeat(24),origin:'http://127.0.0.1:18080',images:{backend:'aster-ledger-backend:old',frontend:'aster-ledger-frontend:old',mongo:'banking-mongo:old',redis:'banking-redis:old'},password:'password',jwtSecret:'jwt',metricsToken:'metrics',grafanaPassword:'grafana',workflow:{receiptCount:15}});
test('monitoring upgrade requires existing owned complete fixture and matching unchanged private credentials',()=>{
 const {validateFixture}=helper(),s=state();
 const ns={metadata:{annotations:{'banking.example/verification':namespace}}},config={data:{SYSTEM_ACCOUNT_ID:s.systemAccountId,APP_ORIGIN:s.origin}};
 const secret={data:Object.fromEntries(Object.entries({JWT_SECRET:s.jwtSecret,FICTIONAL_ISSUER_PASSWORD:s.password,METRICS_TOKEN:s.metricsToken,GRAFANA_ADMIN_PASSWORD:s.grafanaPassword}).map(([k,v])=>[k,Buffer.from(v).toString('base64')]))};
 assert.doesNotThrow(()=>validateFixture(s,{ns,config,secret}));
 for(const changed of [{...s,namespace:'default'},{...s,deployed:false},{...s,workflow:undefined},{...s,metricsToken:'changed'},{...s,systemAccountId:'b'.repeat(24)}])assert.throws(()=>validateFixture(changed,{ns,config,secret}));
 assert.throws(()=>validateFixture(s,{ns:{metadata:{}},config,secret}),/unowned/);
});
test('monitoring render preserves bank identity and replicas while excluding bootstrap and persistent base objects',()=>{
 const {prepareDocuments}=helper(),s=state(),source=[{kind:'Namespace',metadata:{name:'banking-lab'}},{kind:'Job',metadata:{name:'mongo-init'}},{kind:'StatefulSet',metadata:{name:'mongo'}},{kind:'StorageClass',metadata:{name:'banking-retain'}},{kind:'ConfigMap',metadata:{name:'bank-config',namespace:'banking-lab'},data:{SYSTEM_ACCOUNT_ID:'',APP_ORIGIN:'old'}},{kind:'Deployment',metadata:{name:'api',namespace:'banking-lab'},spec:{replicas:2,template:{spec:{containers:[{image:'aster-ledger-backend:local'}]}}}},{kind:'Deployment',metadata:{name:'prometheus',namespace:'banking-lab'},spec:{replicas:1}},{kind:'PersistentVolumeClaim',metadata:{name:'prometheus-data',namespace:'banking-lab'}}];
 const result=prepareDocuments(source,s,{backend:'aster-ledger-backend:new',frontend:'aster-ledger-frontend:new'},{api:3,worker:2,relay:1,frontend:1});
 assert.equal(result.some(d=>['Namespace','Job','StatefulSet','StorageClass'].includes(d.kind)),false);
 assert.equal(result.find(d=>d.kind==='ConfigMap').data.SYSTEM_ACCOUNT_ID,s.systemAccountId);
 assert.equal(result.find(d=>d.metadata.name==='api').spec.replicas,3);
 assert.equal(result.find(d=>d.metadata.name==='api').spec.template.spec.containers[0].image,'aster-ledger-backend:new');
 assert.equal(source[4].data.SYSTEM_ACCOUNT_ID,'');assert.equal(s.workflow.receiptCount,15);
 assert.throws(()=>prepareDocuments([{kind:'Secret',metadata:{name:'bad'}}],s,s.images,{}));
});
test('monitoring disk guard reserves archive headroom and enforces the approved floor',()=>{
 const {assertDisk}=helper();assert.doesNotThrow(()=>assertDisk(9*1024**3,5*1024**3));assert.throws(()=>assertDisk(7*1024**3,5*1024**3),/floor/);assert.throws(()=>assertDisk(2*1024**3),/floor/);
});
