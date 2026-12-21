'use strict';

// Blast radius computation for the Campus Water Fault Engine.
// Task 6.1: computeBlastRadius (valveClosureImpact is added by task 6.2).

function compareIds(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isBuildingNode(node) {
  return node.type === 'building' || node.type === 'block';
}

function toSet(value) {
  if (value instanceof Set) return value;
  return new Set(value || []);
}

/** Throws RangeError naming the first faulty edge id that is not in the graph. */
function assertKnownEdges(graph, faultyEdgeIds) {
  for (const id of faultyEdgeIds) {
    if (!graph.edges.has(id)) throw new RangeError(`Unknown edge id "${id}"`);
  }
}

/**
 * Buildings not supplied when no faults and no closures are applied.
 *
 * Semantic decision: the baseline honours the statuses stored in the data.
 * Edges already marked `faulty` or `closed` and valves whose state is
 * `closed` are treated as unavailable, so buildings cut off only by them are
 * "pre-existing starved" and are excluded from the fault-caused blast radius.
 * This is independent of the faultyEdgeIds argument: an edge that is marked
 * `faulty` in the data stays removed from the baseline even when it is also
 * listed in faultyEdgeIds, so buildings it alone cuts off are not reported
 * as starved by that fault.
 */
function preExistingStarvedSet(graph) {
  const supplied = graph.reachableFromSources({ skipClosed: true });
  const result = new Set();
  for (const b of graph.buildings()) {
    if (!supplied.has(b.id)) result.add(b.id);
  }
  return result;
}

/**
 * Set of building ids that lose supply because of the faults and closures:
 * buildings unreachable from every source with the faulty edges removed and
 * the given valves closed, minus buildings already unsupplied without them.
 */
function starvedSet(graph, faultySet, closedValves) {
  const faulty = toSet(faultySet);
  const closed = toSet(closedValves);
  assertKnownEdges(graph, faulty);
  const supplied = graph.reachableFromSources({
    skipClosed: true,
    removedEdges: faulty,
    closedValves: closed,
  });
  const pre = preExistingStarvedSet(graph);
  const result = new Set();
  for (const b of graph.buildings()) {
    if (!supplied.has(b.id) && !pre.has(b.id)) result.add(b.id);
  }
  return result;
}

/**
 * Blast radius of a set of faulty edges.
 * Returns arrays sorted by id (edge ids for affectedBranchEdges).
 */
function computeBlastRadius(graph, faultyEdgeIds, { closedValves = new Set() } = {}) {
  const faulty = toSet(faultyEdgeIds);
  assertKnownEdges(graph, faulty);

  const affectedNodes = new Set();
  const branchEdges = new Set();
  for (const edgeId of faulty) {
    for (const n of graph.downstreamNodes(edgeId)) affectedNodes.add(n);
    for (const e of graph.downstreamEdges(edgeId)) branchEdges.add(e);
  }

  const affectedBuildings = [];
  for (const id of affectedNodes) {
    if (isBuildingNode(graph.getNode(id))) affectedBuildings.push(id);
  }
  affectedBuildings.sort(compareIds);

  const starvedBuildings = [...starvedSet(graph, faulty, closedValves)].sort(compareIds);
  const criticalStarved = starvedBuildings.filter((id) => {
    const props = graph.getNode(id).properties;
    return Boolean(props && props.critical === true);
  });
  const affectedBranchEdges = [...branchEdges].sort(compareIds);
  const preExistingStarved = [...preExistingStarvedSet(graph)].sort(compareIds);

  return {
    affectedBuildings,
    starvedBuildings,
    criticalStarved,
    affectedBranchEdges,
    affectedBranchCount: affectedBranchEdges.length,
    preExistingStarved,
  };
}

/**
 * Impact of closing valve `valveId` given the current faults. Does not mutate
 * the graph: the closure is applied through the closedValves option only.
 *
 * Returns arrays sorted by id:
 *   additionalStarved  buildings starved with the valve closed but not
 *                      starved by the faults alone
 *   criticalAffected   critical buildings among additionalStarved
 *   branchEdgesLost    edges that carry supply before the closure (source
 *                      node reachable, not leaving a closed valve) but not
 *                      after it; the valve's own out-edges count as lost
 *   totalStarved       all starved buildings with the valve closed
 */
function valveClosureImpact(graph, valveId, faultyEdgeIds) {
  const valve = graph.nodes.get(valveId);
  if (valve === undefined) throw new RangeError(`Unknown valve id "${valveId}"`);
  if (valve.type !== 'valve') throw new RangeError(`Node "${valveId}" is not a valve`);

  const faulty = toSet(faultyEdgeIds);
  assertKnownEdges(graph, faulty);
  const closure = new Set([valveId]);

  const starvedBefore = starvedSet(graph, faulty, new Set());
  const starvedAfter = starvedSet(graph, faulty, closure);

  const additionalStarved = [];
  for (const id of starvedAfter) {
    if (!starvedBefore.has(id)) additionalStarved.push(id);
  }
  additionalStarved.sort(compareIds);
  const criticalAffected = additionalStarved.filter((id) => {
    const props = graph.getNode(id).properties;
    return Boolean(props && props.critical === true);
  });

  const reachBefore = graph.reachableFromSources({ skipClosed: true, removedEdges: faulty });
  const reachAfter = graph.reachableFromSources({
    skipClosed: true,
    removedEdges: faulty,
    closedValves: closure,
  });
  const isClosedValve = (nodeId, extra) => {
    const node = graph.nodes.get(nodeId);
    return node.type === 'valve' && (node.properties.state === 'closed' || nodeId === extra);
  };
  const branchEdgesLost = [];
  for (const edge of graph.edges.values()) {
    const liveBefore = reachBefore.has(edge.from) && !isClosedValve(edge.from, null);
    const liveAfter = reachAfter.has(edge.from) && !isClosedValve(edge.from, valveId);
    if (liveBefore && !liveAfter) branchEdgesLost.push(edge.id);
  }
  branchEdgesLost.sort(compareIds);

  return {
    valveId,
    additionalStarved,
    criticalAffected,
    branchEdgesLost,
    totalStarved: [...starvedAfter].sort(compareIds),
  };
}

module.exports = {
  computeBlastRadius,
  valveClosureImpact,
  starvedSet,
  preExistingStarvedSet,
};
