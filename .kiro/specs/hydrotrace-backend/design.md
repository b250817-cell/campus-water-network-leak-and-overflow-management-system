# Design Document

## Overview

The HydroTrace backend is a single FastAPI process. It exposes REST routes under `/api`, a WebSocket at `/ws/live`, and stores everything in one SQLite file through SQLAlchemy. Member 1's graph engine is reached only through one adapter module that falls back to mock implementations. A Fault Simulator service stages the Mainline B Rupture scenario by creating 9 reports, merging them into 1 incident, and asking the adapter for the root cause and the recommended valve.

### Key Decisions

| Decision | Choice | Reason |
|---|---|---|
| Web framework | FastAPI with Pydantic v2 schemas | Automatic OpenAPI at `/docs`, native WebSocket support, and the `detail` error shape required by Requirement 14.5. |
| ORM and session style | SQLAlchemy 2.x with synchronous sessions, used from `async def` route handlers | The SQLite operations are small and fast. Async handlers can `await` the live broadcast without thread-to-loop bridging. |
| Topology storage | Separate tables for tanks, junctions, buildings, valves, and pipes. Pipes reference nodes by string id, with no foreign keys | Satisfies Requirement 2.1 and 7.6. One string id namespace (`T1`, `V3`, `WB`, `B1`) is what React Flow needs. |
| Status derivation | `Node_Status` and `Edge_Status` are computed on every read from valve states and active incidents. They are never stored | Satisfies Requirement 7.9. There is no stale status to repair on reset. |
| Graph engine access | `services/graph_adapter.py` is the only importer of the engine. It validates the engine output and falls back to the mock on any exception or malformed result | Satisfies Requirement 10. Routes do not change when Member 1 delivers. |
| Recommended valve | Chosen in `incident_service`, by calling `simulate_valve` for each valve on the supply path to the root cause and picking the lowest `impact_count` | The backend meets Requirement 5.7 with only the two functions Member 1 agreed to supply. |
| Real-time | In-process `LiveManager` holding a set of WebSocket connections | One server process is enough for a hackathon demo. |
| Simulation state | Stored in a one-row `simulation_state` table | The state survives restarts (Requirement 2.4) and stays consistent with the stored reports. |
| Simulator pacing | Optional delay between simulated reports, from `HYDROTRACE_SIM_STEP_DELAY_MS`, default 300 ms. Tests set it to 0 | The dashboard visibly receives complaints one by one during the demo. |

### Assumptions to Confirm with Other Members

- Member 1's function signatures are `find_root_cause(graph: dict, reports: list[dict]) -> dict` and `simulate_valve(graph: dict, valve_id: str) -> dict`. The adapter normalizes the results, so changing these requires editing only the adapter.
- Member 3 reads node and edge statuses from `GET /api/topology` and applies `topology.updated` events as patches on top of it.

## Architecture

```mermaid
flowchart LR
    subgraph Clients
        D[Dashboard<br/>React Flow]
        P[Reporting Portal]
    end
    subgraph Backend[FastAPI Backend]
        R[routes/*]
        W[routes/live.py<br/>/ws/live]
        S[services/*]
        A[services/graph_adapter.py]
        L[services/live_manager.py]
        DB[(SQLite<br/>via SQLAlchemy)]
    end
    GE[[Member 1<br/>graph_engine]]
    M[[Mock engine<br/>services/mock_engine.py]]

    D -->|REST| R
    P -->|REST| R
    D <-->|WebSocket| W
    R --> S
    S --> DB
    S --> A
    A -->|import ok| GE
    A -->|fallback| M
    S --> L
    W --> L
    L -->|Live_Event| D
```

### Project Layout

```
/                          (repository root)
├── main.py                FastAPI app, CORS, routers, exception handlers, lifespan
├── database.py            engine, SessionLocal, Base, get_db, init_db
├── config.py              environment settings
├── requirements.txt
├── README.md
├── API_DOCUMENTATION.md
├── routes/                reports, incidents, topology, valves, crews, simulator, dashboard, live
├── models/                SQLAlchemy models
├── schemas/               Pydantic request and response models
├── services/              business logic, graph adapter, mock engine, live manager
├── data/                  seed_data.py, simulator_scenario.py
└── tests/
```

### Request Flow for a Mutation

Every mutating service function follows the same steps, which keeps Requirements 2.5 and 13 consistent.

```mermaid
sequenceDiagram
    participant C as Client
    participant R as Route
    participant S as Service
    participant DB as SQLite
    participant L as LiveManager
    C->>R: POST/PATCH/DELETE
    R->>S: call service(db, ...)
    S->>S: before = topology statuses
    S->>DB: write and commit
    S->>S: after = topology statuses
    S->>L: broadcast entity event
    S->>L: broadcast topology.updated if after differs from before
    R-->>C: JSON response
```

If the commit fails, the service rolls back, broadcasts nothing, and the route returns HTTP 500.

### Mainline B Rupture Flow

```mermaid
sequenceDiagram
    participant C as Client
    participant Sim as simulator_service
    participant Inc as incident_service
    participant A as graph_adapter
    participant L as LiveManager
    C->>Sim: POST /api/simulator/mainline-b-rupture
    Sim->>Sim: acquire lock, require state idle (else 409)
    Sim->>L: simulation.state_changed (running)
    loop 9 scenario reports
        Sim->>L: report.created
    end
    Sim->>Inc: create_incident(9 reports, source simulator)
    Inc->>A: find_root_cause(graph, reports)
    A-->>Inc: Branch B Leak
    Inc->>A: simulate_valve(graph, V1) and (graph, V3)
    A-->>Inc: impact 7 and impact 4
    Inc->>Inc: recommend V3
    Inc->>L: incident.created, topology.updated
    Sim->>L: simulation.state_changed (completed)
    Sim-->>C: 200 result
```

## Components and Interfaces

### Network Model

The seeded network is a directed supply graph. Direction is the flow direction from the tank.

| Node id | Type | Label | Academic | Position (x, y) |
|---|---|---|---|---|
| T1 | tank | Tank T1 | no | 400, 0 |
| V1 | valve | Valve V1 (Mainline) | no | 400, 100 |
| J1 | junction | Mainline Junction | no | 400, 200 |
| V2 | valve | Valve V2 (Branch A) | no | 200, 300 |
| V3 | valve | Valve V3 (Branch B) | no | 600, 300 |
| WA | wing | Wing A | no | 200, 400 |
| WB | wing | Wing B | no | 600, 400 |
| A1 | building | Block A1 | yes | 100, 520 |
| A2 | building | CS Lab A2 | yes | 300, 520 |
| B1 | building | Block B1 | yes | 480, 520 |
| B2 | building | Block B2 | yes | 600, 520 |
| B3 | building | Hostel B3 | no | 720, 520 |

| Pipe id | Source | Target | Name |
|---|---|---|---|
| P1 | T1 | V1 | Tank outlet |
| P2 | V1 | J1 | Mainline |
| P3 | J1 | V2 | Branch A feed |
| P4 | J1 | V3 | Branch B feed |
| P5 | V3 | WB | Branch B |
| P6 | V2 | WA | Branch A |
| P7 | WA | A1 | Wing A to Block A1 |
| P8 | WA | A2 | Wing A to CS Lab A2 |
| P9 | WB | B1 | Wing B to Block B1 |
| P10 | WB | B2 | Wing B to Block B2 |
| P11 | WB | B3 | Wing B to Hostel B3 |

"Branch B Leak" is pipe `P5`, the pipe between V3 and Wing B. Closing V3 cuts it off and starves Wing B, B1, B2, and B3. Closing V1 would also isolate it but starves all seven wing and building nodes.

Seeded crews: `C1` Alpha Team, `C2` Bravo Team, `C3` Charlie Team.

### Status Derivation (`services/network_graph.py`)

Pure functions over a graph dictionary, with no database access.

```python
Graph = dict  # {"nodes": [{"id","type","label","state"?, "is_academic"}], "edges": [{"id","source","target"}]}

def supplied_nodes(graph: Graph) -> set[str]:
    """BFS from every tank along edge direction. A closed valve is reached
    but not expanded, so nothing behind it is reached through it."""

def derive_statuses(graph: Graph, root_cause_ids: set[str]) -> tuple[dict[str, str], dict[str, str]]:
    """Return (node_status_by_id, edge_status_by_id)."""

def supply_path(graph: Graph, target_id: str) -> list[str]:
    """Node ids from a tank to target_id, ignoring valve states."""
```

Node status rules, applied in this order:

1. A closed valve is `isolated`.
2. A non-valve node that is not in `supplied_nodes` is `starved`.
3. A node or edge whose id is in `root_cause_ids` is `fault`. For a node this rule applies only to nodes that are not already `isolated`.
4. Otherwise `healthy`.

Edge status rules: `fault` if the pipe id is a root cause of an active incident. Otherwise `isolated` if either endpoint is a closed valve or a starved node. Otherwise `healthy`.

`root_cause_ids` is the set of `root_cause_id` values of all incidents whose status is not `resolved`.

### Graph Adapter (`services/graph_adapter.py`)

```python
class RootCauseResult(TypedDict):
    root_cause_id: str        # pipe or node id, for example "P5"
    root_cause_type: str      # "pipe" | "node"
    label: str                # for example "Branch B Leak"
    confidence: float         # 0.0 to 1.0

class IsolationResult(TypedDict):
    valve_id: str
    starved_nodes: list[str]
    unaffected_nodes: list[str]
    impact_count: int         # number of starved wing and building nodes

def find_root_cause(graph: Graph, reports: list[dict]) -> RootCauseResult: ...
def simulate_valve(graph: Graph, valve_id: str) -> IsolationResult: ...
def engine_mode() -> str:     # "real" | "mock"
```

Each report dictionary has `id`, `building_id`, `report_type`, `created_at`.

Behavior:

- At import time the adapter tries `importlib.import_module(settings.graph_engine_module)`, default `graph_engine`. It stays in mock mode when `HYDROTRACE_FORCE_MOCK=true`, when the import fails, or when the module lacks either function. It logs a warning in mock mode.
- In real mode each call runs the engine function, then validates the result has every required field with the right type. On an exception or invalid result the adapter logs an error and returns the mock result for that call.
- `simulate_valve(graph, valve_id)` evaluates the graph as if `valve_id` were closed in addition to the valves already closed in `graph`.

### Mock Engine (`services/mock_engine.py`)

`mock_find_root_cause(graph, reports)`:

1. Build the supply tree from `supply_path`, ignoring valve states.
2. Compute the lowest common ancestor (LCA) of the reported building ids.
3. If the LCA is a building, move up to its wing. A node that is a wing or junction stays.
4. The root cause is the pipe whose target is that node. It is the pipe that feeds it.
5. The label is `Branch X Leak` when the node is a wing labelled `Wing X`, `Mainline Leak` when the node is the mainline junction, and `<node label> Feed Leak` otherwise.
6. `confidence = min(0.95, 0.5 + 0.05 * len(reports))`.

For the nine scenario reports in B1, B2, and B3 the LCA is `WB`, the feeding pipe is `P5`, and the label is `Branch B Leak`.

`mock_simulate_valve(graph, valve_id)` closes the valve in a copy of the graph, calls `supplied_nodes`, and returns every non-valve node as starved or unaffected. `impact_count` counts starved nodes of type `wing` or `building`.

### Services

| Module | Responsibility |
|---|---|
| `report_service` | Create, list with filters, get, update status, delete. Validates the building id. |
| `incident_service` | Create an incident from report ids, set status, store root cause and recommendation, resolve cascade, write history. Contains `recommend_valve`. |
| `topology_service` | Load the graph from the database, produce the React Flow payload, list tanks, pipes, valves, buildings, and compute status diffs. |
| `valve_service` | List, get, toggle, and simulate-close. |
| `crew_service` | List, assign, and release crews. |
| `simulator_service` | Trigger, reset, and status. Holds an `asyncio.Lock`. |
| `dashboard_service` | Build the summary and `critical_alerts`. |
| `live_manager` | Connection set, `broadcast(event, data)`, `send_to(ws, event, data)`. |
| `history_service` | `record(db, incident_id, kind, details)` and ordered retrieval. |

`recommend_valve(db, incident)`:

1. Candidate valves are the valve nodes on `supply_path(graph, root_cause_id)`.
2. Call `simulate_valve` for each candidate.
3. Keep results where `root_cause_id` is in `starved_nodes` or equals the valve id, or where every endpoint of the root cause pipe is starved or a closed valve.
4. Pick the lowest `impact_count`, with the lowest valve id as the tie-break.
5. Store the valve id and the chosen `IsolationResult` on the incident.

### REST Interface

Full request and response bodies go in `API_DOCUMENTATION.md`. The routes are:

| Method | Path | Success | Errors |
|---|---|---|---|
| GET | `/health` | 200 | none |
| POST | `/api/reports` | 201 | 422 |
| GET | `/api/reports` | 200 | none |
| GET | `/api/reports/{report_id}` | 200 | 404 |
| PATCH | `/api/reports/{report_id}` | 200 | 404, 422 |
| DELETE | `/api/reports/{report_id}` | 204 | 404 |
| POST | `/api/incidents` | 201 | 422 |
| GET | `/api/incidents` | 200 | none |
| GET | `/api/incidents/{incident_id}` | 200 | 404 |
| PATCH | `/api/incidents/{incident_id}` | 200 | 404, 422 |
| GET | `/api/incidents/{incident_id}/history` | 200 | 404 |
| POST | `/api/incidents/{incident_id}/assign-crew` | 200 | 404, 409 |
| GET | `/api/topology` | 200 | none |
| GET | `/api/topology/{tanks,pipes,valves,buildings}` | 200 | none |
| GET | `/api/valves` | 200 | none |
| GET | `/api/valves/{valve_id}` | 200 | 404 |
| POST | `/api/valves/{valve_id}/toggle` | 200 | 404 |
| POST | `/api/valves/{valve_id}/simulate-close` | 200 | 404 |
| GET | `/api/crews` | 200 | none |
| POST | `/api/simulator/mainline-b-rupture` | 200 | 409 |
| POST | `/api/simulator/reset` | 200 | none |
| GET | `/api/simulator/status` | 200 | none |
| GET | `/api/dashboard/summary` | 200 | none |
| WS | `/ws/live` | 101 | none |

### Topology Payload

```json
{
  "nodes": [
    {"id": "V3", "type": "valve", "label": "Valve V3 (Branch B)",
     "position": {"x": 600, "y": 300},
     "data": {"status": "healthy", "state": "open"}},
    {"id": "B1", "type": "building", "label": "Block B1",
     "position": {"x": 480, "y": 520},
     "data": {"status": "starved", "is_academic": true}}
  ],
  "edges": [
    {"id": "P5", "source": "V3", "target": "WB",
     "data": {"status": "fault", "label": "Branch B"}}
  ]
}
```

### Live Events

Every message is `{"event": str, "timestamp": ISO 8601 UTC, "data": object}`.

| Event | Sent when | `data` |
|---|---|---|
| `connection.established` | A client connects | `{"simulation_state": "idle"}` |
| `report.created`, `report.updated` | A report is created or updated | The report |
| `report.deleted` | A report is deleted | `{"id": 12}` |
| `incident.created`, `incident.updated` | An incident is created or changes | The incident summary |
| `valve.updated` | A valve toggles | The valve |
| `crew.updated` | A crew is assigned or released | The crew |
| `topology.updated` | Any node or edge status changes | `{"nodes": {"B1": "starved"}, "edges": {"P9": "isolated"}}`, containing only changed ids |
| `simulation.state_changed` | The simulation state changes | `{"state": "running", "incident_id": null}` |
| `pong` | The client sent `ping` | `{}` |

`LiveManager.broadcast` serializes once, iterates over a copy of the connection set, and removes any connection whose `send_text` raises.

### Configuration (`config.py`)

| Variable | Default | Purpose |
|---|---|---|
| `HYDROTRACE_DB_PATH` | `./hydrotrace.db` | SQLite file path |
| `HYDROTRACE_CORS_ORIGINS` | `http://localhost:3000,http://localhost:5173` | Comma-separated allowed origins |
| `HYDROTRACE_FORCE_MOCK` | `false` | Force mock graph engine |
| `HYDROTRACE_GRAPH_ENGINE_MODULE` | `graph_engine` | Module providing Member 1's functions |
| `HYDROTRACE_SIM_STEP_DELAY_MS` | `300` | Pause between simulated reports |
| `PORT` | `8000` | Port used by the documented `python main.py` run command |

## Data Models

```mermaid
erDiagram
    BUILDING ||--o{ REPORT : "located in"
    INCIDENT ||--o{ REPORT : "groups"
    INCIDENT ||--o{ INCIDENT_HISTORY : "logs"
    CREW |o--o{ INCIDENT : "assigned to"
    TANK
    JUNCTION
    VALVE
    PIPE
    SIMULATION_STATE
```

| Table | Columns |
|---|---|
| `tanks` | `id` (str, PK), `label`, `capacity_litres`, `pos_x`, `pos_y` |
| `junctions` | `id` (str, PK), `label`, `pos_x`, `pos_y` |
| `buildings` | `id` (str, PK), `label`, `kind` (`wing`, `block`, `lab`, `hostel`), `is_academic` (bool), `pos_x`, `pos_y` |
| `valves` | `id` (str, PK), `label`, `state` (`open`, `closed`), `pos_x`, `pos_y` |
| `pipes` | `id` (str, PK), `label`, `source_id`, `target_id` |
| `reports` | `id` (int, PK), `building_id` (FK `buildings.id`), `report_type`, `description`, `reporter_name` (nullable), `status`, `source` (`manual`, `simulator`), `incident_id` (nullable FK), `created_at`, `updated_at` |
| `incidents` | `id` (int, PK), `title`, `status`, `source`, `root_cause_id` (nullable), `root_cause_type` (nullable), `root_cause_label` (nullable), `root_cause_confidence` (nullable), `recommended_valve_id` (nullable), `isolation` (JSON, nullable), `crew_id` (nullable FK), `created_at`, `updated_at` |
| `incident_history` | `id` (int, PK), `incident_id` (FK), `kind` (`created`, `status_changed`, `valve_action`, `crew_assigned`), `details` (JSON), `created_at` |
| `crews` | `id` (str, PK), `name`, `specialty`, `availability` (`available`, `assigned`) |
| `simulation_state` | `id` (int, always 1), `state` (`idle`, `running`, `completed`), `incident_id` (nullable) |

Timestamps are stored as UTC and serialized as ISO 8601 with a `Z` suffix. History is read with `ORDER BY created_at, id`.

### Scenario Data (`data/simulator_scenario.py`)

The scenario defines 9 reports, three per building, so the merge target is unambiguous.

| Building | Reports |
|---|---|
| B1 | `low_pressure` ×2, `leak` ×1 |
| B2 | `low_pressure` ×2, `leak` ×1 |
| B3 | `low_pressure` ×2, `leak` ×1 |

Incident title: "Mainline B Rupture: Wing B pressure loss".

### Reset Rules

1. If the state is `idle`, leave reports, incidents, and history unchanged.
2. Otherwise delete the history entries, incidents, and reports with `source = 'simulator'`, in that order.
3. In every case set all valves to `open`, all crews to `available`, clear `crew_id` on remaining incidents, and set the state to `idle` with a null incident id.

## Error Handling

| Condition | Response | Notes |
|---|---|---|
| Pydantic validation failure (bad type, enum, missing field) | 422 `{"detail": [{"loc": [...], "msg": "..."}]}` | FastAPI default. `loc` names the invalid field. |
| Unknown building id on report submission | 422 with `detail` containing `loc: ["body", "building_id"]` | Raised in `report_service`. |
| Unknown report ids on incident creation | 422 with `loc: ["body", "report_ids"]`. No incident is created | The check runs before any write. |
| Unknown report, incident, valve, or crew id | 404 `{"detail": "<Entity> not found"}` | |
| Crew already assigned | 409 `{"detail": "Crew already assigned"}` | No change to the crew or the incident. |
| Simulator triggered while not `idle` | 409 `{"detail": "Simulation already running or completed"}` | No data is created. |
| `SQLAlchemyError` | Rollback, 500 `{"detail": "Database error"}` | Registered as a global exception handler. |
| Graph engine exception or malformed output | Logged. The mock result is used | The client sees a normal response. |
| Error in the middle of the simulator run | Delete data created by this run, set state `idle`, return 500 | The demo can be retried at once. |
| WebSocket send failure | Drop that connection, continue to others | |
| Unhandled exception | 500 `{"detail": "Internal server error"}` | Logged with a stack trace. |

## Testing Strategy

Tests use `pytest`, FastAPI's `TestClient` (including its WebSocket support), and `hypothesis` for property tests. Each test gets a temporary SQLite file, and the simulator step delay is set to 0.

Test layers:

- **Property tests** for pure logic and for service-level invariants. They run against the services with a fresh in-memory SQLite session per example. Each uses `@settings(max_examples=100)` or more. Each has a comment of the form `# Feature: hydrotrace-backend, Property N: <title>`.
- **Example tests** for specific endpoint behavior, status codes, headers, and the full scenario.
- **Integration tests** through `TestClient`, including a WebSocket client that records the events produced by a scenario run.
- **Smoke tests** for startup, file layout, and documentation content.

Test files: `test_reports.py`, `test_incidents.py`, `test_topology.py`, `test_valves.py`, `test_crews.py`, `test_graph_adapter.py`, `test_simulator.py`, `test_live.py`, `test_dashboard.py`, `test_project.py`, and `test_properties.py` for the Hypothesis tests. `networkx` is a test-only dependency used as the independent reference for supply reachability.

Example and integration tests cover the following, grouped by requirement:

- Requirement 1: app starts, tables exist, seed runs once and is not repeated, `/health`, file layout.
- Requirement 2: values persist across a recreated engine, a forced write failure returns 500 and rolls back.
- Requirement 3: the seed contains the exact nodes, pipes, valve states, three crews, and positions.
- Requirements 4 to 9: each endpoint's success status and each listed error status, event emission for each mutation.
- Requirement 10: mock mode on missing engine, forced mock, and the exact V3 and Wing B results.
- Requirements 11 and 12: the full scenario, the state-conflict 409, the reset results, and the event sequence.
- Requirement 13: connection greeting, `ping`/`pong`, disconnect cleanup.
- Requirements 14 and 15: CORS preflight, `/docs`, summary and `critical_alerts`, documentation contains every route and event.
- Requirement 16: these are the test suite itself, so a smoke test checks that the test files exist and run.

## Correctness Properties

A property is a statement that holds for all valid inputs. Each one below maps to exactly one Hypothesis test in `tests/test_properties.py`. Each test runs at least 100 examples (`@settings(max_examples=100)`) and carries a tag comment `# Feature: hydrotrace-backend, Property N: <title>`.

Generators:

- **Network generator**: a random supply tree with 1 to 3 tanks, 0 to 5 valves placed on random pipes, 3 to 15 nodes, and a random closed subset of valves. The seeded campus network is always included as one fixed case.
- **Report generator**: building id drawn from the seeded buildings, report type drawn from the three types, description text of 1 to 200 characters.
- **Operation sequence generator**: a list of operations drawn from create report, create incident, change status, toggle valve, assign crew, and resolve.

### Property 1: Report round trip

*For any* valid report input, submitting it and then reading it back (by id and in the unfiltered list) returns a report whose building, type, and description equal the input and whose status is `open`.

**Validates: Requirements 4.1, 4.2, 4.4**

### Property 2: Invalid input is rejected without side effects

*For any* report submission with an unknown building id or a report type outside `leak`, `overflow`, `low_pressure`, *for any* incident creation that includes a non-existent report id, and *for any* incident status outside the defined set, the response is HTTP 422 and the stored reports, incidents, and statuses are identical before and after the call.

**Validates: Requirements 4.7, 4.8, 5.9, 5.11**

### Property 3: Filtered listings equal a reference filter

*For any* set of stored reports, incidents, and crews, and *for any* combination of filter values, the filtered list returned equals the list produced by filtering the full list in memory with the same predicate.

**Validates: Requirements 4.3, 5.3, 9.2**

### Property 4: Incident creation links exactly the selected reports

*For any* non-empty subset of existing reports, creating an incident from it produces an incident with status `open` whose linked reports are exactly that subset, and every report in the subset has status `merged` while all other reports are unchanged.

**Validates: Requirements 2.3, 5.1**

### Property 5: Root cause lies upstream of every reported building

*For any* non-empty set of reports across the seeded buildings, the root cause stored on the incident equals the adapter result, and its pipe lies on the supply path from the tank to every reported building. *For any* non-empty set of reports located only in Wing B buildings, the root cause label is "Branch B Leak".

**Validates: Requirements 5.6, 10.6**

### Property 6: Recommended valve isolates the root cause with minimal impact

*For any* non-empty set of reports across the seeded buildings, closing the recommended valve starves or isolates every endpoint of the root cause pipe, and no other valve on the supply path to the root cause that also does so has a lower `impact_count`.

**Validates: Requirements 5.7**

### Property 7: Resolving an incident cascades

*For any* incident with any number of linked reports and with or without an assigned crew, setting its status to `resolved` sets every linked report to `resolved` and sets the assigned crew, if any, to `available`.

**Validates: Requirements 5.8, 9.6**

### Property 8: Crew assignment succeeds only for available crews

*For any* crew and any incident, assignment succeeds if and only if the crew is `available`. On success the crew is `assigned`, the incident status is `crew_assigned`, and the incident references the crew. On failure the crew and the incident are unchanged and the response is HTTP 409.

**Validates: Requirements 9.3, 9.4**

### Property 9: Incident history is complete and ordered

*For any* sequence of incident operations (creation, status changes, valve toggles with an incident id, crew assignments), the history returned for the incident contains one entry per operation of the matching kind, each with a UTC timestamp, and the entries are ordered by timestamp ascending.

**Validates: Requirements 5.5, 6.1, 6.2, 6.3, 6.4, 6.5, 8.8**

### Property 10: Topology payload is well-formed

*For any* valve state assignment, the topology response has a `nodes` list and an `edges` list. Every node has `id`, `type` in `tank`, `junction`, `building`, `wing`, `valve`, `label`, `position` with numeric `x` and `y`, and `data.status`. Every valve node has `data.state` in `open`, `closed`. Every edge has `id`, `source`, `target`, and `data.status`, and its source and target are node ids in the response.

**Validates: Requirements 7.1, 7.2, 7.3, 7.4, 7.5**

### Property 11: Derived statuses follow supply reachability and active incidents

*For any* generated network and any closed valve subset, the derived status of each closed valve is `isolated`, and the set of `starved` nodes equals the set of non-valve nodes with no path from a tank that avoids closed valves, as computed by a networkx reference. *For any* set of incidents, a root cause id has status `fault` if and only if it belongs to an incident that is not `resolved` and its node is not isolated.

**Validates: Requirements 7.7, 7.8, 7.9**

### Property 12: Valve toggle is an involution

*For any* valve and any initial state, toggling it once flips the persisted state, and toggling it twice returns the persisted state to the initial value.

**Validates: Requirements 8.3**

### Property 13: Simulated closure does not change stored data

*For any* valve and any valve state assignment, `simulate-close` returns the adapter's `IsolationResult` for that valve, and a snapshot of all tables taken before and after the call is identical.

**Validates: Requirements 8.4, 8.5**

### Property 14: simulate_valve agrees with status derivation

*For any* generated network, any closed valve subset, and any valve, the `starved_nodes` returned by the mock `simulate_valve` equal the starved set derived after additionally closing that valve. The starved and unaffected lists are disjoint and together cover every non-valve node, and `impact_count` equals the number of starved nodes of type `wing` or `building`.

**Validates: Requirements 10.8**

### Property 15: Adapter always returns a well-formed result

*For any* behavior of the injected engine (returns a valid result, returns a result missing fields or with wrong types, raises any exception), the adapter returns a result with every required field of the declared type, and when the engine fails or returns an invalid result, the returned value equals the mock result for the same input.

**Validates: Requirements 10.9, 10.10**

### Property 16: Simulator follows its state machine

*For any* sequence of trigger and reset calls, the simulator behaves like a reference model with states `idle`, `running`, and `completed`. A trigger in `idle` returns HTTP 200 and yields exactly 9 simulator reports, exactly 1 simulator incident linking all 9, and the same result content (root cause, recommended valve, Wing A statuses) as every earlier trigger. A trigger in any other state returns HTTP 409 and creates nothing. A reset returns HTTP 200, leaves no simulator data, sets all valves `open` and all crews `available`, sets the state to `idle`, and, when called in `idle`, leaves existing reports and incidents unchanged. `GET /api/simulator/status` always reports the model state.

**Validates: Requirements 11.1, 11.9, 11.12, 12.1, 12.2, 12.3, 12.5, 12.6**

### Property 17: Broadcast reaches every healthy client and drops failing ones

*For any* set of connected clients, where each is healthy, failing on send, or already disconnected, and *for any* event name among the report, incident, valve, and simulation events, broadcasting delivers the event exactly once to every healthy client, removes every failing or disconnected client from the connection set, and leaves the healthy clients connected.

**Validates: Requirements 13.3, 13.4, 13.5, 13.6, 13.9, 13.10**

### Property 18: Topology diff reconstructs the new statuses

*For any* sequence of valve toggles, applying each `topology.updated` payload to the previous full status snapshot yields the full status snapshot computed from the database after the toggle. A payload contains only ids whose status changed and no event is sent when nothing changed.

**Validates: Requirements 13.7**

### Property 19: Live events use the JSON envelope

*For any* event name and any JSON-serializable data object, the serialized message parses to an object with exactly the keys `event`, `timestamp`, and `data`, where `event` and `data` equal the inputs and `timestamp` is an ISO 8601 UTC string.

**Validates: Requirements 13.8, 14.4**

### Property 20: Dashboard summary equals a reference computation

*For any* stored reports, incidents, valve states, and simulation state, the summary counts of open reports, active incidents, closed valves, and starved nodes equal values computed independently from the stored rows, and `critical_alerts` lists exactly the starved buildings flagged as academic.

**Validates: Requirements 14.7, 14.8**

### Requirement Coverage Not Handled by Properties

| Requirements | Test type |
|---|---|
| 1.1 to 1.4, 1.6, 1.7, 2.1, 2.2, 10.1, 10.2, 14.6, 15.2, 15.3, 15.5 | Smoke tests |
| 1.5, 2.4, 3.1 to 3.6, 4.5, 4.6, 4.9, 4.10, 5.4, 5.10, 5.12, 6.6, 7.6, 8.1, 8.2, 8.6, 8.7, 9.1, 9.5, 9.7, 10.4, 10.5, 10.7, 11.2 to 11.8, 12.4, 13.1, 13.2, 13.11, 14.1 to 14.3, 14.5 | Example tests |
| 2.5, 10.3, 11.10, 11.11 | Integration and edge-case tests |
| 15.1, 15.4, 16.1 to 16.5 | Manual review of documentation and the test suite itself |
