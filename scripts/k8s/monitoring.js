const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),{createHash,randomUUID}=require('node:crypto'),{createRequire}=require('node:module');
const {root,context,validateTarget,transform,client,portForward,freePort}=require('./lib'),{loadState,privateState}=require('./deploy');
const applicationRoles=['api','worker','relay','frontend'];
function assertDisk(bytes,reserve=0){if(bytes-reserve<3*1024**3)throw new Error('Disk below approved 3 GiB floor including required archive reserve');}
function freeDisk(){const info=fs.statfsSync(root);return Number(info.bavail)*Number(info.bsize);}
function validateFixture(state,{ns,config,secret}){
 validateTarget(state);
 if(ns.metadata.annotations?.['banking.example/verification']!==state.namespace)throw new Error('Refusing an unowned namespace');
 if(!state.deployed||!state.workflow||!state.images?.backend||!state.images?.frontend||!/^[a-f0-9]{24}$/.test(state.systemAccountId||''))throw new Error('Existing completed financial verification fixture required; never bootstrap or replay');
 if(config.data.SYSTEM_ACCOUNT_ID!==state.systemAccountId||config.data.APP_ORIGIN!==state.origin)throw new Error('Existing banking identity/origin differs from private fixture');
 for(const[key,field]of Object.entries({JWT_SECRET:'jwtSecret',FICTIONAL_ISSUER_PASSWORD:'password',METRICS_TOKEN:'metricsToken',GRAFANA_ADMIN_PASSWORD:'grafanaPassword'})){
  if(!state[field]||Buffer.from(secret.data?.[key]||'','base64').toString('utf8')!==state[field])throw new Error('Existing private fixture credentials missing or mismatched; refusing credential rotation');
 }
}
function prepareDocuments(documents,state,images,replicas){
 const rendered=transform(documents,{namespace:state.namespace,origin:state.origin,...state.images,...images});
 return rendered.filter(d=>!['Namespace','StorageClass','StatefulSet','Job','Secret'].includes(d.kind)).map(doc=>{
  if(doc.kind==='ConfigMap'&&doc.metadata.name==='bank-config')doc.data.SYSTEM_ACCOUNT_ID=state.systemAccountId;
  if(doc.kind==='Deployment'&&applicationRoles.includes(doc.metadata.name)){
   const count=replicas[doc.metadata.name];if(!Number.isSafeInteger(count)||count<1||count>3)throw new Error('Existing bounded application replica counts required');doc.spec.replicas=count;
  }
  return doc;
 });
}
function execute(file,args,options={}){return execFileSync(file,args,{cwd:root,encoding:'utf8',timeout:600000,maxBuffer:8*1024*1024,windowsHide:true,...options});}
function inspectFixture(namespace){
 const state=loadState(namespace),kube=client(namespace);kube.own();
 validateFixture(state,{ns:kube.json(['get','namespace',namespace]),config:kube.json(['get','configmap','bank-config']),secret:kube.json(['get','secret','bank-secrets'])});
 const nodes=kube.json(['get','nodes']);if(nodes.items.length!==1||nodes.items[0].metadata.name!=='banking-lab-control-plane'||!nodes.items[0].status.conditions.some(c=>c.type==='Ready'&&c.status==='True')||nodes.items[0].status.conditions.some(c=>['MemoryPressure','DiskPressure'].includes(c.type)&&c.status==='True'))throw new Error('Healthy owned single node required');
 const replicas=Object.fromEntries(applicationRoles.map(role=>[role,kube.json(['get','deployment',role]).spec.replicas]));
 return{state,kube,replicas};
}
function sourceFingerprint(){
 const hash=createHash('sha256');
 for(const base of ['Backend','Frontend','docker']){const visit=directory=>{for(const entry of fs.readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){if(['node_modules','dist','coverage','test','tests','test-results','playwright-report'].includes(entry.name)||entry.name.startsWith('.env'))continue;const file=path.join(directory,entry.name);if(entry.isDirectory())visit(file);else{hash.update(path.relative(root,file));hash.update(fs.readFileSync(file));}}};visit(path.join(root,base));}
 hash.update(fs.readFileSync(path.join(root,'.dockerignore')));return hash.digest('hex');
}
function render(state,images,replicas){const yaml=createRequire(path.join(root,'Backend/package.json'))('yaml');return prepareDocuments(yaml.parseAllDocuments(execute('kubectl',['kustomize',path.join(root,'k8s/monitoring')])).map(d=>d.toJSON()).filter(Boolean),state,images,replicas);}
function monitoringImages(){const yaml=createRequire(path.join(root,'Backend/package.json'))('yaml');return yaml.parseAllDocuments(fs.readFileSync(path.join(root,'k8s/monitoring/resources.yaml'),'utf8')).map(d=>d.toJSON()).filter(d=>d?.kind==='Deployment').flatMap(d=>d.spec.template.spec.containers.map(c=>c.image));}
async function upgrade(namespace,{build=false,importImages=false,apply=false}={}){
 if(process.env.BANK_K8S_VERIFICATION!=='YES')throw new Error('Explicit BANK_K8S_VERIFICATION=YES required');
 const {state,kube,replicas}=inspectFixture(namespace);assertDisk(freeDisk());
 const fingerprint=sourceFingerprint(),images={backend:`aster-ledger-backend:m13-${fingerprint.slice(0,16)}`,frontend:`aster-ledger-frontend:m13-${fingerprint.slice(0,16)}`};
 const documents=render(state,images,replicas);
 // A render-only call is read-only against the cluster and prints no private state.
 if(!build&&!importImages&&!apply)return{namespace,context,images,replicas,objects:documents.map(d=>`${d.kind}/${d.metadata.name}`),sourceFingerprint:fingerprint,freeBytes:freeDisk()};
 if(build)for(const role of ['backend','frontend']){assertDisk(freeDisk());execute('docker',['build','--platform','linux/amd64','-f',`${role==='backend'?'Backend':'Frontend'}/Dockerfile`,'--label',`banking.source-fingerprint=${fingerprint}`,'-t',images[role],'.'],{stdio:'inherit'});assertDisk(freeDisk());}
 if(sourceFingerprint()!==fingerprint)throw new Error('Build source changed; rerun before image import or apply');
 const monitoring=monitoringImages();if(monitoring.length!==3||monitoring.some(image=>!/@sha256:[a-f0-9]{64}$/.test(image)))throw new Error('Exactly three immutable monitoring images required');
 const references=[...Object.values(images),...monitoring],metadata=references.map(reference=>{const value=JSON.parse(execute('docker',['image','inspect',reference]))[0];if(value.Os!=='linux'||value.Architecture!=='amd64')throw new Error('Only actual linux/amd64 images may be imported');return{reference,id:value.Id,sizeBytes:value.Size};});
 if(importImages){
  // Import one image at a time: reserve for both our archive and its unpacked node copy.
  for(const image of metadata){assertDisk(freeDisk(),2*image.sizeBytes);
   const archive=path.join(root,'.git/kubernetes',`monitoring-amd64-${randomUUID()}.tar`);
   try{execute('docker',['image','save','--platform','linux/amd64','-o',archive,image.reference],{stdio:'inherit'});assertDisk(freeDisk(),image.sizeBytes);execute(path.join(root,'.tools/bin/kind.exe'),['load','image-archive',archive,'--name','banking-lab'],{stdio:'inherit'});assertDisk(freeDisk());}
   finally{if(fs.existsSync(archive))fs.unlinkSync(archive);} // Only our new image archive, never retained data.
  }
 }
 if(apply){
  // Revalidate ownership and credentials after potentially long build/import work.
  inspectFixture(namespace);assertDisk(freeDisk());
  kube.command(['apply','--dry-run=server','-f','-'],{input:JSON.stringify({apiVersion:'v1',kind:'List',items:documents})});
  kube.apply(documents);
  for(const role of [...applicationRoles,'prometheus','grafana','kube-state-metrics'])kube.command(['rollout','status',`deployment/${role}`,'--timeout=240s']);
  state.images={...state.images,...images};state.monitoring={...(state.monitoring||{}),images:metadata,sourceFingerprint:fingerprint,appliedAt:new Date().toISOString()};privateState(state);
 }
 return{namespace,images:metadata,replicas,sourceFingerprint:fingerprint,applied:apply,freeBytes:freeDisk()};
}
async function forwards(namespace){const {state,kube}=inspectFixture(namespace),opened=[];try{const ports={frontend:state.port,prometheus:await freePort(),grafana:await freePort()};for(const[role,port]of Object.entries(ports))opened.push(await portForward(kube,role,{frontend:8080,prometheus:9090,grafana:3000}[role],port));return{origins:Object.fromEntries(Object.entries(ports).map(([role,port])=>[role,`http://127.0.0.1:${port}`])),close:async()=>{for(const forward of opened)await forward.close();}};}catch(error){for(const forward of opened)await forward.close();throw error;}}
module.exports={validateFixture,prepareDocuments,assertDisk,inspectFixture,sourceFingerprint,render,monitoringImages,upgrade,forwards};
if(require.main===module){const argument=process.argv.find(arg=>arg.startsWith('--namespace='));if(!argument){console.error('Existing owned --namespace=banking-verification-... required');process.exitCode=1;}else upgrade(argument.slice('--namespace='.length),{build:process.argv.includes('--build'),importImages:process.argv.includes('--import'),apply:process.argv.includes('--apply')}).then(result=>console.log(JSON.stringify(result,null,2))).catch(error=>{console.error(`Monitoring upgrade stopped: ${error.message}`);process.exitCode=1;});}
