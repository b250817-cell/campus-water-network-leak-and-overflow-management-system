'use strict';

// Valve recommendation for the Campus Water Fault Engine.
// Task 7.1: findCandidateValves and isAlreadyIsolated.
// Task 7.2: recommendValves.

const { valveClosureImpact } = require('./blast_radius');

function compareIds(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function toSet(value) {
  if (value instanceof Set) return value;
  return new Set(value || []);
}

/**
 * True when the `from` node of the edge receives flow from some source under
 * the given what-if changes. A closed valve is reachable in the traversal but
 * blocks flow, so a valve node that is itself closed does not feed the edge.
 */
function edgeIsFed(graph, edge, removedEdges, closedValves) {
  const reachable = graph.reachableFromSources({
    skipClosed: true,
    removedEdges,
    closedValves,
  });
  if (!reachable.has(edge.from)) return false;
  const fromNode = graph.getNode(edge.from);
  if (fromNode.type === 'valve') {
    if (closedValves.has(fromNode.id)) return false;
    if (fromNode.properties && fromNode.properties.state === 'closed') return false;
  }
  return true;
}

/**
 * True when the edge's `from` node is not reachable from any source with
 * closed valves and closed/faulty edges skipped and `otherFaults` removed.
 * Throws RangeError for an unknown edge id.
 */
function isAlreadyIsolated(graph, edgeId, otherFaults = []) {
  const edge = graph.getEdge(edgeId);
  const others = toSet(otherFaults);
  return !edgeIsFed(graph, edge, others, new Set());
}

/**
 * Open valves whose closure cuts the edge's `from` node off from every source
 * (the edge itself is not removed; only `otherFaults` are). A valve is a
 * candidate only if the edge was fed before closing it. Returns valve ids
 * sorted ascending. Throws RangeError for an unknown edge id.
 */
function findCandidateValves(graph, rootCauseEdgeId, { otherFaults = [] } = {}) {
  const edge = graph.getEdge(rootCauseEdgeId);
  const others = toSet(otherFaults);
  others.delete(rootCauseEdgeId);

  if (!edgeIsFed(graph, edge, others, new Set())) return [];

  const candidates = [];
  for (const node of graph.nodes.values()) {
    if (node.type !== 'valve') continue;
    if (!node.properties || node.properties.state !== 'open') continue;
    if (!edgeIsFed(graph, edge, others, new Set([node.id]))) candidates.push(node.id);
  }
  return candidates.sort(compareIds);
}

/**
 * One recommendation per root cause, sorted by rootCauseId.
 *
 * Candidates are open valves that isolate the root cause given the other
 * faults. Each candidate's impact is computed against ALL faulty edges. The
 * recommended valve minimises additionalStarved.length, then
 * criticalAffected.length, then valve id ascending.
 *
 * @param {NetworkGraph} graph
 * @param {Array<string|{edgeId?: string, id?: string}>} rootCauses edge ids
 * @param {Iterable<string>} faultyEdgeIds all faulty edge ids
 * @returns {{rootCauseId: string, recommendedValve: string|null,
 *   reason: 'min_disruption'|'no_isolating_valve'|'already_isolated',
 *   additionalStarved: string[], candidates: object[]}[]}
 * @throws {RangeError} for an unknown edge id.
 */
function recommendValves(graph, rootCauses, faultyEdgeIds) {
  const allFaults = new Set(faultyEdgeIds || []);
  const rootIds = [...new Set((rootCauses || []).map((rc) =>
    (typeof rc === 'string' ? rc : (rc.edgeId !== undefined ? rc.edgeId : rc.id))))]
    .sort(compareIds);
  for (const id of rootIds) allFaults.add(id);

  const results = [];
  for (const rootId of rootIds) {
    const otherFaults = new Set(allFaults);
    otherFaults.delete(rootId);

    if (isAlreadyIsolated(graph, rootId, otherFaults)) {
      results.push({
        rootCauseId: rootId,
        recommendedValve: null,
        reason: 'already_isolated',
        additionalStarved: [],
        candidates: [],
      });
      continue;
    }

    const valveIds = findCandidateValves(graph, rootId, { otherFaults });
    const candidates = valveIds.map((v) => valveClosureImpact(graph, v, allFaults));
    if (candidates.length === 0) {
      results.push({
        rootCauseId: rootId,
        recommendedValve: null,
        reason: 'no_isolating_valve',
        additionalStarved: [],
        candidates: [],
      });
      continue;
    }

    let best = candidates[0];
    for (const c of candidates.slice(1)) {
      const d = c.additionalStarved.length - best.additionalStarved.length
        || c.criticalAffected.length - best.criticalAffected.length
        || compareIds(c.valveId, best.valveId);
      if (d < 0) best = c;
    }
    results.push({
      rootCauseId: rootId,
      recommendedValve: best.valveId,
      reason: 'min_disruption',
      additionalStarved: best.additionalStarved.slice(),
      candidates,
    });
  }
  return results;
}

module.exports = {
  findCandidateValves,
  isAlreadyIsolated,
  recommendValves,
};
