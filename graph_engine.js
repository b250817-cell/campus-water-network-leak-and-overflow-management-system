'use strict';

// Graph engine for the Campus Water Fault Engine.
// Task 2.1: Network_Schema validation and loading.
// Task 2.2 will replace the createGraph stub with the NetworkGraph class
// (BFS, DFS, reachability, supply tree, LCA).

const fs = require('node:fs');
const path = require('node:path');

const NODE_TYPES = Object.freeze(['source', 'tank', 'valve', 'junction', 'building', 'block']);
const EDGE_STATUSES = Object.freeze(['ok', 'faulty', 'closed']);
const EDGE_TYPES = Object.freeze(['pipe', 'main', 'branch']);
const VALVE_STATES = Object.freeze(['open', 'closed']);

/**
 * Thrown when a Network_Schema document is invalid.
 * `offendingId` is the id the error is about (the edge id for dangling
 * references), and `missingId` is set for dangling references.
 */
class NetworkSchemaError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'NetworkSchemaError';
    this.code = details.code || 'invalid_schema';
    if (details.offendingId !== undefined) this.offendingId = details.offendingId;
    if (details.missingId !== undefined) this.missingId = details.missingId;
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

function fail(message, details) {
  throw new NetworkSchemaError(message, details);
}

function describeId(id) {
  return typeof id === 'string' ? `"${id}"` : String(id);
}

function validateNode(node, index) {
  if (!isPlainObject(node)) {
    fail(`Node at index ${index} must be an object`, { code: 'invalid_node' });
  }
  if (!isNonEmptyString(node.id)) {
    fail(`Node at index ${index} must have a non-empty string "id"`, { code: 'missing_field' });
  }
  const id = node.id;
  if (!isNonEmptyString(node.type)) {
    fail(`Node ${describeId(id)} must have a string "type"`, { code: 'missing_field', offendingId: id });
  }
  if (!NODE_TYPES.includes(node.type)) {
    fail(
      `Node ${describeId(id)} has invalid type "${node.type}" (allowed: ${NODE_TYPES.join(', ')})`,
      { code: 'invalid_node_type', offendingId: id }
    );
  }
  if (typeof node.name !== 'string') {
    fail(`Node ${describeId(id)} must have a string "name"`, { code: 'missing_field', offendingId: id });
  }
  if (!isPlainObject(node.properties)) {
    fail(`Node ${describeId(id)} must have an object "properties"`, {
      code: 'missing_field',
      offendingId: id,
    });
  }
  const props = node.properties;
  if (node.type === 'valve') {
    if (!VALVE_STATES.includes(props.state)) {
      fail(
        `Valve ${describeId(id)} must have properties.state of ${VALVE_STATES.join(' or ')}`,
        { code: 'invalid_valve_state', offendingId: id }
      );
    }
  } else if (node.type === 'building' || node.type === 'block') {
    if (typeof props.critical !== 'boolean') {
      fail(`Node ${describeId(id)} must have a boolean properties.critical`, {
        code: 'invalid_critical',
        offendingId: id,
      });
    }
  } else if (node.type === 'tank') {
    if (typeof props.capacityLiters !== 'number' || !Number.isFinite(props.capacityLiters)) {
      fail(`Tank ${describeId(id)} must have a numeric properties.capacityLiters`, {
        code: 'invalid_capacity',
        offendingId: id,
      });
    }
  }
}

function validateEdgeShape(edge, index) {
  if (!isPlainObject(edge)) {
    fail(`Edge at index ${index} must be an object`, { code: 'invalid_edge' });
  }
  if (!isNonEmptyString(edge.id)) {
    fail(`Edge at index ${index} must have a non-empty string "id"`, { code: 'missing_field' });
  }
  const id = edge.id;
  if (!isNonEmptyString(edge.from)) {
    fail(`Edge ${describeId(id)} must have a string "from"`, { code: 'missing_field', offendingId: id });
  }
  if (!isNonEmptyString(edge.to)) {
    fail(`Edge ${describeId(id)} must have a string "to"`, { code: 'missing_field', offendingId: id });
  }
  if (!EDGE_STATUSES.includes(edge.status)) {
    fail(
      `Edge ${describeId(id)} has invalid status ${describeId(edge.status)} (allowed: ${EDGE_STATUSES.join(', ')})`,
      { code: 'invalid_edge_status', offendingId: id }
    );
  }
  if (!EDGE_TYPES.includes(edge.type)) {
    fail(
      `Edge ${describeId(id)} has invalid type ${describeId(edge.type)} (allowed: ${EDGE_TYPES.join(', ')})`,
      { code: 'invalid_edge_type', offendingId: id }
    );
  }
  if (!isPlainObject(edge.properties)) {
    fail(`Edge ${describeId(id)} must have an object "properties"`, {
      code: 'missing_field',
      offendingId: id,
    });
  }
}

/**
 * Validate a Network_Schema document. Returns undefined when valid and
 * throws NetworkSchemaError otherwise.
 */
function validateNetwork(doc) {
  if (!isPlainObject(doc)) {
    fail('Network document must be an object', { code: 'invalid_document' });
  }
  if (!Array.isArray(doc.nodes)) {
    fail('Network document must have a "nodes" array', { code: 'invalid_document' });
  }
  if (!Array.isArray(doc.edges)) {
    fail('Network document must have an "edges" array', { code: 'invalid_document' });
  }

  // Shape and allowed-value checks for nodes, then edges.
  doc.nodes.forEach((node, i) => validateNode(node, i));
  doc.edges.forEach((edge, i) => validateEdgeShape(edge, i));

  // Ids must be unique across nodes and edges together.
  const seen = new Set();
  for (const item of [...doc.nodes, ...doc.edges]) {
    if (seen.has(item.id)) {
      fail(`Duplicate id "${item.id}"`, { code: 'duplicate_id', offendingId: item.id });
    }
    seen.add(item.id);
  }

  // Edge endpoints must reference existing nodes.
  const nodeIds = new Set(doc.nodes.map((n) => n.id));
  for (const edge of doc.edges) {
    for (const endpoint of [edge.from, edge.to]) {
      if (!nodeIds.has(endpoint)) {
        fail(`Edge "${edge.id}" references missing node "${endpoint}"`, {
          code: 'dangling_edge',
          offendingId: edge.id,
          missingId: endpoint,
        });
      }
    }
  }
}

function compareIds(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isBuildingNode(node) {
  return node.type === 'building' || node.type === 'block';
}

/**
 * Directed Network_Graph. Edge `from -> to` is the flow direction.
 *
 * Traversal options (all optional):
 *   direction    'downstream' (default) follows edges from -> to;
 *                'upstream' follows them to -> from.
 *   skipClosed   skip edges with status `closed` or `faulty`, and treat
 *                valve nodes with properties.state `closed` as blocked.
 *   removedEdges Set of edge ids treated as absent.
 *   closedValves Set of valve ids treated as closed (applies even when
 *                skipClosed is false).
 *
 * Blocked valve semantics: a blocked valve can be reached (it appears in the
 * result) but traversal does not continue through it. A blocked valve that is
 * itself the start node of a traversal is still expanded.
 */
class NetworkGraph {
  constructor(doc) {
    this.name = doc.name;
    this.schemaVersion = doc.schemaVersion;
    this.nodes = new Map();
    this.edges = new Map();
    this.out = new Map();
    this.in = new Map();

    for (const node of doc.nodes) {
      this.nodes.set(node.id, node);
      this.out.set(node.id, []);
      this.in.set(node.id, []);
    }
    for (const edge of doc.edges) {
      this.edges.set(edge.id, edge);
      this.out.get(edge.from).push(edge);
      this.in.get(edge.to).push(edge);
    }
    const byId = (a, b) => compareIds(a.id, b.id);
    for (const list of this.out.values()) list.sort(byId);
    for (const list of this.in.values()) list.sort(byId);
  }

  getNode(id) {
    const node = this.nodes.get(id);
    if (node === undefined) throw new RangeError(`Unknown node id "${id}"`);
    return node;
  }

  getEdge(id) {
    const edge = this.edges.get(id);
    if (edge === undefined) throw new RangeError(`Unknown edge id "${id}"`);
    return edge;
  }

  /** Source nodes sorted by id. */
  sources() {
    return [...this.nodes.values()].filter((n) => n.type === 'source').sort((a, b) => compareIds(a.id, b.id));
  }

  /** Building and block nodes sorted by id. */
  buildings() {
    return [...this.nodes.values()].filter(isBuildingNode).sort((a, b) => compareIds(a.id, b.id));
  }

  /** True when the valve node `id` blocks traversal through it under opts. */
  _isBlockedValve(id, skipClosed, closedValves) {
    const node = this.nodes.get(id);
    if (!node || node.type !== 'valve') return false;
    if (closedValves && closedValves.has(id)) return true;
    return skipClosed && node.properties.state === 'closed';
  }

  /**
   * Shared traversal. `startIds` are all visited first (in the given order).
   * `useStack` selects DFS (LIFO) instead of BFS (FIFO). Returns node ids in
   * visit order, each reachable node exactly once.
   */
  _walk(startIds, opts, useStack) {
    const o = opts || {};
    const upstream = o.direction === 'upstream';
    if (o.direction !== undefined && o.direction !== 'upstream' && o.direction !== 'downstream') {
      throw new RangeError(`Invalid direction "${o.direction}"`);
    }
    const skipClosed = Boolean(o.skipClosed);
    const removedEdges = o.removedEdges || null;
    const closedValves = o.closedValves || null;
    const starts = new Set(startIds);
    const adjacency = upstream ? this.in : this.out;

    const visited = new Set();
    const order = [];
    const pending = [];

    if (useStack) {
      // Push in reverse so the first start is expanded first.
      for (let i = startIds.length - 1; i >= 0; i--) pending.push(startIds[i]);
    } else {
      for (const s of startIds) pending.push(s);
    }
    let head = 0;

    while (useStack ? pending.length > 0 : head < pending.length) {
      const id = useStack ? pending.pop() : pending[head++];
      if (visited.has(id)) continue;
      visited.add(id);
      order.push(id);

      if (!starts.has(id) && this._isBlockedValve(id, skipClosed, closedValves)) continue;

      const list = adjacency.get(id);
      if (useStack) {
        for (let i = list.length - 1; i >= 0; i--) {
          const edge = list[i];
          if (this._edgeSkipped(edge, skipClosed, removedEdges)) continue;
          const next = upstream ? edge.from : edge.to;
          if (!visited.has(next)) pending.push(next);
        }
      } else {
        for (const edge of list) {
          if (this._edgeSkipped(edge, skipClosed, removedEdges)) continue;
          const next = upstream ? edge.from : edge.to;
          if (!visited.has(next)) pending.push(next);
        }
      }
    }
    return order;
  }

  _edgeSkipped(edge, skipClosed, removedEdges) {
    if (removedEdges && removedEdges.has(edge.id)) return true;
    return skipClosed && (edge.status === 'closed' || edge.status === 'faulty');
  }

  /** Breadth-first node ids from startId (included), non-decreasing hop distance. */
  bfs(startId, opts) {
    this.getNode(startId);
    return this._walk([startId], opts, false);
  }

  /** Iterative depth-first node ids from startId (included). */
  dfs(startId, opts) {
    this.getNode(startId);
    return this._walk([startId], opts, true);
  }

  /**
   * Pipeline_Branch of an edge: the edge itself plus every edge reachable
   * downstream from its `to` node. Ignores edge status and valve state.
   */
  downstreamEdges(edgeId) {
    const edge = this.getEdge(edgeId);
    const result = new Set([edge.id]);
    for (const nodeId of this._walk([edge.to], {}, false)) {
      for (const e of this.out.get(nodeId)) result.add(e.id);
    }
    return result;
  }

  /** Nodes reached via the edge: its `to` node and everything downstream of it. */
  downstreamNodes(edgeId) {
    const edge = this.getEdge(edgeId);
    return new Set(this._walk([edge.to], {}, false));
  }

  /**
   * Multi-source BFS from every source node, downstream only. Accepts the
   * same opts as bfs (direction is ignored). Returns Set of node ids.
   */
  reachableFromSources(opts) {
    const o = Object.assign({}, opts, { direction: 'downstream' });
    const starts = this.sources().map((n) => n.id);
    return new Set(this._walk(starts, o, false));
  }

  /** Build the supply tree (one primary feed per node) used for LCA. */
  buildSupplyTree() {
    return new SupplyTree(this);
  }
}

/**
 * Supply tree over a NetworkGraph.
 *
 * Built by BFS from all sources (sorted by id, depth 0). Each non-source node
 * in the tree gets as primary parent the source node of its first incoming
 * edge (sorted by edge id) that is in the tree with a smaller depth. Sources
 * are roots (parent null). Nodes unreachable from sources are not in the tree.
 * Edge status and valve state are ignored (structural tree).
 *
 * Fields:
 *   parent          Map<nodeId, string|null> (null for roots)
 *   depth           Map<nodeId, number> (roots are 0)
 *   redundantFeeds  sorted ids of graph nodes with more than one incoming edge
 */
class SupplyTree {
  constructor(graph) {
    this.parent = new Map();
    this.depth = new Map();

    // BFS depths from all sources.
    const queue = [];
    for (const s of graph.sources()) {
      this.depth.set(s.id, 0);
      queue.push(s.id);
    }
    const order = [];
    for (let head = 0; head < queue.length; head++) {
      const id = queue[head];
      order.push(id);
      const d = this.depth.get(id);
      for (const edge of graph.out.get(id)) {
        if (!this.depth.has(edge.to)) {
          this.depth.set(edge.to, d + 1);
          queue.push(edge.to);
        }
      }
    }

    // Primary parents, in BFS order. Parent depth is strictly smaller, so no cycles.
    for (const id of order) {
      const d = this.depth.get(id);
      if (d === 0) {
        this.parent.set(id, null);
        continue;
      }
      let chosen = null;
      for (const edge of graph.in.get(id)) {
        const pd = this.depth.get(edge.from);
        if (pd !== undefined && pd < d) {
          chosen = edge.from;
          break;
        }
      }
      this.parent.set(id, chosen);
    }

    const redundant = [];
    for (const [id, list] of graph.in) {
      if (list.length > 1) redundant.push(id);
    }
    this.redundantFeeds = redundant.sort(compareIds);

    // Binary lifting table: up[k].get(id) is the 2^k-th ancestor or null
    // (null stands for the virtual root above all sources).
    let maxDepth = 0;
    for (const d of this.depth.values()) if (d > maxDepth) maxDepth = d;
    let levels = 1;
    while ((1 << levels) <= maxDepth) levels++;
    this._up = [new Map(this.parent)];
    for (let k = 1; k < levels; k++) {
      const prev = this._up[k - 1];
      const cur = new Map();
      for (const id of order) {
        const mid = prev.get(id);
        cur.set(id, mid === null ? null : prev.get(mid));
      }
      this._up.push(cur);
    }
  }

  /** True when `id` is a node of the tree. */
  has(id) {
    return this.parent.has(id);
  }

  /**
   * Lowest common ancestor (a node is its own ancestor). Returns null when
   * either node is not in the tree or the nodes are in different trees.
   */
  lca(a, b) {
    if (!this.parent.has(a) || !this.parent.has(b)) return null;
    let x = a;
    let y = b;
    let dx = this.depth.get(x);
    let dy = this.depth.get(y);
    if (dx < dy) {
      [x, y] = [y, x];
      [dx, dy] = [dy, dx];
    }
    let diff = dx - dy;
    for (let k = 0; diff > 0; k++, diff >>= 1) {
      if (diff & 1) x = this._up[k].get(x);
    }
    if (x === y) return x;
    for (let k = this._up.length - 1; k >= 0; k--) {
      const ux = this._up[k].get(x);
      const uy = this._up[k].get(y);
      if (ux !== uy) {
        x = ux;
        y = uy;
      }
    }
    // x and y are distinct children of the LCA, or distinct roots.
    const p = this.parent.get(x);
    return p === this.parent.get(y) ? p : null;
  }

  /**
   * LCA of a list of nodes. Returns null for an empty list or when any node
   * is not in the tree (or the nodes span different trees). A single id
   * returns itself.
   */
  lcaMany(ids) {
    if (!Array.isArray(ids) || ids.length === 0) return null;
    for (const id of ids) {
      if (!this.parent.has(id)) return null;
    }
    let acc = ids[0];
    for (let i = 1; i < ids.length; i++) {
      acc = this.lca(acc, ids[i]);
      if (acc === null) return null;
    }
    return acc;
  }
}

/** Create a Network_Graph from a document (validates first). */
function createGraph(doc) {
  validateNetwork(doc);
  return new NetworkGraph(doc);
}

/**
 * Load a network from a JSON file path or from an already parsed object.
 * Throws NetworkSchemaError for unreadable files, invalid JSON and invalid schemas.
 */
function loadNetwork(pathOrObject) {
  let doc = pathOrObject;
  if (typeof pathOrObject === 'string') {
    const filePath = path.resolve(pathOrObject);
    let text;
    try {
      text = fs.readFileSync(filePath, 'utf8');
    } catch (err) {
      fail(`Cannot read network file "${filePath}": ${err.message}`, { code: 'unreadable_file' });
    }
    try {
      doc = JSON.parse(text);
    } catch (err) {
      fail(`Network file "${filePath}" is not valid JSON: ${err.message}`, { code: 'invalid_json' });
    }
  }
  validateNetwork(doc);
  return createGraph(doc);
}

module.exports = {
  NODE_TYPES,
  EDGE_STATUSES,
  EDGE_TYPES,
  VALVE_STATES,
  NetworkSchemaError,
  NetworkGraph,
  SupplyTree,
  validateNetwork,
  loadNetwork,
  createGraph,
};
