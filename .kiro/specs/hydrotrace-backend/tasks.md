# Implementation Plan: HydroTrace Backend

## Overview

The backend is implemented in Python 3 with FastAPI, SQLAlchemy 2.x, SQLite, and Hypothesis for property tests. The plan builds foundations first (scaffolding, pure graph logic, seed data, graph adapter, live manager), then the REST modules, then the simulator, and ends with documentation and a full test run. Each service task wires its routes into `main.py` as part of its route subtask. Property tests are optional. Endpoint, scenario, and WebSocket example tests are required, because the goal is a backend whose endpoints are verified to work.

## Tasks

- [x] 1. Project scaffolding and application skeleton
  - [x] 1.1 Create the project structure and dependency files
    - Create the folders `routes`, `models`, `schemas`, `services`, `data`, and `tests`, each with an `__init__.py`.
    - Create `requirements.txt` (fastapi, uvicorn[standard], sqlalchemy, pydantic) and `requirements-dev.txt` (pytest, httpx, hypothesis, networkx).
    - Create `.gitignore` covering `*.db`, `__pycache__`, and virtual environments.
    - Create `config.py` reading `HYDROTRACE_DB_PATH`, `HYDROTRACE_CORS_ORIGINS`, `HYDROTRACE_FORCE_MOCK`, `HYDROTRACE_GRAPH_ENGINE_MODULE`, `HYDROTRACE_SIM_STEP_DELAY_MS`, and `PORT` with the defaults from the design.
    - _Requirements: 1.1, 1.2, 1.6, 2.2_
  - [x] 1.2 Implement the database layer and SQLAlchemy models
    - Create `database.py` with the engine, `SessionLocal`, `Base`, `get_db`, and `init_db` (create tables, then seed when empty).
    - Create models for tanks, junctions, buildings, valves, pipes, reports, incidents, incident history, crews, and the one-row simulation state, with the columns listed in the design.
    - Enable SQLite foreign keys and set the `Report.incident_id` relationship so an incident can list its reports.
    - _Requirements: 1.3, 2.1, 2.3_
  - [x] 1.3 Implement the Pydantic schemas
    - Create request and response schemas for reports, incidents (summary and detail), history entries, topology nodes and edges, valves, crews, simulator results, and the dashboard summary.
    - Use `snake_case` field names, enum types for report type, report status, incident status, and valve state, and serialize all timestamps as ISO 8601 UTC with a `Z` suffix.
    - _Requirements: 14.3, 14.4_
  - [x] 1.4 Create `main.py` and the test fixtures
    - Create the FastAPI app with a lifespan that calls `init_db`, CORS middleware using the configured origins with all methods and headers, `GET /health`, and a function that registers routers.
    - Register exception handlers: `SQLAlchemyError` returns HTTP 500 `{"detail": "Database error"}` after rollback, and any other exception returns HTTP 500 `{"detail": "Internal server error"}`.
    - Create `tests/conftest.py` with a temporary-database fixture, a `TestClient` fixture, and the step delay set to 0.
    - _Requirements: 1.3, 1.7, 2.5, 14.1, 14.2, 14.5, 14.6_

- [x] 2. Network graph logic and seed data
  - [x] 2.1 Implement `services/network_graph.py`
    - Implement `supplied_nodes`, `derive_statuses`, and `supply_path` as pure functions over the graph dictionary, following the status rules in the design.
    - _Requirements: 7.7, 7.8, 7.9_
  - [ ]* 2.2 Write property test for derived statuses
    - **Property 11: Derived statuses follow supply reachability and active incidents**
    - Use the network generator and a networkx reference for reachability.
    - **Validates: Requirements 7.7, 7.8, 7.9**
  - [x] 2.3 Implement seed data and seeding
    - Create `data/seed_data.py` with the 12 nodes, 11 pipes, three crews, valve states `open`, positions, and academic flags from the design.
    - Implement `seed_if_empty(session)` that inserts the data only when the topology tables are empty, and call it from `init_db`.
    - _Requirements: 1.4, 1.5, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_
  - [x] 2.4 Write example tests for seeding
    - Check the exact nodes, pipes, valve states, three available crews, and positions.
    - Check that a second startup does not overwrite modified data.
    - _Requirements: 1.3, 1.4, 1.5, 3.1, 3.2, 3.3, 3.4, 3.5, 3.6_

- [x] 3. Graph engine adapter and mock engine
  - [x] 3.1 Implement `services/mock_engine.py`
    - Implement `mock_find_root_cause` using the lowest common ancestor, the lift to a wing or junction, and the feeding pipe, with the label and confidence rules from the design.
    - Implement `mock_simulate_valve` using `supplied_nodes` on a copy of the graph with the valve closed.
    - _Requirements: 10.6, 10.7, 10.8_
  - [x] 3.2 Implement `services/graph_adapter.py`
    - Define `RootCauseResult` and `IsolationResult`, and the functions `find_root_cause`, `simulate_valve`, and `engine_mode`.
    - Try to import the configured engine module at startup. Use mock mode when `HYDROTRACE_FORCE_MOCK` is true, when the import fails, or when either function is missing, and log a warning.
    - Validate real-engine output, and fall back to the mock result with an error log on an exception or an invalid result.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.9, 10.10_
  - [ ]* 3.3 Write property test for simulate_valve consistency
    - **Property 14: simulate_valve agrees with status derivation**
    - **Validates: Requirements 10.8**
  - [ ]* 3.4 Write property test for adapter fallback
    - **Property 15: Adapter always returns a well-formed result**
    - Inject fake engines that return valid results, malformed results, and raise exceptions.
    - **Validates: Requirements 10.9, 10.10**
  - [x] 3.5 Write example tests for the adapter
    - Check mock mode when the engine is missing, forced mock mode, and delegation to an injected fake engine.
    - Check that closing V3 starves B1, B2, B3, and Wing B and leaves A1, A2, and Wing A unaffected.
    - Check that no module other than the adapter imports the engine.
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.7_

- [x] 4. Live channel
  - [x] 4.1 Implement `services/live_manager.py`
    - Implement the `LiveManager` connection set, `connect`, `disconnect`, `broadcast(event, data)`, and `send_to`.
    - Build every message as `{"event", "timestamp", "data"}` with a UTC ISO 8601 timestamp.
    - In `broadcast`, serialize once, iterate over a copy of the set, and drop any connection whose send raises.
    - Create the shared `live` instance and a `publish_topology_diff` helper that sends `topology.updated` with only the changed ids.
    - _Requirements: 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.9, 13.10, 14.4_
  - [ ]* 4.2 Write property test for the event envelope
    - **Property 19: Live events use the JSON envelope**
    - **Validates: Requirements 13.8, 14.4**
  - [ ]* 4.3 Write property test for broadcast resilience
    - **Property 17: Broadcast reaches every healthy client and drops failing ones**
    - **Validates: Requirements 13.3, 13.4, 13.5, 13.6, 13.9, 13.10**
  - [x] 4.4 Implement `routes/live.py` and register it
    - Accept connections at `/ws/live`, send `connection.established` with the current simulation state, reply to the text `ping` with a `pong` event, and remove the client on disconnect.
    - _Requirements: 13.1, 13.2, 13.9, 13.11_

- [x] 5. Topology service and routes
  - [x] 5.1 Implement `services/topology_service.py`
    - Load the graph dictionary from the database, with valve states from the `valves` table.
    - Build the React Flow payload with statuses from `derive_statuses` and root cause ids from incidents that are not `resolved`.
    - Provide the list functions for tanks, pipes, valves, and buildings, and a `snapshot_statuses` helper used to compute diffs.
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9_
  - [x] 5.2 Implement `routes/topology.py` and register it
    - Add `GET /api/topology` and `GET /api/topology/{tanks,pipes,valves,buildings}`.
    - _Requirements: 7.1, 7.6_
  - [ ]* 5.3 Write property test for the topology payload
    - **Property 10: Topology payload is well-formed**
    - **Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.5**
  - [ ]* 5.4 Write property test for topology diffs
    - **Property 18: Topology diff reconstructs the new statuses**
    - **Validates: Requirements 13.7**
  - [x] 5.5 Write example tests for the topology endpoints
    - Check the seeded payload shape, the four list endpoints, and that all statuses are `healthy` on a fresh database.
    - _Requirements: 3.4, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6_

- [x] 6. Reports
  - [x] 6.1 Implement `services/report_service.py`
    - Implement create (with building validation), list with `status`, `type`, and `building_id` filters, get, update status, and delete.
    - Broadcast `report.created`, `report.updated`, and `report.deleted` after each commit, and roll back on a database error.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10_
  - [x] 6.2 Implement `routes/reports.py` and register it
    - Add `POST`, `GET` list, `GET` by id, `PATCH`, and `DELETE` under `/api/reports`, with HTTP 201, 204, 404, and 422 as in the design.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9_
  - [ ]* 6.3 Write property test for the report round trip
    - **Property 1: Report round trip**
    - **Validates: Requirements 4.1, 4.2, 4.4**
  - [x] 6.4 Write example tests for the reports API
    - Check create, list, filters, get, patch, delete, each error status, and the three report events with a fake live manager.
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 4.8, 4.9, 4.10_

- [x] 7. Maintenance crews
  - [x] 7.1 Implement `services/crew_service.py`
    - Implement list with the `availability` filter, `assign` (409 when the crew is already assigned, 404 for unknown ids), and `release`.
    - Broadcast `crew.updated` after assignment and release.
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7_
  - [x] 7.2 Implement `routes/crews.py` and register it
    - Add `GET /api/crews` with the `availability` filter.
    - _Requirements: 9.1, 9.2_

- [x] 8. Incidents and incident history
  - [x] 8.1 Implement `services/history_service.py`
    - Implement `record(db, incident_id, kind, details)` with a UTC timestamp and `list_for_incident` ordered by `created_at, id`.
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6_
  - [x] 8.2 Implement `services/incident_service.py`
    - Implement `create_incident(db, title, report_ids, source)`: validate all ids first, link the reports, set them to `merged`, call the adapter `find_root_cause`, then `recommend_valve`, store the root cause, recommended valve, and isolation result, and record a `created` history entry.
    - Implement `recommend_valve` as in the design: candidates on the supply path, `simulate_valve` per candidate, lowest `impact_count`, lowest id as tie-break.
    - Implement list with a status filter, get detail, and update status. Update status records a `status_changed` entry, and moving to `resolved` sets linked reports to `resolved` and releases the crew.
    - Implement `assign_crew` using the crew service and record a `crew_assigned` entry.
    - Broadcast `incident.created`, `incident.updated`, and `topology.updated` through `publish_topology_diff`.
    - _Requirements: 2.3, 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 5.12, 6.1, 6.2, 6.4, 9.3, 9.6_
  - [x] 8.3 Implement `routes/incidents.py` and register it
    - Add `POST /api/incidents`, `GET /api/incidents`, `GET /api/incidents/{id}`, `PATCH /api/incidents/{id}`, `GET /api/incidents/{id}/history`, and `POST /api/incidents/{id}/assign-crew`.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.9, 5.10, 5.11, 6.5, 9.3, 9.4, 9.5_
  - [ ]* 8.4 Write property test for incident creation
    - **Property 4: Incident creation links exactly the selected reports**
    - **Validates: Requirements 2.3, 5.1**
  - [ ]* 8.5 Write property test for root cause placement
    - **Property 5: Root cause lies upstream of every reported building**
    - **Validates: Requirements 5.6, 10.6**
  - [ ]* 8.6 Write property test for the recommended valve
    - **Property 6: Recommended valve isolates the root cause with minimal impact**
    - **Validates: Requirements 5.7**
  - [ ]* 8.7 Write property test for the resolve cascade
    - **Property 7: Resolving an incident cascades**
    - **Validates: Requirements 5.8, 9.6**
  - [ ]* 8.8 Write property test for crew assignment
    - **Property 8: Crew assignment succeeds only for available crews**
    - **Validates: Requirements 9.3, 9.4**
  - [ ]* 8.9 Write property test for input rejection
    - **Property 2: Invalid input is rejected without side effects**
    - **Validates: Requirements 4.7, 4.8, 5.9, 5.11**
  - [ ]* 8.10 Write property test for filtered listings
    - **Property 3: Filtered listings equal a reference filter**
    - **Validates: Requirements 4.3, 5.3, 9.2**
  - [x] 8.11 Write example tests for the incidents and crews APIs
    - Check create, list, filter, detail contents, patch, history, assign-crew success and its 404 and 409 errors, the resolve cascade, and the incident and crew events.
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.8, 5.9, 5.10, 5.11, 5.12, 6.5, 6.6, 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7_

- [x] 9. Valves
  - [x] 9.1 Implement `services/valve_service.py`
    - Implement list (with the nodes each valve controls, from `simulate_valve`), get, `toggle` (optional `incident_id` writes a `valve_action` history entry), and `simulate_close` (returns the adapter result and writes nothing).
    - Broadcast `valve.updated` and the topology diff after a toggle.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 6.3, 13.7_
  - [x] 9.2 Implement `routes/valves.py` and register it
    - Add `GET /api/valves`, `GET /api/valves/{id}`, `POST /api/valves/{id}/toggle`, and `POST /api/valves/{id}/simulate-close`.
    - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 8.7_
  - [ ]* 9.3 Write property test for valve toggling
    - **Property 12: Valve toggle is an involution**
    - **Validates: Requirements 8.3**
  - [ ]* 9.4 Write property test for simulated closure
    - **Property 13: Simulated closure does not change stored data**
    - **Validates: Requirements 8.4, 8.5**
  - [ ]* 9.5 Write property test for incident history
    - **Property 9: Incident history is complete and ordered**
    - **Validates: Requirements 5.5, 6.1, 6.2, 6.3, 6.4, 6.5, 8.8**
  - [x] 9.6 Write example tests for the valves API
    - Check list, get, toggle, simulate-close leaving the state unchanged, the topology statuses after closing V3 (V3 `isolated`, Wing B and its buildings `starved`, Wing A `healthy`), the valve event, and the 404 error.
    - _Requirements: 6.3, 7.8, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8_

- [x] 10. Checkpoint: core modules
  - Run the full test suite and fix any failures. Ask the user if questions arise.

- [x] 11. Fault scenario simulator
  - [x] 11.1 Create `data/simulator_scenario.py`
    - Define the nine scenario reports (three each in B1, B2, and B3, with types `low_pressure` ×2 and `leak` ×1 per building), the incident title, and the reporter names.
    - _Requirements: 11.2_
  - [x] 11.2 Implement `services/simulator_service.py`
    - Hold an `asyncio.Lock` and read and write the `simulation_state` row.
    - `trigger`: return HTTP 409 unless the state is `idle`. Otherwise set `running`, create the 9 reports (broadcasting each after the configured delay), call `create_incident` with source `simulator`, set `completed` with the incident id, and return the incident id, report ids, root cause, and recommended valve.
    - On a failure mid-run, delete the data created by this run, set the state to `idle`, and return HTTP 500.
    - `reset`: apply the reset rules from the design. Delete simulator history, incidents, and reports only when the state is not `idle`. In all cases set valves `open`, crews `available`, clear `crew_id` on remaining incidents, and set the state to `idle`.
    - Broadcast `simulation.state_changed` on every state change, and `topology.updated` when statuses change.
    - `status`: return the state and incident id.
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 11.12, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6_
  - [x] 11.3 Implement `routes/simulator.py` and register it
    - Add `POST /api/simulator/mainline-b-rupture`, `POST /api/simulator/reset`, and `GET /api/simulator/status`.
    - _Requirements: 11.1, 11.8, 11.9, 11.12, 12.3_
  - [ ]* 11.4 Write property test for the simulator state machine
    - **Property 16: Simulator follows its state machine**
    - Use a sequence of trigger and reset calls compared with a reference model.
    - **Validates: Requirements 11.1, 11.9, 11.12, 12.1, 12.2, 12.3, 12.5, 12.6**
  - [x] 11.5 Write scenario and WebSocket integration tests
    - Run the scenario end to end and check the 9 open-then-merged reports, 1 incident, root cause "Branch B Leak", recommended valve V3, Wing A, A1, and A2 `healthy`, V3 `open`, and the 200 response body.
    - Check the 409 on a second trigger, reset results, and a second run after reset with the same results.
    - Connect a WebSocket client and check that a run emits `simulation.state_changed`, 9 `report.created`, `incident.created`, and `topology.updated` events, and that reset emits `simulation.state_changed` with `idle`.
    - _Requirements: 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 11.12, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 13.2, 13.6, 13.7_

- [x] 12. Dashboard summary
  - [x] 12.1 Implement `services/dashboard_service.py` and `routes/dashboard.py`
    - Add `GET /api/dashboard/summary` returning open report count, active incident count, closed valve count, starved node count, simulation state, and `critical_alerts` for starved academic buildings.
    - Register the router.
    - _Requirements: 14.7, 14.8_
  - [ ]* 12.2 Write property test for the dashboard summary
    - **Property 20: Dashboard summary equals a reference computation**
    - **Validates: Requirements 14.7, 14.8**

- [x] 13. Cross-cutting tests
  - [x] 13.1 Write tests for application-level behavior
    - Check `GET /health`, `GET /docs`, CORS preflight for the default and a custom origin, allowed methods and headers, `snake_case` keys, ISO 8601 UTC timestamps, and the `detail` field on every error response.
    - Check the dashboard summary during and after the scenario, including the `critical_alerts` entry for Block B1 and Block B2 when V3 is closed.
    - Check the WebSocket greeting, `ping` and `pong`, and removal of a disconnected client.
    - _Requirements: 1.7, 13.1, 13.2, 13.11, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8_
  - [x] 13.2 Write persistence and failure tests
    - Check that reports, incidents, valve states, crew assignments, and the simulation state survive recreating the engine on the same file.
    - Check that a forced write failure returns HTTP 500 with a JSON body and leaves no partial data.
    - _Requirements: 1.1, 1.2, 2.4, 2.5_

- [x] 14. Documentation
  - [x] 14.1 Write `API_DOCUMENTATION.md`
    - List every REST endpoint with its method, path, request body, response body, and error responses, with JSON examples for the topology payload, incident detail, and simulator result.
    - Document `/ws/live`, every Live_Event name with an example payload, and the Graph_Adapter input and output schemas expected from `find_root_cause()` and `simulate_valve()`.
    - _Requirements: 15.2, 15.3, 15.4_
  - [x] 14.2 Write `README.md`
    - State the Python version, install steps, the run command (`uvicorn main:app --reload --port 8000`), the environment variables, how to run the tests, the layout, how to plug in Member 1's `graph_engine`, and a step-by-step Mainline B Rupture demo.
    - _Requirements: 15.1, 15.5_
  - [ ]* 14.3 Write documentation smoke tests
    - Check that every route registered in the app appears in `API_DOCUMENTATION.md`, that every event name appears, and that `requirements.txt` lists the third-party packages imported by the backend.
    - _Requirements: 15.2, 15.3, 15.5_

- [x] 15. Final checkpoint: full verification
  - Run the full test suite. Start the server, call every endpoint, run the scenario through the HTTP API with a WebSocket client attached, and reset. Ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional property tests and documentation smoke tests. All other tests are required.
- Property tests use Hypothesis with at least 100 examples and reference each design property by number.
- The adapter assumes the signatures `find_root_cause(graph, reports)` and `simulate_valve(graph, valve_id)`. Confirm them with Member 1 before integration.
- Checkpoints 10 and 15 are verification steps and have no implementation of their own.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "1.3", "2.1"] },
    { "id": 2, "tasks": ["2.2", "2.3", "3.1", "4.1"] },
    { "id": 3, "tasks": ["1.4", "2.4", "3.2", "3.3", "4.2", "4.3"] },
    { "id": 4, "tasks": ["3.4", "3.5", "4.4", "5.1", "6.1", "7.1", "8.1"] },
    { "id": 5, "tasks": ["5.2", "5.3", "5.4", "6.2", "6.3", "7.2", "8.2", "9.1"] },
    { "id": 6, "tasks": ["5.5", "6.4", "8.3", "8.4", "8.5", "8.6", "8.7", "8.8", "8.9", "8.10", "9.2", "9.3", "9.4", "9.5"] },
    { "id": 7, "tasks": ["8.11", "9.6"] },
    { "id": 8, "tasks": ["10"] },
    { "id": 9, "tasks": ["11.1"] },
    { "id": 10, "tasks": ["11.2"] },
    { "id": 11, "tasks": ["11.3", "11.4", "12.1"] },
    { "id": 12, "tasks": ["11.5", "12.2", "13.1", "13.2", "14.1", "14.2"] },
    { "id": 13, "tasks": ["14.3"] },
    { "id": 14, "tasks": ["15"] }
  ]
}
```
