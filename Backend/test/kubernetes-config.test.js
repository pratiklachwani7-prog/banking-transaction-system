const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{parse,parseAllDocuments}=require('yaml');
const root=path.resolve(__dirname,'../..'),base=path.join(root,'k8s/base');
function resources(){const k=parse(fs.readFileSync(path.join(base,'kustomization.yaml'),'utf8'));return k.resources.flatMap(file=>parseAllDocuments(fs.readFileSync(path.join(base,file),'utf8')).map(d=>d.toJSON()));}
const find=(rows,kind,name)=>{const value=rows.find(row=>row.kind===kind&&row.metadata.name===name);assert.ok(value,`${kind}/${name}`);return value;};
test('Kubernetes base declares owned namespace, tokenless roles and expected core workloads without committed secrets',()=>{
 const rows=resources();find(rows,'Namespace','banking-lab');
 for(const name of ['api','frontend','relay','worker'])find(rows,'Deployment',name);
 for(const name of ['mongo','redis'])find(rows,'StatefulSet',name);find(rows,'Job','mongo-init');
 assert.equal(rows.some(row=>row.kind==='Secret'),false);
 for(const row of rows)assert.equal(row.metadata.labels['app.kubernetes.io/part-of'],'banking-simulation');
 for(const row of rows.filter(r=>['Deployment','StatefulSet','Job'].includes(r.kind))){const pod=row.spec.template.spec;assert.equal(pod.automountServiceAccountToken,false);assert.ok(pod.serviceAccountName);find(rows,'ServiceAccount',pod.serviceAccountName);}
});
test('API and worker replication preserve probes, bounded resources and non-root rolling application execution',()=>{
 const rows=resources();
 for(const[name,replicas]of [['api',2],['worker',2],['relay',1],['frontend',1]]){
  const deployment=find(rows,'Deployment',name),pod=deployment.spec.template.spec,container=pod.containers[0];assert.equal(deployment.spec.replicas,replicas);
  assert.equal(deployment.spec.strategy.rollingUpdate.maxUnavailable,0);assert.equal(deployment.spec.strategy.rollingUpdate.maxSurge,1);
  assert.ok(pod.terminationGracePeriodSeconds>=30);assert.equal(pod.securityContext.runAsNonRoot,true);
  assert.equal(container.securityContext.allowPrivilegeEscalation,false);assert.equal(container.securityContext.readOnlyRootFilesystem,true);assert.deepEqual(container.securityContext.capabilities.drop,['ALL']);
  assert.ok(container.resources.requests.memory);assert.ok(container.resources.limits.memory);assert.ok(container.startupProbe);assert.ok(container.readinessProbe);assert.ok(container.livenessProbe);
 }
 const api=find(rows,'Deployment','api').spec.template.spec.containers[0];assert.equal(api.readinessProbe.httpGet.path,'/api/health');assert.ok(api.livenessProbe.tcpSocket);
 assert.equal(api.env.find(v=>v.name==='BANK_INSTANCE_ID').valueFrom.fieldRef.fieldPath,'metadata.uid');
 assert.equal(api.env.find(v=>v.name==='JWT_SECRET').valueFrom.secretKeyRef.name,'bank-secrets');
});
test('financial databases retain PVC/PV identity and Mongo replica-set stable discovery',()=>{
 const rows=resources(),storage=find(rows,'StorageClass','banking-retain');assert.equal(storage.reclaimPolicy,'Retain');assert.equal(storage.provisioner,'rancher.io/local-path');assert.equal(storage.volumeBindingMode,'WaitForFirstConsumer');
 const mongo=find(rows,'StatefulSet','mongo'),redis=find(rows,'StatefulSet','redis');
 for(const row of [mongo,redis]){assert.equal(row.spec.replicas,1);assert.deepEqual(row.spec.persistentVolumeClaimRetentionPolicy,{whenDeleted:'Retain',whenScaled:'Retain'});assert.equal(row.spec.volumeClaimTemplates[0].spec.storageClassName,'banking-retain');assert.equal(find(rows,'Service',row.spec.serviceName).spec.clusterIP,'None','StatefulSet governing service is headless');}
 assert.equal(find(rows,'Service','mongo').spec.clusterIP,'None');assert.equal(find(rows,'Service','mongo').spec.publishNotReadyAddresses,true);
 assert.ok(mongo.spec.template.spec.containers[0].args.includes('--replSet'));assert.ok(redis.spec.template.spec.containers[0].args.includes('noeviction'));
 for(const row of rows.filter(r=>r.kind==='Service'))assert.notEqual(row.spec.type,'LoadBalancer');
});
test('nonsecret config uses private Services and Kubernetes proxy preserves stable API service routing',()=>{
 const rows=resources(),config=find(rows,'ConfigMap','bank-config').data;
 assert.equal(config.MONGODB_URI,'mongodb://mongo-0.mongo:27017/banking_simulation_v2?replicaSet=bankRs');assert.equal(config.REDIS_URL,'redis://redis:6379/0');assert.equal(config.APP_ORIGIN,'http://127.0.0.1:18080');
 assert.equal(config.JWT_SECRET,undefined);assert.equal(config.SYSTEM_ACCOUNT_ID,'');
 const proxy=find(rows,'ConfigMap','frontend-nginx').data['default.conf'];assert.match(proxy,/proxy_pass http:\/\/api:3000/);assert.doesNotMatch(proxy,/127\.0\.0\.11/);
});
test('bounded Mongo initialization configures only the owned replica set and never financial records',()=>{
 const rows=resources(),job=find(rows,'Job','mongo-init');assert.ok(job.spec.activeDeadlineSeconds<=300);assert.ok(job.spec.backoffLimit<=3);
 const command=job.spec.template.spec.containers[0];assert.ok(command.args.includes('--nodb'));
 const script=fs.readFileSync(path.join(base,'mongo-init.js'),'utf8');assert.match(script,/mongo-0\.mongo:27017/);assert.match(script,/replSetInitiate/);assert.match(script,/bankRs/);assert.match(script,/attempt\s*<\s*90/);
 assert.doesNotMatch(script,/dropDatabase|createUser|insertOne|updateMany|replSetReconfig/);
});
test('Mongo waits for its own stable DNS before process startup without depending on primary readiness',()=>{
 const rows=resources(),mongo=find(rows,'StatefulSet','mongo');
 const init=mongo.spec.template.spec.initContainers?.find(c=>c.name==='self-dns');assert.ok(init,'Mongo needs a bounded self-DNS guard before mongod starts');
 assert.ok(init.args.includes('--nodb'));assert.equal(init.env.find(e=>e.name==='POD_IP').valueFrom.fieldRef.fieldPath,'status.podIP');
 assert.equal(init.env.find(e=>e.name==='HOME').value,'/tmp');
 assert.doesNotThrow(()=>new Function(init.args.at(-1)),'mongosh --eval must parse as a complete script, with await inside an async function');
 assert.equal(find(rows,'Service','mongo').spec.publishNotReadyAddresses,true);
 const script=fs.readFileSync(path.join(base,'mongo-dns.js'),'utf8');assert.doesNotMatch(script,/replSetReconfig|replSetInitiate|dropDatabase|insertOne/);
});
test('Mongo process probes avoid shell startup overhead while readiness still requires the actual primary',()=>{
 const mongo=find(resources(),'StatefulSet','mongo').spec.template.spec.containers[0];
 assert.equal(mongo.startupProbe.tcpSocket?.port,'mongo');assert.equal(mongo.livenessProbe.tcpSocket?.port,'mongo');
 assert.equal(mongo.startupProbe.exec,undefined);assert.equal(mongo.livenessProbe.exec,undefined);
 const primary=mongo.readinessProbe.exec.command.join(' ');assert.match(primary,/isWritablePrimary/);assert.match(primary,/bankRs/);assert.ok(mongo.readinessProbe.timeoutSeconds>=10);
});
test('Kubernetes workflow accepts only loopback origins, explicit fictional password and private artifact path',()=>{
 const {validateWorkflowOptions}=require('../../scripts/k8s/workflows');
 const valid={origin:'http://127.0.0.1:18080',password:'fictional-password-for-tests',outputDirectory:path.join(root,'.git/kubernetes/verification')};
 assert.doesNotThrow(()=>validateWorkflowOptions(valid));
 for(const change of [{origin:'https://example.test:18080'},{origin:'http://127.0.0.1:18080/private'},{origin:'http://user:secret@127.0.0.1:18080'},{password:'short'},{outputDirectory:path.join(root,'docs')}])assert.throws(()=>validateWorkflowOptions({...valid,...change}));
});
