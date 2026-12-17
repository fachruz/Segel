'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { evaluateChange } = require('../src/policy-engine');
const { AuditTrail } = require('../src/audit-trail');
const {
  checkChangeStatus,
  listHeldChanges,
  getAuditTrail,
  createMcpTools,
} = require('../src/mcp-tools');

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

const T = '2026-12-15T09:00:00.000Z';

function seededTrail() {
  const trail = new AuditTrail();
  const allow = change({ id: 'CHG-1' });
  const hold = change({ id: 'CHG-2', hasRollbackPlan: false });
  const block = change({ id: 'CHG-3', approver: 'rina.dev' });
  for (const c of [allow, hold, block]) {
    trail.recordDecision(c, evaluateChange(c), 'workflow-validator', T);
  }
  return trail;
}

test('check_change_status returns the engine verdict for a change', () => {
  assert.equal(checkChangeStatus(change()).verdict, 'ALLOW');
  const held = checkChangeStatus(change({ hasTestEvidence: false }));
  assert.equal(held.verdict, 'HOLD');
  assert.equal(held.violations[0].rule, 'NO_TEST_EVIDENCE');
  assert.equal(checkChangeStatus(change({ approver: 'rina.dev' })).verdict, 'BLOCK');
});

test('check_change_status does NOT record anything (evaluation is not enforcement)', () => {
  const trail = seededTrail();
  const tools = createMcpTools(trail);
  tools.check_change_status(change({ id: 'CHG-99', approver: 'rina.dev' }));
  tools.check_change_status(change({ id: 'CHG-100' }));
  assert.equal(trail.size, 3);
  assert.deepEqual(trail.listByChange('CHG-99'), []);
});

test('list_held_changes returns HOLD and BLOCK entries only', () => {
  const tools = createMcpTools(seededTrail());
  const held = tools.list_held_changes();
  assert.deepEqual(held.map((e) => e.changeId), ['CHG-2', 'CHG-3']);
});

test('get_audit_trail returns the whole log, or one change\u2019s slice with an id', () => {
  const tools = createMcpTools(seededTrail());
  assert.equal(tools.get_audit_trail().length, 3);
  const slice = tools.get_audit_trail('CHG-2');
  assert.equal(slice.length, 1);
  assert.equal(slice[0].verdict, 'HOLD');
  assert.deepEqual(tools.get_audit_trail('CHG-404'), []);
});

test('read-only contract: calling every tool repeatedly never mutates the trail', () => {
  const trail = seededTrail();
  const before = trail.serialize();
  const tools = createMcpTools(trail);
  for (let i = 0; i < 3; i++) {
    tools.check_change_status(change({ approver: 'rina.dev' }));
    tools.list_held_changes();
    tools.get_audit_trail();
    tools.get_audit_trail('CHG-2');
    listHeldChanges(trail);
    getAuditTrail(trail);
  }
  assert.equal(trail.size, 3);
  assert.equal(trail.serialize(), before);
});

test('read-only contract: mutating tool results does not corrupt the trail', () => {
  const trail = seededTrail();
  const tools = createMcpTools(trail);
  const held = tools.list_held_changes();
  held[0].verdict = 'ALLOW';
  held.length = 0;
  const status = tools.check_change_status(change({ hasRollbackPlan: false }));
  status.violations.length = 0;
  assert.equal(trail.size, 3);
  assert.equal(trail.listHeld().length, 2);
  assert.equal(trail.listHeld()[0].verdict, 'HOLD');
});

test('standalone functions and the bound factory agree', () => {
  const trail = seededTrail();
  const tools = createMcpTools(trail);
  assert.deepEqual(listHeldChanges(trail), tools.list_held_changes());
  assert.deepEqual(getAuditTrail(trail, 'CHG-3'), tools.get_audit_trail('CHG-3'));
  assert.deepEqual(checkChangeStatus(change()), tools.check_change_status(change()));
});

test('tools reject a non-trail argument', () => {
  assert.throws(() => createMcpTools(null), TypeError);
  assert.throws(() => listHeldChanges({}), TypeError);
  assert.throws(() => getAuditTrail('not-a-trail'), TypeError);
});
