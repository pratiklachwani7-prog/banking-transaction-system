const {test}=require('node:test'),assert=require('node:assert/strict');
test('Kubernetes verification refuses unrelated contexts/namespaces and rewrites only owned nonsecret manifests',()=>{
 const {validateTarget,transform}=require('../../scripts/k8s/lib');
 assert.doesNotThrow(()=>validateTarget({context:'kind-banking-lab',namespace:'banking-verification-example'}));
 for(const target of [{context:'docker-desktop',namespace:'banking-verification-example'},{context:'kind-banking-lab',namespace:'default'},{context:'kind-banking-lab',namespace:'kube-system'}])assert.throws(()=>validateTarget(target));
 const source=[{kind:'Namespace',metadata:{name:'banking-lab'}},{kind:'Deployment',metadata:{name:'api',namespace:'banking-lab'},spec:{template:{spec:{containers:[{image:'aster-ledger-backend:local'}]}}}},{kind:'ConfigMap',metadata:{name:'bank-config',namespace:'banking-lab'},data:{APP_ORIGIN:'old'}}];
 const result=transform(source,{namespace:'banking-verification-example',origin:'http://127.0.0.1:18080',backend:'aster-ledger-backend:test',frontend:'aster-ledger-frontend:test'});
 assert.equal(source[0].metadata.name,'banking-lab');assert.equal(result[0].metadata.name,'banking-verification-example');assert.equal(result[1].metadata.namespace,'banking-verification-example');assert.equal(result[1].spec.template.spec.containers[0].image,'aster-ledger-backend:test');assert.equal(result[2].data.APP_ORIGIN,'http://127.0.0.1:18080');
 assert.throws(()=>transform([{kind:'Secret',metadata:{name:'unexpected'}}],{namespace:'banking-verification-example',origin:'http://127.0.0.1:18080'}));
});
test('completed financial fixtures cannot be replayed by the full Kubernetes runner or overwrite saved evidence',()=>{
 const {assertNewWorkflow}=require('../../scripts/k8s/verify');
 assert.doesNotThrow(()=>assertNewWorkflow({namespace:'banking-verification-example'}));
 assert.throws(()=>assertNewWorkflow({workflow:{expectedCounts:{transactions:15}}}),/already completed/);
});
