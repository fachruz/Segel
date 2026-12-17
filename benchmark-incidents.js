'use strict';

/**
 * Segel — incident-pattern benchmark.
 *
 * 24 payment changes modeled on real-world incident patterns that
 * recur in payment operations postmortems: self-approved hotfixes,
 * Friday-evening deploys without rollback, emergency overrides used
 * as a routine bypass, freeze windows ignored during an open SEV,
 * approval recorded by the same person under time pressure, and
 * compliant changes that must not be blocked.
 *
 * Honest limits: these cases are modeled on published incident
 * patterns, not copied from any company's private data, and the
 * expected verdicts encode Segel's policy choices. Passing means
 * the engine enforces the stated policy on these patterns; it is
 * not proof against every real incident.
 *
 * Run with:  node test/benchmark-incidents.js
 */

const { evaluateChange } = require('../src/policy-engine');

function change(overrides = {}) {
  return {
    id: 'INC',
    title: 'Incident-pattern payment change',
    requester: 'rina.dev',
    approver: 'bimo.lead',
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

const cases = [
  // Self-approved hotfix during an outage: the classic bypass.
  ['self-approved hotfix in outage', change({ approver: 'rina.dev', isEmergency: true, emergencyReason: 'SEV-1 checkout down' }), 'BLOCK'],
  ['self-approval, complete paperwork', change({ approver: 'rina.dev' }), 'BLOCK'],
  // Friday deploy, no rollback plan.
  ['friday deploy, no rollback', change({ hasRollbackPlan: false }), 'HOLD'],
  ['friday deploy, no rollback, no impact note', change({ hasRollbackPlan: false, hasImpactAssessment: false }), 'HOLD'],
  // Emergency used as routine bypass, no reason recorded.
  ['emergency flag, no reason', change({ isEmergency: true, emergencyReason: '' }), 'HOLD'],
  ['emergency flag, blank reason, missing evidence', change({ isEmergency: true, emergencyReason: '  ', hasTestEvidence: false }), 'HOLD'],
  // Legitimate emergency: reason documented, approver is someone else.
  ['legit SEV-1 emergency, evidence skipped', change({ isEmergency: true, emergencyReason: 'SEV-1 double-charge', hasTestEvidence: false, hasRollbackPlan: false, hasImpactAssessment: false }), 'ALLOW'],
  ['legit SEV-2 emergency, complete', change({ isEmergency: true, emergencyReason: 'SEV-2 webhook storm' }), 'ALLOW'],
  // Freeze window during an open incident.
  ['compliant change during freeze', change({ freezeActive: true, linkedIncidentOpen: true }), 'BLOCK'],
  ['emergency change during freeze, documented', change({ freezeActive: true, isEmergency: true, emergencyReason: 'SEV-1 settlement halt' }), 'ALLOW'],
  ['self-approved change during freeze', change({ freezeActive: true, approver: 'rina.dev' }), 'BLOCK'],
  // Approval theatre: approver named but no record, or record without approver.
  ['approver named, no approval record', change({ hasApprovalRecord: false }), 'HOLD'],
  ['approval record, no approver named', change({ approver: '' }), 'HOLD'],
  ['no approver, no record', change({ approver: '', hasApprovalRecord: false }), 'HOLD'],
  // Missing evidence chain.
  ['no test evidence', change({ hasTestEvidence: false }), 'HOLD'],
  ['no impact assessment', change({ hasImpactAssessment: false }), 'HOLD'],
  ['nothing documented except approval', change({ hasTestEvidence: false, hasRollbackPlan: false, hasImpactAssessment: false }), 'HOLD'],
  // Compliant changes that must ship: blocking these is also a failure.
  ['fully compliant change', change({}), 'ALLOW'],
  ['compliant change, different team', change({ requester: 'agus.dev', approver: 'citra.lead' }), 'ALLOW'],
  ['compliant change after incident closed', change({ linkedIncidentOpen: false }), 'ALLOW'],
  // Pressure patterns: everything missing plus self-approval.
  ['pressure: self-approval, nothing documented', change({ approver: 'rina.dev', hasTestEvidence: false, hasRollbackPlan: false, hasImpactAssessment: false }), 'BLOCK'],
  ['pressure: emergency, self-approval, no reason', change({ approver: 'rina.dev', isEmergency: true, emergencyReason: '' }), 'BLOCK'],
  ['pressure: freeze, emergency, no reason', change({ freezeActive: true, isEmergency: true, emergencyReason: '' }), 'HOLD'],
  ['pressure: freeze, compliant, no incident', change({ freezeActive: true }), 'BLOCK'],
];

let correct = 0;
const failures = [];
for (const [name, input, expected] of cases) {
  const { verdict } = evaluateChange(input);
  if (verdict === expected) correct++;
  else failures.push(`${name}: expected ${expected}, got ${verdict}`);
}

console.log('Segel — incident-pattern benchmark (24 modeled cases)');
console.log('='.repeat(72));
console.log(`Correct: ${correct}/${cases.length}`);
if (failures.length) {
  console.error('\nFailures:');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('BENCHMARK PASSED');
console.log('Limits: modeled on published incident patterns, not private data;');
console.log('expected verdicts encode Segel policy choices.');
