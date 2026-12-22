'use strict';

// Fault detection for the Campus Water Fault Engine.
// Task 5.1: detectFaults. analyzeFaults is added in task 8.1.

const { deduplicateReports } = require('./deduplication');
const { computeBlastRadius } = require('./blast_radius');
const { recommendValves } = require('./valve_recommendation');

function compareIds(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Edge-hop distances from `rootId` to every edge in its downstream closure.
 * The root edge has distance 0; edges leaving its `to` node have distance 1, etc.
 */
function edgeDistances(graph, rootId) {
  const dist = new Map([[rootId, 0]]);
  const queue = [rootId];
  for (let head = 0; head < queue.length; head++) {
    const current = graph.getEdge(queue[head]);
    const d = dist.get(current.id);
    for (const next of graph.out.get(current.to)) {
      if (!dist.has(next.id)) {
        dist.set(next.id, d + 1);
        queue.push(next.id);
      }
    }
  }
  return dist;
}

/**
 * Classify faulty edges into root causes and symptoms.
 *
 * @param {NetworkGraph} graph
 * @param {string[]} faultyEdgeIds
 * @returns {{
 *   rootCauses: string[],
 *   symptoms: {edgeId: string, rootCauseId: string}[],
 *   branches: Object<string, string[]>,
 *   unreachable: string[],
 *   lca: string|null
 * }}
 * @throws {RangeError} when a faulty edge id is unknown.
 */
function detectFaults(graph, faultyEdgeIds) {
  const ids = [...new Set(faultyEdgeIds || [])];
  for (const id of ids) {
    if (!graph.edges.has(id)) throw new RangeError(`Unknown faulty edge id "${id}"`);
  }
  ids.sort(compareIds);

  const closure = new Map();
  for (const id of ids) closure.set(id, graph.downstreamEdges(id));

  // An edge is a symptom when another faulty edge is upstream of it. In a cycle
  // two faulty edges can be in each other's closure; the smallest id of such a
  // mutual group stays a root cause.
  const rootCauses = [];
  const symptomIds = [];
  for (const e of ids) {
    let isSymptom = false;
    for (const f of ids) {
      if (f === e || !closure.get(f).has(e)) continue;
      const mutual = closure.get(e).has(f);
      if (!mutual || f < e) {
        isSymptom = true;
        break;
      }
    }
    (isSymptom ? symptomIds : rootCauses).push(e);
  }

  const distFrom = new Map();
  for (const r of rootCauses) distFrom.set(r, edgeDistances(graph, r));

  const symptoms = [];
  for (const s of symptomIds) {
    let best = null;
    let bestDist = Infinity;
    for (const r of rootCauses) {
      const d = distFrom.get(r).get(s);
      if (d === undefined) continue;
      if (d < bestDist || (d === bestDist && compareIds(r, best) < 0)) {
        best = r;
        bestDist = d;
      }
    }
    if (best !== null) symptoms.push({ edgeId: s, rootCauseId: best });
  }
  symptoms.sort((a, b) => compareIds(a.edgeId, b.edgeId));

  const branches = {};
  for (const r of rootCauses) branches[r] = [...closure.get(r)].sort(compareIds);

  const reachable = graph.reachableFromSources({});
  const unreachable = [...graph.nodes.keys()].filter((id) => !reachable.has(id)).sort(compareIds);

  let lca = null;
  if (rootCauses.length > 0) {
    const fromNodes = [...new Set(rootCauses.map((r) => graph.getEdge(r).from))].sort(compareIds);
    const result = graph.buildSupplyTree().lcaMany(fromNodes);
    lca = result === undefined ? null : result;
  }

  return { rootCauses, symptoms, branches, unreachable, lca };
}

function strOrNull(value) {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function nodeName(graph, nodeId) {
  const node = graph.getNode(nodeId);
  return node && typeof node.name === 'string' ? node.name : nodeId;
}

/**
 * Full pipeline: deduplicate reports, find root causes, compute blast radius,
 * recommend valves, and assemble a plain-JSON Fault_Output.
 *
 * @param {NetworkGraph} graph
 * @param {Array} reports
 * @param {{windowSeconds?: number, mergeBranches?: boolean}} [options]
 * @returns {object} Fault_Output
 * @throws {RangeError} for an invalid windowSeconds.
 */
function analyzeFaults(graph, reports, options) {
  const opts = options || {};
  const input = Array.isArray(reports) ? reports : [];

  // Reports that name an edge not in the graph are rejected, not thrown.
  const rejected = [];
  const accepted = [];
  for (const report of input) {
    if (
      report !== null && typeof report === 'object' && !Array.isArray(report) &&
      strOrNull(report.edgeId) !== null && !graph.edges.has(report.edgeId)
    ) {
      rejected.push({
        reportId: strOrNull(report.reportId),
        edgeId: report.edgeId,
        reason: 'unknown_edge',
      });
    } else {
      accepted.push(report);
    }
  }

  const dedupOptions = { graph, mergeBranches: Boolean(opts.mergeBranches) };
  if (opts.windowSeconds !== undefined) dedupOptions.windowSeconds = opts.windowSeconds;
  const dedup = deduplicateReports(accepted, dedupOptions);

  for (const r of dedup.rejected) {
    const rep = r.report;
    const isObj = rep !== null && typeof rep === 'object' && !Array.isArray(rep);
    rejected.push({
      reportId: isObj ? strOrNull(rep.reportId) : null,
      edgeId: isObj ? strOrNull(rep.edgeId) : null,
      reason: String(r.reason),
    });
  }
  rejected.sort(
    (a, b) =>
      compareIds(a.reportId || '', b.reportId || '') ||
      compareIds(a.edgeId || '', b.edgeId || '') ||
      compareIds(a.reason, b.reason)
  );

  const faultRecords = dedup.records
    .map((r) => ({
      faultId: r.faultId,
      edgeId: r.edgeId,
      firstSeen: r.firstSeen,
      lastSeen: r.lastSeen,
      reportCount: r.reportCount,
    }))
    .sort((a, b) => compareIds(a.faultId, b.faultId));

  const faultyEdgeIds = [...new Set(faultRecords.map((r) => r.edgeId))].sort(compareIds);
  const detection = detectFaults(graph, faultyEdgeIds);
  const blast = computeBlastRadius(graph, faultyEdgeIds);
  const valves = recommendValves(graph, detection.rootCauses, faultyEdgeIds);

  const tree = graph.buildSupplyTree();
  const rootCauseReport = [];
  const faultLocationReport = [];
  for (const rootId of detection.rootCauses) {
    const symptoms = detection.symptoms
      .filter((s) => s.rootCauseId === rootId)
      .map((s) => s.edgeId)
      .sort(compareIds);
    const fromNodes = [...new Set([rootId, ...symptoms].map((id) => graph.getEdge(id).from))].sort(compareIds);
    const shared = tree.lcaMany(fromNodes);
    rootCauseReport.push({
      rootCauseId: rootId,
      symptoms,
      sharedUpstreamNode: shared === undefined ? null : shared,
    });
    const edge = graph.getEdge(rootId);
    faultLocationReport.push({
      edgeId: rootId,
      from: nodeName(graph, edge.from),
      to: nodeName(graph, edge.to),
      branchEdges: [...detection.branches[rootId]].sort(compareIds),
    });
  }
  rootCauseReport.sort((a, b) => compareIds(a.rootCauseId, b.rootCauseId));
  faultLocationReport.sort((a, b) => compareIds(a.edgeId, b.edgeId));

  const starvedSet = new Set(blast.starvedBuildings);
  const affectedBuildings = blast.affectedBuildings.map((id) => {
    const node = graph.getNode(id);
    return {
      id,
      name: typeof node.name === 'string' ? node.name : id,
      critical: Boolean(node.properties && node.properties.critical === true),
      starved: starvedSet.has(id),
    };
  });

  const recommendedValves = valves
    .map((v) => ({
      rootCauseId: v.rootCauseId,
      valveId: v.recommendedValve === undefined ? null : v.recommendedValve,
      reason: v.reason,
      additionalStarved: [...v.additionalStarved].sort(compareIds),
    }))
    .sort((a, b) => compareIds(a.rootCauseId, b.rootCauseId));

  let status = 'no_fault';
  if (detection.rootCauses.length === 1) status = 'fault_detected';
  else if (detection.rootCauses.length > 1) status = 'multiple_faults';

  return {
    status,
    rootCauseReport,
    faultLocationReport,
    affectedBuildings,
    blastRadius: {
      affectedCount: affectedBuildings.length,
      starved: [...blast.starvedBuildings],
      criticalStarved: [...blast.criticalStarved],
      affectedBranchCount: blast.affectedBranchCount,
      preExistingStarved: [...blast.preExistingStarved],
    },
    recommendedValves,
    faultRecords,
    rejectedReports: rejected,
  };
}

/** Human-readable text for a Fault_Output. */
function formatReport(output) {
  const lines = [];
  lines.push(`Status: ${output.status}`);
  if (output.status === 'no_fault') {
    lines.push('No faults detected.');
  }
  for (const rc of output.rootCauseReport) {
    const sym = rc.symptoms.length ? rc.symptoms.join(', ') : 'none';
    lines.push(`Root cause ${rc.rootCauseId} (symptoms: ${sym}; shared upstream node: ${rc.sharedUpstreamNode === null ? 'n/a' : rc.sharedUpstreamNode})`);
  }
  for (const loc of output.faultLocationReport) {
    lines.push(`Location ${loc.edgeId}: ${loc.from} -> ${loc.to} (branch edges: ${loc.branchEdges.join(', ')})`);
  }
  if (output.affectedBuildings.length) {
    lines.push('Affected buildings:');
    for (const b of output.affectedBuildings) {
      lines.push(`  ${b.id} ${b.name}${b.critical ? ' [critical]' : ''}${b.starved ? ' [starved]' : ''}`);
    }
  }
  const br = output.blastRadius;
  lines.push(`Blast radius: ${br.affectedCount} building(s) affected, ${br.starved.length} starved, ${br.criticalStarved.length} critical starved, ${br.affectedBranchCount} branch edge(s)`);
  for (const v of output.recommendedValves) {
    lines.push(v.valveId === null
      ? `Valve for ${v.rootCauseId}: none (${v.reason})`
      : `Valve for ${v.rootCauseId}: close ${v.valveId} (${v.reason}; additionally starved: ${v.additionalStarved.length ? v.additionalStarved.join(', ') : 'none'})`);
  }
  for (const r of output.faultRecords) {
    lines.push(`Fault ${r.faultId} on ${r.edgeId}: ${r.reportCount} report(s), ${r.firstSeen} to ${r.lastSeen}`);
  }
  for (const r of output.rejectedReports) {
    lines.push(`Rejected report ${r.reportId === null ? '(no id)' : r.reportId}: ${r.reason}`);
  }
  return lines.join('\n');
}

module.exports = {
  detectFaults,
  analyzeFaults,
  formatReport,
};
