'use strict';

/**
 * ShipGuard Regulated — read-only MCP tool logic (pure, no transport).
 *
 * These are the brains behind the three read-only tools declared in the
 * Forge manifest draft (check-change-policy, list-held-changes,
 * get-audit-trail). On gate day a thin Forge/rovo:mcp handler will wire
 * network transport to these functions; the logic itself is finished and
 * tested now.
 *
 * READ-ONLY CONTRACT: no function in this file ever writes to the audit
 * trail. check_change_status evaluates a change WITHOUT recording the
 * decision (recording is the workflow validator's job, at the moment it
 * enforces). list_held_changes and get_audit_trail only read. An external
 * agent can ask ShipGuard anything — it cannot make ShipGuard forget,
 * alter, or pre-record a decision. This is covered by tests that assert
 * the trail size is unchanged after every tool call.
 */

const { evaluateChange } = require('./policy-engine');

function assertTrail(trail) {
  if (
    trail === null ||
    typeof trail !== 'object' ||
    typeof trail.listHeld !== 'function' ||
    typeof trail.listByChange !== 'function' ||
    typeof trail.listAll !== 'function'
  ) {
    throw new TypeError('mcp-tools: trail must be an AuditTrail instance');
  }
}

/**
 * check_change_status(change) -> the engine's verdict for one change.
 * Pure evaluation: nothing is recorded, nothing is mutated.
 */
function checkChangeStatus(change) {
  const result = evaluateChange(change);
  return {
    id: typeof change.id === 'string' ? change.id : '',
    verdict: result.verdict,
    violations: result.violations.map((v) => ({ ...v })),
    emergencyOverride: result.emergencyOverride,
  };
}

/** list_held_changes(trail) -> audit entries currently HOLD or BLOCK. */
function listHeldChanges(trail) {
  assertTrail(trail);
  return trail.listHeld();
}

/**
 * get_audit_trail(trail, changeId?) -> recorded decisions.
 * With a changeId: only that change's decisions. Without: the whole log.
 */
function getAuditTrail(trail, changeId) {
  assertTrail(trail);
  if (typeof changeId === 'string' && changeId.length > 0) {
    return trail.listByChange(changeId);
  }
  return trail.listAll();
}

/**
 * Bind the three tools to one audit trail instance, under the exact tool
 * names the MCP surface will expose.
 */
function createMcpTools(trail) {
  assertTrail(trail);
  return Object.freeze({
    check_change_status: (change) => checkChangeStatus(change),
    list_held_changes: () => listHeldChanges(trail),
    get_audit_trail: (changeId) => getAuditTrail(trail, changeId),
  });
}

module.exports = { checkChangeStatus, listHeldChanges, getAuditTrail, createMcpTools };
