const conflicts = new Set(['INSUFFICIENT_FUNDS', 'IDEMPOTENCY_CONFLICT', 'ACCOUNT_UNAVAILABLE', 'ALREADY_REVERSED', 'BALANCE_LIMIT', 'STALE_REVISION']);
function percentile(sorted, fraction) {
  if (!sorted.length) return null;
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}
function summarizeResponses(rows, elapsedMs) {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) throw new RangeError('Elapsed time must be positive');
  const sorted = rows.map(row => row.durationMs).sort((a, b) => a - b);
  if (sorted.some(value => !Number.isFinite(value) || value < 0)) throw new RangeError('Invalid latency sample');
  const counts = {};
  for (const row of rows) {
    const label = row.transportError ? 'transport' : `${row.status}${row.code ? `:${row.code}` : ''}`;
    counts[label] = (counts[label] || 0) + 1;
  }
  return {
    attempted: rows.length,
    httpSuccess: rows.filter(row => row.status >= 200 && row.status < 300 && !row.responseError).length,
    committedAcknowledgements: rows.filter(row => row.financial && row.status === 201).length,
    businessConflicts: rows.filter(row => row.status === 409 && conflicts.has(row.code)).length,
    serverErrors: rows.filter(row => row.status >= 500).length,
    transportErrors: rows.filter(row => row.transportError).length,
    responseErrors: rows.filter(row => row.responseError).length,
    otherClientErrors: rows.filter(row => row.status >= 400 && row.status < 500 && !(row.status === 409 && conflicts.has(row.code))).length,
    requestsPerSecond: rows.length / (elapsedMs / 1000),
    elapsedMs,
    outcomes: counts,
    latencyMs: {
      mean: sorted.length ? sorted.reduce((sum, value) => sum + value, 0) / sorted.length : null,
      p50: percentile(sorted, 0.5), p95: percentile(sorted, 0.95), p99: percentile(sorted, 0.99),
      min: sorted[0] ?? null, max: sorted.at(-1) ?? null,
    },
  };
}
module.exports = { summarizeResponses, percentile };
