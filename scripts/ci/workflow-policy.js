const fs=require('node:fs'),path=require('node:path');
function validateWorkflow(workflow,kind){
 const errors=[],reject=message=>errors.push(message);
 if(workflow.permissions?.contents!=='read'||Object.values(workflow.permissions||{}).some(v=>v==='write'))reject('Default token must be read-only');
 if(Object.hasOwn(workflow.on||{},'pull_request_target'))reject('Privileged PR checkout is forbidden');
 for(const[name,job]of Object.entries(workflow.jobs||{})){
  if(job.uses){if(!job.uses.startsWith('./.github/workflows/'))reject('Reusable workflow must be local');continue;}
  if(!Number.isInteger(job['timeout-minutes'])||job['timeout-minutes']>60||job['timeout-minutes']<1)reject(`${name}: missing bounded timeout`);
  for(const[permission,value]of Object.entries(job.permissions||{}))if(value==='write'&&!(kind==='delivery'&&name==='publish'&&permission==='packages'))reject(`${name}: unexpected write permission`);
  for(const step of job.steps||[]){
   if(step.uses&&!/^[\w.-]+\/[\w./-]+@[a-f0-9]{40}$/.test(step.uses))reject(`${name}: action requires full commit SHA`);
   if(step['continue-on-error']||/\|\|\s*true\b/.test(step.run||''))reject(`${name}: failed gates must propagate`);
  }
 }
 if(kind==='delivery'){
  if(!Object.hasOwn(workflow.on||{},'workflow_dispatch')||Object.hasOwn(workflow.on||{},'push')||Object.hasOwn(workflow.on||{},'pull_request'))reject('Delivery must be manually dispatched');
  const publish=workflow.jobs?.publish;
  if(!publish||publish.permissions?.packages!=='write'||!publish.needs?.includes('verify')||!String(publish.if).includes('workflow_dispatch'))reject('Publication requires verified manual gate');
 }
 return errors;
}
function main(){const root=path.resolve(__dirname,'../..'),{parse}=require(require.resolve('yaml',{paths:[path.join(root,'Backend')]}));let errors=[];for(const name of ['ci','delivery'])errors.push(...validateWorkflow(parse(fs.readFileSync(path.join(root,`.github/workflows/${name}.yml`),'utf8')),name).map(e=>`${name}: ${e}`));if(errors.length){console.error(errors.join('\n'));process.exitCode=1;}else console.log('Workflow least-privilege policy passed');}
module.exports={validateWorkflow};if(require.main===module)main();
