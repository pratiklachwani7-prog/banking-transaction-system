const { test } = require('node:test');
const assert = require('node:assert/strict');

test('benchmark percentile and outcome accounting retain conflicts and transport failures', () => {
  const { summarizeResponses } = require('../benchmark/statistics');
  const result = summarizeResponses([
    { durationMs: 1, status: 200 },
    { durationMs: 2, status: 201, financial: true },
    { durationMs: 3, status: 409, code: 'INSUFFICIENT_FUNDS', financial: true },
    { durationMs: 4, status: 500 },
    { durationMs: 5, status: 0, transportError: true },
  ], 2000);
  assert.equal(result.attempted, 5);
  assert.equal(result.httpSuccess, 2);
  assert.equal(result.committedAcknowledgements, 1);
  assert.equal(result.businessConflicts, 1);
  assert.equal(result.serverErrors, 1);
  assert.equal(result.transportErrors, 1);
  assert.equal(result.requestsPerSecond, 2.5);
  assert.deepEqual(result.latencyMs, { mean: 3, p50: 3, p95: 5, p99: 5, min: 1, max: 5 });
  assert.deepEqual(summarizeResponses([], 100).latencyMs, { mean: null, p50: null, p95: null, p99: null, min: null, max: null });
});

test('benchmark options reject external targets, unbounded loads and malformed knobs', () => {
  const { validateOptions } = require('../benchmark/run');
  for (const invalid of [{ target: 'https://example.test' }, { uri: 'mongodb://existing' }, { clients: 26 }, { clients: 0 }, { durationMs: 60001 }, { seedTransfers: 1001 }, { requestCount: 100001 }]) {
    assert.throws(() => validateOptions(invalid), /Invalid benchmark/);
  }
  assert.equal(validateOptions({ clients: 2, requestCount: 8, seedTransfers: 2, warmupRequests: 0 }).clients, 2);
});

test('bounded HTTP smoke owns its replica set and reconciles actual committed effects', { timeout: 90000 }, async () => {
  const { runBenchmark } = require('../benchmark/run');
  const previous = process.env.MONGODB_URI;
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/DO_NOT_USE_EXISTING_DB';
  try {
    const report = await runBenchmark({ clients: 2, requestCount: 8, seedTransfers: 2, warmupRequests: 0 });
    assert.equal(report.measurements.attempted, 8);
    assert.equal(report.measurements.httpSuccess, 8);
    assert.equal(report.financial.healthy, true);
    assert.equal(report.financial.negativeOrdinaryAccounts, 0);
    assert.equal(report.financial.committedTransfers, 2);
    assert.equal(report.financial.acknowledgementsMatchCommittedEffects, true);
    assert.ok(report.resources.backendCpuUserUs >= 0);
    assert.ok(report.resources.backendRssPeakBytes > 0);
    assert.equal(report.environment.databaseMode, 'owned disposable single-node replica set');
    assert.match(report.environment.databaseVersion, /^\d+\.\d+\./);
    assert.ok(report.queryPlans.adminChronological.returned > 0);
    assert.equal(report.queryProfiles.emptyHistory.status, 200);
    assert.ok(report.queryProfiles.emptyHistory.transactionFindCalls >= 1);
    assert.equal(JSON.stringify(report).includes('DO_NOT_USE_EXISTING_DB'), false);
    assert.equal(JSON.stringify(report).includes('token'), false);
  } finally {
    if (previous === undefined) delete process.env.MONGODB_URI; else process.env.MONGODB_URI = previous;
  }
});
