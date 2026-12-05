const { fork, spawnSync } = require('node:child_process');
const { performance } = require('node:perf_hooks');
const { randomUUID, createHash } = require('node:crypto');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const zlib = require('node:zlib');
const { summarizeResponses } = require('./statistics');

function validateOptions(input = {}) {
  const allowed = ['clients', 'durationMs', 'requestCount', 'seedTransfers', 'warmupRequests'];
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) throw new Error('Invalid benchmark options');
  const options = { clients: 1, durationMs: 3000, requestCount: null, seedTransfers: 200, warmupRequests: 12, ...input };
  for (const [key, min, max] of [['clients', 1, 25], ['durationMs', 100, 30000], ['seedTransfers', 2, 1000], ['warmupRequests', 0, 100]]) {
    if (!Number.isSafeInteger(options[key]) || options[key] < min || options[key] > max) throw new Error(`Invalid benchmark ${key}`);
  }
  if (options.requestCount !== null && (!Number.isSafeInteger(options.requestCount) || options.requestCount < 1 || options.requestCount > 20000)) throw new Error('Invalid benchmark requestCount');
  return options;
}
function childProcess() {
  const env = { ...process.env };
  for (const key of ['MONGODB_URI', 'JWT_SECRET', 'SYSTEM_ACCOUNT_ID', 'FICTIONAL_BOOTSTRAP_URI', 'FICTIONAL_ISSUER_PASSWORD']) delete env[key];
  for (const key of Object.keys(env)) if (/^(REDIS|BULLMQ|QUEUE|RATE_LIMIT|AUTH_RATE_LIMIT|OUTBOX_WORKER)/.test(key)) delete env[key];
  env.AUTH_RATE_LIMIT_MODE='disabled';
  const child = fork(path.join(__dirname, 'server.js'), [], { env, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  let sequence = 0;
  const pending = new Map();
  child.on('message', message => {
    const item = pending.get(message.id);
    if (!item) return;
    pending.delete(message.id); clearTimeout(item.timer);
    if (message.error) item.reject(new Error(message.error)); else item.resolve(message.result);
  });
  const fail = () => { for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error('Owned benchmark server exited')); } pending.clear(); };
  child.on('error', fail); child.on('exit', fail);
  child.stderr.on('data', () => {}); // No environment/error text enters report artifacts.
  const rpc = (type, options) => new Promise((resolve, reject) => {
    if (!child.connected) return reject(new Error('Owned benchmark server is not connected'));
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Benchmark ${type} timeout`)); }, 90000);
    pending.set(id, { resolve, reject, timer });
    child.send({ id, type, options }, error => {
      if (!error) return;
      const item = pending.get(id);
      if (item) { pending.delete(id); clearTimeout(item.timer); item.reject(new Error('Owned benchmark communication failed')); }
    });
  });
  return { child, rpc };
}
function request(base, credential, item, agent) {
  return new Promise(resolve => {
    const started = performance.now(), body = item.body ? JSON.stringify(item.body) : null;
    const operation = http.request(new URL(item.path, base), { method: body ? 'POST' : 'GET', agent, headers: {
      Authorization: `Bearer ${credential}`, ...(body ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } : {}),
    } }, response => {
      let text = '', bytes = 0;
      response.on('data', chunk => { bytes += chunk.length; text += chunk.toString(); });
      response.on('end', () => {
        let data, responseError = false; try { data = JSON.parse(text); } catch { data = {}; responseError = true; }
        resolve({ route: item.route, financial: Boolean(item.body), durationMs: performance.now() - started, status: response.statusCode, code: data.code, responseBytes: bytes, responseError });
      });
      response.on('error', () => resolve({ route: item.route, financial: Boolean(item.body), durationMs: performance.now() - started, status: 0, transportError: true, responseBytes: bytes }));
    });
    operation.setTimeout(10000, () => operation.destroy(new Error('Benchmark HTTP timeout')));
    operation.on('error', () => resolve({ route: item.route, financial: Boolean(item.body), durationMs: performance.now() - started, status: 0, transportError: true, responseBytes: 0 }));
    if (body) operation.write(body);
    operation.end();
  });
}
function workload(index, fixture, runId) {
  const { a, b, empty } = fixture.accounts;
  if (index % 4 === 0) return { route: 'balance', path: `/api/accounts/balance/${a}` };
  if (index % 4 === 1) return { route: 'historyOutgoing', path: `/api/accounts/${a}/transactions?direction=outgoing&limit=25` };
  if (index % 4 === 2) return { route: 'historyEmpty', path: `/api/accounts/${empty}/transactions?limit=25` };
  return { route: 'transfer', path: '/api/transactions', body: {
    fromAccount: (Math.floor(index / 4) % 2) ? b : a, toAccount: (Math.floor(index / 4) % 2) ? a : b,
    amountPaise: 1, idempotencyKey: `benchmark-${runId}-${index}`,
  } };
}
function sourceMetadata() {
  const root = path.resolve(__dirname, '..', '..');
  const result = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' });
  const files = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(path.join(dir, entry.name)) : entry.name.endsWith('.js') ? [path.join(dir, entry.name)] : []);
  const digest = createHash('sha256');
  for (const file of files(path.join(root, 'Backend', 'src')).sort()) digest.update(path.relative(root, file)).update(fs.readFileSync(file));
  return { gitRevision: result.status === 0 ? result.stdout.trim() : null, backendSourceSha256: digest.digest('hex') };
}
function bundleSizes() {
  const directory = path.resolve(__dirname, '../../Frontend/dist/assets');
  if (!fs.existsSync(directory)) return { available: false, browserLoadingMeasured: false };
  return { available: true, browserLoadingMeasured: false, files: fs.readdirSync(directory).filter(name => /\.(js|css)$/.test(name)).map(name => {
    const data = fs.readFileSync(path.join(directory, name));
    return { name, bytes: data.length, gzipBytes: zlib.gzipSync(data).length };
  }) };
}
async function runBenchmark(input = {}) {
  const options = validateOptions(input), child = childProcess();
  const agent = new http.Agent({ keepAlive: true, maxSockets: options.clients });
  try {
    const fixture = await child.rpc('start', { seedTransfers: options.seedTransfers });
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(fixture.url)) throw new Error('Refusing non-owned benchmark endpoint');
    const runId = randomUUID();
    for (let index = 0; index < options.warmupRequests; index++) await request(fixture.url, fixture.credential, workload(index, fixture, `${runId}-warmup`), agent);
    const queryPlans = await child.rpc('profile');
    await child.rpc('beginQueryProfile');
    const emptyProfile = await request(fixture.url, fixture.credential, workload(2, fixture, `${runId}-profile`), agent);
    const emptyQueryCounts = await child.rpc('endQueryProfile');
    const queryProfiles = { emptyHistory: { ...emptyQueryCounts, status: emptyProfile.status, responseBytes: emptyProfile.responseBytes } };
    const resourceStart = await child.rpc('begin');
    let next = 0;
    const responses = [], started = performance.now(), deadline = started + options.durationMs;
    await Promise.all(Array.from({ length: options.clients }, async () => {
      while (next < (options.requestCount ?? 20000) && (options.requestCount !== null || performance.now() < deadline)) {
        const index = next++;
        responses.push(await request(fixture.url, fixture.credential, workload(index, fixture, runId), agent));
      }
    }));
    const elapsedMs = performance.now() - started;
    const resourceEnd = await child.rpc('finish');
    const measurements = summarizeResponses(responses, elapsedMs);
    const cpuUser = resourceEnd.cpu.user - resourceStart.cpu.user, cpuSystem = resourceEnd.cpu.system - resourceStart.cpu.system;
    return {
      recordedAt: new Date().toISOString(), options,
      environment: { node: process.version, platform: os.platform(), architecture: os.arch(), cpuModel: os.cpus()[0]?.model, logicalCpus: os.cpus().length, totalMemoryBytes: os.totalmem(), databaseMode: 'owned disposable single-node replica set', databaseVersion: fixture.databaseVersion, databaseConfiguration: { storageEngine: 'wiredTiger', replicaMembers: 1, financialWriteConcern: 'majority', financialReadConcern: 'snapshot' }, pool: fixture.pool, software: { express: require('express/package.json').version, mongoose: require('mongoose/package.json').version }, ...sourceMetadata() },
      dataset: fixture.fixture, measurements,
      byRoute: Object.fromEntries([...new Set(responses.map(row => row.route))].map(route => {
        const rows = responses.filter(row => row.route === route);
        return [route, { ...summarizeResponses(rows, elapsedMs), averageResponseBytes: rows.reduce((sum, row) => sum + row.responseBytes, 0) / rows.length }];
      })),
      resources: { backendCpuUserUs: cpuUser, backendCpuSystemUs: cpuSystem, backendCpuOneCoreEquivalentPercent: ((cpuUser + cpuSystem) / 1000) / (resourceEnd.at - resourceStart.at) * 100, backendRssPeakBytes: resourceEnd.rssPeakBytes, includesMongoCpu: false },
      financial: { ...resourceEnd.financial, acknowledgementsMatchCommittedEffects: resourceEnd.financial.committedTransfers === measurements.committedAcknowledgements, committedTransfersPerSecond: resourceEnd.financial.committedTransfers / (elapsedMs / 1000), counts: resourceEnd.counts },
      queryPlans, queryProfiles, frontendBuild: bundleSizes(),
      limitations: ['Closed-loop single-machine workload; not production capacity.', 'Backend process CPU/RSS excludes MongoDB and the separate load generator.', 'Percentiles use nearest rank, including failed-request latency.', 'Resource interval includes IPC/final financial drain but excludes reconciliation.', 'Reconciliation uses the supported bounded 50000-row ceiling; every run is capped at 20000 measured requests.', 'Frontend file/gzip sizes are build sizes, not browser loading metrics.'],
    };
  } finally {
    agent.destroy();
    await child.rpc('stop').catch(() => child.child.kill());
  }
}
async function main() {
  const args = Object.fromEntries(process.argv.slice(2).map(value => {
    const match = /^--(clients|duration-ms|seed-transfers|repetitions|output|label)=(.+)$/.exec(value);
    if (!match) throw new Error('Invalid benchmark CLI argument');
    return [match[1], match[2]];
  }));
  const clients = (args.clients || '1,10,25').split(',').map(Number), repetitions = Number(args.repetitions || 2);
  if (!clients.length || clients.length > 3 || new Set(clients).size !== clients.length || clients.some(value => !Number.isInteger(value) || value < 1 || value > 25)) throw new Error('Invalid benchmark client scenarios');
  if (!Number.isInteger(repetitions) || repetitions < 1 || repetitions > 3) throw new Error('Invalid benchmark repetitions');
  if (args.output && !/^[A-Za-z0-9_-]+\.json$/.test(args.output)) throw new Error('Invalid benchmark output filename');
  if (args.label && !/^[A-Za-z0-9_-]{1,40}$/.test(args.label)) throw new Error('Invalid benchmark label');
  const reports = [];
  for (const clientsCount of clients) for (let repetition = 0; repetition < repetitions; repetition++) reports.push(await runBenchmark({ clients: clientsCount, durationMs: Number(args['duration-ms'] || 3000), seedTransfers: Number(args['seed-transfers'] || 200) }));
  const report = { label: args.label || 'measurement', reports };
  const text = JSON.stringify(report, null, 2);
  if (args.output) { const directory = path.join(__dirname, 'results'); fs.mkdirSync(directory, { recursive: true }); fs.writeFileSync(path.join(directory, args.output), `${text}\n`); }
  process.stdout.write(`${text}\n`);
  if (reports.some(item => !item.financial.healthy || item.financial.negativeOrdinaryAccounts !== 0 || !item.financial.acknowledgementsMatchCommittedEffects)) process.exitCode = 1;
}
if (require.main === module) main().catch(() => { console.error('Benchmark failed; check owned MongoDB tooling and bounded options'); process.exitCode = 1; });
module.exports = { validateOptions, runBenchmark };
