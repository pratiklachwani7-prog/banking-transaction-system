const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),{execFileSync,execFile,spawn}=require('node:child_process'),{promisify}=require('node:util'),{createRequire}=require('node:module'),{setTimeout:delay}=require('node:timers/promises');
const root=path.resolve(__dirname,'../..'),kubeconfig=path.join(root,'.git/kubernetes/kubeconfig'),context='kind-banking-lab';
function validateTarget(target){if(target.context!==context||!/^banking-verification-[a-z0-9-]{1,40}$/.test(target.namespace||''))throw new Error('Owned verification cluster and namespace required');}
function transform(documents,{namespace,origin,backend,frontend,mongo,redis}){
 validateTarget({context,namespace});const url=new URL(origin);if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!url.port||url.pathname!=='/')throw new Error('Owned loopback origin required');
 const rewrite=value=>{
  if(Array.isArray(value))return value.map(rewrite);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([key,item])=>[key,rewrite(item)]));
  if(typeof value==='string'){if(value==='aster-ledger-backend:local')return backend;if(value==='aster-ledger-frontend:local')return frontend;if(mongo&&value.startsWith('mongo:8.0@sha256:'))return mongo;if(redis&&value.startsWith('redis:8-alpine@sha256:'))return redis;return value.replaceAll('banking-lab',namespace);}return value;
 };
 return documents.map(source=>{if(source.kind==='Secret')throw new Error('Secrets must be supplied separately through runtime stdin');const doc=rewrite(source);if(doc.kind==='Namespace')doc.metadata.name=namespace;if(doc.kind==='ConfigMap'&&doc.metadata.name==='bank-config')doc.data.APP_ORIGIN=origin;return doc;});
}
function render(options){const yaml=createRequire(path.join(root,'Backend/package.json'))('yaml');return transform(yaml.parseAllDocuments(execFileSync('kubectl',['kustomize',path.join(root,'k8s/base')],{encoding:'utf8'})).map(d=>d.toJSON()).filter(Boolean),options);}
function client(namespace){
 validateTarget({context,namespace});if(!fs.existsSync(kubeconfig))throw new Error('Create the explicitly owned local kind cluster first');
 const base=['--kubeconfig',kubeconfig,'--context',context,'--namespace',namespace,'--request-timeout=30s'];
 const command=(args,{input,quiet=false,timeout=300000}={})=>{
  try{return execFileSync('kubectl',[...base,...args],{cwd:root,input,encoding:'utf8',timeout,maxBuffer:8*1024*1024,windowsHide:true});}
  catch(error){if(!quiet&&error.stderr)process.stderr.write(String(error.stderr).slice(0,8000));throw new Error(`Owned Kubernetes operation failed: ${args.slice(0,2).join(' ')}`);}
 };
 const json=args=>JSON.parse(command([...args,'-o','json']));
 const apply=(items,options={})=>command(['apply','-f','-'],{...options,input:JSON.stringify({apiVersion:'v1',kind:'List',items})});
 const own=()=>{const ns=json(['get','namespace',namespace]);if(ns.metadata.annotations?.['banking.example/verification']!==namespace)throw new Error('Refusing operations on an unowned namespace');};
 const commandAsync=async args=>{try{return(await promisify(execFile)('kubectl',[...base,...args],{cwd:root,encoding:'utf8',timeout:300000,maxBuffer:8*1024*1024,windowsHide:true})).stdout;}catch{throw new Error(`Owned Kubernetes operation failed: ${args.slice(0,2).join(' ')}`);}};
 return{namespace,command,commandAsync,json,apply,own,base};
}
async function freePort(){const s=net.createServer();await new Promise((resolve,reject)=>s.once('error',reject).listen(0,'127.0.0.1',resolve));const port=s.address().port;await new Promise(resolve=>s.close(resolve));return port;}
async function until(check,label,{timeoutMs=180000,intervalMs=1000}={}){const end=Date.now()+timeoutMs;let last;while(Date.now()<end){try{return await check();}catch(error){last=error;await delay(intervalMs);}}throw new Error(`${label} deadline exceeded: ${last?.message||'not ready'}`);}
async function portForward(kube,service,remote,port){
 kube.own();let output='',exited=false;
 const child=spawn('kubectl',[...kube.base,'port-forward',`service/${service}`,`${port}:${remote}`,'--address=127.0.0.1'],{cwd:root,stdio:['ignore','pipe','pipe'],windowsHide:true});
 child.stdout.on('data',b=>{output+=b.toString();});child.stderr.on('data',()=>{});child.once('exit',()=>{exited=true;});
 try{await until(()=>{if(exited)throw new Error('Owned port forward exited');if(!output.includes('Forwarding from 127.0.0.1:'))throw new Error('Port forward not ready');},service,{timeoutMs:30000});}
 catch(error){child.kill();throw error;}
 return{close:async()=>{if(exited)return;const done=new Promise(resolve=>child.once('exit',resolve));child.kill();await done;}};
}
module.exports={root,kubeconfig,context,validateTarget,transform,render,client,freePort,until,portForward};
