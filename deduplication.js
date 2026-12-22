'use strict';

// Report deduplication for the Campus Water Fault Engine (Requirement 4).
//
// deduplicateReports(reports, { windowSeconds = 300, graph = null, mergeBranches = false })
//   -> { records, rejected, alerts }
//
// Steps: validate, drop repeated reportIds, sort by (timestamp, reportId),
// group per edgeId by consecutive gap <= window, optionally merge records
// that lie in the same Pipeline_Branch, then build records and alerts.
// Output does not depend on the input order.

const crypto = require('node:crypto');

const DEFAULT_WINDOW_SECONDS = 300;

function compareStrings(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

/** Parse a timestamp (ISO string, Date, or epoch ms number) to epoch ms, or null. */
function parseTimestamp(value) {
  let ms;
  if (typeof value === 'string') {
    if (value.trim() === '') return null;
    ms = Date.parse(value);
  } else if (value instanceof Date) {
    ms = value.getTime();
  } else if (typeof value === 'number') {
    ms = value;
  } else {
    return null;
  }
  if (!Number.isFinite(ms) || Number.isNaN(new Date(ms).getTime())) return null;
  return ms;
}

function validateWindow(windowSeconds) {
  if (typeof windowSeconds !== 'number' || !Number.isFinite(windowSeconds) || windowSeconds < 0) {
    throw new RangeError(
      `windowSeconds must be a non-negative finite number, got ${String(windowSeconds)}`
    );
  }
}

/** Return { entry } for a valid report or { reason } for an invalid one. */
function validateReport(report) {
  if (report === null || typeof report !== 'object' || Array.isArray(report)) {
    return { reason: 'report must be an object' };
  }
  if (!isNonEmptyString(report.reportId)) return { reason: 'missing reportId' };
  if (!isNonEmptyString(report.edgeId)) return { reason: 'missing edgeId' };
  const ms = parseTimestamp(report.timestamp);
  if (ms === null) return { reason: 'unparsable timestamp' };
  return { entry: { reportId: report.reportId, edgeId: report.edgeId, ms } };
}

function compareEntries(a, b) {
  return a.ms - b.ms || compareStrings(a.reportId, b.reportId) || compareStrings(a.edgeId, b.edgeId);
}

function makeFaultId(edgeId, firstSeenISO) {
  const hex = crypto.createHash('sha256').update(`${edgeId}|${firstSeenISO}`).digest('hex');
  return `F-${hex.slice(0, 12)}`;
}

/** Group entries (already sorted) into per-edge groups by consecutive gap <= windowMs. */
function groupByGap(sortedEntries, windowMs) {
  const byEdge = new Map();
  for (const entry of sortedEntries) {
    let list = byEdge.get(entry.edgeId);
    if (!list) {
      list = [];
      byEdge.set(entry.edgeId, list);
    }
    list.push(entry);
  }
  const groups = [];
  for (const edgeId of [...byEdge.keys()].sort(compareStrings)) {
    let current = null;
    for (const entry of byEdge.get(edgeId)) {
      if (current !== null && entry.ms - current.lastMs <= windowMs) {
        current.entries.push(entry);
        current.lastMs = entry.ms;
      } else {
        current = { edgeId, firstMs: entry.ms, lastMs: entry.ms, entries: [entry] };
        groups.push(current);
      }
    }
  }
  return groups;
}

/**
 * Merge groups whose edge lies downstream of another group's edge and whose
 * time ranges are within the window. Uses the relation on the original
 * (unmerged) groups and takes connected components, so the result does not
 * depend on processing order. The component's edgeId is the smallest edge id
 * among its most-upstream edges.
 */
function mergeBranchGroups(groups, graph, windowMs) {
  const n = groups.length;
  const parent = groups.map((_, i) => i);
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  const branchCache = new Map();
  const branchOf = (edgeId) => {
    if (!branchCache.has(edgeId)) {
      branchCache.set(edgeId, graph.edges.has(edgeId) ? graph.downstreamEdges(edgeId) : new Set());
    }
    return branchCache.get(edgeId);
  };
  const withinWindow = (a, b) => b.firstMs - a.lastMs <= windowMs && a.firstMs - b.lastMs <= windowMs;

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j || groups[i].edgeId === groups[j].edgeId) continue;
      // j is downstream of i
      if (branchOf(groups[i].edgeId).has(groups[j].edgeId) && withinWindow(groups[i], groups[j])) {
        union(i, j);
      }
    }
  }

  const components = new Map();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    if (!components.has(root)) components.set(root, []);
    components.get(root).push(groups[i]);
  }

  const merged = [];
  for (const members of components.values()) {
    if (members.length === 1) {
      merged.push(members[0]);
      continue;
    }
    const edgeIds = [...new Set(members.map((m) => m.edgeId))];
    let tops = edgeIds.filter(
      (e) => !edgeIds.some((other) => other !== e && branchOf(other).has(e) && !branchOf(e).has(other))
    );
    if (tops.length === 0) tops = edgeIds; // only cycles: fall back to all edges
    tops.sort(compareStrings);
    const entries = members.flatMap((m) => m.entries).sort(compareEntries);
    merged.push({
      edgeId: tops[0],
      firstMs: Math.min(...members.map((m) => m.firstMs)),
      lastMs: Math.max(...members.map((m) => m.lastMs)),
      entries,
    });
  }
  return merged;
}

/**
 * Deduplicate fault reports into Fault_Records.
 *
 * @param {Array} reports  objects with reportId, edgeId, timestamp
 * @param {object} [options]
 * @param {number} [options.windowSeconds=300]  Time_Window, non-negative
 * @param {object|null} [options.graph=null]    NetworkGraph (needed for mergeBranches)
 * @param {boolean} [options.mergeBranches=false]
 * @returns {{records: object[], rejected: {report: *, reason: string}[], alerts: object[]}}
 */
function deduplicateReports(reports, options) {
  const opts = options || {};
  const windowSeconds = opts.windowSeconds === undefined ? DEFAULT_WINDOW_SECONDS : opts.windowSeconds;
  const graph = opts.graph || null;
  const mergeBranches = Boolean(opts.mergeBranches);
  validateWindow(windowSeconds);
  if (!Array.isArray(reports)) throw new TypeError('reports must be an array');
  const windowMs = windowSeconds * 1000;

  const valid = [];
  const rejected = [];
  for (const report of reports) {
    const result = validateReport(report);
    if (result.entry) valid.push(result.entry);
    else rejected.push({ report, reason: result.reason });
  }

  // Sorting first makes the choice among same-reportId duplicates order independent.
  valid.sort(compareEntries);
  const seen = new Set();
  const unique = [];
  for (const entry of valid) {
    if (seen.has(entry.reportId)) continue;
    seen.add(entry.reportId);
    unique.push(entry);
  }

  let groups = groupByGap(unique, windowMs);
  if (mergeBranches && graph) groups = mergeBranchGroups(groups, graph, windowMs);

  const records = groups.map((g) => {
    const firstSeen = new Date(g.firstMs).toISOString();
    const lastSeen = new Date(g.lastMs).toISOString();
    const reportIds = g.entries.map((e) => e.reportId);
    return {
      faultId: makeFaultId(g.edgeId, firstSeen),
      edgeId: g.edgeId,
      firstSeen,
      lastSeen,
      reportCount: reportIds.length,
      reportIds,
    };
  });
  records.sort(
    (a, b) =>
      compareStrings(a.edgeId, b.edgeId) ||
      compareStrings(a.firstSeen, b.firstSeen) ||
      compareStrings(a.faultId, b.faultId)
  );

  const alerts = records.map((r) => ({
    faultId: r.faultId,
    edgeId: r.edgeId,
    firstSeen: r.firstSeen,
    reportCount: r.reportCount,
    message: `Fault ${r.faultId} on edge ${r.edgeId} (${r.reportCount} report${r.reportCount === 1 ? '' : 's'})`,
  }));

  return { records, rejected, alerts };
}

module.exports = { deduplicateReports, DEFAULT_WINDOW_SECONDS };
