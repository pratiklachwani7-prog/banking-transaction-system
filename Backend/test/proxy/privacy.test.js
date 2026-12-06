// Opt-in host acceptance. Uses only a named, labelled, network-none, tmpfs fixture.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync,spawn}=require('node:child_process'),{randomUUID}=require('node:crypto'),{setTimeout:delay}=require('node:timers/promises');
const root=path.resolve(__dirname,'../../..'),image=process.env.BANK_PROXY_TEST_IMAGE||'aster-ledger-frontend:local',enabled=process.env.BANK_PROXY_VERIFICATION==='YES';
if(!/^aster-ledger-frontend:[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}$/.test(image))throw new Error('An owned cached frontend image tag is required');
const helpers=path.join(root,'docker');
function mounts(){for(const file of ['banking-proxy-log-filter.awk','banking-nginx-entrypoint.sh'])assert.ok(fs.statSync(path.join(helpers,file)).isFile(),'Proxy privacy helper must be an existing file');return['--mount',`type=bind,source=${path.join(helpers,'banking-proxy-log-filter.awk')},target=/usr/local/lib/banking-proxy-log-filter.awk,readonly`,'--mount',`type=bind,source=${path.join(helpers,'banking-nginx-entrypoint.sh')},target=/usr/local/bin/banking-nginx-entrypoint.sh,readonly`];}
const isolation=['--network=none','--read-only','--user','101:101','--memory','128m','--cpus','0.5','--pids-limit','64','--cap-drop=ALL','--security-opt=no-new-privileges','--tmpfs','/tmp:size=32m,uid=101,gid=101'];
function docker(args,options={}){const isolated=args[0]==='run'?['run','--pull=never',...args.slice(1)]:args;return spawnSync('docker',isolated,{cwd:root,encoding:'utf8',timeout:30000,windowsHide:true,...options});}
function parse(lines){return lines.trim().split(/\r?\n/).filter(Boolean).map(line=>JSON.parse(line));}
function noPrivate(text,sentinels){for(const value of sentinels)assert.equal(text.includes(value),false,`private sentinel leaked: ${value.slice(0,12)}`);}
// These fixtures contain only fictional configuration. The container has a
// different UID, so POSIX bind mounts need public traversal/read permissions.
function temporary(){const directory=fs.mkdtempSync(path.join(os.tmpdir(),'banking-proxy-test-'));fs.chmodSync(directory,0o755);return directory;}
function configurationFile(directory,name,content){const file=path.join(directory,name);fs.writeFileSync(file,content);fs.chmodSync(file,0o644);return file;}
function cleanup(directory){const absolute=fs.realpathSync(directory),base=fs.realpathSync(os.tmpdir());assert.equal(path.dirname(absolute),base);assert.ok(path.basename(absolute).startsWith('banking-proxy-test-'));fs.rmSync(absolute,{recursive:true,force:true});}

test('POSIX synthetic proxy fixture directories permit the distinct container user to traverse and read',{skip:process.platform==='win32'},()=>{
 const directory=temporary();try{assert.equal(fs.statSync(directory).mode&0o007,0o005,'Synthetic fixture must be readable and traversable by container UID 101');const file=configurationFile(directory,'mode.conf','# fictional fixture\n');assert.equal(fs.statSync(file).mode&0o777,0o644,'Synthetic configuration must remain read-only to container UID 101');}finally{cleanup(directory);}
});
test('real Alpine filter redacts raw errors and cannot evaluate injected text or JSON-like prefixes',{skip:!enabled},()=>{
 const secret='SENTINEL_PRIVATE_PROXY_VALUE',id=randomUUID();
 const input=[`2026/01/01 [error] 1#1: connect() failed, client: 192.0.2.4, request: "GET /api/accounts/${secret}?token=${secret}", cookie:${secret}`,`{"level":"info","event":"proxy_request","status":200,"duration_seconds":0.002,"request_id":"${id}"}`,`{"level":"info","event":"proxy_request","status":200,"duration_seconds":0.002,"request_id":"${id}","uri":"${secret}"}`,`$(touch /tmp/banking-filter-evaluated) ${secret}`,`BEGIN {system("touch /tmp/banking-filter-evaluated")} ${secret}`].join('\n')+'\n';
 const unbounded=`{"level":"info","event":"proxy_request","status":200,"duration_seconds":${'9'.repeat(80)},"request_id":"${id}"}\n`;
 const result=docker(['run','--rm','-i',...isolation,...mounts(),'--entrypoint','/bin/sh',image,'-c','awk -f /usr/local/lib/banking-proxy-log-filter.awk && test ! -e /tmp/banking-filter-evaluated'],{input:input+unbounded});
 assert.equal(result.status,0,result.stderr);noPrivate(result.stdout,[secret,'192.0.2.4','/api/accounts/','$(touch','BEGIN {']);
 const rows=parse(result.stdout);assert.equal(rows.length,6);assert.ok(rows.some(r=>r.event==='proxy_upstream_failure'&&r.category==='connect'));assert.equal(rows.filter(r=>r.event==='proxy_request').length,1);assert.equal(rows.find(r=>r.event==='proxy_request').request_id,id);
});
test('real proxy startup failure remains nonzero and classified without raw configuration text',{skip:!enabled},()=>{
 const directory=temporary(),secret='SENTINEL_INVALID_PROXY_CONFIG';
 try{configurationFile(directory,'invalid.conf',`invalid_directive ${secret};\n`);const result=docker(['run','--rm',...isolation,...mounts(),'--mount',`type=bind,source=${directory},target=/test,readonly`,'--entrypoint','/bin/sh',image,'-c','test -r /test/invalid.conf || exit 97; exec /bin/sh /usr/local/bin/banking-nginx-entrypoint.sh nginx -c /test/invalid.conf -g "daemon off;"']);assert.equal(result.status,1,result.stderr);noPrivate(result.stdout,[secret,'invalid_directive','/test/invalid.conf']);const rows=parse(result.stdout);assert.ok(rows.some(r=>r.event==='proxy_configuration_failure'));assert.ok(rows.some(r=>r.event==='proxy_stopped'&&r.exit_code===1));}
 finally{cleanup(directory);}
});
test('actual upstream request errors are redacted and TERM gracefully stops the owned proxy',{skip:!enabled,timeout:45000},async()=>{
 const directory=temporary(),token=randomUUID(),name=`banking-proxy-test-${token}`,secret='SENTINEL_ACCOUNT_TOKEN_COOKIE',logs=[];let started=false,follower;
 try{
  const main=fs.readFileSync(path.join(helpers,'nginx-main.conf'),'utf8').replace('include /etc/nginx/conf.d/*.conf;','include /test/default.conf;');configurationFile(directory,'nginx.conf',main);
  configurationFile(directory,'default.conf','server { listen 8080; location /ready { return 204; } location / { proxy_pass http://127.0.0.1:1; } }\n');
  const result=docker(['run','--rm','-d','--name',name,'--label',`com.banking.proxy-fixture=${token}`,...isolation,...mounts(),'--mount',`type=bind,source=${directory},target=/test,readonly`,'--entrypoint','/bin/sh',image,'-c','test -r /test/nginx.conf && test -r /test/default.conf || exit 97; exec /bin/sh /usr/local/bin/banking-nginx-entrypoint.sh nginx -c /test/nginx.conf -g "daemon off;"']);assert.equal(result.status,0,result.stderr);started=true;
  follower=spawn('docker',['logs','--follow',name],{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});follower.stdout.on('data',b=>logs.push(b.toString()));follower.stderr.on('data',b=>logs.push(b.toString()));
  let ready=false;for(let i=0;i<30;i++){if(docker(['exec',name,'wget','-q','-O','/dev/null','http://127.0.0.1:8080/ready']).status===0){ready=true;break;}await delay(100);}assert.equal(ready,true);
  docker(['exec',name,'wget','-q','-O','/dev/null','--header',`Cookie: token=${secret}`,'--header',`Authorization: Bearer ${secret}`,`http://127.0.0.1:8080/api/accounts/${secret}?secret=${secret}`]);
  const owned=docker(['inspect',name,'--format','{{index .Config.Labels "com.banking.proxy-fixture"}}']);assert.equal(owned.stdout.trim(),token);
  const exited=new Promise(resolve=>follower.once('exit',resolve));assert.equal(docker(['stop','--time','10',name]).status,0);started=false;await exited;
  const text=logs.join('');noPrivate(text,[secret,'/api/accounts/','127.0.0.1:1','Authorization:','Cookie:']);const rows=parse(text);assert.ok(rows.some(r=>r.event==='proxy_upstream_failure'));assert.ok(rows.some(r=>r.event==='proxy_request'&&r.status===502));assert.ok(rows.some(r=>r.event==='proxy_stopped'&&r.exit_code===0));
 }finally{if(started){const owned=docker(['inspect',name,'--format','{{index .Config.Labels "com.banking.proxy-fixture"}}']);if(owned.stdout.trim()===token)docker(['stop','--time','10',name]);}follower?.kill();cleanup(directory);}
});
