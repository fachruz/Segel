'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluateChange } = require('../src/policy-engine');
const { AuditTrail } = require('../src/audit-trail');

function change(overrides = {}) {
  return {
    id: 'CHG-1',
    title: 'Update payment gateway timeout',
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

const T1 = '2026-12-15T09:00:00.000Z';
const T2 = '2026-12-15T09:05:00.000Z';
const T3 = '2026-12-15T09:10:00.000Z';

function seededTrail() {
  const trail = new AuditTrail();
  const allow = change({ id: 'CHG-1' });
  const hold = change({ id: 'CHG-2', hasRollbackPlan: false });
  const block = change({ id: 'CHG-3', approver: 'rina.dev' }); // self-approval
  trail.recordDecision(allow, evaluateChange(allow), 'workflow-validator', T1);
  trail.recordDecision(hold, evaluateChange(hold), 'workflow-validator', T2);
  trail.recordDecision(block, evaluateChange(block), 'rina.dev', T3);
  return trail;
}

test('recordDecision appends entries with sequential seq and the full entry shape', () => {
  const trail = seededTrail();
  assert.equal(trail.size, 3);
  const entries = trail.listAll();
  assert.deepEqual(entries.map((e) => e.seq), [1, 2, 3]);
  assert.deepEqual(entries.map((e) => e.changeId), ['CHG-1', 'CHG-2', 'CHG-3']);
  assert.deepEqual(entries.map((e) => e.verdict), ['ALLOW', 'HOLD', 'BLOCK']);
  assert.equal(entries[0].timestamp, T1);
  assert.equal(entries[0].actor, 'workflow-validator');
  assert.equal(entries[0].emergencyOverride, false);
  assert.deepEqual(entries[0].violations, []);
  assert.equal(entries[2].violations[0].rule, 'SELF_APPROVAL');
});

test('recordDecision returns the recorded entry (as a copy)', () => {
  const trail = new AuditTrail();
  const c = change();
  const entry = trail.recordDecision(c, evaluateChange(c), 'panel', T1);
  assert.equal(entry.seq, 1);
  assert.equal(entry.changeId, 'CHG-1');
  assert.equal(entry.verdict, 'ALLOW');
});

test('listHeld returns only HOLD and BLOCK entries, in order', () => {
  const held = seededTrail().listHeld();
  assert.deepEqual(held.map((e) => e.changeId), ['CHG-2', 'CHG-3']);
  assert.deepEqual(held.map((e) => e.verdict), ['HOLD', 'BLOCK']);
});

test('listByChange returns only that change\u2019s decisions', () => {
  const trail = seededTrail();
  const extra = change({ id: 'CHG-2', hasTestEvidence: false });
  trail.recordDecision(extra, evaluateChange(extra), 'workflow-validator', T3);
  assert.deepEqual(trail.listByChange('CHG-2').map((e) => e.seq), [2, 4]);
  assert.deepEqual(trail.listByChange('CHG-404'), []);
});

test('immutability: mutating a returned entry does not rewrite the log', () => {
  const trail = seededTrail();
  const entries = trail.listAll();
  entries[1].verdict = 'ALLOW';
  entries[1].violations.length = 0;
  entries.push({ seq: 99, changeId: 'FAKE', verdict: 'ALLOW' });
  const fresh = trail.listAll();
  assert.equal(fresh.length, 3);
  assert.equal(fresh[1].verdict, 'HOLD');
  assert.ok(fresh[1].violations.length > 0);
});

test('immutability: mutating the entry returned by recordDecision does not rewrite the log', () => {
  const trail = new AuditTrail();
  const c = change({ hasRollbackPlan: false });
  const entry = trail.recordDecision(c, evaluateChange(c), 'panel', T1);
  entry.verdict = 'ALLOW';
  entry.violations.length = 0;
  assert.equal(trail.listAll()[0].verdict, 'HOLD');
  assert.ok(trail.listAll()[0].violations.length > 0);
});

test('immutability: mutating the engine result after recording does not rewrite the log', () => {
  const trail = new AuditTrail();
  const c = change({ hasRollbackPlan: false });
  const result = evaluateChange(c);
  trail.recordDecision(c, result, 'panel', T1);
  result.verdict = 'ALLOW';
  result.violations.length = 0;
  const stored = trail.listAll()[0];
  assert.equal(stored.verdict, 'HOLD');
  assert.ok(stored.violations.length > 0);
});

test('emergency overrides are flagged on the entry', () => {
  const trail = new AuditTrail();
  const c = change({
    isEmergency: true,
    emergencyReason: 'SEV-1: checkout failing',
    hasTestEvidence: false,
    hasRollbackPlan: false,
    hasImpactAssessment: false,
  });
  const entry = trail.recordDecision(c, evaluateChange(c), 'incident-commander', T1);
  assert.equal(entry.verdict, 'ALLOW');
  assert.equal(entry.emergencyOverride, true);
});

test('exportJSON returns the whole log as parseable JSON', () => {
  const parsed = JSON.parse(seededTrail().exportJSON());
  assert.ok(Array.isArray(parsed));
  assert.equal(parsed.length, 3);
  assert.equal(parsed[2].verdict, 'BLOCK');
});

test('exportCSV has a header, one row per entry, and escapes commas and quotes', () => {
  const trail = new AuditTrail();
  const c = change({ id: 'CHG-7', hasRollbackPlan: false });
  trail.recordDecision(c, evaluateChange(c), 'lead "on call", senior', T1);
  const lines = trail.exportCSV().trimEnd().split('\n');
  assert.equal(lines.length, 2);
  assert.ok(lines[0].startsWith('seq,timestamp,change_id,verdict,'));
  assert.ok(lines[1].includes('CHG-7'));
  assert.ok(lines[1].includes('NO_ROLLBACK_PLAN'));
  assert.ok(lines[1].includes('"lead ""on call"", senior"'));
});

test('serialize/deserialize round-trips and seq continues where it left off', () => {
  const original = seededTrail();
  const restored = AuditTrail.deserialize(original.serialize());
  assert.deepEqual(restored.listAll(), original.listAll());
  const c = change({ id: 'CHG-9' });
  const entry = restored.recordDecision(c, evaluateChange(c), 'panel', T3);
  assert.equal(entry.seq, 4);
  // deserialize also accepts a parsed object.
  const restored2 = AuditTrail.deserialize(JSON.parse(original.serialize()));
  assert.equal(restored2.size, 3);
});

test('recordDecision validates its inputs', () => {
  const trail = new AuditTrail();
  assert.throws(() => trail.recordDecision(null, evaluateChange(change()), 'x', T1), TypeError);
  assert.throws(() => trail.recordDecision(change(), null, 'x', T1), TypeError);
  assert.throws(() => AuditTrail.deserialize('{"nope":true}'), TypeError);
});
