const {test}=require('node:test');
const assert=require('node:assert/strict');
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const knownRequest='123e4567-e89b-42d3-a456-426614174000';

test('structured logger allowlists diagnostic fields and never serializes secret-bearing inputs',()=>{
 const {createLogger}=require('../src/observability/logger');
 const lines=[],logger=createLogger({role:'api',sink:line=>lines.push(line)});
 const secret='fictional-observability-sentinel-private';
 assert.equal(logger.log('info','http_request_completed',{
  requestId:knownRequest,route:'/api/auth/login',method:'POST',status:401,durationMs:12.5,
  password:secret,token:secret,cookie:secret,authorization:secret,headers:{cookie:secret},body:{password:secret},
  accountId:secret,userId:secret,amountPaise:3000,reason:secret,environment:{JWT_SECRET:secret},
  error:new Error(secret),message:secret,metadata:{value:secret},role:secret,timestamp:secret,
 }),true);
 assert.equal(lines.length,1);assert.equal(lines[0].includes(secret),false);assert.ok(lines[0].endsWith('\n'));
 const row=JSON.parse(lines[0]);
 assert.deepEqual(Object.keys(row).sort(),['durationMs','event','level','method','requestId','role','route','status','timestamp']);
 assert.equal(row.role,'api');assert.equal(row.event,'http_request_completed');assert.equal(row.requestId,knownRequest);
 assert.equal(row.status,401);assert.equal(row.durationMs,12.5);assert.equal(Number.isFinite(Date.parse(row.timestamp)),true);
});

test('safe request correlation keeps a canonical UUID and replaces malformed or secret-like input',()=>{
 const {safeRequestId}=require('../src/observability/logger');
 assert.equal(safeRequestId(knownRequest.toUpperCase()),knownRequest);
 for(const value of [undefined,null,'',12,{},'not-a-uuid','secret\nforged-log',knownRequest+'suffix']){
  const safe=safeRequestId(value);assert.match(safe,UUID);assert.notEqual(safe,value);
 }
});

test('route normalization is finite and never returns raw identifiers, query strings or arbitrary paths',()=>{
 const {normalizeRoute}=require('../src/observability/logger');
 assert.equal(normalizeRoute('/api/accounts/'),'/api/accounts');
 assert.equal(normalizeRoute('/api/accounts/:accountId/transactions'),'/api/accounts/:accountId/transactions');
 assert.equal(normalizeRoute('/api/admin/accounts/:accountId/state'),'/api/admin/accounts/:accountId/state');
 const values=[];
 for(let index=0;index<100;index++)values.push(normalizeRoute(`/api/accounts/${index.toString(16).padStart(24,'0')}/transactions`));
 assert.deepEqual([...new Set(values)],['unknown']);
 for(const value of ['/api/auth/login?password=sentinel','/api/auth/login\nforged','/private/anything',null,{},'/api/'+ 'a'.repeat(10000)])assert.equal(normalizeRoute(value),'unknown');
});

test('invalid events and levels are discarded rather than becoming arbitrary log messages',()=>{
 const {createLogger}=require('../src/observability/logger');const lines=[],logger=createLogger({role:'api',sink:line=>lines.push(line)});
 for(const[level,event]of [['info','fictional-secret-in-message'],['info','api_ready\nforged'],['fatal','api_ready'],['info',new Error('secret')],['info',null]])assert.equal(logger.log(level,event,{}),false);
 assert.equal(lines.length,0);
 assert.equal(createLogger({role:'untrusted-role',sink:line=>lines.push(line)}).log('info','api_ready'),true);
 assert.equal(JSON.parse(lines[0]).role,'unknown');
});

test('control characters and invalid correlations cannot inject extra lines or bypass fixed categories',()=>{
 const {createLogger}=require('../src/observability/logger');const lines=[],logger=createLogger({role:'worker',sink:line=>lines.push(line)});
 logger.log('warn','job_retry',{requestId:'secret\nforged',eventId:'financial-secret\nforged',transactionId:'secret\nforged',route:'/api/auth/login\r\nforged',method:'POST\nforged',code:'QUEUE_UNAVAILABLE\nforged',category:'dependency\nforged',dependency:'redis\nforged',outcome:'retry\nforged',operation:'transfer\nforged',attempt:2});
 assert.equal(lines.length,1);assert.equal(lines[0].split('\n').length,2);assert.equal(lines[0].includes('secret'),false);assert.equal(lines[0].includes('forged'),false);
 const row=JSON.parse(lines[0]);assert.match(row.requestId,UUID);assert.equal(row.route,'unknown');assert.equal(row.method,'OTHER');assert.equal(row.attempt,2);
 for(const key of ['eventId','transactionId','code','category','dependency','outcome','operation'])assert.equal(row[key],undefined);
});

test('safe internal correlations and bounded operational values remain useful without financial payloads',()=>{
 const {createLogger}=require('../src/observability/logger');const lines=[],logger=createLogger({role:'relay',sink:line=>lines.push(line)});
 const id='0123456789abcdef01234567';logger.log('info','financial_command_completed',{requestId:knownRequest,transactionId:id.toUpperCase(),eventId:`financial-${id}`,operation:'transfer',outcome:'new_ack',code:'INSUFFICIENT_FUNDS',category:'business',dependency:'mongo',attempt:1,issueCount:0,status:201,durationMs:45.25});
 const row=JSON.parse(lines[0]);assert.equal(row.transactionId,id);assert.equal(row.eventId,`financial-${id}`);assert.equal(row.operation,'transfer');assert.equal(row.outcome,'new_ack');assert.equal(row.category,'business');assert.equal(row.issueCount,0);
 logger.log('error','collector_failed',{attempt:Infinity,issueCount:-1,durationMs:NaN,status:1000,transactionId:14,eventId:{value:id}});
 const invalid=JSON.parse(lines[1]);for(const key of ['attempt','issueCount','durationMs','status','transactionId','eventId'])assert.equal(invalid[key],undefined);
});

test('observer sink failures and hostile field access never escape into business execution',async()=>{
 const {createLogger}=require('../src/observability/logger');
 const failing=createLogger({role:'api',sink:()=>{throw new Error('private-sink-secret');}});
 assert.doesNotThrow(()=>assert.equal(failing.log('info','financial_command_completed',{outcome:'new_ack'}),false));
 const asynchronous=createLogger({role:'api',sink:()=>Promise.reject(new Error('private-async-secret'))});
 assert.doesNotThrow(()=>asynchronous.log('info','financial_command_completed',{outcome:'new_ack'}));
 const lines=[],logger=createLogger({role:'api',sink:line=>lines.push(line)});
 const fields={get password(){throw new Error('must not inspect unknown fields');}};
 assert.equal(logger.log('info','api_ready',fields),true);
 assert.doesNotThrow(()=>logger.log('info','api_ready',new Proxy({},{get(){throw new Error('hostile getter');}})));
 await new Promise(resolve=>setImmediate(resolve));assert.equal(lines.length,1);
});
