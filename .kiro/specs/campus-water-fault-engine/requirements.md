# Requirements Document

## Introduction

The Campus Water Fault Engine is a Node.js (JavaScript, CommonJS) library and test suite that models a campus water network as a directed graph, locates the root cause of reported pipeline faults, removes duplicate fault reports, calculates the blast radius of a fault, and recommends the valve whose closure isolates the fault with minimum disruption. It uses Node.js built-in modules wherever possible and ships with a sample campus dataset, documentation, and tests.

Assumptions made for this spec:
- Water flows from one or more source nodes (a water source or main supply) toward buildings. Edge direction is the direction of normal flow.
- The supply network is treated as a directed graph. LCA is applied to the supply tree obtained from the graph by a single-parent (primary feed) selection per node. Nodes with several feeds are reported as redundant feeds and are excluded from the LCA tree.
- A building is "starved" when no open, non-faulty path exists from any water source to that building.
- A building is "critical" when its `critical` property is true (for example a hospital or lab).
- The fault report input contains a report ID, an edge ID (pipeline branch), and an ISO-8601 timestamp.

## Glossary

- **Graph_Engine**: The module in `graph_engine.js` that builds the Network_Graph and provides BFS, DFS, and LCA.
- **Fault_Detector**: The module in `fault_detection.js` that performs root-cause tracing, locates faulty branches, and produces the Fault_Output.
- **Deduplicator**: The module in `deduplication.js` that groups fault reports into Fault_Records.
- **Blast_Radius_Analyzer**: The module in `blast_radius.js` that computes impact of faults and valve closures.
- **Valve_Recommender**: The module in `valve_recommendation.js` that selects the isolation valve.
- **Network_Schema**: The JSON structure stored in `campus_network.json` that describes the campus network.
- **Network_Graph**: The in-memory directed graph created by the Graph_Engine from a Network_Schema.
- **Node**: A graph vertex of type `source`, `tank`, `valve`, `junction`, `building`, or `block`.
- **Edge**: A directed pipeline connection between two Nodes, carrying a flow direction and a status.
- **Pipeline_Branch**: The subtree of the Network_Graph reachable downstream from an Edge, including that Edge.
- **Edge_Status**: One of `ok`, `faulty`, or `closed`.
- **Valve_State**: One of `open` or `closed`, held by a valve Node.
- **Fault_Report**: A record with `reportId`, `edgeId`, and `timestamp`.
- **Fault_Record**: A unique fault produced from one or more Fault_Reports on the same Edge within the Time_Window.
- **Time_Window**: A configurable duration in seconds within which reports on the same Edge are treated as one fault.
- **Root_Cause**: The most upstream faulty Edge that explains a set of faults on a path from a source.
- **Starved_Building**: A building or block with no open, non-faulty path from any source after faults and valve closures are applied.
- **Blast_Radius**: The set of Starved_Buildings, affected Pipeline_Branches, and critical buildings caused by a fault or a valve closure.
- **Fault_Output**: The combined report object containing root cause report, fault location report, affected buildings list, blast radius analysis, recommended valve, and fault detection status.

## Requirements

### Requirement 1: Network JSON Schema

**User Story:** As a campus facilities engineer, I want a structured JSON schema for the water network, so that every pipe, tank, valve, and building is described consistently.

#### Acceptance Criteria

1. THE Network_Schema SHALL define Nodes with the fields `id`, `type`, `name`, and `properties`.
2. THE Network_Schema SHALL define Edges with the fields `id`, `from`, `to`, `status`, `type`, and `properties`, where the direction from `from` to `to` is the flow direction.
3. THE Network_Schema SHALL assign every Node and every Edge an `id` that is unique across the whole document.
4. THE Network_Schema SHALL represent a valve Node with a Valve_State property.
5. THE Network_Schema SHALL represent a building or block Node with a `critical` boolean property.
6. THE Network_Schema SHALL represent a tank Node with a `capacityLiters` property.
7. THE Graph_Engine SHALL load a sample campus dataset from `campus_network.json` containing at least two sources, two tanks, four valves, and six buildings or blocks.
8. IF a Network_Schema contains a duplicate `id`, THEN THE Graph_Engine SHALL reject the document with an error that names the duplicate `id`.
9. IF an Edge references a Node `id` that does not exist, THEN THE Graph_Engine SHALL reject the document with an error that names the Edge `id` and the missing Node `id`.
10. IF a Node `type` or an Edge_Status is not in the allowed values, THEN THE Graph_Engine SHALL reject the document with an error that names the offending `id`.

### Requirement 2: Graph Creation and Traversal

**User Story:** As a developer, I want a graph created from the schema with BFS and DFS traversal, so that I can explore the network upstream and downstream.

#### Acceptance Criteria

1. WHEN a valid Network_Schema is provided, THE Graph_Engine SHALL create a Network_Graph with one vertex per Node and one directed Edge per schema Edge.
2. THE Graph_Engine SHALL provide a BFS traversal that returns each reachable Node `id` exactly once, ordered by non-decreasing hop distance from the start Node.
3. THE Graph_Engine SHALL provide a DFS traversal that returns each reachable Node `id` exactly once.
4. WHERE the direction option is `upstream`, THE Graph_Engine SHALL traverse Edges in reverse of the flow direction.
5. WHERE the direction option is `downstream`, THE Graph_Engine SHALL traverse Edges in the flow direction.
6. IF a traversal start `id` does not exist in the Network_Graph, THEN THE Graph_Engine SHALL throw an error that names the `id`.
7. WHEN a traversal visits a Network_Graph that contains a cycle, THE Graph_Engine SHALL terminate and return each reachable Node `id` exactly once.
8. WHERE a traversal filter option `skipClosed` is true, THE Graph_Engine SHALL not traverse Edges with Edge_Status `closed` or `faulty` and SHALL not traverse through valve Nodes whose Valve_State is `closed`.

### Requirement 3: Root-Cause Tracing and LCA

**User Story:** As a campus facilities engineer, I want the engine to trace faults to a root cause, so that I know which pipeline to repair first.

#### Acceptance Criteria

1. WHEN a set of faulty Edge `id` values is provided, THE Fault_Detector SHALL identify each faulty Pipeline_Branch as the Edge and every Node downstream of it.
2. WHEN a faulty Edge has no faulty Edge upstream of it on any path from a source, THE Fault_Detector SHALL classify that Edge as a Root_Cause.
3. WHEN a faulty Edge has a faulty Edge upstream of it on every path from a source, THE Fault_Detector SHALL classify that Edge as a downstream symptom of the upstream Root_Cause and SHALL report the Root_Cause `id`.
4. WHEN several faulty Edges are reported, THE Fault_Detector SHALL determine the Root_Cause for each faulty Edge independently, so that multiple simultaneous faults yield multiple Root_Causes.
5. WHEN two or more faulty Edges are reported within the same supply tree, THE Graph_Engine SHALL compute their Lowest Common Ancestor and THE Fault_Detector SHALL report it as the candidate shared upstream Node.
6. IF a Node has more than one incoming Edge, THEN THE Graph_Engine SHALL exclude its secondary feeds from the supply tree used for LCA and SHALL list the Node `id` as a redundant-feed Node.
7. IF an LCA query includes a Node that is not in the supply tree, THEN THE Graph_Engine SHALL return `null` for that query.
8. IF a faulty Edge `id` does not exist in the Network_Graph, THEN THE Fault_Detector SHALL throw an error that names the `id`.
9. WHEN a Node is disconnected from every source, THE Fault_Detector SHALL report the Node as unreachable and SHALL not attribute it to any Root_Cause.

### Requirement 4: Report Deduplication

**User Story:** As a campus operator, I want duplicate fault reports collapsed into unique faults, so that the same leak does not generate repeated alerts.

#### Acceptance Criteria

1. THE Deduplicator SHALL accept a configurable Time_Window in seconds with a default of 300.
2. WHEN two Fault_Reports have the same `edgeId` and their timestamps differ by no more than the Time_Window, THE Deduplicator SHALL place both Fault_Reports in the same Fault_Record.
3. WHEN two Fault_Reports have different `edgeId` values, THE Deduplicator SHALL place them in different Fault_Records.
4. WHEN a Fault_Report on an `edgeId` arrives later than the Time_Window after the most recent Fault_Report of the open Fault_Record for that `edgeId`, THE Deduplicator SHALL start a new Fault_Record.
5. THE Deduplicator SHALL give each Fault_Record a unique `faultId`, a first-seen timestamp, a last-seen timestamp, a report count, and the list of `reportId` values.
6. WHEN the same Fault_Report list is processed in any order, THE Deduplicator SHALL produce the same Fault_Records.
7. WHEN a Fault_Report with an already seen `reportId` is processed, THE Deduplicator SHALL count that report only once.
8. THE Deduplicator SHALL emit at most one alert per Fault_Record.
9. WHERE a Pipeline_Branch option is enabled, THE Deduplicator SHALL also merge a Fault_Report whose Edge lies downstream of another Edge with an open Fault_Record within the Time_Window into that Fault_Record.
10. IF a Fault_Report has a missing `edgeId`, a missing `reportId`, or an unparsable timestamp, THEN THE Deduplicator SHALL exclude it from Fault_Records and SHALL list it in a rejected-reports list with a reason.

### Requirement 5: Blast Radius and Starved Blocks

**User Story:** As a campus operator, I want to know how widely a fault spreads, so that I can prioritize response and notify affected users.

#### Acceptance Criteria

1. WHEN faults are provided, THE Blast_Radius_Analyzer SHALL compute the number of affected buildings as the count of building and block Nodes downstream of any faulty Edge.
2. WHEN faults are provided, THE Blast_Radius_Analyzer SHALL compute the Starved_Buildings as the buildings with no open, non-faulty path from any source.
3. WHEN a building downstream of a fault has an alternate open, non-faulty path from a source, THE Blast_Radius_Analyzer SHALL list that building as affected and not as a Starved_Building.
4. WHEN faults are provided, THE Blast_Radius_Analyzer SHALL compute the total number of affected Pipeline_Branches as the number of distinct Edges downstream of any faulty Edge, including the faulty Edges.
5. WHEN faults are provided, THE Blast_Radius_Analyzer SHALL list the critical buildings among the Starved_Buildings.
6. WHEN a valve Node `id` is provided, THE Blast_Radius_Analyzer SHALL compute the impact of closing that valve as the Starved_Buildings, critical buildings, and affected Pipeline_Branches that result from the closure, given the current faults.
7. WHEN a valve closure impact is computed, THE Blast_Radius_Analyzer SHALL not modify the Network_Graph.
8. IF a provided valve `id` is not a valve Node, THEN THE Blast_Radius_Analyzer SHALL throw an error that names the `id`.
9. WHERE a Node is disconnected from every source before any fault, THE Blast_Radius_Analyzer SHALL report it as pre-existing starved and SHALL exclude it from the fault-caused Blast_Radius.

### Requirement 6: Minimal-Impact Valve Recommendation

**User Story:** As a campus operator, I want a recommended valve to isolate a fault, so that I can stop the leak with minimum disruption.

#### Acceptance Criteria

1. WHEN faults are provided, THE Valve_Recommender SHALL identify candidate valves as open valve Nodes that lie on every source-to-fault path or that disconnect the faulty Edge from all sources when closed.
2. WHEN candidate valves are identified, THE Valve_Recommender SHALL compute for each candidate the buildings that lose supply because of the closure and that were not already starved by the fault.
3. WHEN candidate valves are scored, THE Valve_Recommender SHALL recommend the candidate with the fewest additional starved buildings.
4. WHEN two candidates have the same count of additional starved buildings, THE Valve_Recommender SHALL prefer the candidate with fewer critical buildings affected, and then the candidate with the lexicographically smaller `id`.
5. THE Valve_Recommender SHALL preserve supply to every building that has an open, non-faulty path from a source after the recommended valve is closed.
6. IF no valve isolates the fault, THEN THE Valve_Recommender SHALL return a recommendation of `null` with the reason `no_isolating_valve`.
7. WHEN several simultaneous faults are provided, THE Valve_Recommender SHALL return one recommendation per Root_Cause.
8. WHEN a faulty Edge is already isolated by a closed valve, THE Valve_Recommender SHALL return a recommendation of `null` with the reason `already_isolated`.

### Requirement 7: Consolidated Output

**User Story:** As a campus operator, I want one consolidated output, so that I can read the fault situation at a glance.

#### Acceptance Criteria

1. WHEN fault analysis completes, THE Fault_Detector SHALL produce a Fault_Output containing a root cause report, a fault location report, an affected buildings list, a blast radius analysis, a recommended valve, and a fault detection status.
2. THE Fault_Detector SHALL set the fault detection status to `no_fault` when there are no Fault_Records.
3. THE Fault_Detector SHALL set the fault detection status to `fault_detected` when there is exactly one Root_Cause.
4. THE Fault_Detector SHALL set the fault detection status to `multiple_faults` when there are two or more Root_Causes.
5. THE Fault_Detector SHALL set the fault location report to list, for each Root_Cause, the Edge `id`, its `from` and `to` Node names, and the Pipeline_Branch Edge ids.
6. WHEN the Fault_Output is serialized to JSON and parsed back, THE Fault_Detector SHALL yield an object deeply equal to the original Fault_Output.
7. THE Fault_Detector SHALL produce identical Fault_Output for identical inputs, with arrays sorted by `id`.

### Requirement 8: Project Structure and Testing

**User Story:** As a developer, I want the project laid out in known files with tests, so that I can run and extend it easily.

#### Acceptance Criteria

1. THE project SHALL contain the files `graph_engine.js`, `fault_detection.js`, `deduplication.js`, `blast_radius.js`, `valve_recommendation.js`, `campus_network.json`, `test_cases.js`, and `package.json` at the project root.
2. THE project SHALL implement all graph algorithms and fault-detection logic in JavaScript for Node.js.
3. THE project SHALL use Node.js built-in modules for runtime code and testing.
4. THE `package.json` SHALL define an `npm test` script that runs `test_cases.js`.
5. THE project SHALL include a README documenting the schema, the API of each module, and a worked example.
6. THE test suite SHALL include tests for graph creation, root-cause tracing, duplicate report detection, blast radius calculation, starved block identification, valve recommendation, multiple simultaneous faults, and disconnected pipelines.
