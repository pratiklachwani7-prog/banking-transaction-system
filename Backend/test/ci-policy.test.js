const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'../..');
test('secret scanner detects synthetic credentials without returning their contents',()=>{
 const {scanText}=require('../../scripts/ci/scan-secrets');
 const secret='gh'+'p_'+'a'.repeat(36);const findings=scanText(`const value='${secret}';`,'fixture.js');
 assert.equal(findings.length,1);assert.equal(findings[0].rule,'github-token');assert.equal(JSON.stringify(findings).includes(secret),false);
 for(const value of ['-----BEGIN '+'PRIVATE KEY-----','AK'+'IA'+'A'.repeat(16),'mongo'+'db://sample:secret@localhost/test'])assert.ok(scanText(value,'fixture.js').length);
 assert.deepEqual(scanText('mongodb://mongo:27017/fictional?replicaSet=bankRs','example'),[]);
});
test('workflow policy rejects moving actions, privileged PR events, missing bounds and write defaults',()=>{
 const {validateWorkflow}=require('../../scripts/ci/workflow-policy');
 const valid={on:{push:{}},permissions:{contents:'read'},jobs:{verify:{'runs-on':'ubuntu-24.04','timeout-minutes':30,steps:[{uses:`actions/checkout@${'a'.repeat(40)}`},{run:'npm test'}]}}};
 assert.deepEqual(validateWorkflow(valid,'ci'),[]);
 for(const mutate of [w=>w.jobs.verify.steps[0].uses='actions/checkout@v6',w=>w.on.pull_request_target={},w=>w.on.pull_request_target=null,w=>delete w.jobs.verify['timeout-minutes'],w=>w.permissions.contents='write',w=>w.jobs.verify.steps.push({'continue-on-error':true,run:'npm test'})]){
  const bad=structuredClone(valid);mutate(bad);assert.ok(validateWorkflow(bad,'ci').length);
 }
});
test('real verification and delivery workflows satisfy least privilege and required acceptance gates',()=>{
 const {parse}=require('yaml'),{validateWorkflow}=require('../../scripts/ci/workflow-policy');
 for(const name of ['ci','delivery']){
  const text=fs.readFileSync(path.join(root,`.github/workflows/${name}.yml`),'utf8');
  assert.deepEqual(validateWorkflow(parse(text),name),[]);
 }
 const ci=fs.readFileSync(path.join(root,'.github/workflows/ci.yml'),'utf8');
 assert.match(ci,/run-platform\.js/);assert.match(ci,/npm run lint/);assert.match(ci,/npm run format:check/);assert.match(ci,/npm audit/);
 const delivery=fs.readFileSync(path.join(root,'.github/workflows/delivery.yml'),'utf8');assert.match(delivery,/publish-images\.js/);
});
test('image delivery refuses pull requests, foreign repos, untrusted refs and missing ephemeral credentials',()=>{
 const {validateContext}=require('../../scripts/ci/publish-images');
 const valid={GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY:'pratiklachwani7-prog/banking-transaction-system',GITHUB_REF:'refs/heads/main',GITHUB_SHA:'a'.repeat(40),GHCR_TOKEN:'synthetic-memory-only',GITHUB_ACTOR:'fictional'};
 assert.doesNotThrow(()=>validateContext(valid));
 for(const value of [{GITHUB_EVENT_NAME:'pull_request'},{GITHUB_REPOSITORY:'fork/repo'},{GITHUB_REF:'refs/heads/unknown'},{GITHUB_SHA:'bad'},{GHCR_TOKEN:''}])assert.throws(()=>validateContext({...valid,...value}));
});
