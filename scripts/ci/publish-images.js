const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto'),{execFileSync,spawnSync}=require('node:child_process');
function validateContext(env){
 if(env.GITHUB_EVENT_NAME!=='workflow_dispatch'||env.GITHUB_REPOSITORY!=='pratiklachwani7-prog/banking-transaction-system'||!['refs/heads/main','refs/heads/feat/banking-milestones-4-11'].includes(env.GITHUB_REF)||!/^[a-f0-9]{40}$/.test(env.GITHUB_SHA||''))throw new Error('Untrusted delivery context');
 if(!env.GHCR_TOKEN||!env.GITHUB_ACTOR)throw new Error('Ephemeral registry identity required');
}
async function main(){
 validateContext(process.env);
 const root=path.resolve(__dirname,'../..'),directory=path.join(root,'.ci-artifacts'),archive=path.join(directory,'application-images.tar.gz');
 const expected=/^([a-f0-9]{64})  application-images\.tar\.gz\n?$/.exec(fs.readFileSync(path.join(directory,'SHA256SUMS'),'utf8'))?.[1];
 const hash=createHash('sha256');for await(const bytes of fs.createReadStream(archive))hash.update(bytes);
 if(!expected||hash.digest('hex')!==expected)throw new Error('Verified image archive checksum mismatch');
 const run=args=>execFileSync('docker',args,{cwd:root,encoding:'utf8',stdio:['ignore','pipe','pipe'],maxBuffer:8*1024*1024});
 run(['load','-i',archive]);
 const sha=process.env.GITHUB_SHA,tag=`sha-${sha}`,summary=[];
 for(const role of ['backend','frontend'])if(run(['image','inspect',`aster-ledger-${role}:local`,'--format','{{index .Config.Labels "org.opencontainers.image.revision"}}']).trim()!==sha)throw new Error('Image source revision mismatch');
 const login=spawnSync('docker',['login','ghcr.io','-u',process.env.GITHUB_ACTOR,'--password-stdin'],{input:process.env.GHCR_TOKEN,encoding:'utf8'});
 if(login.status!==0)throw new Error('Registry login denied');
 for(const role of ['backend','frontend']){
  const name=`ghcr.io/pratiklachwani7-prog/banking-transaction-system-${role}:${tag}`;
  const existing=spawnSync('docker',['manifest','inspect',name],{encoding:'utf8'});
  if(existing.status===0){
   const config=JSON.parse(existing.stdout).config?.digest;
   if(config!==run(['image','inspect',`aster-ledger-${role}:local`,'--format','{{.Id}}']).trim())throw new Error('Immutable SHA tag already exists; inspect prior release instead of overwriting');
   run(['pull',name]); // Identical retry: retrieve its digest without overwriting the tag.
  }else{run(['tag',`aster-ledger-${role}:local`,name]);run(['push',name]);}
  const digests=JSON.parse(run(['image','inspect',name,'--format','{{json .RepoDigests}}']));
  if(!Array.isArray(digests)||!digests.some(d=>d.includes('@sha256:')))throw new Error('Published digest could not be verified');
  summary.push({role,tag:name,digests});
 }
 const output=JSON.stringify({source:sha,images:summary},null,2);console.log(output);
 if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,`\nVerified image publication\n\n\`\`\`json\n${output}\n\`\`\`\n`);
}
module.exports={validateContext};if(require.main===module)main().catch(error=>{console.error(`Delivery failed: ${['Untrusted delivery context','Ephemeral registry identity required','Verified image archive checksum mismatch','Image source revision mismatch','Registry login denied','Immutable SHA tag already exists; inspect prior release instead of overwriting','Published digest could not be verified'].includes(error.message)?error.message:'Registry or artifact operation failed'}`);process.exitCode=1;});
