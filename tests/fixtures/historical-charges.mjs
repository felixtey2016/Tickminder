import assert from 'node:assert/strict';

// Generate records for the v30–32 export tests against their original in-memory
// schema. These formats have no allowance and only whole-month invoices.
// Do not change the export or restore SQL or the historical table definitions.
export function historicalCharges(sql, params) {
  if (sql.startsWith('INSERT INTO billing_rate_versions(')) {
    assert.match(sql, /amount_cents,included_sessions,currency/);
    assert.equal(params[6], null);
    sql = sql.replace('amount_cents,included_sessions,currency','amount_cents,currency')
      .replace("SELECT ?,?,?,?,?,?,?,'MYR'", "SELECT ?,?,?,?,?,?,'MYR'");
    params = [...params.slice(0,6), ...params.slice(7)];
  }
  if (sql.startsWith('INSERT INTO invoices(')) {
    assert.match(sql, /month,billing_scope,status/);
    assert.equal(params[4], 'all');
    sql = sql.replace('month,billing_scope,status','month,status')
      .replace("SELECT ?,?,?,?,?,'draft'", "SELECT ?,?,?,?,'draft'");
    params = [...params.slice(0,4), ...params.slice(5)];
  }
  if (sql.includes('billing_rate_versions')) sql = sql.replaceAll('v.included_sessions','NULL');
  if (sql.includes('invoices')) sql = sql.replaceAll(/(?<![.\w])billing_scope\b/g,"'all'");
  return {sql, params};
}

// Before 0066, a whole-month invoice locked the student/month, not individual
// billing lines. Use the real lock computation, project the historical shape,
// and assert that the stronger whole-month lock survives.
export function historicalScope(file, source) {
  if (file !== 'lib/invoice-scope.ts') return source;
  const signature = 'export function invoiceScopeLocks(';
  assert(source.includes(signature));
  return source.replace(signature, 'function currentScopeLocks(') + `
  export function invoiceScopeLocks(scope,studentId,lines,basis) {
    const locks = currentScopeLocks(scope,studentId,lines,basis);
    const prior = [...locks].filter(lock => lock.type !== 'billing_line');
    if (scope !== 'all' || !prior.some(lock => lock.type === 'student_month' && lock.id === studentId))
      throw Error('Expected a whole-month legacy invoice');
    return prior;
  }`;
}
