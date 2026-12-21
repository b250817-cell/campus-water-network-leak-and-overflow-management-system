# Design Document

## Overview

The Campus Water Fault Engine is a dependency-light Node.js library (CommonJS, Node 18+) made of five modules and a sample dataset. It loads a Network_Schema JSON document into a directed graph, traces faults to root causes, removes duplicate fault reports, computes blast radius and starved buildings, and recommends the least disruptive isolation valve.

Key decisions:

1. **Single reachability primitive.** Starved buildings, valve impact, and candidate valve checks all use one function: `reachableFromSources(graph, {removedEdges, closedValves})`. Every higher-level result is derived from it, which keeps the modules consistent and easy to test against a reference model.
2. **Flow edges are directed.** Edge `from -> to` is the flow direction. Cycles are tolerated everywhere; traversals use a visited set.
3. **LCA runs on a supply tree, not on the raw graph.** `buildSupplyTree` picks one primary feed per node (the first incoming Edge by sorted `id` whose source is reachable from a source node via BFS depth order). Nodes with extra incoming Edges are returned as `redundantFeeds`. LCA uses binary lifting over depth and parent arrays.
4. **Valve closure semantics.** A closed valve Node blocks traversal through it. A valve with Edge_Status `closed` on an adjacent Edge is equivalent. A faulty Edge blocks flow for supply calculations.
5. **Deduplication is gap-based and order independent.** Reports are validated, de-duplicated by `reportId`, sorted by `(timestamp, reportId)`, then grouped per `edgeId`. A new Fault_Record starts when the gap to the previous report on that edge exceeds the Time_Window.
6. **Determinism.** All output arrays are sorted by `id`. Fault IDs are derived deterministically as `F-` plus the first 12 hex characters of a SHA-256 over `edgeId|firstSeenISO` using `node:crypto`.
7. **Only built-in modules.** `node:test`, `node:assert/strict`, `node:fs`, `node:crypto`. The only dev dependency is `fast-check` for property-based tests. Example-based tests run with built-ins alone.

## Architecture

```mermaid
flowchart LR
    JSON[campus_network.json] --> GE[graph_engine.js<br/>load, validate, BFS, DFS, LCA, reachability]
    REPORTS[Fault reports] --> DD[deduplication.js]
    GE --> FD[fault_detection.js<br/>root cause, location, status, Fault_Output]
    DD --> FD
    GE --> BR[blast_radius.js]
    FD --> BR
    BR --> VR[valve_recommendation.js]
    GE --> VR
    FD --> OUT[Fault_Output JSON]
    BR --> OUT
    VR --> OUT
    TESTS[test_cases.js] -.-> GE
    TESTS -.-> DD
    TESTS -.-> FD
    TESTS -.-> BR
    TESTS -.-> VR
```

Module dependency order: `graph_engine` has no internal dependencies. `deduplication` depends on `graph_engine` only for the optional branch merge. `blast_radius` depends on `graph_engine`. `valve_recommendation` depends on `graph_engine` and `blast_radius`. `fault_detection` is the orchestrator and depends on all of them.

## Components and Interfaces

### graph_engine.js

```js
loadNetwork(pathOrObject)        // -> NetworkGraph; throws NetworkSchemaError
validateNetwork(doc)             // -> void; throws NetworkSchemaError
createGraph(doc)                 // -> NetworkGraph
class NetworkGraph {
  nodes: Map<id, Node>; edges: Map<id, Edge>
  out: Map<id, Edge[]>; in: Map<id, Edge[]>   // adjacency sorted by edge id
  getNode(id); getEdge(id)
  sources(); buildings()                        // arrays of Node, sorted by id
  bfs(startId, opts)                            // -> string[] node ids
  dfs(startId, opts)                            // -> string[] node ids (iterative)
  downstreamEdges(edgeId)                       // -> Set<edgeId> (Pipeline_Branch edges, includes edgeId)
  downstreamNodes(edgeId)                       // -> Set<nodeId> (nodes reached via the edge)
  reachableFromSources(opts)                    // -> Set<nodeId>
  buildSupplyTree()                             // -> SupplyTree
}
// opts: { direction: 'downstream'|'upstream', skipClosed: boolean,
//         removedEdges: Set<id>, closedValves: Set<id> }
class SupplyTree { parent, depth, redundantFeeds; lca(a, b) /* string|null */; lcaMany(ids) }
```

`skipClosed` skips Edges with status `closed` or `faulty` and valve Nodes whose state is `closed`. `removedEdges` and `closedValves` apply what-if changes without mutating the graph.

### deduplication.js

```js
deduplicateReports(reports, { windowSeconds = 300, graph = null, mergeBranches = false })
// -> { records: FaultRecord[], rejected: {report, reason}[], alerts: Alert[] }
```

When `mergeBranches` is true, a report on an Edge that lies in the Pipeline_Branch of an Edge with a record open within the Time_Window joins that record. The upstream Edge becomes the record's `edgeId`.

### fault_detection.js

```js
detectFaults(graph, faultyEdgeIds)      // -> { rootCauses, symptoms, branches, unreachable, lca }
analyzeFaults(graph, reports, options)  // -> FaultOutput (full pipeline)
```

`analyzeFaults` runs deduplication, derives faulty Edge ids from the Fault_Records, calls `detectFaults`, then `blast_radius` and `valve_recommendation`, and assembles the Fault_Output.

Root-cause rule: a faulty Edge is a Root_Cause if no other faulty Edge is an ancestor of it (it is not inside the downstream closure of another faulty Edge). Otherwise it is a symptom and `rootCauseId` is the nearest faulty ancestor Edge that is itself a Root_Cause.

### blast_radius.js

```js
computeBlastRadius(graph, faultyEdgeIds, { closedValves })
// -> { affectedBuildings, starvedBuildings, criticalStarved, affectedBranchEdges,
//      affectedBranchCount, preExistingStarved }
valveClosureImpact(graph, valveId, faultyEdgeIds)
// -> { valveId, additionalStarved, criticalAffected, branchEdgesLost, totalStarved }
```

Starved buildings are `buildings \ reachableFromSources({removedEdges: faulty, closedValves})`, minus `preExistingStarved` (buildings unreachable with no faults and no closures). Affected buildings are building Nodes in the union of downstream closures of faulty Edges.

### valve_recommendation.js

```js
findCandidateValves(graph, rootCauseEdgeId)   // -> valveId[] sorted
recommendValves(graph, rootCauses, faultyEdgeIds)
// -> [{ rootCauseId, recommendedValve|null, reason, candidates: Impact[] }]
```

A candidate valve is an open valve Node `v` such that closing `v` (with the other faults removed) makes the faulty Edge's `from` Node unreachable from every source, or `v` lies upstream of the faulty Edge on all source paths. Both conditions reduce to: after closing `v`, the faulty Edge is not reachable from any source. This is computed with `reachableFromSources`. Candidates are scored by `additionalStarved.length`, then `criticalAffected.length`, then `valveId` ascending.

### Fault_Output shape

```json
{
  "status": "fault_detected",
  "rootCauseReport": [{ "rootCauseId": "E-07", "symptoms": ["E-09"], "sharedUpstreamNode": "V-02" }],
  "faultLocationReport": [{ "edgeId": "E-07", "from": "Tank A", "to": "Block C", "branchEdges": ["E-07","E-09"] }],
  "affectedBuildings": [{ "id": "B-03", "name": "Library", "critical": false, "starved": true }],
  "blastRadius": { "affectedCount": 2, "starved": ["B-03"], "criticalStarved": [], "affectedBranchCount": 2 },
  "recommendedValves": [{ "rootCauseId": "E-07", "valveId": "V-02", "reason": "min_disruption", "additionalStarved": [] }],
  "faultRecords": [{ "faultId": "F-ab12...", "edgeId": "E-07", "reportCount": 3 }]
}
```

## Data Models

### Network_Schema (`campus_network.json`)

```json
{
  "schemaVersion": "1.0",
  "name": "Sample Campus",
  "nodes": [
    { "id": "SRC-1", "type": "source", "name": "City Main", "properties": {} },
    { "id": "T-1", "type": "tank", "name": "North Tank", "properties": { "capacityLiters": 50000, "levelPercent": 80 } },
    { "id": "V-1", "type": "valve", "name": "North Valve", "properties": { "state": "open" } },
    { "id": "B-1", "type": "building", "name": "Hospital", "properties": { "critical": true, "block": "North" } }
  ],
  "edges": [
    { "id": "E-1", "from": "SRC-1", "to": "T-1", "status": "ok", "type": "pipe",
      "properties": { "diameterMm": 200, "lengthM": 120 } }
  ]
}
```

Allowed node `type`: `source`, `tank`, `valve`, `junction`, `building`, `block`. Allowed edge `status`: `ok`, `faulty`, `closed`. Allowed edge `type`: `pipe`, `main`, `branch`. Valve `state`: `open`, `closed`.

The sample dataset contains 2 sources, 2 tanks, 6 valves, 3 junctions, and 8 buildings or blocks. It includes one redundant feed (a building with two supply paths), one critical building (hospital), and one disconnected sub-network (an unconnected annex pipe) to exercise the disconnected-pipeline cases.

### FaultRecord

```json
{ "faultId": "F-<12 hex>", "edgeId": "E-07", "firstSeen": "ISO-8601", "lastSeen": "ISO-8601",
  "reportCount": 3, "reportIds": ["R1","R2","R3"] }
```

## Error Handling

| Condition | Behavior |
|---|---|
| Duplicate id, dangling edge reference, invalid type/status/state | `NetworkSchemaError` naming the offending id |
| Unknown traversal start id, unknown faulty Edge id, non-valve id | `RangeError` naming the id |
| Invalid report (missing fields, bad timestamp) | Report goes to `rejected` with a reason. No exception |
| No isolating valve | `recommendedValve: null`, `reason: 'no_isolating_valve'` |
| Edge already isolated | `recommendedValve: null`, `reason: 'already_isolated'` |
| LCA node outside the supply tree | `null` |
| Invalid `windowSeconds` (negative or non-number) | `RangeError` |

## Testing Strategy

Runner: `node --test test_cases.js` through `npm test`, using `node:test` and `node:assert/strict`.

- **Property-based tests** use `fast-check` (dev dependency), at least 100 runs per property. Generators produce random small DAGs with sources, valves, tanks, buildings, optional cross-feeds and cycles, random Edge statuses, and random report lists. Each property test carries the tag comment `Feature: campus-water-fault-engine, Property N: <title>`.
- **Example tests** cover the sample dataset: graph creation, schema fields, defaults, the branch merge option, already-isolated and no-isolating-valve cases, the two simultaneous faults scenario, and the disconnected annex.
- **Smoke tests** check file presence, the `npm test` script, and that `package.json` has no runtime dependencies.
- **Reference models** in the test file re-implement reachability naively (fixed-point iteration over edges) so engine results are compared with an independent implementation.

## Correctness Properties

A property is a universal statement that must hold for all valid inputs.

### Property 1: Schema validation accepts valid and rejects invalid networks

*For any* generated network, the loader accepts it when all ids are unique and all Edge endpoints exist, and rejects it with an error naming the offending id when a duplicate id or dangling reference is injected.

**Validates: Requirements 1.3, 1.8, 1.9**

### Property 2: Graph construction preserves schema counts

*For any* valid Network_Schema, the created Network_Graph has exactly one vertex per Node and one directed Edge per schema Edge, with matching endpoints.

**Validates: Requirements 2.1**

### Property 3: Traversals visit each reachable node exactly once

*For any* graph (including graphs with cycles) and any start Node, BFS and DFS each return a list without duplicates whose set equals the reachable set, and BFS output has non-decreasing hop distance.

**Validates: Requirements 2.2, 2.3, 2.7**

### Property 4: Direction and closed-edge filtering match a reference model

*For any* graph, start Node, direction, and `skipClosed` setting, the traversal result set equals the result of a naive fixed-point reachability model, where `upstream` equals `downstream` on the reversed graph.

**Validates: Requirements 2.4, 2.8**

### Property 5: Pipeline branch equals downstream closure

*For any* graph and faulty Edge, the Pipeline_Branch Edge set equals the Edge itself plus every Edge reachable downstream from its `to` Node, and the affected branch count for a fault set equals the size of the union of these sets.

**Validates: Requirements 3.1, 5.4**

### Property 6: Root cause classification

*For any* graph and set of faulty Edges, the Root_Causes are exactly the faulty Edges that have no other faulty Edge upstream, and every symptom reports a Root_Cause that is an upstream ancestor of it.

**Validates: Requirements 3.2, 3.3, 3.4**

### Property 7: LCA correctness on the supply tree

*For any* supply tree and any two tree Nodes, `lca(a, b)` is an ancestor of both, no child of it is a common ancestor, and the result equals a naive ancestor-set intersection. Every Node with more than one incoming Edge is listed as a redundant feed.

**Validates: Requirements 3.5, 3.6**

### Property 8: Disconnected nodes are unreachable and not blamed

*For any* graph, every Node not reachable from any source is reported as unreachable, is absent from every Root_Cause attribution, and is excluded from the fault-caused starved set.

**Validates: Requirements 3.9, 5.9**

### Property 9: Deduplication groups by edge and time gap

*For any* list of valid reports and any Time_Window, the Fault_Records match a gap-based reference grouping: reports on the same `edgeId` with consecutive gaps within the window share a record, different `edgeId` values never share a record, `faultId` values are unique, `reportCount` equals the number of `reportIds`, and the alert count equals the record count.

**Validates: Requirements 4.2, 4.3, 4.4, 4.5, 4.8**

### Property 10: Deduplication is order independent and idempotent

*For any* report list, any permutation of it yields identical Fault_Records, and processing the list concatenated with itself yields the same Fault_Records as processing it once.

**Validates: Requirements 4.6, 4.7**

### Property 11: Invalid reports are rejected, never recorded

*For any* report list mixed with reports having a missing `edgeId`, missing `reportId`, or unparsable timestamp, every invalid report appears in `rejected` with a reason and in no Fault_Record, and the valid reports produce the same records as without the invalid ones.

**Validates: Requirements 4.10**

### Property 12: Blast radius matches a reachability reference model

*For any* graph and fault set, the affected buildings equal the building Nodes in the downstream closure of the faulty Edges, the starved set equals the buildings not reachable from any source after removing faulty Edges (minus pre-existing starved), the starved set is a subset of the affected set, and the critical list equals the starved set filtered by `critical`.

**Validates: Requirements 5.1, 5.2, 5.5**

### Property 13: Valve closure impact is monotonic and non-mutating

*For any* graph, fault set, and valve, the total starved set after closing the valve is a superset of the starved set without it, the additional starved set equals their difference, and the graph is deeply equal before and after the computation.

**Validates: Requirements 5.6, 5.7**

### Property 14: Candidate valves isolate the fault

*For any* graph and root-cause Edge, every candidate valve is an open valve such that closing it makes the faulty Edge unreachable from every source.

**Validates: Requirements 6.1**

### Property 15: Recommended valve is minimal and preserves supply

*For any* graph and root cause with at least one candidate, the recommended valve has the minimum additional starved count among candidates, ties are broken by fewer critical buildings and then by smaller `id`, and every building that was supplied before the valve closure and is not downstream of the valve keeps its supply after closure.

**Validates: Requirements 6.2, 6.3, 6.4, 6.5**

### Property 16: One recommendation per root cause

*For any* graph and fault set, the number of valve recommendations equals the number of Root_Causes, one per Root_Cause id.

**Validates: Requirements 6.7**

### Property 17: Output completeness and status

*For any* graph and report list, the Fault_Output contains all six sections, and `status` is `no_fault` for zero records, `fault_detected` for exactly one Root_Cause, and `multiple_faults` for two or more.

**Validates: Requirements 7.1, 7.3, 7.4**

### Property 18: Output round trip and determinism

*For any* graph and report list, `JSON.parse(JSON.stringify(output))` is deeply equal to `output`, two runs on identical input produce deeply equal output, and every output array is sorted by `id`.

**Validates: Requirements 7.6, 7.7**

## Requirement Coverage Notes (non-property)

- Schema shape and sample data (1.1, 1.2, 1.4 to 1.7): example tests on `campus_network.json`. Invalid type/status (1.10) and unknown ids (2.6, 3.8, 5.8): edge-case example tests.
- 3.7 (LCA null outside tree), 6.6 (`no_isolating_valve`), 6.8 (`already_isolated`), 7.2 (`no_fault`): edge-case example tests.
- 2.5, 4.1, 4.9, 5.3, 7.5: example tests on the sample network.
- 8.1 to 8.5: smoke tests. 8.2 and 8.6 are satisfied by the project structure and by the test file content.
