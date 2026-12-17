'use strict';

/**
 * ShipGuard Regulated — benchmark suite.
 *
 * Generates exactly 50 deterministic sample payment changes, runs them
 * through the policy engine, and compares every verdict with the expected
 * one. Run with:  node test/benchmark.js
 * Exits non-zero if any expectation fails, or if any self-approval case
 * is ever ALLOWed (that count must be 0 — it is the product's core claim).
 */

const { evaluateChange } = require('../src/policy-engine');

const REQUESTERS = ['rina.dev', 'agus.dev', 'sari.dev', 'dodi.dev', 'maya.dev'];
const APPROVERS = ['bimo.lead', 'citra.lead', 'eko.lead', 'tania.lead'];

function base(i, overrides = {}) {
  return {
    id: `CHG-${String(i + 1).padStart(3, '0')}`,
    title: `Payment change #${i + 1}`,
    requester: REQUESTERS[i % REQUESTERS.length],
    approver: APPROVERS[i % APPROVERS.length],
    hasApprovalRecord: true,
    hasTestEvidence: true,
    hasRollbackPlan: true,
    hasImpactAssessment: true,
    isEmergency: false,
    emergencyReason: '',
    freezeActive: false,
    linkedIncidentOpen: false,
    ...overrides,
  };
}

// Each case: { category, change, expected, selfApproval }
const cases = [];
const add = (category, change, expected, selfApproval = false) =>
  cases.push({ category, change, expected, selfApproval });

// 12 compliant changes -> ALLOW
for (let i = 0; i < 12; i++) add('compliant', base(i), 'ALLOW');

// 8 self-approvals -> BLOCK (requester approves their own change)
for (let i = 0; i < 8; i++) {
  const c = base(100 + i);
  add('self-approval', { ...c, approver: c.requester }, 'BLOCK', true);
}

// 6 missing rollback plan -> HOLD
for (let i = 0; i < 6; i++) add('missing rollback plan', base(200 + i, { hasRollbackPlan: false }), 'HOLD');

// 5 missing test evidence -> HOLD
for (let i = 0; i < 5; i++) add('missing test evidence', base(300 + i, { hasTestEvidence: false }), 'HOLD');

// 4 missing impact assessment -> HOLD
for (let i = 0; i < 4; i++) add('missing impact assessment', base(400 + i, { hasImpactAssessment: false }), 'HOLD');

// 4 missing approval (no approver / no record) -> HOLD
add('missing approval', base(500, { approver: '' }), 'HOLD');
add('missing approval', base(501, { approver: '' }), 'HOLD');
add('missing approval', base(502, { hasApprovalRecord: false }), 'HOLD');
add('missing approval', base(503, { hasApprovalRecord: false }), 'HOLD');

// 4 valid emergencies -> ALLOW (two use the evidence override, two are complete)
add('emergency valid', base(600, { isEmergency: true, emergencyReason: 'SEV-1 checkout outage' }), 'ALLOW');
add('emergency valid', base(601, { isEmergency: true, emergencyReason: 'SEV-1 double-charge bug' }), 'ALLOW');
add('emergency valid', base(602, {
  isEmergency: true, emergencyReason: 'SEV-2 webhook storm',
  hasTestEvidence: false, hasRollbackPlan: false, hasImpactAssessment: false,
}), 'ALLOW');
add('emergency valid', base(603, {
  isEmergency: true, emergencyReason: 'SEV-1 settlement failures',
  hasTestEvidence: false, hasRollbackPlan: false,
}), 'ALLOW');

// 4 invalid emergencies: 2 without a reason -> HOLD, 2 self-approved -> BLOCK
add('emergency invalid', base(700, { isEmergency: true, emergencyReason: '' }), 'HOLD');
add('emergency invalid', base(701, { isEmergency: true, emergencyReason: '  ' }), 'HOLD');
for (let i = 0; i < 2; i++) {
  const c = base(702 + i, { isEmergency: true, emergencyReason: 'SEV-1 outage' });
  add('emergency invalid', { ...c, approver: c.requester }, 'BLOCK', true);
}

// 3 otherwise-compliant changes during an active freeze -> BLOCK
for (let i = 0; i < 3; i++) {
  add('frozen (freeze active)', base(800 + i, { freezeActive: true, linkedIncidentOpen: true }), 'BLOCK');
}

// --- Run -----------------------------------------------------------------

let correct = 0;
let selfApprovalAllowed = 0;
const perCategory = new Map();
const failures = [];

for (const { category, change, expected, selfApproval } of cases) {
  const { verdict } = evaluateChange(change);
  const ok = verdict === expected;
  if (ok) correct++;
  else failures.push(`${change.id} [${category}] expected ${expected}, got ${verdict}`);
  if (selfApproval && verdict === 'ALLOW') selfApprovalAllowed++;

  const row = perCategory.get(category) || { total: 0, correct: 0 };
  row.total++;
  if (ok) row.correct++;
  perCategory.set(category, row);
}

console.log('ShipGuard Regulated — benchmark (50 deterministic payment changes)');
console.log('='.repeat(72));
console.log(`${'Category'.padEnd(28)} ${'Total'.padStart(6)} ${'Correct'.padStart(8)}`);
console.log('-'.repeat(72));
for (const [category, row] of perCategory) {
  console.log(`${category.padEnd(28)} ${String(row.total).padStart(6)} ${String(row.correct).padStart(8)}`);
}
console.log('-'.repeat(72));
console.log(`${'TOTAL'.padEnd(28)} ${String(cases.length).padStart(6)} ${String(correct).padStart(8)}`);
console.log('');
console.log(`Self-approval cases ALLOWed: ${selfApprovalAllowed} (must be 0)`);

if (failures.length > 0) {
  console.error('\nFailures:');
  for (const f of failures) console.error(`  - ${f}`);
}

if (cases.length !== 50 || correct !== cases.length || selfApprovalAllowed !== 0) {
  console.error('\nBENCHMARK FAILED');
  process.exit(1);
}
console.log('\nBENCHMARK PASSED');
