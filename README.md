# Campus Water Fault Engine

A dependency-light Node.js (CommonJS, Node 18+) library that models a campus water network as a directed graph. It does the following:

- traces reported pipe faults to root causes
- collapses duplicate fault reports
- computes the blast radius (affected and starved buildings)
- recommends the isolation valve that causes the least extra disruption

Runtime code uses only Node built-ins (`node:fs`, `node:path`, `node:crypto`). The only dev dependency is `fast-check`, used for property-based tests.

## Files

| File | Purpose |
|---|---|
| `graph_engine.js` | Schema validation, loading, graph, BFS/DFS, reachability, supply tree and LCA |
| `deduplication.js` | Fault report deduplication |
| `blast_radius.js` | Affected and starved buildings, valve closure impact |
| `valve_recommendation.js` | Candidate valves and the recommended valve |
| `fault_detection.js` | Root-cause detection and the full pipeline (`analyzeFaults`) |
| `campus_network.json` | Sample campus dataset |
| `test_cases.js` | Test suite |

## Network schema (`campus_network.json`)

```json
{
  "schemaVersion": "1.0",
  "name": "Sample Campus",
  "nodes": [ { "id": "V-1", "type": "valve", "name": "North Tank Outlet Valve", "properties": { "state": "open" } } ],
  "edges": [ { "id": "E-02", "from": "T-1", "to": "V-1", "status": "ok", "type": "main",
               "properties": { "diameterMm": 250, "lengthM": 40 } } ]
}
```

The top level has `nodes` and `edges` arrays. `schemaVersion` and `name` are optional metadata.

**Node** fields: `id`, `type`, `name`, `properties`.

| `type` | Required `properties` |
|---|---|
| `source` | none |
| `tank` | `capacityLiters` (number); the sample also has `levelPercent` |
| `valve` | `state`: `open` or `closed` |
| `junction` | none |
| `building`, `block` | `critical` (boolean); the sample also has `block` (zone name) |

**Edge** fields: `id`, `from`, `to`, `status`, `type`, `properties`. Flow runs from `from` to `to`.

- `status`: `ok`, `faulty`, or `closed`.
- `type`: `pipe`, `main`, or `branch`.
- `properties`: an object. The sample uses `diameterMm` and `lengthM`.

All ids must be unique across nodes and edges together. Every edge endpoint must exist. Violations throw `NetworkSchemaError`, which names the offending id. Dangling edges also set `missingId`.

## Sample dataset

2 sources, 2 tanks, 6 valves, 3 junctions, 5 buildings and 3 blocks (21 nodes), plus 19 edges.

- **North system:** `SRC-1` → `T-1` → `V-1` → `J-1`. `J-1` feeds:
  - `B-1` Hospital (critical) through `E-04`
  - `V-3` → `B-2` Library
  - `V-4` → `B-3` Science Lab
  - `B-7` Admin Block through `E-16`
- **South system:** `SRC-2` → `T-2` → `V-2` → `J-2`. `J-2` feeds:
  - `B-4` Cafeteria through `E-12`
  - `V-5` → `B-5` Dormitory → `B-6` Sports Block (`E-15`, a building-to-block edge)
  - `V-6` → `B-3` Science Lab (`E-17`, `E-18`)
- **Redundant feed:** `B-3` has two supply paths, `V-4` (north) and `V-6` (south). Losing one does not starve it.
- **Disconnected annex:** `J-3` → `B-8` Annex Block (`E-19`). No source reaches `J-3`, so `B-8` is pre-existing starved.
- **Critical building:** only `B-1` Hospital.

## API

### `graph_engine.js`

- `loadNetwork(pathOrObject)` returns a `NetworkGraph`. It accepts a file path or a parsed object, and throws `NetworkSchemaError` for unreadable files, bad JSON, or an invalid schema.
- `validateNetwork(doc)` returns nothing and throws `NetworkSchemaError` on invalid input.
- `createGraph(doc)` validates, then builds the graph.
- Exported constants: `NODE_TYPES`, `EDGE_STATUSES`, `EDGE_TYPES`, `VALVE_STATES`. Exported classes: `NetworkSchemaError`, `NetworkGraph`, `SupplyTree`.

`NetworkGraph` has the maps `nodes`, `edges`, `out`, and `in`. The adjacency lists are sorted by edge id. Its methods:

- `getNode(id)` and `getEdge(id)` throw `RangeError` for unknown ids.
- `sources()` and `buildings()` return nodes sorted by id. `buildings()` includes both `building` and `block` types.
- `bfs(startId, opts)` and `dfs(startId, opts)` return node ids, each reachable node once. DFS is iterative.
- `downstreamEdges(edgeId)` returns a `Set` of edge ids: the Pipeline_Branch, including the edge itself.
- `downstreamNodes(edgeId)` returns a `Set` of node ids: the edge's `to` node and everything downstream.
- `reachableFromSources(opts)` returns a `Set` of node ids found by multi-source downstream BFS.
- `buildSupplyTree()` returns a `SupplyTree`.

Traversal `opts`:

- `direction`: `'downstream'` (default) or `'upstream'`.
- `skipClosed`: skips edges with status `closed` or `faulty`, and blocks valves whose state is `closed`.
- `removedEdges`: a `Set` of edge ids treated as absent.
- `closedValves`: a `Set` of valve ids treated as closed.

A blocked valve appears in the result, but traversal does not continue through it.

`SupplyTree` has the fields `parent`, `depth`, and `redundantFeeds` (nodes with more than one incoming edge). Its methods:

- `has(id)`
- `lca(a, b)` returns a node id, or `null` if either node is outside the tree.
- `lcaMany(ids)` returns a node id, or `null` for an empty list or any node outside the tree.

### `deduplication.js`

`deduplicateReports(reports, { windowSeconds = 300, graph = null, mergeBranches = false })` returns `{ records, rejected, alerts }`.

- A report is `{ reportId, edgeId, timestamp }`. The timestamp may be an ISO string, a `Date`, or epoch milliseconds.
- A record is `{ faultId, edgeId, firstSeen, lastSeen, reportCount, reportIds }`.
- `rejected` holds `{ report, reason }` entries for reports with a missing id or an unparsable timestamp.
- `alerts` has one entry per record.
- A negative or non-numeric `windowSeconds` throws `RangeError`.
- Also exported: `DEFAULT_WINDOW_SECONDS`.

### `blast_radius.js`

- `computeBlastRadius(graph, faultyEdgeIds, { closedValves })` returns `{ affectedBuildings, starvedBuildings, criticalStarved, affectedBranchEdges, affectedBranchCount, preExistingStarved }`. All arrays are sorted by id. An unknown edge id throws `RangeError`.
- `valveClosureImpact(graph, valveId, faultyEdgeIds)` returns `{ valveId, additionalStarved, criticalAffected, branchEdgesLost, totalStarved }`. It does not modify the graph. A non-valve id throws `RangeError`.
- Also exported: `starvedSet`, `preExistingStarvedSet`.

### `valve_recommendation.js`

- `findCandidateValves(graph, rootCauseEdgeId, { otherFaults })` returns sorted valve ids.
- `isAlreadyIsolated(graph, edgeId, otherFaults)` returns a boolean.
- `recommendValves(graph, rootCauses, faultyEdgeIds)` returns one entry per root cause: `{ rootCauseId, recommendedValve, reason, additionalStarved, candidates }`.
  - `reason` is `min_disruption`, `no_isolating_valve`, or `already_isolated`.
  - `recommendedValve` is `null` for the last two reasons.

### `fault_detection.js`

- `detectFaults(graph, faultyEdgeIds)` returns `{ rootCauses, symptoms: [{edgeId, rootCauseId}], branches, unreachable, lca }`. An unknown edge id throws `RangeError`.
- `analyzeFaults(graph, reports, { windowSeconds, mergeBranches })` runs the full pipeline and returns the Fault_Output (see the example below).
  - Reports naming an edge that is not in the graph go to `rejectedReports` with the reason `unknown_edge`.
  - `status` is `no_fault` (no records), `fault_detected` (one root cause), or `multiple_faults` (two or more).
- `formatReport(output)` returns a plain-text summary.

## Running

```
npm install
npm test
```

`npm test` runs `node --test test_cases.js`. `npm install` is needed only for `fast-check`.

**Note:** the author has not yet executed the tests, so their status is unverified.

## Algorithm notes

- **BFS/DFS:** both use a visited set, so cycles terminate and each node is returned once. BFS returns nodes in non-decreasing hop distance.
- **Reachability:** one primitive, `reachableFromSources`, backs starved-building detection, valve impact, and candidate valve checks. What-if changes (`removedEdges`, `closedValves`) are passed as options, and the graph is never mutated.
- **Supply tree and LCA:**
  - A BFS from all sources assigns depths.
  - Each node's primary parent is the `from` node of its first incoming edge, in edge-id order, that has a smaller depth.
  - Nodes with more than one incoming edge are listed in `redundantFeeds`.
  - LCA uses binary lifting over depth and parent tables.
  - Nodes outside the tree return `null`.
- **Root cause:** a faulty edge is a symptom if another faulty edge is upstream of it. Otherwise it is a root cause. A symptom reports the nearest root cause by edge-hop distance, with ties broken by smaller id. In a cycle of faulty edges, the smallest id stays a root cause.
- **Deduplication:**
  - Reports are validated, deduplicated by `reportId`, and sorted by `(timestamp, reportId)`.
  - They are grouped per `edgeId`. A new record starts when the gap to the previous report on that edge exceeds the window.
  - The result is independent of input order.
  - `faultId` is `F-` plus the first 12 hex characters of SHA-256 over `edgeId|firstSeenISO`.
  - With `mergeBranches`, records on edges in the same branch within the window merge. The most-upstream edge becomes the record's `edgeId`.
- **Blast radius:**
  - *Affected* buildings are those in the downstream closure of the faulty edges.
  - *Starved* buildings are those with no open, non-faulty path from any source, minus the pre-existing starved ones.
  - The baseline honours statuses already stored in the data, so edges marked `faulty` or `closed` in the data count as pre-existing.
  - A building with an alternate path is affected but not starved.
  - The affected branch count is the size of the union of the downstream edge sets, including the faulty edges.
- **Valve scoring:**
  - Candidates are open valves whose closure cuts the root-cause edge's `from` node off from every source.
  - Each candidate is scored by the buildings it newly starves (`additionalStarved`), computed against all faults.
  - Ranking is by fewest additional starved buildings, then fewest critical ones, then smallest valve id.

## Worked example (illustrative)

The output below was derived by reasoning from `campus_network.json` and the code. It was not produced by running the code. The `faultId` hash is a placeholder.

```js
const { loadNetwork } = require('./graph_engine');
const { analyzeFaults, formatReport } = require('./fault_detection');

const graph = loadNetwork('./campus_network.json');
const output = analyzeFaults(graph, [
  { reportId: 'R1', edgeId: 'E-07', timestamp: '2024-05-01T10:00:00Z' },
  { reportId: 'R2', edgeId: 'E-07', timestamp: '2024-05-01T10:02:00Z' }, // within 300 s, same fault
]);
console.log(JSON.stringify(output, null, 2));
console.log(formatReport(output));
```

The two reports on `E-07` (`J-1` → `V-4`) fall within the 300 s window and become one fault. The fault cuts off `V-4` and `B-3`. `B-3` is still supplied through `V-6` from the south, so it is affected but not starved. Closing `V-1` is the only valve that isolates `E-07`. It starves `B-1`, `B-2`, and `B-7`. The only candidate is returned even though it starves the Hospital. No other valve can isolate this edge, and the result lists the cost under `additionalStarved`.

```json
{
  "status": "fault_detected",
  "rootCauseReport": [
    { "rootCauseId": "E-07", "symptoms": [], "sharedUpstreamNode": "J-1" }
  ],
  "faultLocationReport": [
    { "edgeId": "E-07", "from": "North Junction", "to": "Lab Valve", "branchEdges": ["E-07", "E-08"] }
  ],
  "affectedBuildings": [
    { "id": "B-3", "name": "Science Lab", "critical": false, "starved": false }
  ],
  "blastRadius": {
    "affectedCount": 1,
    "starved": [],
    "criticalStarved": [],
    "affectedBranchCount": 2,
    "preExistingStarved": ["B-8"]
  },
  "recommendedValves": [
    { "rootCauseId": "E-07", "valveId": "V-1", "reason": "min_disruption",
      "additionalStarved": ["B-1", "B-2", "B-7"] }
  ],
  "faultRecords": [
    { "faultId": "F-<12 hex>", "edgeId": "E-07",
      "firstSeen": "2024-05-01T10:00:00.000Z", "lastSeen": "2024-05-01T10:02:00.000Z", "reportCount": 2 }
  ],
  "rejectedReports": []
}
```
