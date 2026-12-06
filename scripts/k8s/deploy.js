const fs=require('node:fs'),path=require('node:path'),{randomBytes,createHash}=require('node:crypto'),{execFileSync}=require('node:child_process');
const {root,context,render,client,freePort}=require('./lib');
const directory=path.join(root,'.git/kubernetes/fixtures');
function privateState(state){fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(path.join(directory,`${state.namespace}.json`),JSON.stringify(state,null,2),{mode:0o600});}
function loadState(namespace){client(namespace).own();return JSON.parse(fs.readFileSync(path.join(directory,`${namespace}.json`),'utf8'));}
function run(file,args){return execFileSync(file,args,{cwd:root,stdio:'inherit',timeout:600000,windowsHide:true});}
function sourceFingerprint(){const hash=createHash('sha256');for(const base of ['Backend/src','Frontend/src']){const visit=dir=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){const file=path.join(dir,entry.name);if(entry.isDirectory())visit(file);else{hash.update(path.relative(root,file));hash.update(fs.readFileSync(file));}}};visit(path.join(root,base));}for(const file of ['Backend/server.js','Backend/package-lock.json','Frontend/package-lock.json'])hash.update(fs.readFileSync(path.join(root,file)));return hash.digest('hex');}
async function deploy(){
 if(process.env.BANK_K8S_VERIFICATION!=='YES')throw new Error('Explicit BANK_K8S_VERIFICATION=YES required');
 const disk=fs.statfsSync(root);if(Number(disk.bavail)*Number(disk.bsize)<3*1024**3)throw new Error('Disk below the approved 3 GiB floor; free space before building/importing images');
 const namespace=`banking-verification-${Date.now()}-${randomBytes(3).toString('hex')}`,port=await freePort(),origin=`http://127.0.0.1:${port}`;
 const kube=client(namespace),nodes=kube.json(['get','nodes']);
 if(nodes.items.length!==1||nodes.items[0].metadata.name!=='banking-lab-control-plane'||nodes.items[0].status.conditions.some(c=>['MemoryPressure','DiskPressure'].includes(c.type)&&c.status==='True'))throw new Error('Owned single-node cluster must be healthy before apply');
 const fingerprint=sourceFingerprint(),tag=`m12-${fingerprint.slice(0,16)}`,images={backend:`aster-ledger-backend:${tag}`,frontend:`aster-ledger-frontend:${tag}`};
 for(const role of ['backend','frontend'])run('docker',['build','-f',`${role==='backend'?'Backend':'Frontend'}/Dockerfile`,'--label',`banking.source-fingerprint=${fingerprint}`,'-t',images[role],'.']);
 const sources={mongo:'mongo:8.0@sha256:9441accde1ef1963cd2c03f8b375d0e68fd0eec1ee087fb5735a4a688023e4f4',redis:'redis:8-alpine@sha256:87c61606a75b9881ae72965b6c1e3a6d676294877cad108035812c34b06b7434'};
 for(const[role,source]of Object.entries(sources)){
  const id=execFileSync('docker',['image','inspect',source,'--format','{{.Id}}'],{encoding:'utf8'}).trim();
  images[role]=`banking-${role}:content-${id.replace('sha256:','').slice(0,16)}`;run('docker',['tag',source,images[role]]);
 }
 // Docker's containerd store can retain a multi-platform index without foreign-platform blobs.
 // Export only the actual node platform before kind imports the archive's complete contents.
 fs.mkdirSync(path.join(root,'.git/kubernetes'),{recursive:true});
 const archive=path.join(root,'.git/kubernetes/application-amd64.tar');
 run('docker',['image','save','--platform','linux/amd64','-o',archive,...Object.values(images)]);
 try{run(path.join(root,'.tools/bin/kind.exe'),['load','image-archive',archive,'--name','banking-lab']);}
 finally{fs.unlinkSync(archive);} // Only this newly generated nonfinancial archive; never a volume.
 const state={namespace,context,port,origin,images,fingerprint,createdAt:new Date().toISOString(),password:randomBytes(24).toString('hex'),jwtSecret:randomBytes(48).toString('hex'),metricsToken:randomBytes(32).toString('hex'),grafanaPassword:randomBytes(24).toString('hex')};
 privateState(state);
 const docs=render({namespace,origin,...images});
 const ns=docs.find(d=>d.kind==='Namespace');ns.metadata.annotations={...(ns.metadata.annotations||{}),'banking.example/verification':namespace};kube.apply([ns]);kube.own();
 kube.apply([{apiVersion:'v1',kind:'Secret',metadata:{name:'bank-secrets',namespace},type:'Opaque',stringData:{JWT_SECRET:state.jwtSecret,FICTIONAL_ISSUER_PASSWORD:state.password,METRICS_TOKEN:state.metricsToken,GRAFANA_ADMIN_PASSWORD:state.grafanaPassword}}],{quiet:true});
 const objects=docs.filter(d=>d.kind!=='Namespace');
 // Stage a single API/worker first; verify actual headroom before increasing replicas.
 for(const doc of objects)if(doc.kind==='Deployment'&&['api','worker'].includes(doc.metadata.name))doc.spec.replicas=1;
 kube.command(['apply','--dry-run=server','-f','-'],{input:JSON.stringify({apiVersion:'v1',kind:'List',items:objects})});
 kube.apply(objects);
 console.log(`Owned namespace ${namespace} applied; waiting for replica-set initialization`);
 kube.command(['wait','--for=condition=complete','job/mongo-init','--timeout=300s'],{timeout:330000});
 for(const role of ['mongo','redis'])kube.command(['rollout','status',`statefulset/${role}`,'--timeout=240s']);
 for(const role of ['api','worker','relay','frontend'])kube.command(['rollout','status',`deployment/${role}`,'--timeout=240s']);
 console.log('Core one-replica application roles ready; explicit empty-database bootstrap next');
 const bootstrap={apiVersion:'batch/v1',kind:'Job',metadata:{name:'fictional-bootstrap',namespace,labels:{'app.kubernetes.io/part-of':'banking-simulation'}},spec:{activeDeadlineSeconds:120,backoffLimit:0,template:{metadata:{labels:{'app.kubernetes.io/name':'fictional-bootstrap'}},spec:{serviceAccountName:'banking-api',automountServiceAccountToken:false,restartPolicy:'Never',securityContext:{runAsNonRoot:true,runAsUser:1000,runAsGroup:1000,fsGroup:1000},containers:[{name:'bootstrap',image:images.backend,imagePullPolicy:'IfNotPresent',command:['node','scripts/bootstrap-fictional.js'],env:[{name:'FICTIONAL_BOOTSTRAP',value:'YES'},{name:'FICTIONAL_BOOTSTRAP_URI',value:'mongodb://mongo-0.mongo:27017/banking_simulation_v2?replicaSet=bankRs'},{name:'FICTIONAL_ISSUER_PASSWORD',valueFrom:{secretKeyRef:{name:'bank-secrets',key:'FICTIONAL_ISSUER_PASSWORD'}}}],resources:{requests:{cpu:'50m',memory:'64Mi'},limits:{cpu:'500m',memory:'256Mi'}},securityContext:{allowPrivilegeEscalation:false,readOnlyRootFilesystem:true,capabilities:{drop:['ALL']}},volumeMounts:[{name:'tmp',mountPath:'/tmp'}]}],volumes:[{name:'tmp',emptyDir:{medium:'Memory',sizeLimit:'32Mi'}}]}}}};
 kube.apply([bootstrap]);kube.command(['wait','--for=condition=complete','job/fictional-bootstrap','--timeout=150s']);
 const result=JSON.parse(kube.command(['logs','job/fictional-bootstrap']));if(!/^[a-f0-9]{24}$/.test(result.accountId))throw new Error('Bootstrap returned invalid account identity');
 state.systemAccountId=result.accountId;privateState(state);
 kube.command(['patch','configmap','bank-config','--type=merge','-p',JSON.stringify({data:{SYSTEM_ACCOUNT_ID:result.accountId}})]);
 kube.command(['rollout','restart','deployment/api']);kube.command(['rollout','status','deployment/api','--timeout=240s']);
 state.deployed=true;privateState(state);return state;
}
module.exports={deploy,loadState,privateState,sourceFingerprint};
if(require.main===module)deploy().then(s=>console.log(`Deployment ready: ${s.namespace}; credentials kept only in ignored private state. Forward frontend Service8080 to127.0.0.1:${s.port}.`)).catch(error=>{console.error(`Deployment stopped: ${error.message}`);process.exitCode=1;});
