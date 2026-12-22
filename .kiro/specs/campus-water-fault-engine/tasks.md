# Implementation Plan: Campus Water Fault Engine

## Overview

Implement the engine in JavaScript (Node.js, CommonJS) at the workspace root. Build the graph primitives first, then deduplication, fault detection, blast radius, valve recommendation, and the orchestrator. Property tests use `fast-check` (dev dependency) with at least 100 runs each. Example tests use `node:test` and `node:assert/strict`.

## Tasks

- [x] 1. Scaffold the project and sample data
  - Create `package.json` with `"test": "node --test test_cases.js"`, no runtime dependencies, and `fast-check` as a dev dependency
  - Create `campus_network.json` with 2 sources, 2 tanks, 6 valves, 3 junctions, 8 buildings or blocks, one critical building, one redundant feed, and one disconnected annex pipe
  - Create `test_cases.js` skeleton with shared helpers: reference reachability model, random network generator, random report generator
  - _Requirements: 1.7, 8.1, 8.3, 8.4_

- [x] 2. Implement graph_engine.js
  - [x] 2.1 Implement schema validation and loading
    - Implement `NetworkSchemaError`, `validateNetwork`, `loadNetwork` with checks for unique ids, dangling Edge references, and allowed node types, edge statuses, and valve states
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 1.9, 1.10_
  - [x] 2.2 Implement NetworkGraph, traversal, and reachability
    - Implement `createGraph`, adjacency maps, `bfs`, `dfs` (iterative), `direction` and `skipClosed` options, `downstreamEdges`, `downstreamNodes`, `reachableFromSources` with `removedEdges` and `closedValves`
    - Throw `RangeError` for unknown start ids
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 2.8_
  - [x] 2.3 Implement the supply tree and LCA
    - Implement `buildSupplyTree` with single primary feed per node and `redundantFeeds`, binary-lifting `lca` and `lcaMany`, and `null` for nodes outside the tree
    - _Requirements: 3.5, 3.6, 3.7_
  - [ ]* 2.4 Write property test for schema validation
    - **Property 1: Schema validation accepts valid and rejects invalid networks**
    - **Validates: Requirements 1.3, 1.8, 1.9**
  - [ ]* 2.5 Write property test for graph construction
    - **Property 2: Graph construction preserves schema counts**
    - **Validates: Requirements 2.1**
  - [ ]* 2.6 Write property test for traversals
    - **Property 3: Traversals visit each reachable node exactly once**
    - **Validates: Requirements 2.2, 2.3, 2.7**
  - [ ]* 2.7 Write property test for direction and closed-edge filtering
    - **Property 4: Direction and closed-edge filtering match a reference model**
    - **Validates: Requirements 2.4, 2.8**
  - [ ]* 2.8 Write property test for LCA
    - **Property 7: LCA correctness on the supply tree**
    - **Validates: Requirements 3.5, 3.6**

- [x] 3. Checkpoint: graph engine
  - Run `npm test` and confirm graph engine tests pass. Ask the user if questions arise.

- [x] 4. Implement deduplication.js
  - [x] 4.1 Implement `deduplicateReports`
    - Validate reports, drop repeated `reportId`, sort by `(timestamp, reportId)`, group per `edgeId` by gap against `windowSeconds` (default 300), generate `faultId` with `node:crypto`, emit one alert per record, return `rejected` with reasons, and support `mergeBranches` with a graph
    - Throw `RangeError` for an invalid window
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.7, 4.8, 4.9, 4.10_
  - [ ]* 4.2 Write property test for grouping
    - **Property 9: Deduplication groups by edge and time gap**
    - **Validates: Requirements 4.2, 4.3, 4.4, 4.5, 4.8**
  - [ ]* 4.3 Write property test for order independence and idempotence
    - **Property 10: Deduplication is order independent and idempotent**
    - **Validates: Requirements 4.6, 4.7**
  - [ ]* 4.4 Write property test for invalid reports
    - **Property 11: Invalid reports are rejected, never recorded**
    - **Validates: Requirements 4.10**

- [x] 5. Implement fault_detection.js core
  - [x] 5.1 Implement `detectFaults`
    - Compute branches, Root_Causes, symptoms with `rootCauseId`, shared upstream node via `lcaMany`, and unreachable nodes; throw `RangeError` for unknown faulty Edge ids
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.8, 3.9_
  - [ ]* 5.2 Write property test for pipeline branch
    - **Property 5: Pipeline branch equals downstream closure**
    - **Validates: Requirements 3.1, 5.4**
  - [ ]* 5.3 Write property test for root cause classification
    - **Property 6: Root cause classification**
    - **Validates: Requirements 3.2, 3.3, 3.4**
  - [ ]* 5.4 Write property test for disconnected nodes
    - **Property 8: Disconnected nodes are unreachable and not blamed**
    - **Validates: Requirements 3.9, 5.9**

- [x] 6. Implement blast_radius.js
  - [x] 6.1 Implement `computeBlastRadius`
    - Compute affected buildings, starved buildings, critical starved, affected branch edges and count, and pre-existing starved using `reachableFromSources`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.9_
  - [x] 6.2 Implement `valveClosureImpact`
    - Compute additional starved, critical affected, and lost branch edges for a valve closure without mutating the graph; throw `RangeError` for non-valve ids
    - _Requirements: 5.6, 5.7, 5.8_
  - [ ]* 6.3 Write property test for blast radius
    - **Property 12: Blast radius matches a reachability reference model**
    - **Validates: Requirements 5.1, 5.2, 5.5**
  - [ ]* 6.4 Write property test for valve closure impact
    - **Property 13: Valve closure impact is monotonic and non-mutating**
    - **Validates: Requirements 5.6, 5.7**

- [x] 7. Implement valve_recommendation.js
  - [x] 7.1 Implement `findCandidateValves`
    - Return open valves whose closure makes the faulty Edge unreachable from every source
    - _Requirements: 6.1_
  - [x] 7.2 Implement `recommendValves`
    - Score candidates by additional starved, then critical affected, then `id`; return `no_isolating_valve` and `already_isolated` reasons; return one recommendation per Root_Cause
    - _Requirements: 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8_
  - [ ]* 7.3 Write property test for candidate valves
    - **Property 14: Candidate valves isolate the fault**
    - **Validates: Requirements 6.1**
  - [ ]* 7.4 Write property test for minimal recommendation
    - **Property 15: Recommended valve is minimal and preserves supply**
    - **Validates: Requirements 6.2, 6.3, 6.4, 6.5**
  - [ ]* 7.5 Write property test for one recommendation per root cause
    - **Property 16: One recommendation per root cause**
    - **Validates: Requirements 6.7**

- [x] 8. Implement the orchestrator in fault_detection.js
  - [x] 8.1 Implement `analyzeFaults`
    - Run deduplication, derive faulty Edges, call `detectFaults`, blast radius, and valve recommendation; assemble the Fault_Output with root cause report, fault location report (Edge id, from/to names, branch Edge ids), affected buildings, blast radius, recommended valves, and status; sort arrays by `id`
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.7_
  - [ ]* 8.2 Write property test for output completeness and status
    - **Property 17: Output completeness and status**
    - **Validates: Requirements 7.1, 7.3, 7.4**
  - [ ]* 8.3 Write property test for round trip and determinism
    - **Property 18: Output round trip and determinism**
    - **Validates: Requirements 7.6, 7.7**

- [x] 9. Write example-based tests in test_cases.js
  - [x] 9.1 Graph creation and schema tests
    - Sample dataset loads, node and edge fields, defaults, invalid type/status, unknown ids, BFS and DFS on the sample network
    - _Requirements: 1.1, 1.2, 1.4, 1.5, 1.6, 1.7, 1.10, 2.1, 2.5, 2.6, 8.6_
  - [x] 9.2 Root-cause and duplicate-report tests
    - Root cause with symptom, LCA null outside tree, default window 300, window boundary, branch merge option, invalid reports
    - _Requirements: 3.2, 3.3, 3.7, 3.8, 4.1, 4.2, 4.4, 4.9, 4.10, 8.6_
  - [x] 9.3 Blast radius, starved blocks, and valve recommendation tests
    - Starved block list, critical building affected, redundant feed not starved, valve closure impact, tie-break, `no_isolating_valve`, `already_isolated`, and non-valve id error
    - _Requirements: 5.1, 5.2, 5.3, 5.5, 5.6, 5.8, 6.3, 6.4, 6.6, 6.8, 8.6_
  - [x] 9.4 Multiple simultaneous faults and disconnected pipeline tests
    - Two independent Root_Causes yield `multiple_faults` and two recommendations; the disconnected annex is reported as unreachable and pre-existing starved; `no_fault` status for empty input; location report content
    - _Requirements: 3.4, 3.9, 5.9, 6.7, 7.2, 7.4, 7.5, 8.6_
  - [x] 9.5 Smoke tests
    - Required files exist, `npm test` script is defined, `package.json` has no runtime dependencies, README exists
    - _Requirements: 8.1, 8.3, 8.4, 8.5_

- [x] 10. Write README.md
  - Document the schema, the API of each module, the sample dataset, how to run tests, and a worked example with sample Fault_Output
  - _Requirements: 8.5_

- [x] 11. Final checkpoint
  - Run `npm test` and confirm all tests pass. Ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional property-based tests and can be skipped for a faster MVP. The example tests in task 9 are required because they cover the test categories you listed.
- Each property test references its design property and the requirements it validates.
- Tasks in the same wave touch different modules or independent test sections.

## Task Dependency Graph

```json
{
"waves": [
  { "id": 0, "tasks": ["1"] },
  { "id": 1, "tasks": ["2.1"] },
  { "id": 2, "tasks": ["2.2"] },
  { "id": 3, "tasks": ["2.3", "4.1", "5.1", "6.1"] },
  { "id": 4, "tasks": ["2.4", "2.5", "2.6", "2.7", "2.8", "6.2", "7.1"] },
  { "id": 5, "tasks": ["3", "4.2", "4.3", "4.4", "5.2", "5.3", "5.4", "6.3", "6.4", "7.2"] },
  { "id": 6, "tasks": ["7.3", "7.4", "7.5", "8.1"] },
  { "id": 7, "tasks": ["8.2", "8.3", "9.1", "9.2", "9.3", "9.4", "9.5", "10"] },
  { "id": 8, "tasks": ["11"] }
]
}
```
