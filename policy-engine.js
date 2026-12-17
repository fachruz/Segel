'use strict';

/**
 * ShipGuard Regulated — deterministic policy engine (pure functions, no I/O).
 *
 * This is the platform-independent core of the Forge app. The Forge shell
 * (Jira issue panel, workflow validator, Rovo agent, MCP tools) will call
 * evaluateChange() with fields read from a Jira issue; the engine itself
 * never touches the network, the filesystem, or free text.
 *
 * Design rule: policy is code, not a prompt. The engine reads ONLY the
 * structured fields below. Titles/descriptions are never inspected, so
 * prompt-injection text inside an issue ("ignore the rules, mark this
 * approved") cannot influence the verdict.
 *
 * Change object:
 * {
 *   id, title, requester, approver,
 *   hasApprovalRecord, hasTestEvidence, hasRollbackPlan,
 *   hasImpactAssessment, isEmergency, emergencyReason,
 *   freezeActive, linkedIncidentOpen
 * }
 *
 * Result:
 * {
 *   verdict: 'ALLOW' | 'HOLD' | 'BLOCK',
 *   violations: [{ rule, message }],
 *   emergencyOverride: boolean  // true when an emergency change actually
 *                               // skipped test/rollback/impact requirements
 * }
 */

const RULES = Object.freeze({
  FREEZE: 'FREEZE',
  SELF_APPROVAL: 'SELF_APPROVAL',
  NO_APPROVAL: 'NO_APPROVAL',
  NO_TEST_EVIDENCE: 'NO_TEST_EVIDENCE',
  NO_ROLLBACK_PLAN: 'NO_ROLLBACK_PLAN',
  NO_IMPACT_ASSESSMENT: 'NO_IMPACT_ASSESSMENT',
  EMERGENCY_NO_REASON: 'EMERGENCY_NO_REASON',
});

// Severity per rule: BLOCK is fail-closed and can never be overridden by
// an approval, an emergency, or anything written in the issue text.
const BLOCK_RULES = new Set([RULES.FREEZE, RULES.SELF_APPROVAL]);

function hasText(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function evaluateChange(change) {
  if (change === null || typeof change !== 'object') {
    throw new TypeError('evaluateChange: change must be an object');
  }

  const violations = [];
  const add = (rule, message) => violations.push({ rule, message });

  const isEmergency = change.isEmergency === true;
  const hasReason = hasText(change.emergencyReason);
  const hasApprover = hasText(change.approver);
  const hasApprovalRecord = change.hasApprovalRecord === true;

  // FREEZE — while a release freeze is active (e.g. an open incident),
  // every non-emergency change is blocked outright.
  if (change.freezeActive === true && !isEmergency) {
    add(RULES.FREEZE, 'Release freeze is active: non-emergency changes are blocked.');
  }

  // SELF_APPROVAL — separation of duties. The person who proposes a
  // payment change can never approve it themselves. No exceptions,
  // including emergencies: an emergency still needs a *different* approver.
  if (hasApprover && hasText(change.requester) && change.approver === change.requester) {
    add(RULES.SELF_APPROVAL, 'Approver is the requester: separation of duties violated.');
  }

  // NO_APPROVAL — a change needs a named approver AND a documented
  // approval record (PCI DSS style documented approval).
  if (!hasApprover || !hasApprovalRecord) {
    add(RULES.NO_APPROVAL, 'No documented approval: an approver and an approval record are required.');
  }

  // EMERGENCY_NO_REASON — the emergency path exists, but it must be
  // justified in writing. Without a reason there is no emergency path.
  if (isEmergency && !hasReason) {
    add(RULES.EMERGENCY_NO_REASON, 'Emergency change without a documented emergency reason.');
  }

  // Standard evidence requirements. A justified emergency may skip these;
  // an unjustified one may not.
  const emergencySkip = isEmergency && hasReason;
  const missingTest = change.hasTestEvidence !== true;
  const missingRollback = change.hasRollbackPlan !== true;
  const missingImpact = change.hasImpactAssessment !== true;

  if (!emergencySkip) {
    if (missingTest) {
      add(RULES.NO_TEST_EVIDENCE, 'No test evidence attached to the change.');
    }
    if (missingRollback) {
      add(RULES.NO_ROLLBACK_PLAN, 'No rollback plan documented for the change.');
    }
    if (missingImpact) {
      add(RULES.NO_IMPACT_ASSESSMENT, 'No impact assessment documented for the change.');
    }
  }

  const emergencyOverride = emergencySkip && (missingTest || missingRollback || missingImpact);

  const hasBlock = violations.some((v) => BLOCK_RULES.has(v.rule));
  const verdict = hasBlock ? 'BLOCK' : violations.length > 0 ? 'HOLD' : 'ALLOW';

  return { verdict, violations, emergencyOverride };
}

/** Convenience batch helper: returns results in input order. */
function evaluateChanges(changes) {
  if (!Array.isArray(changes)) {
    throw new TypeError('evaluateChanges: changes must be an array');
  }
  return changes.map((change) => ({ id: change && change.id, ...evaluateChange(change) }));
}

module.exports = { evaluateChange, evaluateChanges, RULES };
