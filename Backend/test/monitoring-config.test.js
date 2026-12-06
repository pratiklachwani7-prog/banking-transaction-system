const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {parse,parseAllDocuments}=require('yaml');
const directory=path.resolve(__dirname,'../../k8s/monitoring');
const yaml=file=>parse(fs.readFileSync(path.join(directory,file),'utf8'));
function objects(){return yaml('kustomization.yaml').resources.filter(file=>!file.startsWith('..')).flatMap(file=>parseAllDocuments(fs.readFileSync(path.join(directory,file),'utf8')).map(d=>d.toJSON()));}
const find=(rows,kind,name)=>{const value=rows.find(row=>row.kind===kind&&row.metadata.name===name);assert.ok(value,`${kind}/${name}`);return value;};
test('monitoring discovery scrapes each protected replica without API tokens or public access',()=>{
 const rows=objects(),config=yaml('prometheus.yml');assert.equal(config.global.scrape_interval,'15s');assert.equal(config.global.scrape_timeout,'5s');
 for(const role of ['api','relay','worker']){const service=find(rows,'Service',`${role}-metrics`);assert.equal(service.spec.clusterIP,'None');assert.equal(service.spec.publishNotReadyAddresses,true);assert.equal(service.spec.ports[0].port,9464);const job=config.scrape_configs.find(j=>j.job_name===role);assert.ok(job.dns_sd_configs[0].names[0].startsWith(`${role}-metrics.`));assert.equal(job.dns_sd_configs[0].type,'A');assert.equal(job.authorization.credentials_file,'/etc/prometheus/secrets/METRICS_TOKEN');assert.equal(job.kubernetes_sd_configs,undefined);}
 for(const service of rows.filter(r=>r.kind==='Service'))assert.ok(!service.spec.type||service.spec.type==='ClusterIP');
});
test('monitoring has retained bounded storage, pinned nonroot images and minimal namespaced RBAC',()=>{
 const rows=objects();assert.equal(rows.some(r=>['Secret','ClusterRole','ClusterRoleBinding','Ingress'].includes(r.kind)),false);
 for(const role of ['prometheus','grafana','kube-state-metrics']){const pod=find(rows,'Deployment',role).spec.template.spec;assert.equal(pod.automountServiceAccountToken,role==='kube-state-metrics');assert.equal(pod.securityContext.runAsNonRoot,true);for(const container of pod.containers){assert.match(container.image,/@sha256:[a-f0-9]{64}$/);assert.equal(container.securityContext.allowPrivilegeEscalation,false);assert.equal(container.securityContext.readOnlyRootFilesystem,true);assert.ok(container.resources.requests.memory);assert.ok(container.resources.limits.memory);}assert.equal(pod.hostNetwork,undefined);}
 for(const name of ['prometheus-data','grafana-data']){const claim=find(rows,'PersistentVolumeClaim',name);assert.equal(claim.spec.storageClassName,'banking-retain');assert.ok(['1Gi','256Mi'].includes(claim.spec.resources.requests.storage));}
 const rules=find(rows,'Role','monitoring-state-reader').rules;assert.ok(rules.every(r=>r.verbs.every(v=>['get','list','watch'].includes(v))));assert.deepEqual(rules.flatMap(r=>r.resources).sort(),['deployments','pods','replicasets','statefulsets']);
});
test('Grafana provisions four actual-metric dashboards and disables anonymous credentials',()=>{
 const rows=objects(),pod=find(rows,'Deployment','grafana').spec.template.spec,env=Object.fromEntries(pod.containers[0].env.map(e=>[e.name,e]));assert.equal(env.GF_AUTH_ANONYMOUS_ENABLED.value,'false');assert.equal(env.GF_SECURITY_ADMIN_PASSWORD.value,undefined);assert.equal(env.GF_SECURITY_ADMIN_PASSWORD.valueFrom.secretKeyRef.key,'GRAFANA_ADMIN_PASSWORD');
 const names=fs.readdirSync(path.join(directory,'dashboards')).filter(f=>f.endsWith('.json'));assert.equal(names.length,4);
 for(const file of names){const dashboard=JSON.parse(fs.readFileSync(path.join(directory,'dashboards',file),'utf8'));assert.ok(dashboard.uid);assert.ok(dashboard.panels.length>=4);for(const panel of dashboard.panels)for(const target of panel.targets||[]){assert.ok(/bank_|\bup\b|kube_/.test(target.expr));assert.doesNotMatch(target.expr,/account_id|transaction_id|request_id|email|idempotency|user_id/);}}
 assert.equal(yaml('grafana-datasources.yml').datasources[0].url,'http://prometheus:9090');
});
test('alerts cover unknown/stale data and infrastructure failures while excluding expected business rejections',()=>{
 const rules=yaml('alerts.yml').groups.flatMap(g=>g.rules),byName=Object.fromEntries(rules.filter(r=>r.alert).map(r=>[r.alert,r]));
 for(const name of ['BankAPITargetMissing','BankDependencyUnavailable','BankWorkerMissing','BankOutboxDelayed','BankQueueFailures','BankReconciliationUnhealthy','BankReconciliationStale','BankServerErrors','BankHighLatency'])assert.ok(byName[name],name);
 assert.match(byName.BankServerErrors.expr,/status_class="5xx"/);assert.match(byName.BankServerErrors.expr,/>\s*1/);assert.doesNotMatch(byName.BankServerErrors.expr,/4xx/);assert.match(byName.BankReconciliationStale.expr,/last_success_timestamp_seconds/);assert.match(byName.BankAPITargetMissing.expr,/absent/);
 assert.ok(yaml('alerts.test.yml').tests.length>=3);assert.ok(yaml('drill/alerts.yml').groups.flatMap(g=>g.rules).every(r=>r.for==='5s'));
});
test('application metrics are enabled only through protected runtime Secret references in overlay patches',()=>{
 for(const role of ['api','relay','worker']){const item=yaml(`${role}-metrics-patch.yaml`);assert.equal(item.kind,'Deployment');assert.equal(item.metadata.name,role);const container=item.spec.template.spec.containers[0],env=Object.fromEntries(container.env.map(e=>[e.name,e]));assert.equal(env.METRICS_ENABLED.value,'true');assert.equal(env.METRICS_TOKEN.value,undefined);assert.equal(env.METRICS_TOKEN.valueFrom.secretKeyRef.name,'bank-secrets');assert.equal(env.METRICS_TOKEN.valueFrom.secretKeyRef.key,'METRICS_TOKEN');assert.equal(container.ports[0].containerPort,9464);}
});
