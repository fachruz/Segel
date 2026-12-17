'use strict';

/**
 * ShipGuard Regulated — audit trail (in-memory, storage-agnostic).
 *
 * Every policy decision the engine makes on a real change gets recorded
 * here, in order, as an immutable entry:
 *
 *   { seq, timestamp, changeId, verdict, violations, actor, emergencyOverride }
 *
 * "Storage-agnostic" means this class owns no persistence: it keeps
 * entries in memory and can serialize()/deserialize() the whole log to
 * JSON, so on gate day the same class can sit on top of Forge storage
 * (load JSON at the start of an invocation, save it back at the end)
 * without changing any of the logic or the tests.
 *
 * Immutability discipline:
 *  - Inputs are deep-copied on the way in (later mutation of the change or
 *    of the engine result cannot rewrite history).
 *  - Stored entries are deep-frozen.
 *  - Every read returns a fresh deep copy, so callers can never mutate the
 *    log through a returned reference.
 */

function deepCopy(value) {
  return structuredClone(value);
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

function toIsoTimestamp(timestamp) {
  if (timestamp instanceof Date) return timestamp.toISOString();
  if (typeof timestamp === 'string' && timestamp.trim().length > 0) return timestamp;
  return new Date().toISOString();
}

function csvCell(value) {
  const s = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const CSV_HEADER = [
  'seq',
  'timestamp',
  'change_id',
  'verdict',
  'violated_rules',
  'violation_messages',
  'actor',
  'emergency_override',
].join(',');

class AuditTrail {
  constructor(entries = []) {
    if (!Array.isArray(entries)) {
      throw new TypeError('AuditTrail: entries must be an array');
    }
    this._entries = entries.map((entry) => deepFreeze(deepCopy(entry)));
    const maxSeq = this._entries.reduce(
      (max, entry) => (typeof entry.seq === 'number' && entry.seq > max ? entry.seq : max),
      0,
    );
    this._nextSeq = maxSeq + 1;
  }

  /** Number of recorded decisions. */
  get size() {
    return this._entries.length;
  }

  /**
   * Append a decision. `change` is the engine's change object (only its
   * id is stored), `engineResult` is the object returned by
   * evaluateChange(), `actor` is who/what triggered the evaluation
   * (e.g. 'workflow-validator', a user account id), and `timestamp` is
   * a Date or ISO string (defaults to now). Returns a copy of the entry.
   */
  recordDecision(change, engineResult, actor, timestamp) {
    if (change === null || typeof change !== 'object') {
      throw new TypeError('recordDecision: change must be an object');
    }
    if (
      engineResult === null ||
      typeof engineResult !== 'object' ||
      typeof engineResult.verdict !== 'string'
    ) {
      throw new TypeError('recordDecision: engineResult must be an evaluateChange() result');
    }
    const entry = deepFreeze({
      seq: this._nextSeq++,
      timestamp: toIsoTimestamp(timestamp),
      changeId: typeof change.id === 'string' ? change.id : '',
      verdict: engineResult.verdict,
      violations: deepCopy(Array.isArray(engineResult.violations) ? engineResult.violations : []),
      actor: typeof actor === 'string' && actor.trim().length > 0 ? actor : 'unknown',
      emergencyOverride: engineResult.emergencyOverride === true,
    });
    this._entries.push(entry);
    return deepCopy(entry);
  }

  /** All entries, in recording order. Returns copies. */
  listAll() {
    return this._entries.map((entry) => deepCopy(entry));
  }

  /** Entries whose verdict is HOLD or BLOCK — the approval queue. */
  listHeld() {
    return this._entries
      .filter((entry) => entry.verdict === 'HOLD' || entry.verdict === 'BLOCK')
      .map((entry) => deepCopy(entry));
  }

  /** All decisions recorded for one change id, in order. */
  listByChange(changeId) {
    return this._entries
      .filter((entry) => entry.changeId === changeId)
      .map((entry) => deepCopy(entry));
  }

  /** Auditor export: the whole log as a pretty JSON string. */
  exportJSON() {
    return JSON.stringify(this._entries, null, 2);
  }

  /** Auditor export: one CSV row per decision, violations flattened. */
  exportCSV() {
    const rows = this._entries.map((entry) =>
      [
        entry.seq,
        entry.timestamp,
        entry.changeId,
        entry.verdict,
        entry.violations.map((v) => v.rule).join('; '),
        entry.violations.map((v) => v.message).join('; '),
        entry.actor,
        entry.emergencyOverride ? 'true' : 'false',
      ]
        .map(csvCell)
        .join(','),
    );
    return [CSV_HEADER, ...rows].join('\n') + '\n';
  }

  /** Serialize the whole log (for Forge storage). Returns a JSON string. */
  serialize() {
    return JSON.stringify({ version: 1, nextSeq: this._nextSeq, entries: this._entries });
  }

  /** Rebuild a trail from serialize() output (string or parsed object). */
  static deserialize(data) {
    const parsed = typeof data === 'string' ? JSON.parse(data) : data;
    if (parsed === null || typeof parsed !== 'object' || !Array.isArray(parsed.entries)) {
      throw new TypeError('AuditTrail.deserialize: data must contain an entries array');
    }
    return new AuditTrail(parsed.entries);
  }
}

module.exports = { AuditTrail };
