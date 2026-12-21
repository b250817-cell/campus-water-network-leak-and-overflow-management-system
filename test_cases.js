'use strict';

// Test suite for the Campus Water Fault Engine.
// Run with: npm test  (node --test test_cases.js)

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const fc = require('fast-check');

const NUM_RUNS = 100;
const NODE_TYPES = ['source', 'tank', 'valve', 'junction', 'building', 'block'];
const EDGE_STATUSES = ['ok', 'faulty', 'closed'];
const EDGE_TYPES = ['pipe', 'main', 'branch'];

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function loadSampleDoc() {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'campus_network.json'), 'utf8'));
}

function isBuildingType(type) {
  return type === 'building' || type === 'block';
}

/**
 * Naive fixed-point reference model: the set of node ids reachable from `starts`.
 * Repeatedly relaxes every edge until nothing changes, so it shares no code
 * with the engine's BFS/DFS.
 *
 * opts:
 *   direction    'downstream' (default) | 'upstream'
 *   skipClosed   skip edges with status closed/faulty and pass no closed valve
 *   removedEdges Set of edge ids treated as absent
 *   closedValves Set of valve ids treated as closed
 */
function referenceReachable(doc, starts, opts = {}) {
  const direction = opts.direction || 'downstream';
  const skipClosed = Boolean(opts.skipClosed);
  const removedEdges = opts.removedEdges || new Set();
  const closedValves = opts.closedValves || new Set();
  const nodeById = new Map(doc.nodes.map((n) => [n.id, n]));

  const valveBlocked = (id) => {
    const node = nodeById.get(id);
    if (!node || node.type !== 'valve') return false;
    if (closedValves.has(id)) return true;
    return skipClosed && node.properties && node.properties.state === 'closed';
  };

  const usable = doc.edges.filter((e) => {
    if (removedEdges.has(e.id)) return false;
    if (skipClosed && (e.status === 'closed' || e.status === 'faulty')) return false;
    return true;
  });

  const seen = new Set();
  for (const s of starts) {
    // A start that is itself a blocked valve is still the start of the walk.
    seen.add(s);
  }
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of usable) {
      const [a, b] = direction === 'downstream' ? [e.from, e.to] : [e.to, e.from];
      if (!seen.has(a) || seen.has(b)) continue;
      // Leaving a blocked valve is not allowed (except when it is a start node).
      if (valveBlocked(a) && !starts.includes(a)) continue;
      seen.add(b);
      changed = true;
    }
  }
  return seen;
}

/** Ids of nodes reachable from any source with faulty/closed handling per opts. */
function referenceReachableFromSources(doc, opts = {}) {
  const sources = doc.nodes.filter((n) => n.type === 'source').map((n) => n.id);
  return referenceReachable(doc, sources, {
    direction: 'downstream',
    removedEdges: opts.removedEdges,
    closedValves: opts.closedValves,
    skipClosed: Boolean(opts.skipClosed),
  });
}

/** Reference starved set: buildings not supplied, minus pre-existing starved. */
function referenceStarved(doc, faultyEdgeIds, closedValves = new Set()) {
  const faulty = new Set(faultyEdgeIds);
  const buildings = doc.nodes.filter((n) => isBuildingType(n.type)).map((n) => n.id);
  // Data statuses are honoured (skipClosed), matching blast_radius.js starvedSet.
  const supplied = referenceReachableFromSources(doc, {
    removedEdges: faulty,
    closedValves,
    skipClosed: true,
  });
  const baseline = referenceReachableFromSources(doc, { skipClosed: true });
  return buildings.filter((id) => !supplied.has(id) && baseline.has(id)).sort();
}

// ---------------------------------------------------------------------------
// fast-check arbitraries
// ---------------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, '0');

/**
 * Random small network. Edges may form cycles and cross-feeds, and some
 * nodes may be disconnected from every source.
 */
function networkArb(opts = {}) {
  const maxNodes = opts.maxNodes || 10;
  const maxEdges = opts.maxEdges || 16;
  return fc
    .record({
      types: fc.array(fc.constantFrom(...NODE_TYPES), { minLength: 3, maxLength: maxNodes }),
      critical: fc.array(fc.boolean(), { minLength: maxNodes, maxLength: maxNodes }),
      valveOpen: fc.array(fc.boolean(), { minLength: maxNodes, maxLength: maxNodes }),
      rawEdges: fc.array(
        fc.record({
          a: fc.nat(maxNodes * 4),
          b: fc.nat(maxNodes * 4),
          status: fc.constantFrom('ok', 'ok', 'ok', ...EDGE_STATUSES),
          type: fc.constantFrom(...EDGE_TYPES),
        }),
        { maxLength: maxEdges }
      ),
    })
    .map(({ types, critical, valveOpen, rawEdges }) => {
      // Guarantee at least one source and one building so analyses are meaningful.
      const t = types.slice();
      t[0] = 'source';
      if (!t.some((x) => isBuildingType(x))) t[t.length - 1] = 'building';
      const nodes = t.map((type, i) => {
        const id = `N-${pad(i)}`;
        const properties = {};
        if (type === 'valve') properties.state = valveOpen[i] ? 'open' : 'closed';
        if (type === 'tank') properties.capacityLiters = 1000 * (i + 1);
        if (isBuildingType(type)) properties.critical = critical[i];
        return { id, type, name: `Node ${i}`, properties };
      });
      const edges = [];
      rawEdges.forEach((r) => {
        const from = r.a % nodes.length;
        const to = r.b % nodes.length;
        if (from === to) return;
        edges.push({
          id: `E-${pad(edges.length)}`,
          from: nodes[from].id,
          to: nodes[to].id,
          status: r.status,
          type: r.type,
          properties: {},
        });
      });
      return { schemaVersion: '1.0', name: 'Generated', nodes, edges };
    });
}

/** Network plus a list of faulty edge ids drawn from it. */
function networkWithFaultsArb(opts = {}) {
  return networkArb(opts).chain((doc) =>
    fc
      .subarray(doc.edges.map((e) => e.id), { maxLength: 4 })
      .map((faultyEdgeIds) => ({ doc, faultyEdgeIds }))
  );
}

const BASE_TIME = Date.parse('2024-01-01T00:00:00Z');

/**
 * Random Fault_Report list over the given edge ids. Report ids are unique;
 * timestamps cluster so that window boundaries are exercised.
 */
function reportsArb(edgeIds, opts = {}) {
  const maxReports = opts.maxReports || 15;
  if (edgeIds.length === 0) return fc.constant([]);
  return fc
    .array(
      fc.record({
        edge: fc.nat(edgeIds.length - 1),
        offsetSec: fc.integer({ min: 0, max: 2000 }),
      }),
      { maxLength: maxReports }
    )
    .map((items) =>
      items.map((it, i) => ({
        reportId: `R-${pad(i)}`,
        edgeId: edgeIds[it.edge],
        timestamp: new Date(BASE_TIME + it.offsetSec * 1000).toISOString(),
      }))
    );
}

/** Report that is invalid: missing edgeId, missing reportId, or bad timestamp. */
function invalidReportArb(edgeIds) {
  const eid = edgeIds.length ? edgeIds[0] : 'E-00';
  return fc.constantFrom(
    { reportId: 'BAD-1', timestamp: new Date(BASE_TIME).toISOString() },
    { edgeId: eid, timestamp: new Date(BASE_TIME).toISOString() },
    { reportId: 'BAD-3', edgeId: eid, timestamp: 'not-a-date' },
    { reportId: 'BAD-4', edgeId: eid }
  );
}

/** Network together with a random valid report list. */
function networkWithReportsArb(opts = {}) {
  return networkArb(opts).chain((doc) =>
    reportsArb(doc.edges.map((e) => e.id), opts).map((reports) => ({ doc, reports }))
  );
}

module.exports = {
  NUM_RUNS,
  NODE_TYPES,
  EDGE_STATUSES,
  loadSampleDoc,
  isBuildingType,
  referenceReachable,
  referenceReachableFromSources,
  referenceStarved,
  networkArb,
  networkWithFaultsArb,
  reportsArb,
  invalidReportArb,
  networkWithReportsArb,
};

// ---------------------------------------------------------------------------
// Scaffold sanity tests (engine tests are added by later tasks)
// ---------------------------------------------------------------------------

test('sample dataset has the required composition', () => {
  const doc = loadSampleDoc();
  const count = (pred) => doc.nodes.filter(pred).length;
  assert.equal(count((n) => n.type === 'source'), 2);
  assert.equal(count((n) => n.type === 'tank'), 2);
  assert.equal(count((n) => n.type === 'valve'), 6);
  assert.equal(count((n) => n.type === 'junction'), 3);
  assert.equal(count((n) => isBuildingType(n.type)), 8);
  assert.equal(count((n) => n.properties && n.properties.critical === true), 1);
});

test('sample dataset has a redundant feed and a disconnected annex', () => {
  const doc = loadSampleDoc();
  const incoming = new Map();
  for (const e of doc.edges) incoming.set(e.to, (incoming.get(e.to) || 0) + 1);
  assert.ok([...incoming.values()].some((c) => c >= 2), 'expects a node with two feeds');
  const reached = referenceReachableFromSources(doc);
  assert.ok(!reached.has('B-8') && !reached.has('J-3'), 'annex must be unreachable');
  assert.ok(reached.has('B-3'), 'redundant building is supplied');
});

test('generators produce well-formed networks and reports', () => {
  fc.assert(
    fc.property(networkWithReportsArb(), ({ doc, reports }) => {
      const ids = new Set([...doc.nodes, ...doc.edges].map((x) => x.id));
      assert.equal(ids.size, doc.nodes.length + doc.edges.length);
      assert.ok(doc.nodes.some((n) => n.type === 'source'));
      for (const r of reports) assert.ok(doc.edges.some((e) => e.id === r.edgeId));
    }),
    { numRuns: NUM_RUNS }
  );
});

// ===== 9.1 Graph creation and schema =====
// Requirements 1.x, 2.x, 8.6
{
  const ge = require('./graph_engine');
  const SAMPLE_PATH = path.join(__dirname, 'campus_network.json');
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const sorted = (arr) => [...arr].sort();

  // Error thrown must be a NetworkSchemaError whose message names `id`.
  const schemaErrorNaming = (id) => (err) =>
    err instanceof ge.NetworkSchemaError && err.name === 'NetworkSchemaError' && err.message.includes(id);

  test('9.1 sample network loads from file path and from object', () => {
    const fromPath = ge.loadNetwork(SAMPLE_PATH);
    assert.ok(fromPath instanceof ge.NetworkGraph);
    assert.equal(fromPath.name, 'Sample Campus');
    assert.equal(fromPath.schemaVersion, '1.0');
    const fromObject = ge.loadNetwork(loadSampleDoc());
    assert.equal(fromObject.nodes.size, fromPath.nodes.size);
    assert.doesNotThrow(() => ge.validateNetwork(loadSampleDoc()));
  });

  test('9.1 loading a missing file or invalid JSON throws NetworkSchemaError', () => {
    assert.throws(
      () => ge.loadNetwork(path.join(__dirname, 'does_not_exist_network.json')),
      (err) => err instanceof ge.NetworkSchemaError
    );
  });

  test('9.1 graph has one vertex per node and one directed edge per schema edge', () => {
    const doc = loadSampleDoc();
    const graph = ge.createGraph(doc);
    assert.equal(graph.nodes.size, 21);
    assert.equal(graph.edges.size, 19);
    assert.equal(graph.nodes.size, doc.nodes.length);
    assert.equal(graph.edges.size, doc.edges.length);
    for (const e of doc.edges) {
      assert.ok(graph.out.get(e.from).some((x) => x.id === e.id));
      assert.ok(graph.in.get(e.to).some((x) => x.id === e.id));
    }
    // Adjacency is sorted by edge id.
    assert.deepEqual(graph.out.get('J-1').map((e) => e.id), ['E-04', 'E-05', 'E-07', 'E-16']);
    assert.deepEqual(graph.in.get('B-3').map((e) => e.id), ['E-08', 'E-18']);
  });

  test('9.1 node and edge fields are present with allowed values', () => {
    const graph = ge.createGraph(loadSampleDoc());
    for (const node of graph.nodes.values()) {
      assert.equal(typeof node.id, 'string');
      assert.ok(NODE_TYPES.includes(node.type), `node ${node.id} type`);
      assert.equal(typeof node.name, 'string');
      assert.equal(typeof node.properties, 'object');
    }
    for (const edge of graph.edges.values()) {
      assert.equal(typeof edge.id, 'string');
      assert.ok(graph.nodes.has(edge.from));
      assert.ok(graph.nodes.has(edge.to));
      assert.ok(EDGE_STATUSES.includes(edge.status));
      assert.ok(ge.EDGE_TYPES.includes(edge.type));
      assert.equal(typeof edge.properties, 'object');
    }
    assert.deepEqual(graph.getEdge('E-01').properties, { diameterMm: 300, lengthM: 150 });
    assert.equal(graph.getNode('B-1').name, 'Hospital');
  });

  test('9.1 valve state, critical flag and tank capacity are exposed', () => {
    const graph = ge.createGraph(loadSampleDoc());
    const valves = [...graph.nodes.values()].filter((n) => n.type === 'valve');
    assert.equal(valves.length, 6);
    for (const v of valves) assert.equal(v.properties.state, 'open');

    const buildings = graph.buildings();
    assert.equal(buildings.length, 8);
    assert.deepEqual(buildings.map((b) => b.id), ['B-1', 'B-2', 'B-3', 'B-4', 'B-5', 'B-6', 'B-7', 'B-8']);
    for (const b of buildings) assert.equal(typeof b.properties.critical, 'boolean');
    assert.deepEqual(buildings.filter((b) => b.properties.critical).map((b) => b.id), ['B-1']);
    assert.equal(graph.getNode('B-6').type, 'block');

    assert.equal(graph.getNode('T-1').properties.capacityLiters, 50000);
    assert.equal(graph.getNode('T-2').properties.capacityLiters, 40000);
    assert.deepEqual(graph.sources().map((s) => s.id), ['SRC-1', 'SRC-2']);
  });

  test('9.1 sample node counts by type', () => {
    const graph = ge.createGraph(loadSampleDoc());
    const byType = {};
    for (const n of graph.nodes.values()) byType[n.type] = (byType[n.type] || 0) + 1;
    assert.deepEqual(byType, { source: 2, tank: 2, valve: 6, junction: 3, building: 5, block: 3 });
  });

  test('9.1 invalid node type throws NetworkSchemaError naming the node id', () => {
    const doc = loadSampleDoc();
    doc.nodes.find((n) => n.id === 'J-2').type = 'reservoir';
    assert.throws(() => ge.createGraph(doc), schemaErrorNaming('J-2'));
    assert.throws(() => ge.loadNetwork(doc), schemaErrorNaming('J-2'));
    assert.throws(() => ge.validateNetwork(doc), (err) => err.offendingId === 'J-2');
  });

  test('9.1 invalid edge status throws NetworkSchemaError naming the edge id', () => {
    const doc = loadSampleDoc();
    doc.edges.find((e) => e.id === 'E-05').status = 'leaking';
    assert.throws(() => ge.createGraph(doc), schemaErrorNaming('E-05'));
    assert.throws(() => ge.validateNetwork(doc), (err) => err.offendingId === 'E-05');
  });

  test('9.1 invalid edge type and invalid valve state are rejected naming the id', () => {
    const badEdgeType = loadSampleDoc();
    badEdgeType.edges.find((e) => e.id === 'E-09').type = 'canal';
    assert.throws(() => ge.createGraph(badEdgeType), schemaErrorNaming('E-09'));

    const badValve = loadSampleDoc();
    badValve.nodes.find((n) => n.id === 'V-3').properties.state = 'ajar';
    assert.throws(() => ge.createGraph(badValve), schemaErrorNaming('V-3'));
  });

  test('9.1 duplicate ids are rejected naming the duplicate', () => {
    const dupNode = loadSampleDoc();
    dupNode.nodes.push(clone(dupNode.nodes.find((n) => n.id === 'J-1')));
    assert.throws(() => ge.createGraph(dupNode), schemaErrorNaming('J-1'));
    assert.throws(() => ge.validateNetwork(dupNode), (err) => err.offendingId === 'J-1');

    const dupEdge = loadSampleDoc();
    dupEdge.edges.push(clone(dupEdge.edges.find((e) => e.id === 'E-02')));
    assert.throws(() => ge.createGraph(dupEdge), schemaErrorNaming('E-02'));

    // Ids are unique across nodes and edges together.
    const crossDup = loadSampleDoc();
    crossDup.edges.find((e) => e.id === 'E-19').id = 'B-1';
    assert.throws(() => ge.createGraph(crossDup), schemaErrorNaming('B-1'));
  });

  test('9.1 dangling edge reference is rejected naming the edge and missing node', () => {
    const fromMissing = loadSampleDoc();
    fromMissing.edges.find((e) => e.id === 'E-04').from = 'J-99';
    assert.throws(
      () => ge.createGraph(fromMissing),
      (err) =>
        err instanceof ge.NetworkSchemaError &&
        err.message.includes('E-04') &&
        err.message.includes('J-99') &&
        err.offendingId === 'E-04' &&
        err.missingId === 'J-99'
    );

    const toMissing = loadSampleDoc();
    toMissing.edges.find((e) => e.id === 'E-19').to = 'B-99';
    assert.throws(
      () => ge.createGraph(toMissing),
      (err) => err instanceof ge.NetworkSchemaError && err.offendingId === 'E-19' && err.missingId === 'B-99'
    );
  });

  test('9.1 non-object or malformed documents are rejected', () => {
    assert.throws(() => ge.validateNetwork(null), (err) => err instanceof ge.NetworkSchemaError);
    assert.throws(() => ge.validateNetwork({ nodes: [] }), (err) => err instanceof ge.NetworkSchemaError);
    assert.throws(() => ge.validateNetwork({ edges: [] }), (err) => err instanceof ge.NetworkSchemaError);
  });

  test('9.1 unknown ids throw RangeError for traversals and lookups', () => {
    const graph = ge.createGraph(loadSampleDoc());
    assert.throws(() => graph.bfs('NOPE'), (err) => err instanceof RangeError && err.message.includes('NOPE'));
    assert.throws(() => graph.dfs('NOPE'), (err) => err instanceof RangeError && err.message.includes('NOPE'));
    assert.throws(() => graph.getNode('E-01'), RangeError);
    assert.throws(() => graph.getEdge('NOPE'), (err) => err instanceof RangeError && err.message.includes('NOPE'));
  });

  test('9.1 BFS downstream from J-1 visits level by level', () => {
    const graph = ge.createGraph(loadSampleDoc());
    assert.deepEqual(graph.bfs('J-1'), ['J-1', 'B-1', 'V-3', 'V-4', 'B-7', 'B-2', 'B-3']);
    assert.deepEqual(graph.bfs('J-1', { direction: 'downstream' }), graph.bfs('J-1'));
  });

  test('9.1 DFS downstream from J-1 follows depth-first order', () => {
    const graph = ge.createGraph(loadSampleDoc());
    assert.deepEqual(graph.dfs('J-1'), ['J-1', 'B-1', 'V-3', 'B-2', 'V-4', 'B-3', 'B-7']);
  });

  test('9.1 BFS and DFS visit the same set with no duplicates', () => {
    const graph = ge.createGraph(loadSampleDoc());
    const expected = ['B-1', 'B-2', 'B-3', 'B-7', 'J-1', 'SRC-1', 'T-1', 'V-1', 'V-3', 'V-4'];
    const b = graph.bfs('SRC-1');
    const d = graph.dfs('SRC-1');
    assert.equal(new Set(b).size, b.length);
    assert.equal(new Set(d).size, d.length);
    assert.deepEqual(sorted(b), expected);
    assert.deepEqual(sorted(d), expected);
    assert.equal(b[0], 'SRC-1');
    assert.equal(d[0], 'SRC-1');
  });

  test('9.1 traversal from a leaf or the disconnected annex stays local', () => {
    const graph = ge.createGraph(loadSampleDoc());
    assert.deepEqual(graph.bfs('B-8'), ['B-8']);
    assert.deepEqual(graph.dfs('B-8'), ['B-8']);
    assert.deepEqual(graph.bfs('J-3'), ['J-3', 'B-8']);
    assert.deepEqual(graph.bfs('B-6'), ['B-6']);
    assert.deepEqual(graph.dfs('B-5'), ['B-5', 'B-6']);
  });

  test('9.1 BFS upstream from B-3 reaches both feeds back to the sources', () => {
    const graph = ge.createGraph(loadSampleDoc());
    assert.deepEqual(graph.bfs('B-3', { direction: 'upstream' }), [
      'B-3', 'V-4', 'V-6', 'J-1', 'J-2', 'V-1', 'V-2', 'T-1', 'T-2', 'SRC-1', 'SRC-2',
    ]);
  });

  test('9.1 DFS upstream from B-3 reaches the same set as BFS upstream', () => {
    const graph = ge.createGraph(loadSampleDoc());
    const up = graph.dfs('B-3', { direction: 'upstream' });
    assert.equal(new Set(up).size, up.length);
    assert.deepEqual(
      sorted(up),
      sorted(graph.bfs('B-3', { direction: 'upstream' }))
    );
    assert.equal(up[0], 'B-3');
  });

  test('9.1 upstream traversal from B-2 follows a single chain', () => {
    const graph = ge.createGraph(loadSampleDoc());
    assert.deepEqual(graph.bfs('B-2', { direction: 'upstream' }), [
      'B-2', 'V-3', 'J-1', 'V-1', 'T-1', 'SRC-1',
    ]);
  });

  test('9.1 skipClosed stops at closed valves', () => {
    const doc = loadSampleDoc();
    doc.nodes.find((n) => n.id === 'V-4').properties.state = 'closed';
    const graph = ge.createGraph(doc);
    // The closed valve is reached but not passed through.
    assert.deepEqual(graph.bfs('J-1', { skipClosed: true }), ['J-1', 'B-1', 'V-3', 'V-4', 'B-7', 'B-2']);
    assert.deepEqual(sorted(graph.dfs('J-1', { skipClosed: true })), sorted(['J-1', 'B-1', 'V-3', 'V-4', 'B-7', 'B-2']));
    // Without skipClosed the valve state is ignored.
    assert.ok(graph.bfs('J-1').includes('B-3'));
    // A closed valve used as the start node is still expanded.
    assert.deepEqual(graph.bfs('V-4', { skipClosed: true }), ['V-4', 'B-3']);
  });

  test('9.1 skipClosed skips closed and faulty edges', () => {
    const doc = loadSampleDoc();
    doc.edges.find((e) => e.id === 'E-05').status = 'closed';
    doc.edges.find((e) => e.id === 'E-16').status = 'faulty';
    const graph = ge.createGraph(doc);
    assert.deepEqual(graph.bfs('J-1', { skipClosed: true }), ['J-1', 'B-1', 'V-4', 'B-3']);
    assert.deepEqual(graph.bfs('J-1'), ['J-1', 'B-1', 'V-3', 'V-4', 'B-7', 'B-2', 'B-3']);
    // Upstream also honours skipClosed: B-2's only feed edge E-06 is fine, but E-05 is closed.
    assert.deepEqual(graph.bfs('B-2', { direction: 'upstream', skipClosed: true }), ['B-2', 'V-3']);
  });

  test('9.1 removedEdges and closedValves apply what-if changes without mutating the graph', () => {
    const graph = ge.createGraph(loadSampleDoc());
    assert.deepEqual(
      graph.bfs('J-1', { removedEdges: new Set(['E-07']) }),
      ['J-1', 'B-1', 'V-3', 'B-7', 'B-2']
    );
    assert.deepEqual(
      graph.bfs('J-1', { closedValves: new Set(['V-3']) }),
      ['J-1', 'B-1', 'V-3', 'V-4', 'B-7', 'B-3']
    );
    assert.ok(graph.bfs('J-1').includes('B-2'));
    assert.equal(graph.getNode('V-3').properties.state, 'open');
  });

  test('9.1 invalid traversal direction throws RangeError', () => {
    const graph = ge.createGraph(loadSampleDoc());
    assert.throws(() => graph.bfs('J-1', { direction: 'sideways' }), RangeError);
  });
}

// ===== 9.2 Root cause and deduplication =====
// Requirements 3.2, 3.3, 3.7, 3.8, 4.1, 4.2, 4.4, 4.9, 4.10, 8.6
{
  const ge = require('./graph_engine');
  const fd = require('./fault_detection');
  const dd = require('./deduplication');

  const sampleGraph = () => ge.createGraph(loadSampleDoc());
  const ts = (sec) => new Date(BASE_TIME + sec * 1000).toISOString();
  const rep = (reportId, edgeId, sec) => ({ reportId, edgeId, timestamp: ts(sec) });
  const rangeErrorNaming = (id) => (err) => err instanceof RangeError && err.message.includes(id);

  // ---- root cause tracing (Requirements 3.2, 3.3, 3.8) ----

  test('9.2 a single faulty edge is a root cause with no symptoms', () => {
    const result = fd.detectFaults(sampleGraph(), ['E-07']);
    assert.deepEqual(result.rootCauses, ['E-07']);
    assert.deepEqual(result.symptoms, []);
    assert.deepEqual(result.branches, { 'E-07': ['E-07', 'E-08'] });
    assert.equal(result.lca, 'J-1');
  });

  test('9.2 a downstream faulty edge is a symptom reporting its root cause id', () => {
    const result = fd.detectFaults(sampleGraph(), ['E-06', 'E-03']);
    assert.deepEqual(result.rootCauses, ['E-03']);
    assert.deepEqual(result.symptoms, [{ edgeId: 'E-06', rootCauseId: 'E-03' }]);
    assert.deepEqual(result.branches['E-03'], ['E-03', 'E-04', 'E-05', 'E-06', 'E-07', 'E-08', 'E-16']);
    assert.equal(result.lca, 'V-1');
  });

  test('9.2 several symptoms of one root cause are all attributed to it', () => {
    const result = fd.detectFaults(sampleGraph(), ['E-03', 'E-05', 'E-06', 'E-08']);
    assert.deepEqual(result.rootCauses, ['E-03']);
    assert.deepEqual(result.symptoms, [
      { edgeId: 'E-05', rootCauseId: 'E-03' },
      { edgeId: 'E-06', rootCauseId: 'E-03' },
      { edgeId: 'E-08', rootCauseId: 'E-03' },
    ]);
  });

  test('9.2 duplicate faulty ids are counted once', () => {
    const result = fd.detectFaults(sampleGraph(), ['E-07', 'E-07']);
    assert.deepEqual(result.rootCauses, ['E-07']);
    assert.deepEqual(result.symptoms, []);
  });

  test('9.2 no faulty edges yields no root causes and a null lca', () => {
    const result = fd.detectFaults(sampleGraph(), []);
    assert.deepEqual(result.rootCauses, []);
    assert.deepEqual(result.symptoms, []);
    assert.deepEqual(result.branches, {});
    assert.equal(result.lca, null);
  });

  test('9.2 independent faults in different branches give multiple root causes', () => {
    const result = fd.detectFaults(sampleGraph(), ['E-12', 'E-04']);
    assert.deepEqual(result.rootCauses, ['E-04', 'E-12']);
    assert.deepEqual(result.symptoms, []);
    assert.deepEqual(result.branches, { 'E-04': ['E-04'], 'E-12': ['E-12'] });
  });

  test('9.2 sibling faults on one junction are both root causes', () => {
    const result = fd.detectFaults(sampleGraph(), ['E-05', 'E-07']);
    assert.deepEqual(result.rootCauses, ['E-05', 'E-07']);
    assert.deepEqual(result.symptoms, []);
  });

  test('9.2 unknown faulty edge id throws RangeError naming the id', () => {
    const graph = sampleGraph();
    assert.throws(() => fd.detectFaults(graph, ['E-99']), rangeErrorNaming('E-99'));
    assert.throws(() => fd.detectFaults(graph, ['E-03', 'E-99']), rangeErrorNaming('E-99'));
  });

  test('9.2 disconnected annex nodes are reported unreachable and not blamed', () => {
    const result = fd.detectFaults(sampleGraph(), ['E-07']);
    assert.deepEqual(result.unreachable, ['B-8', 'J-3']);
    assert.ok(!result.rootCauses.includes('E-19'));
    assert.ok(!Object.keys(result.branches).includes('E-19'));
  });

  // ---- LCA (Requirements 3.5, 3.7) ----

  test('9.2 lca of two faulty edges uses their from-nodes', () => {
    const graph = sampleGraph();
    // E-06 starts at V-3 and E-08 at V-4; both hang off J-1.
    assert.equal(fd.detectFaults(graph, ['E-06', 'E-08']).lca, 'J-1');
    // E-04 starts at J-1 and E-06 at V-3; J-1 is the parent of V-3.
    assert.equal(fd.detectFaults(graph, ['E-04', 'E-06']).lca, 'J-1');
  });

  test('9.2 lca is null when faults sit in different supply trees', () => {
    // J-1 hangs under SRC-1 and J-2 under SRC-2.
    assert.equal(fd.detectFaults(sampleGraph(), ['E-04', 'E-12']).lca, null);
  });

  test('9.2 lca is null for a node outside the supply tree', () => {
    const graph = sampleGraph();
    const tree = graph.buildSupplyTree();
    assert.equal(tree.has('J-3'), false);
    assert.equal(tree.lca('J-3', 'J-1'), null);
    assert.equal(tree.lca('B-1', 'J-3'), null);
    assert.equal(tree.lcaMany(['J-1', 'J-3']), null);
    // Fault on the disconnected annex edge E-19 (from J-3).
    assert.equal(fd.detectFaults(graph, ['E-19']).lca, null);
    assert.equal(fd.detectFaults(graph, ['E-19', 'E-04']).lca, null);
  });

  test('9.2 supply tree lca for nodes inside the tree', () => {
    const tree = sampleGraph().buildSupplyTree();
    assert.equal(tree.lca('B-2', 'B-3'), 'J-1');
    assert.equal(tree.lca('B-1', 'B-1'), 'B-1');
    assert.equal(tree.lca('J-1', 'V-3'), 'J-1');
    assert.equal(tree.lca('B-2', 'B-4'), null);
    assert.ok(tree.redundantFeeds.includes('B-3'));
  });

  // ---- deduplication window (Requirements 4.1, 4.2, 4.4) ----

  test('9.2 default time window is 300 seconds', () => {
    assert.equal(dd.DEFAULT_WINDOW_SECONDS, 300);
    const reports = [rep('R1', 'E-01', 0), rep('R2', 'E-01', 300)];
    assert.equal(dd.deduplicateReports(reports).records.length, 1);
    assert.equal(dd.deduplicateReports(reports, {}).records.length, 1);
    const apart = [rep('R1', 'E-01', 0), rep('R2', 'E-01', 301)];
    assert.equal(dd.deduplicateReports(apart).records.length, 2);
    assert.equal(dd.deduplicateReports(apart, {}).records.length, 2);
  });

  test('9.2 reports exactly one window apart merge, one second more splits', () => {
    const merged = dd.deduplicateReports([rep('R1', 'E-01', 0), rep('R2', 'E-01', 60)], { windowSeconds: 60 });
    assert.equal(merged.records.length, 1);
    assert.equal(merged.records[0].reportCount, 2);
    assert.equal(merged.records[0].firstSeen, ts(0));
    assert.equal(merged.records[0].lastSeen, ts(60));

    const split = dd.deduplicateReports([rep('R1', 'E-01', 0), rep('R2', 'E-01', 61)], { windowSeconds: 60 });
    assert.equal(split.records.length, 2);
    assert.deepEqual(split.records.map((r) => r.reportIds), [['R1'], ['R2']]);
    assert.deepEqual(split.records.map((r) => r.firstSeen), [ts(0), ts(61)]);
  });

  test('9.2 window is measured from the most recent report in the record', () => {
    // Gaps of 200 s each chain into one record even though the span is 400 s.
    const result = dd.deduplicateReports([rep('R1', 'E-01', 0), rep('R2', 'E-01', 200), rep('R3', 'E-01', 400)]);
    assert.equal(result.records.length, 1);
    assert.equal(result.records[0].reportCount, 3);
    assert.deepEqual(result.records[0].reportIds, ['R1', 'R2', 'R3']);
    assert.equal(result.records[0].lastSeen, ts(400));
  });

  test('9.2 a zero window merges only reports with identical timestamps', () => {
    const result = dd.deduplicateReports(
      [rep('R1', 'E-01', 0), rep('R2', 'E-01', 0), rep('R3', 'E-01', 1)],
      { windowSeconds: 0 }
    );
    assert.deepEqual(result.records.map((r) => r.reportIds), [['R1', 'R2'], ['R3']]);
  });

  test('9.2 reports on different edges never share a record', () => {
    const result = dd.deduplicateReports([rep('R1', 'E-02', 0), rep('R2', 'E-01', 0), rep('R3', 'E-01', 5)]);
    assert.equal(result.records.length, 2);
    assert.deepEqual(result.records.map((r) => r.edgeId), ['E-01', 'E-02']);
    assert.deepEqual(result.records.map((r) => r.reportIds), [['R2', 'R3'], ['R1']]);
    assert.notEqual(result.records[0].faultId, result.records[1].faultId);
    for (const r of result.records) assert.match(r.faultId, /^F-[0-9a-f]{12}$/);
  });

  test('9.2 one alert is emitted per record', () => {
    const result = dd.deduplicateReports([rep('R1', 'E-01', 0), rep('R2', 'E-01', 10), rep('R3', 'E-02', 0)]);
    assert.equal(result.records.length, 2);
    assert.equal(result.alerts.length, 2);
    assert.deepEqual(result.alerts.map((a) => a.faultId), result.records.map((r) => r.faultId));
  });

  test('9.2 a repeated reportId is counted once', () => {
    const result = dd.deduplicateReports([
      rep('R1', 'E-01', 0),
      rep('R1', 'E-01', 0),
      rep('R2', 'E-01', 10),
      rep('R2', 'E-01', 10),
    ]);
    assert.equal(result.records.length, 1);
    assert.equal(result.records[0].reportCount, 2);
    assert.deepEqual(result.records[0].reportIds, ['R1', 'R2']);
    assert.deepEqual(result.rejected, []);
  });

  test('9.2 processing a list twice gives the same records as once', () => {
    const reports = [rep('R1', 'E-01', 0), rep('R2', 'E-01', 400), rep('R3', 'E-02', 30)];
    assert.deepEqual(
      dd.deduplicateReports([...reports, ...reports]).records,
      dd.deduplicateReports(reports).records
    );
  });

  test('9.2 result does not depend on input order', () => {
    const reports = [
      rep('R1', 'E-01', 0),
      rep('R2', 'E-01', 100),
      rep('R3', 'E-01', 900),
      rep('R4', 'E-02', 50),
      rep('R5', 'E-02', 50),
    ];
    const expected = dd.deduplicateReports(reports);
    assert.deepEqual(dd.deduplicateReports([...reports].reverse()), expected);
    assert.deepEqual(
      dd.deduplicateReports([reports[3], reports[0], reports[4], reports[2], reports[1]]),
      expected
    );
    assert.equal(expected.records.length, 3);
  });

  test('9.2 Date objects and epoch milliseconds are accepted as timestamps', () => {
    const result = dd.deduplicateReports([
      { reportId: 'R1', edgeId: 'E-01', timestamp: new Date(BASE_TIME) },
      { reportId: 'R2', edgeId: 'E-01', timestamp: BASE_TIME + 1000 },
    ]);
    assert.equal(result.records.length, 1);
    assert.equal(result.records[0].reportCount, 2);
  });

  // ---- invalid reports (Requirement 4.10) ----

  test('9.2 invalid reports are rejected with a reason and never recorded', () => {
    const bad = {
      noId: { edgeId: 'E-01', timestamp: ts(0) },
      noEdge: { reportId: 'R-NE', timestamp: ts(0) },
      badTime: { reportId: 'R-BT', edgeId: 'E-01', timestamp: 'not-a-date' },
      noTime: { reportId: 'R-NT', edgeId: 'E-01' },
      emptyId: { reportId: '', edgeId: 'E-01', timestamp: ts(0) },
    };
    const good = rep('R1', 'E-01', 0);
    const result = dd.deduplicateReports([
      bad.noId, bad.noEdge, good, bad.badTime, bad.noTime, bad.emptyId, null, 'text',
    ]);
    assert.equal(result.records.length, 1);
    assert.deepEqual(result.records[0].reportIds, ['R1']);
    assert.equal(result.rejected.length, 7);
    const reasonOf = (report) => result.rejected.find((r) => r.report === report).reason;
    assert.equal(reasonOf(bad.noId), 'missing reportId');
    assert.equal(reasonOf(bad.emptyId), 'missing reportId');
    assert.equal(reasonOf(bad.noEdge), 'missing edgeId');
    assert.equal(reasonOf(bad.badTime), 'unparsable timestamp');
    assert.equal(reasonOf(bad.noTime), 'unparsable timestamp');
    assert.equal(reasonOf(null), 'report must be an object');
    assert.equal(reasonOf('text'), 'report must be an object');
  });

  test('9.2 valid records are the same with or without invalid reports mixed in', () => {
    const valid = [rep('R1', 'E-01', 0), rep('R2', 'E-01', 20), rep('R3', 'E-04', 5)];
    const mixed = [{ reportId: 'X' }, valid[0], { edgeId: 'E-01', timestamp: ts(0) }, valid[1], valid[2]];
    assert.deepEqual(dd.deduplicateReports(mixed).records, dd.deduplicateReports(valid).records);
    assert.equal(dd.deduplicateReports(mixed).rejected.length, 2);
  });

  test('9.2 no reports gives no records, alerts or rejections', () => {
    assert.deepEqual(dd.deduplicateReports([]), { records: [], rejected: [], alerts: [] });
  });

  // ---- invalid window ----

  test('9.2 invalid windowSeconds throws RangeError', () => {
    const reports = [rep('R1', 'E-01', 0)];
    for (const bad of [-1, -0.5, NaN, Infinity, '300', null]) {
      assert.throws(() => dd.deduplicateReports(reports, { windowSeconds: bad }), RangeError, `window ${String(bad)}`);
    }
    assert.throws(() => fd.analyzeFaults(sampleGraph(), reports, { windowSeconds: -5 }), RangeError);
  });

  // ---- branch merge option (Requirement 4.9) ----

  test('9.2 mergeBranches joins a downstream edge report into the upstream record', () => {
    const graph = sampleGraph();
    const reports = [rep('R1', 'E-03', 0), rep('R2', 'E-06', 100)];

    const plain = dd.deduplicateReports(reports, { graph });
    assert.equal(plain.records.length, 2);

    const merged = dd.deduplicateReports(reports, { graph, mergeBranches: true });
    assert.equal(merged.records.length, 1);
    assert.equal(merged.records[0].edgeId, 'E-03');
    assert.equal(merged.records[0].reportCount, 2);
    assert.deepEqual(merged.records[0].reportIds, ['R1', 'R2']);
    assert.equal(merged.records[0].firstSeen, ts(0));
    assert.equal(merged.records[0].lastSeen, ts(100));
    assert.equal(merged.alerts.length, 1);
  });

  test('9.2 mergeBranches keeps the upstream edge when the downstream report comes first', () => {
    const graph = sampleGraph();
    const merged = dd.deduplicateReports(
      [rep('R1', 'E-06', 0), rep('R2', 'E-03', 100)],
      { graph, mergeBranches: true }
    );
    assert.equal(merged.records.length, 1);
    assert.equal(merged.records[0].edgeId, 'E-03');
  });

  test('9.2 mergeBranches does not merge outside the window or across unrelated branches', () => {
    const graph = sampleGraph();
    const opts = { graph, mergeBranches: true };
    // Downstream report is 1000 s later: beyond the default 300 s window.
    assert.equal(dd.deduplicateReports([rep('R1', 'E-03', 0), rep('R2', 'E-06', 1000)], opts).records.length, 2);
    // E-04 and E-06 are siblings, not upstream/downstream of each other.
    assert.equal(dd.deduplicateReports([rep('R1', 'E-04', 0), rep('R2', 'E-06', 10)], opts).records.length, 2);
    // E-03 and E-12 are in different parts of the network.
    assert.equal(dd.deduplicateReports([rep('R1', 'E-03', 0), rep('R2', 'E-12', 10)], opts).records.length, 2);
  });

  // ---- analyzeFaults integration ----

  test('9.2 analyzeFaults reports root cause, symptom and shared upstream node', () => {
    const output = fd.analyzeFaults(sampleGraph(), [rep('R1', 'E-03', 0), rep('R2', 'E-06', 10)]);
    assert.equal(output.status, 'fault_detected');
    assert.deepEqual(output.rootCauseReport, [
      { rootCauseId: 'E-03', symptoms: ['E-06'], sharedUpstreamNode: 'V-1' },
    ]);
    assert.deepEqual(output.faultRecords.map((r) => r.edgeId).sort(), ['E-03', 'E-06']);
  });

  test('9.2 analyzeFaults reports multiple simultaneous root causes', () => {
    const output = fd.analyzeFaults(sampleGraph(), [rep('R1', 'E-12', 0), rep('R2', 'E-04', 0)]);
    assert.equal(output.status, 'multiple_faults');
    assert.deepEqual(output.rootCauseReport.map((r) => r.rootCauseId), ['E-04', 'E-12']);
    assert.equal(output.recommendedValves.length, 2);
  });

  test('9.2 analyzeFaults merges duplicates and lists rejected reports', () => {
    const output = fd.analyzeFaults(sampleGraph(), [
      rep('R1', 'E-07', 0),
      rep('R1', 'E-07', 0),
      rep('R2', 'E-07', 250),
      rep('R3', 'E-99', 0),
      { reportId: 'R4', edgeId: 'E-07', timestamp: 'bad' },
    ]);
    assert.equal(output.faultRecords.length, 1);
    assert.equal(output.faultRecords[0].reportCount, 2);
    assert.deepEqual(output.rejectedReports, [
      { reportId: 'R3', edgeId: 'E-99', reason: 'unknown_edge' },
      { reportId: 'R4', edgeId: 'E-07', reason: 'unparsable timestamp' },
    ]);
  });

  test('9.2 analyzeFaults with no reports has status no_fault', () => {
    const output = fd.analyzeFaults(sampleGraph(), []);
    assert.equal(output.status, 'no_fault');
    assert.deepEqual(output.rootCauseReport, []);
    assert.deepEqual(output.faultRecords, []);
  });
}

// ===== 9.3 Blast radius, starved blocks, valve recommendation =====
// Requirements 5.x, 6.x, 8.6
{
  const ge = require('./graph_engine');
  const br = require('./blast_radius');
  const vr = require('./valve_recommendation');

  const sample = () => ge.createGraph(loadSampleDoc());
  const rangeErrorNaming = (id) => (err) => err instanceof RangeError && err.message.includes(id);

  // Deep snapshot of everything a graph holds, for non-mutation checks.
  const snapshot = (graph) =>
    JSON.stringify({
      nodes: [...graph.nodes.entries()],
      edges: [...graph.edges.entries()],
      out: [...graph.out.entries()],
      in: [...graph.in.entries()],
    });

  // Small custom network helpers.
  const mkNode = (id, type, properties = {}) => ({ id, type, name: `Node ${id}`, properties });
  const mkEdge = (id, from, to) => ({ id, from, to, status: 'ok', type: 'pipe', properties: {} });
  const mkGraph = (nodes, edges) =>
    ge.createGraph({ schemaVersion: '1.0', name: 'Custom', nodes, edges });

  // ---- affected buildings, counts, starved blocks (Requirements 5.1, 5.2, 5.4) ----

  test('9.3 no faults gives an empty blast radius and lists pre-existing starved annex', () => {
    const result = br.computeBlastRadius(sample(), []);
    assert.deepEqual(result.affectedBuildings, []);
    assert.deepEqual(result.starvedBuildings, []);
    assert.deepEqual(result.criticalStarved, []);
    assert.deepEqual(result.affectedBranchEdges, []);
    assert.equal(result.affectedBranchCount, 0);
    assert.deepEqual(result.preExistingStarved, ['B-8']);
  });

  test('9.3 fault on E-03 starves hospital, library and admin block but not the redundant B-3', () => {
    const result = br.computeBlastRadius(sample(), ['E-03']);
    assert.deepEqual(result.affectedBuildings, ['B-1', 'B-2', 'B-3', 'B-7']);
    assert.deepEqual(result.starvedBuildings, ['B-1', 'B-2', 'B-7']);
    // Critical building B-1 (hospital) is starved.
    assert.deepEqual(result.criticalStarved, ['B-1']);
    assert.deepEqual(result.affectedBranchEdges, ['E-03', 'E-04', 'E-05', 'E-06', 'E-07', 'E-08', 'E-16']);
    assert.equal(result.affectedBranchCount, 7);
    // Redundant feed: B-3 is affected but keeps supply through V-6 from the south tank.
    assert.ok(result.affectedBuildings.includes('B-3'));
    assert.ok(!result.starvedBuildings.includes('B-3'));
  });

  test('9.3 fault on E-07 affects B-3 only and starves nobody', () => {
    const result = br.computeBlastRadius(sample(), ['E-07']);
    assert.deepEqual(result.affectedBuildings, ['B-3']);
    assert.deepEqual(result.starvedBuildings, []);
    assert.deepEqual(result.criticalStarved, []);
    assert.deepEqual(result.affectedBranchEdges, ['E-07', 'E-08']);
    assert.equal(result.affectedBranchCount, 2);
  });

  test('9.3 starved blocks are listed (E-13 starves dormitory and sports block)', () => {
    const result = br.computeBlastRadius(sample(), ['E-13']);
    assert.deepEqual(result.affectedBuildings, ['B-5', 'B-6']);
    assert.deepEqual(result.starvedBuildings, ['B-5', 'B-6']);
    assert.deepEqual(result.criticalStarved, []);
    assert.deepEqual(result.affectedBranchEdges, ['E-13', 'E-14', 'E-15']);
    assert.equal(result.affectedBranchCount, 3);
    // B-6 is a block-type node.
    assert.equal(sample().getNode('B-6').type, 'block');
  });

  test('9.3 fault on E-11 starves the south buildings but B-3 stays supplied', () => {
    const result = br.computeBlastRadius(sample(), ['E-11']);
    assert.deepEqual(result.affectedBuildings, ['B-3', 'B-4', 'B-5', 'B-6']);
    assert.deepEqual(result.starvedBuildings, ['B-4', 'B-5', 'B-6']);
    assert.equal(result.affectedBranchCount, 7);
  });

  test('9.3 a single leaf fault counts one branch edge', () => {
    const result = br.computeBlastRadius(sample(), ['E-12']);
    assert.deepEqual(result.affectedBuildings, ['B-4']);
    assert.deepEqual(result.starvedBuildings, ['B-4']);
    assert.equal(result.affectedBranchCount, 1);
  });

  test('9.3 branch count is the size of the union of downstream edge sets', () => {
    // E-03 branch has 7 edges; E-18 adds one distinct edge. E-06 is inside the E-03 branch.
    const both = br.computeBlastRadius(sample(), ['E-03', 'E-18']);
    assert.equal(both.affectedBranchCount, 8);
    assert.deepEqual(both.starvedBuildings, ['B-1', 'B-2', 'B-3', 'B-7']);
    assert.deepEqual(both.criticalStarved, ['B-1']);
    const overlap = br.computeBlastRadius(sample(), ['E-03', 'E-06']);
    assert.equal(overlap.affectedBranchCount, 7);
    // Duplicate ids are counted once.
    assert.equal(br.computeBlastRadius(sample(), ['E-03', 'E-03']).affectedBranchCount, 7);
  });

  test('9.3 both feeds of B-3 faulty starves it (E-07 + E-18)', () => {
    const result = br.computeBlastRadius(sample(), ['E-07', 'E-18']);
    assert.deepEqual(result.affectedBuildings, ['B-3']);
    assert.deepEqual(result.starvedBuildings, ['B-3']);
    assert.deepEqual(result.criticalStarved, []);
    assert.deepEqual(result.affectedBranchEdges, ['E-07', 'E-08', 'E-18']);
    assert.equal(result.affectedBranchCount, 3);
  });

  test('9.3 closedValves option starves buildings without touching faults', () => {
    const result = br.computeBlastRadius(sample(), ['E-07'], { closedValves: new Set(['V-6']) });
    assert.deepEqual(result.affectedBuildings, ['B-3']);
    assert.deepEqual(result.starvedBuildings, ['B-3']);
  });

  test('9.3 a fault in the disconnected annex is not attributed as fault-caused starvation', () => {
    const result = br.computeBlastRadius(sample(), ['E-19']);
    assert.deepEqual(result.affectedBuildings, ['B-8']);
    assert.deepEqual(result.starvedBuildings, []);
    assert.deepEqual(result.preExistingStarved, ['B-8']);
    assert.equal(result.affectedBranchCount, 1);
  });

  test('9.3 starved set matches the independent reference model', () => {
    const doc = loadSampleDoc();
    const graph = sample();
    for (const faults of [['E-03'], ['E-07'], ['E-11'], ['E-13'], ['E-03', 'E-18'], ['E-12', 'E-04']]) {
      assert.deepEqual(
        br.computeBlastRadius(graph, faults).starvedBuildings,
        referenceStarved(doc, faults),
        faults.join(',')
      );
    }
  });

  test('9.3 computeBlastRadius throws RangeError for an unknown edge id', () => {
    assert.throws(() => br.computeBlastRadius(sample(), ['E-99']), rangeErrorNaming('E-99'));
  });

  // ---- valve closure impact (Requirements 5.6, 5.7, 5.8) ----

  test('9.3 closing V-1 with no faults starves hospital, library, admin block', () => {
    const impact = br.valveClosureImpact(sample(), 'V-1', []);
    assert.equal(impact.valveId, 'V-1');
    assert.deepEqual(impact.additionalStarved, ['B-1', 'B-2', 'B-7']);
    assert.deepEqual(impact.criticalAffected, ['B-1']);
    assert.deepEqual(impact.totalStarved, ['B-1', 'B-2', 'B-7']);
    assert.deepEqual(impact.branchEdgesLost, ['E-03', 'E-04', 'E-05', 'E-06', 'E-07', 'E-08', 'E-16']);
  });

  test('9.3 closing a valve with an alternate feed starves nobody', () => {
    const v4 = br.valveClosureImpact(sample(), 'V-4', []);
    assert.deepEqual(v4.additionalStarved, []);
    assert.deepEqual(v4.criticalAffected, []);
    assert.deepEqual(v4.totalStarved, []);
    assert.deepEqual(v4.branchEdgesLost, ['E-08']);
    const v6 = br.valveClosureImpact(sample(), 'V-6', []);
    assert.deepEqual(v6.additionalStarved, []);
    assert.deepEqual(v6.branchEdgesLost, ['E-18']);
  });

  test('9.3 closing V-3 starves only the library', () => {
    const impact = br.valveClosureImpact(sample(), 'V-3', []);
    assert.deepEqual(impact.additionalStarved, ['B-2']);
    assert.deepEqual(impact.criticalAffected, []);
    assert.deepEqual(impact.branchEdgesLost, ['E-06']);
  });

  test('9.3 impact is relative to current faults (V-4 closure after E-17 fault)', () => {
    // With E-17 faulty, B-3 depends on V-4 alone, so closing V-4 starves it.
    const impact = br.valveClosureImpact(sample(), 'V-4', ['E-17']);
    assert.deepEqual(impact.additionalStarved, ['B-3']);
    assert.deepEqual(impact.criticalAffected, []);
    assert.deepEqual(impact.totalStarved, ['B-3']);
  });

  test('9.3 buildings already starved by the fault are not counted as additional', () => {
    const v3 = br.valveClosureImpact(sample(), 'V-3', ['E-03']);
    assert.deepEqual(v3.additionalStarved, []);
    assert.deepEqual(v3.totalStarved, ['B-1', 'B-2', 'B-7']);
    const v5 = br.valveClosureImpact(sample(), 'V-5', ['E-03']);
    assert.deepEqual(v5.additionalStarved, ['B-5', 'B-6']);
    assert.deepEqual(v5.criticalAffected, []);
    assert.deepEqual(v5.totalStarved, ['B-1', 'B-2', 'B-5', 'B-6', 'B-7']);
  });

  test('9.3 valveClosureImpact does not mutate the graph or the fault list', () => {
    const graph = sample();
    const faults = ['E-03', 'E-06'];
    const before = snapshot(graph);
    for (const valveId of ['V-1', 'V-2', 'V-3', 'V-4', 'V-5', 'V-6']) {
      br.valveClosureImpact(graph, valveId, faults);
    }
    br.computeBlastRadius(graph, faults, { closedValves: new Set(['V-5']) });
    assert.equal(snapshot(graph), before);
    assert.deepEqual(faults, ['E-03', 'E-06']);
    for (const id of ['V-1', 'V-3', 'V-5']) assert.equal(graph.getNode(id).properties.state, 'open');
  });

  test('9.3 valveClosureImpact throws RangeError for a non-valve or unknown id', () => {
    const graph = sample();
    assert.throws(() => br.valveClosureImpact(graph, 'J-1', []), rangeErrorNaming('J-1'));
    assert.throws(() => br.valveClosureImpact(graph, 'B-1', []), rangeErrorNaming('B-1'));
    assert.throws(() => br.valveClosureImpact(graph, 'E-01', []), rangeErrorNaming('E-01'));
    assert.throws(() => br.valveClosureImpact(graph, 'NOPE', []), rangeErrorNaming('NOPE'));
  });

  // ---- candidate valves (Requirement 6.1) ----

  test('9.3 candidate valves isolate the faulty edge from every source', () => {
    const graph = sample();
    assert.deepEqual(vr.findCandidateValves(graph, 'E-03'), ['V-1']);
    assert.deepEqual(vr.findCandidateValves(graph, 'E-06'), ['V-1', 'V-3']);
    assert.deepEqual(vr.findCandidateValves(graph, 'E-18'), ['V-2', 'V-6']);
    assert.deepEqual(vr.findCandidateValves(graph, 'E-12'), ['V-2']);
    assert.throws(() => vr.findCandidateValves(graph, 'E-99'), rangeErrorNaming('E-99'));
  });

  // ---- recommendation: min disruption (Requirements 6.2, 6.3, 6.5) ----

  test('9.3 recommendValves picks the valve with the fewest additional starved buildings', () => {
    const graph = sample();
    // E-06: V-1 would also starve B-1 and B-7; V-3 starves nobody extra.
    const [rec] = vr.recommendValves(graph, ['E-06'], ['E-06']);
    assert.equal(rec.rootCauseId, 'E-06');
    assert.equal(rec.recommendedValve, 'V-3');
    assert.equal(rec.reason, 'min_disruption');
    assert.deepEqual(rec.additionalStarved, []);
    assert.deepEqual(rec.candidates.map((c) => c.valveId), ['V-1', 'V-3']);
    assert.deepEqual(rec.candidates[0].additionalStarved, ['B-1', 'B-7']);
    assert.deepEqual(rec.candidates[0].criticalAffected, ['B-1']);
    assert.deepEqual(rec.candidates[1].additionalStarved, []);

    // E-18: V-2 would starve B-4, B-5, B-6; V-6 starves nobody extra.
    const [rec18] = vr.recommendValves(graph, ['E-18'], ['E-18']);
    assert.equal(rec18.recommendedValve, 'V-6');
    assert.equal(rec18.reason, 'min_disruption');
    assert.deepEqual(rec18.candidates.map((c) => c.valveId), ['V-2', 'V-6']);
    assert.deepEqual(rec18.candidates[0].additionalStarved, ['B-4', 'B-5', 'B-6']);
  });

  test('9.3 a sole candidate valve is recommended with its additional starved list', () => {
    const graph = sample();
    const [rec03] = vr.recommendValves(graph, ['E-03'], ['E-03']);
    assert.equal(rec03.recommendedValve, 'V-1');
    assert.deepEqual(rec03.additionalStarved, []);

    // E-07 is only isolated by V-1, which starves the hospital among others.
    const [rec07] = vr.recommendValves(graph, ['E-07'], ['E-07']);
    assert.equal(rec07.recommendedValve, 'V-1');
    assert.equal(rec07.reason, 'min_disruption');
    assert.deepEqual(rec07.additionalStarved, ['B-1', 'B-2', 'B-7']);
    assert.deepEqual(rec07.candidates[0].criticalAffected, ['B-1']);
  });

  test('9.3 closing the recommended valve preserves supply to every other building', () => {
    const graph = sample();
    const [rec] = vr.recommendValves(graph, ['E-06'], ['E-06']);
    const supplied = graph.reachableFromSources({
      skipClosed: true,
      removedEdges: new Set(['E-06']),
      closedValves: new Set([rec.recommendedValve]),
    });
    const lost = graph.buildings().map((b) => b.id).filter((id) => !supplied.has(id));
    // Only the faulty-branch library and the disconnected annex lack supply.
    assert.deepEqual(lost, ['B-2', 'B-8']);

    const [rec07] = vr.recommendValves(graph, ['E-07'], ['E-07']);
    const supplied07 = graph.reachableFromSources({
      skipClosed: true,
      removedEdges: new Set(['E-07']),
      closedValves: new Set([rec07.recommendedValve]),
    });
    // Buildings that were supplied before and are not downstream of V-1 keep supply.
    for (const id of ['B-3', 'B-4', 'B-5', 'B-6']) assert.ok(supplied07.has(id), id);
    assert.deepEqual(referenceStarved(loadSampleDoc(), ['E-07'], new Set(['V-1'])), ['B-1', 'B-2', 'B-7']);
  });

  // ---- tie-breaking (Requirement 6.4) ----

  /**
   * Series chain: S -> up -> down -> J -> BF (fault edge eF is J->BF),
   * with a critical building BX hanging off `down`. Closing either valve
   * isolates the fault and starves exactly BX (1 additional, 1 critical).
   */
  const tieNetwork = (upId, downId) =>
    mkGraph(
      [
        mkNode('S', 'source'),
        mkNode(upId, 'valve', { state: 'open' }),
        mkNode(downId, 'valve', { state: 'open' }),
        mkNode('J', 'junction'),
        mkNode('BF', 'building', { critical: false }),
        mkNode('BX', 'building', { critical: true }),
      ],
      [
        mkEdge('e1', 'S', upId),
        mkEdge('e2', upId, downId),
        mkEdge('e3', downId, 'J'),
        mkEdge('eF', 'J', 'BF'),
        mkEdge('e5', downId, 'BX'),
      ]
    );

  test('9.3 equal-impact candidates are tied by the lexicographically smaller id (upstream smaller)', () => {
    const graph = tieNetwork('V-A', 'V-B');
    const [rec] = vr.recommendValves(graph, ['eF'], ['eF']);
    assert.deepEqual(rec.candidates.map((c) => c.valveId), ['V-A', 'V-B']);
    for (const c of rec.candidates) {
      assert.deepEqual(c.additionalStarved, ['BX']);
      assert.deepEqual(c.criticalAffected, ['BX']);
    }
    assert.equal(rec.recommendedValve, 'V-A');
    assert.equal(rec.reason, 'min_disruption');
    assert.deepEqual(rec.additionalStarved, ['BX']);
  });

  test('9.3 equal-impact candidates are tied by the smaller id (downstream smaller)', () => {
    const graph = tieNetwork('V-Z', 'V-M');
    const [rec] = vr.recommendValves(graph, ['eF'], ['eF']);
    assert.deepEqual(rec.candidates.map((c) => c.valveId), ['V-M', 'V-Z']);
    assert.equal(rec.recommendedValve, 'V-M');
  });

  test('9.3 fewer additional starved wins over a smaller id in a custom network', () => {
    // Upstream valve V-A starves BU and BX; downstream V-B starves only BX.
    const graph = mkGraph(
      [
        mkNode('S', 'source'),
        mkNode('V-A', 'valve', { state: 'open' }),
        mkNode('V-B', 'valve', { state: 'open' }),
        mkNode('J', 'junction'),
        mkNode('BF', 'building', { critical: false }),
        mkNode('BU', 'building', { critical: true }),
        mkNode('BX', 'building', { critical: false }),
      ],
      [
        mkEdge('e1', 'S', 'V-A'),
        mkEdge('e2', 'V-A', 'V-B'),
        mkEdge('e3', 'V-B', 'J'),
        mkEdge('eF', 'J', 'BF'),
        mkEdge('e5', 'V-B', 'BX'),
        mkEdge('e6', 'V-A', 'BU'),
      ]
    );
    const [rec] = vr.recommendValves(graph, ['eF'], ['eF']);
    assert.deepEqual(rec.candidates.map((c) => [c.valveId, c.additionalStarved]), [
      ['V-A', ['BU', 'BX']],
      ['V-B', ['BX']],
    ]);
    assert.equal(rec.recommendedValve, 'V-B');
    // Critical count only matters on a count tie: V-A has 1 critical, V-B has 0.
    assert.deepEqual(rec.candidates[0].criticalAffected, ['BU']);
    assert.deepEqual(rec.candidates[1].criticalAffected, []);
  });

  // ---- no isolating valve (Requirement 6.6) ----

  test('9.3 a network without valves has no isolating valve', () => {
    const graph = mkGraph(
      [mkNode('S', 'source'), mkNode('J', 'junction'), mkNode('B', 'building', { critical: false })],
      [mkEdge('e1', 'S', 'J'), mkEdge('e2', 'J', 'B')]
    );
    for (const edgeId of ['e1', 'e2']) {
      const [rec] = vr.recommendValves(graph, [edgeId], [edgeId]);
      assert.equal(rec.rootCauseId, edgeId);
      assert.equal(rec.recommendedValve, null);
      assert.equal(rec.reason, 'no_isolating_valve');
      assert.deepEqual(rec.additionalStarved, []);
      assert.deepEqual(rec.candidates, []);
    }
    assert.deepEqual(vr.findCandidateValves(graph, 'e2'), []);
  });

  test('9.3 a valve downstream of the fault does not isolate it', () => {
    const graph = mkGraph(
      [
        mkNode('S', 'source'),
        mkNode('J', 'junction'),
        mkNode('V', 'valve', { state: 'open' }),
        mkNode('B', 'building', { critical: false }),
      ],
      [mkEdge('e1', 'S', 'J'), mkEdge('e2', 'J', 'V'), mkEdge('e3', 'V', 'B')]
    );
    const [rec] = vr.recommendValves(graph, ['e2'], ['e2']);
    assert.equal(rec.recommendedValve, null);
    assert.equal(rec.reason, 'no_isolating_valve');
  });

  // ---- already isolated (Requirement 6.8) ----

  test('9.3 a fault behind a closed upstream valve is already isolated', () => {
    const doc = loadSampleDoc();
    doc.nodes.find((n) => n.id === 'V-1').properties.state = 'closed';
    const graph = ge.createGraph(doc);
    // E-04 (J-1 -> B-1) is cut off from every source by the closed V-1.
    const [rec] = vr.recommendValves(graph, ['E-04'], ['E-04']);
    assert.equal(rec.rootCauseId, 'E-04');
    assert.equal(rec.recommendedValve, null);
    assert.equal(rec.reason, 'already_isolated');
    assert.deepEqual(rec.additionalStarved, []);
    assert.deepEqual(rec.candidates, []);
    assert.equal(vr.isAlreadyIsolated(graph, 'E-04'), true);
    // The edge leaving the closed valve itself is also isolated.
    assert.equal(vr.recommendValves(graph, ['E-03'], ['E-03'])[0].reason, 'already_isolated');
    // An unrelated fault in the south network is still isolable.
    assert.equal(vr.isAlreadyIsolated(graph, 'E-12'), false);
    assert.equal(vr.recommendValves(graph, ['E-12'], ['E-12'])[0].recommendedValve, 'V-2');
  });

  test('9.3 an open sample network has no already isolated edge except the annex', () => {
    const graph = sample();
    const isolated = [...graph.edges.keys()].filter((id) => vr.isAlreadyIsolated(graph, id));
    assert.deepEqual(isolated, ['E-19']);
    assert.equal(vr.recommendValves(graph, ['E-19'], ['E-19'])[0].reason, 'already_isolated');
  });

  // ---- one recommendation per root cause (Requirement 6.7) ----

  test('9.3 simultaneous root causes get one recommendation each, sorted by id', () => {
    const graph = sample();
    const recs = vr.recommendValves(graph, ['E-12', 'E-04'], ['E-12', 'E-04']);
    assert.equal(recs.length, 2);
    assert.deepEqual(recs.map((r) => r.rootCauseId), ['E-04', 'E-12']);
    // E-04 -> V-1, which also starves B-2 and B-7 (B-1 is already starved by the fault).
    assert.equal(recs[0].recommendedValve, 'V-1');
    assert.deepEqual(recs[0].additionalStarved, ['B-2', 'B-7']);
    // E-12 -> V-2, which also starves B-5 and B-6.
    assert.equal(recs[1].recommendedValve, 'V-2');
    assert.deepEqual(recs[1].additionalStarved, ['B-5', 'B-6']);
  });

  test('9.3 symptoms do not get their own recommendation', () => {
    const graph = sample();
    const recs = vr.recommendValves(graph, ['E-03'], ['E-03', 'E-06', 'E-08']);
    assert.equal(recs.length, 1);
    assert.equal(recs[0].rootCauseId, 'E-03');
    assert.equal(recs[0].recommendedValve, 'V-1');
    assert.deepEqual(vr.recommendValves(graph, [], []), []);
  });

  test('9.3 recommendValves does not mutate the graph', () => {
    const graph = sample();
    const before = snapshot(graph);
    vr.recommendValves(graph, ['E-06', 'E-18'], ['E-06', 'E-18']);
    assert.equal(snapshot(graph), before);
  });

  test('9.3 recommendValves throws RangeError for an unknown root cause edge', () => {
    assert.throws(() => vr.recommendValves(sample(), ['E-99'], ['E-99']), rangeErrorNaming('E-99'));
  });
}

// ===== 9.4 Multiple faults and disconnected pipelines =====
// Requirements 3.4, 3.9, 5.9, 6.7, 7.2, 7.4, 7.5, 7.6, 7.7, 8.6
{
  const ge = require('./graph_engine');
  const fd = require('./fault_detection');

  const sample = () => ge.createGraph(loadSampleDoc());
  const rep = (reportId, edgeId, sec = 0) => ({
    reportId,
    edgeId,
    timestamp: new Date(BASE_TIME + sec * 1000).toISOString(),
  });
  const analyze = (edgeIds) => fd.analyzeFaults(sample(), edgeIds.map((e, i) => rep(`R${i + 1}`, e)));
  const isSortedBy = (arr, key) => arr.every((x, i) => i === 0 || key(arr[i - 1]) <= key(x));

  test('9.4 two independent root causes give multiple_faults with two recommendations', () => {
    const out = analyze(['E-12', 'E-08']);
    assert.equal(out.status, 'multiple_faults');
    assert.deepEqual(out.rootCauseReport.map((r) => r.rootCauseId), ['E-08', 'E-12']);
    for (const r of out.rootCauseReport) assert.deepEqual(r.symptoms, []);
    assert.equal(out.recommendedValves.length, 2);
    assert.deepEqual(out.recommendedValves.map((v) => v.rootCauseId), ['E-08', 'E-12']);
    assert.equal(out.faultRecords.length, 2);
  });

  test('9.4 one root cause with a symptom is fault_detected', () => {
    const out = analyze(['E-06', 'E-05']);
    assert.equal(out.status, 'fault_detected');
    assert.deepEqual(out.rootCauseReport, [
      { rootCauseId: 'E-05', symptoms: ['E-06'], sharedUpstreamNode: 'J-1' },
    ]);
    assert.equal(out.recommendedValves.length, 1);
    assert.equal(out.faultRecords.length, 2);
  });

  test('9.4 empty reports give no_fault with empty sections', () => {
    for (const input of [[], undefined]) {
      const out = fd.analyzeFaults(sample(), input);
      assert.equal(out.status, 'no_fault');
      assert.deepEqual(out.rootCauseReport, []);
      assert.deepEqual(out.faultLocationReport, []);
      assert.deepEqual(out.affectedBuildings, []);
      assert.deepEqual(out.recommendedValves, []);
      assert.deepEqual(out.faultRecords, []);
      assert.equal(out.blastRadius.affectedCount, 0);
      assert.deepEqual(out.blastRadius.starved, []);
      assert.deepEqual(out.blastRadius.criticalStarved, []);
      assert.equal(out.blastRadius.affectedBranchCount, 0);
    }
  });

  test('9.4 faultLocationReport lists edge id, from/to names and branch edges', () => {
    const out = analyze(['E-03']);
    assert.deepEqual(out.faultLocationReport, [
      {
        edgeId: 'E-03',
        from: 'North Tank Outlet Valve',
        to: 'North Junction',
        branchEdges: ['E-03', 'E-04', 'E-05', 'E-06', 'E-07', 'E-08', 'E-16'],
      },
    ]);
    const two = analyze(['E-12', 'E-08']);
    assert.deepEqual(two.faultLocationReport, [
      { edgeId: 'E-08', from: 'Lab Valve', to: 'Science Lab', branchEdges: ['E-08'] },
      { edgeId: 'E-12', from: 'South Junction', to: 'Cafeteria', branchEdges: ['E-12'] },
    ]);
  });

  test('9.4 a report on the disconnected annex edge E-19 does not blame it for starvation', () => {
    const graph = sample();
    const detection = fd.detectFaults(graph, ['E-19']);
    assert.deepEqual(detection.unreachable, ['B-8', 'J-3']);

    const out = fd.analyzeFaults(graph, [rep('R1', 'E-19')]);
    assert.equal(out.status, 'fault_detected');
    assert.deepEqual(out.faultLocationReport, [
      { edgeId: 'E-19', from: 'Annex Junction', to: 'Annex Block', branchEdges: ['E-19'] },
    ]);
    // B-8 was starved before the fault, so it is excluded from the fault-caused starved set.
    assert.deepEqual(out.blastRadius.starved, []);
    assert.deepEqual(out.blastRadius.criticalStarved, []);
    assert.deepEqual(out.blastRadius.preExistingStarved, ['B-8']);
    assert.deepEqual(out.affectedBuildings, [
      { id: 'B-8', name: 'Annex Block', critical: false, starved: false },
    ]);
    // No valve can be useful: the edge is already cut off from every source.
    assert.equal(out.recommendedValves.length, 1);
    assert.equal(out.recommendedValves[0].valveId, null);
    assert.equal(out.recommendedValves[0].reason, 'already_isolated');
  });

  test('9.4 a fault in the connected network keeps the annex out of the blast radius', () => {
    const out = analyze(['E-03']);
    assert.ok(!out.affectedBuildings.some((b) => b.id === 'B-8'));
    assert.ok(!out.blastRadius.starved.includes('B-8'));
    assert.deepEqual(out.blastRadius.preExistingStarved, ['B-8']);
  });

  test('9.4 simultaneous faults on both feeds of B-3 starve it', () => {
    const out = analyze(['E-18', 'E-07']);
    assert.equal(out.status, 'multiple_faults');
    assert.deepEqual(out.rootCauseReport.map((r) => r.rootCauseId), ['E-07', 'E-18']);
    assert.deepEqual(out.affectedBuildings, [
      { id: 'B-3', name: 'Science Lab', critical: false, starved: true },
    ]);
    assert.deepEqual(out.blastRadius.starved, ['B-3']);
    assert.deepEqual(out.blastRadius.criticalStarved, []);
    assert.equal(out.blastRadius.affectedCount, 1);
    assert.equal(out.blastRadius.affectedBranchCount, 3);
    assert.equal(out.recommendedValves.length, 2);

    // Either single fault alone leaves B-3 supplied through its other feed.
    assert.deepEqual(analyze(['E-07']).blastRadius.starved, []);
    assert.deepEqual(analyze(['E-18']).blastRadius.starved, []);
  });

  test('9.4 Fault_Output survives a JSON round trip unchanged', () => {
    const cases = [[], ['E-03'], ['E-12', 'E-08'], ['E-06', 'E-05'], ['E-19'], ['E-18', 'E-07']];
    for (const edges of cases) {
      const out = analyze(edges);
      assert.deepEqual(JSON.parse(JSON.stringify(out)), out, edges.join(','));
    }
    const withRejects = fd.analyzeFaults(sample(), [rep('R1', 'E-07'), rep('R2', 'E-99'), { reportId: 'R3' }]);
    assert.deepEqual(JSON.parse(JSON.stringify(withRejects)), withRejects);
  });

  test('9.4 identical input gives identical output regardless of report order', () => {
    const reports = [rep('R1', 'E-12'), rep('R2', 'E-04', 10), rep('R3', 'E-18', 20), rep('R4', 'E-07', 30)];
    const first = fd.analyzeFaults(sample(), reports);
    assert.deepEqual(fd.analyzeFaults(sample(), reports), first);
    assert.deepEqual(fd.analyzeFaults(sample(), [...reports].reverse()), first);
    assert.equal(JSON.stringify(fd.analyzeFaults(sample(), reports)), JSON.stringify(first));
  });

  test('9.4 every output array is sorted by id', () => {
    const out = analyze(['E-12', 'E-04', 'E-18', 'E-07', 'E-06']);
    assert.ok(isSortedBy(out.rootCauseReport, (r) => r.rootCauseId));
    assert.ok(isSortedBy(out.faultLocationReport, (r) => r.edgeId));
    assert.ok(isSortedBy(out.affectedBuildings, (b) => b.id));
    assert.ok(isSortedBy(out.recommendedValves, (v) => v.rootCauseId));
    assert.ok(isSortedBy(out.faultRecords, (r) => r.faultId));
    assert.ok(isSortedBy(out.blastRadius.starved, (x) => x));
    for (const r of out.rootCauseReport) assert.ok(isSortedBy(r.symptoms, (x) => x));
    for (const l of out.faultLocationReport) assert.ok(isSortedBy(l.branchEdges, (x) => x));
    assert.ok(out.rootCauseReport.length >= 3);
  });

  test('9.4 formatReport returns non-empty text containing the root cause id', () => {
    const out = analyze(['E-12', 'E-08']);
    const text = fd.formatReport(out);
    assert.equal(typeof text, 'string');
    assert.ok(text.length > 0);
    assert.ok(text.includes('E-08'));
    assert.ok(text.includes('E-12'));
    assert.ok(text.includes('multiple_faults'));

    const none = fd.formatReport(analyze([]));
    assert.equal(typeof none, 'string');
    assert.ok(none.includes('no_fault'));
  });
}

// ===== 9.5 Smoke =====
// Requirements 8.1, 8.3, 8.4, 8.5
{
  const SMOKE_FILES = [
    'graph_engine.js',
    'fault_detection.js',
    'deduplication.js',
    'blast_radius.js',
    'valve_recommendation.js',
    'campus_network.json',
    'test_cases.js',
    'package.json',
    'README.md',
  ];
  const SMOKE_MODULES = [
    'graph_engine.js',
    'fault_detection.js',
    'deduplication.js',
    'blast_radius.js',
    'valve_recommendation.js',
  ];
  const readPackageJson = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));

  test('9.5 required project files exist', () => {
    for (const file of SMOKE_FILES) {
      assert.ok(fs.existsSync(path.join(__dirname, file)), `missing ${file}`);
    }
  });

  test('9.5 package.json test script runs test_cases.js', () => {
    const pkg = readPackageJson();
    assert.ok(pkg.scripts, 'package.json has no scripts');
    assert.equal(typeof pkg.scripts.test, 'string');
    assert.ok(pkg.scripts.test.includes('test_cases.js'));
  });

  test('9.5 package.json declares no runtime dependencies', () => {
    const deps = readPackageJson().dependencies;
    assert.ok(deps === undefined || Object.keys(deps).length === 0, 'dependencies must be empty or absent');
  });

  test('9.5 every engine module can be required', () => {
    for (const file of SMOKE_MODULES) {
      assert.doesNotThrow(() => require(path.join(__dirname, file)), `require ${file}`);
      assert.equal(typeof require(path.join(__dirname, file)), 'object', file);
    }
  });
}
