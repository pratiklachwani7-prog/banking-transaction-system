// Uses only owned Compose fixtures; never reads a developer environment file.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),{createHash}=require('node:crypto'),{pipeline}=require('node:stream/promises'),{createGzip}=require('node:zlib');
const root=path.resolve(__dirname,'../..');
async function main(){
 const sha=process.env.GITHUB_SHA||execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
 if(!/^[a-f0-9]{40}$/.test(sha))throw new Error('Valid source revision required');
 const env={...process.env,JWT_SECRET:'fictional-ci-config-validation-only-32bytes',BANK_DOCKER_VERIFICATION:'YES',BANK_PROXY_VERIFICATION:'YES',BANK_PROXY_TEST_IMAGE:'aster-ledger-frontend:local',BANK_BROWSER_CHANNEL:process.env.BANK_BROWSER_CHANNEL||(process.platform==='win32'?'msedge':'chromium')};
 const run=(file,args)=>execFileSync(file,args,{cwd:root,env,stdio:'inherit',timeout:30*60*1000});
 const project=`bank-ci-${sha.slice(0,12)}-${process.pid}`;
 const compose=['compose','--env-file','docker/compose.env.example'];
 const tests=['compose','-p',project,'-f','compose.test.yaml'];
 try{
  run('docker',[...compose,'config','--quiet']);run('docker',[...tests,'config','--quiet']);
  run('docker',[...compose,'build']);run('docker',[...tests,'build']);
  // Labels bind the exact local image artifacts to this verified source revision.
  for(const[name,file]of [['backend','Backend/Dockerfile'],['frontend','Frontend/Dockerfile']])run('docker',['build','--label',`org.opencontainers.image.revision=${sha}`,'--label','org.opencontainers.image.source=https://github.com/pratiklachwani7-prog/banking-transaction-system','-f',file,'-t',`aster-ledger-${name}:local`,'.']);
  run('docker',[...tests,'run','--rm','backend-tests','npm','run','check']);
  run('docker',[...tests,'run','--rm','backend-tests','npm','test']);
  run('docker',[...tests,'run','--rm','backend-tests','npm','run','test:redis']);
  run(process.execPath,['--test','--test-concurrency=1','Backend/test/proxy/*.test.js']);
  run(process.execPath,['docker/verify-workflows.js','--skip-build']);
  const directory=path.join(root,'.ci-artifacts');fs.mkdirSync(directory,{recursive:true});
  const tar=path.join(directory,'application-images.tar'),archive=tar+'.gz';
  run('docker',['save','-o',tar,'aster-ledger-backend:local','aster-ledger-frontend:local']);
  await pipeline(fs.createReadStream(tar),createGzip(),fs.createWriteStream(archive));fs.unlinkSync(tar);
  const hash=createHash('sha256');for await(const bytes of fs.createReadStream(archive))hash.update(bytes);
  fs.writeFileSync(path.join(directory,'SHA256SUMS'),`${hash.digest('hex')}  application-images.tar.gz\n`);
  console.log('All platform gates passed; exact application image archive checksummed');
 }finally{run('docker',[...tests,'down']);} // Owned ephemeral test network only; no volumes or -v.
}
if(require.main===module)main().catch(()=>{console.error('Platform verification failed; inspect the failed gate above');process.exitCode=1;});
