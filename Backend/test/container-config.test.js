const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const path=require('node:path');
const {parse}=require('yaml');
const root=path.resolve(__dirname,'../..');
function config(file){return parse(readFileSync(path.join(root,file),'utf8'),{merge:true});}
test('container topology preserves private replica-set and Redis services with health ordering',()=>{
 const {services,volumes}=config('compose.yaml');
 for(const name of ['frontend','api','mongo','mongo-init','redis','relay','worker'])assert.ok(services[name],name);
 assert.ok(services.mongo.command.includes('--replSet'));assert.equal(services.mongo.ports,undefined);assert.equal(services.redis.ports,undefined);
 assert.ok(services['mongo-init'].entrypoint.includes('--nodb'));
 assert.equal(services.api.depends_on['mongo-init'].condition,'service_completed_successfully');
 assert.equal(services.api.depends_on.redis.condition,'service_healthy');
 for(const name of ['api','relay','worker'])assert.ok(services[name].healthcheck.test.length>0,name);
 assert.ok(services.redis.command.includes('noeviction'));assert.ok(services.redis.command.includes('--appendonly'));
 assert.ok(Object.hasOwn(volumes,'mongo_data'));assert.ok(Object.hasOwn(volumes,'redis_data'));
 assert.ok(services.frontend.ports.every(port=>port.startsWith('127.0.0.1:')));
 assert.match(services.api.environment.MONGODB_URI,/mongo:27017\/banking_simulation_v2\?replicaSet=bankRs/);
});
test('application images use non-root runtime, locked installs and excluded secret/data contexts',()=>{
 const api=readFileSync(path.join(root,'Backend/Dockerfile'),'utf8');
 const ui=readFileSync(path.join(root,'Frontend/Dockerfile'),'utf8');
 const ignore=readFileSync(path.join(root,'.dockerignore'),'utf8');
 assert.match(api,/npm ci --omit=dev --ignore-scripts/);assert.match(api,/USER node/);
 assert.match(ui,/npm ci --ignore-scripts/);assert.match(ui,/nginx-unprivileged/);
 for(const token of ['**/.env','**/node_modules','**/artifacts','.git','docker/compose.env'])assert.ok(ignore.includes(token));
 assert.doesNotMatch(api+ui,/ARG (?:JWT_SECRET|.*PASSWORD)/);
 const proxy=readFileSync(path.join(root,'docker/nginx.conf'),'utf8');
 assert.match(proxy,/resolver 127\.0\.0\.11/);assert.match(proxy,/server api:3000 resolve/);assert.match(proxy,/zone api_backend/);
 const testImage=readFileSync(path.join(root,'docker/Dockerfile.test'),'utf8');
 for(const [,digest]of(api+ui+testImage+readFileSync(path.join(root,'compose.yaml'),'utf8')).matchAll(/sha256:([a-f0-9]+)/g))assert.equal(digest.length,64);
});
test('container tests use a distinct project with owned binaries and no persistent application URI',()=>{
 const {services}=config('compose.test.yaml');
 assert.ok(services['backend-tests']);assert.equal(services['backend-tests'].environment.MONGODB_URI,undefined);
 assert.equal(services['backend-tests'].environment.MONGOMS_SYSTEM_BINARY,'/usr/bin/mongod');
 assert.equal(services['backend-tests'].environment.REDIS_TEST_BINARY,'/usr/local/bin/redis-server');
 assert.equal(services['backend-tests'].ports,undefined);assert.equal(services['backend-tests'].volumes,undefined);
});
test('application acceptance refuses non-owned projects and non-loopback origins',()=>{
 const {validateTarget}=require('../../docker/verify-workflows');
 assert.throws(()=>validateTarget('aster-ledger','http://127.0.0.1:18080'));
 assert.throws(()=>validateTarget('banking-verification-test','http://example.test:18080'));
 assert.doesNotThrow(()=>validateTarget('banking-verification-test','http://127.0.0.1:18080'));
});

test('Compose restart acceptance requires structured successful lifecycle events',()=>{
 const {assertGracefulStops}=require('../../docker/verify-workflows');
 const rows=['api_stopped','relay_stopped','worker_stopped'].map(event=>`service-1 | ${JSON.stringify({level:'info',event})}`);
 assert.doesNotThrow(()=>assertGracefulStops(rows.join('\n')));
 assert.throws(()=>assertGracefulStops(['Banking simulation server stopped',...rows.slice(1)].join('\n')));
 assert.throws(()=>assertGracefulStops([JSON.stringify({level:'error',event:'api_stopped'}),...rows.slice(1)].join('\n')));
 assert.throws(()=>assertGracefulStops(['invalid {"event":"api_stopped"',...rows.slice(1)].join('\n')));
});
