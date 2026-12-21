# HydroTrace Backend API Documentation

This document describes the HTTP and WebSocket interface of the HydroTrace backend, and the contract between the backend and Member 1's graph engine. It is written from the code in `routes/`, `schemas/`, and `services/`.

Contents:

1. [Conventions](#1-conventions)
2. [REST endpoints](#2-rest-endpoints)
3. [Live WebSocket channel](#3-live-websocket-channel)
4. [Frontend integration notes for Member 3 (React Flow)](#4-frontend-integration-notes-for-member-3-react-flow)
5. [Graph engine contract for Member 1](#5-graph-engine-contract-for-member-1)

---

## 1. Conventions

### Base URL and CORS

| Item | Value |
|---|---|
| HTTP base URL | `http://localhost:8000` (port from the `PORT` variable, default `8000`) |
| WebSocket URL | `ws://localhost:8000/ws/live` |
| Interactive docs (OpenAPI) | `GET /docs` |
| Content type | `application/json` for every request body and response body |

CORS is enabled for the origins in `HYDROTRACE_CORS_ORIGINS` (comma-separated). The default is `http://localhost:3000,http://localhost:5173`. All methods (`GET`, `POST`, `PATCH`, `PUT`, `DELETE`, `OPTIONS`) and all request headers are allowed. Credentials (cookies) are not enabled. Browsers do not apply CORS to WebSocket connections, and `/ws/live` does not check the `Origin` header.

There is no authentication.

### JSON, timestamps, and enums

- All field names are `snake_case`.
- Every timestamp is ISO 8601 in UTC with a `Z` suffix, for example `2025-03-14T09:30:12.481530Z`.
- Enum values are plain lowercase strings:

| Enum | Values |
|---|---|
| Report type (`report_type`) | `leak`, `overflow`, `low_pressure` |
| Report status | `open`, `merged`, `resolved`, `dismissed` |
| Report source | `manual`, `simulator` |
| Incident status | `open`, `investigating`, `crew_assigned`, `isolated`, `resolved` |
| History kind | `created`, `status_changed`, `valve_action`, `crew_assigned` |
| Valve state | `open`, `closed` |
| Crew availability | `available`, `assigned` |
| Node type | `tank`, `junction`, `building`, `wing`, `valve` |
| Node status | `healthy`, `fault`, `isolated`, `starved` |
| Edge status | `healthy`, `fault`, `isolated` |
| Root cause type | `pipe`, `node` |
| Simulation state | `idle`, `running`, `completed` |

### Error format

Every error response is JSON with a `detail` field.

| Status | `detail` | When |
|---|---|---|
| 404 | A string such as `"Report not found"`, `"Incident not found"`, `"Valve not found"`, `"Crew not found"` | The id in the path (or the `incident_id` in a valve toggle body) does not exist |
| 409 | A string such as `"Crew already assigned"` or `"Simulation already running or completed"` | The request conflicts with the current state. Nothing is changed |
| 422 | A list of error objects | Validation failed. `loc` names the invalid field |
| 500 | `"Database error"` or `"Internal server error"` | A database write failed (the transaction is rolled back) or an unexpected error occurred |

Example 404:

```json
{"detail": "Report not found"}
```

Example 422 (FastAPI validation, for an invalid `report_type`):

```json
{
  "detail": [
    {
      "type": "enum",
      "loc": ["body", "report_type"],
      "msg": "Input should be 'leak', 'overflow' or 'low_pressure'",
      "input": "flood",
      "ctx": {"expected": "'leak', 'overflow' or 'low_pressure'"}
    }
  ]
}
```

Example 422 (unknown building, raised by the service, same `loc` convention):

```json
{
  "detail": [
    {
      "loc": ["body", "building_id"],
      "msg": "Building 'Z9' does not exist",
      "type": "value_error"
    }
  ]
}
```

A path parameter of the wrong type (for example `GET /api/reports/abc`) and an invalid enum in a query string (`?status=bogus`) also return 422, with `loc` starting with `"path"` or `"query"`.

---

## 2. REST endpoints

Summary:

| Method | Path | Success | Error statuses |
|---|---|---|---|
| GET | `/health` | 200 | none |
| POST | `/api/reports` | 201 | 422 |
| GET | `/api/reports` | 200 | 422 (bad filter value) |
| GET | `/api/reports/{report_id}` | 200 | 404 |
| PATCH | `/api/reports/{report_id}` | 200 | 404, 422 |
| DELETE | `/api/reports/{report_id}` | 204 | 404 |
| POST | `/api/incidents` | 201 | 422 |
| GET | `/api/incidents` | 200 | 422 (bad filter value) |
| GET | `/api/incidents/{incident_id}` | 200 | 404 |
| PATCH | `/api/incidents/{incident_id}` | 200 | 404, 422 |
| GET | `/api/incidents/{incident_id}/history` | 200 | 404 |
| POST | `/api/incidents/{incident_id}/assign-crew` | 200 | 404, 409, 422 |
| GET | `/api/topology` | 200 | none |
| GET | `/api/topology/tanks` | 200 | none |
| GET | `/api/topology/pipes` | 200 | none |
| GET | `/api/topology/valves` | 200 | none |
| GET | `/api/topology/buildings` | 200 | none |
| GET | `/api/valves` | 200 | none |
| GET | `/api/valves/{valve_id}` | 200 | 404 |
| POST | `/api/valves/{valve_id}/toggle` | 200 | 404, 422 |
| POST | `/api/valves/{valve_id}/simulate-close` | 200 | 404 |
| GET | `/api/crews` | 200 | 422 (bad filter value) |
| POST | `/api/simulator/mainline-b-rupture` | 200 | 409 |
| POST | `/api/simulator/reset` | 200 | none |
| GET | `/api/simulator/status` | 200 | none |
| GET | `/api/dashboard/summary` | 200 | none |
| WS | `/ws/live` | 101 (upgrade) | none |

Every endpoint can also return 500 (see [Error format](#error-format)).

### 2.1 Health

#### `GET /health`

Response 200:

```json
{"status": "ok"}
```

### 2.2 Reports

A Report object (`ReportRead`) has these fields:

| Field | Type | Notes |
|---|---|---|
| `id` | integer | |
| `building_id` | string | For example `"B1"` |
| `report_type` | string | `leak`, `overflow`, or `low_pressure` |
| `description` | string | |
| `reporter_name` | string or null | |
| `status` | string | `open`, `merged`, `resolved`, or `dismissed` |
| `source` | string | `manual` for reports created through the API, `simulator` for scenario reports |
| `incident_id` | integer or null | The incident the report is linked to |
| `created_at` | string | ISO 8601 UTC |
| `updated_at` | string | ISO 8601 UTC |

Example:

```json
{
  "id": 1,
  "building_id": "B1",
  "report_type": "leak",
  "description": "Water is pooling on the ground outside Block B1.",
  "reporter_name": "Meera Iyer",
  "status": "open",
  "source": "manual",
  "incident_id": null,
  "created_at": "2025-03-14T09:30:12.481530Z",
  "updated_at": "2025-03-14T09:30:12.481530Z"
}
```

#### `POST /api/reports`

Creates a report with status `open`. Sends the `report.created` live event.

Request body:

| Field | Type | Required | Rules |
|---|---|---|---|
| `building_id` | string | yes | At least 1 character. Must be an existing building id (see `GET /api/topology/buildings`) |
| `report_type` | string | yes | `leak`, `overflow`, or `low_pressure` |
| `description` | string | yes | 1 to 2000 characters |
| `reporter_name` | string or null | no | At most 200 characters |

```json
{
  "building_id": "B1",
  "report_type": "leak",
  "description": "Water is pooling on the ground outside Block B1.",
  "reporter_name": "Meera Iyer"
}
```

Response 201: a Report object. Errors: 422 for a missing field, an invalid `report_type`, or an unknown `building_id` (`loc` is `["body", "building_id"]` in the last case).

#### `GET /api/reports`

Query parameters (all optional, combined with AND):

| Parameter | Type | Meaning |
|---|---|---|
| `status` | Report status | Only reports with this status |
| `type` | Report type | Only reports with this `report_type` |
| `building_id` | string | Only reports for this building |

Response 200: an array of Report objects ordered by `id` ascending. An unknown enum value returns 422.

#### `GET /api/reports/{report_id}`

Response 200: a Report object. Errors: 404 `"Report not found"`.

#### `PATCH /api/reports/{report_id}`

Sets the report status. Sends `report.updated`.

Request body:

```json
{"status": "dismissed"}
```

`status` is required and must be one of `open`, `merged`, `resolved`, `dismissed`.

Response 200: the updated Report object. Errors: 404, 422.

#### `DELETE /api/reports/{report_id}`

Deletes the report. Sends `report.deleted`. Response 204 with no body. Errors: 404 `"Report not found"`.

### 2.3 Incidents

An IncidentSummary object (returned by the list endpoint and sent in `incident.created` and `incident.updated`):

| Field | Type | Notes |
|---|---|---|
| `id` | integer | |
| `title` | string | |
| `status` | string | Incident status |
| `source` | string | `manual` or `simulator` |
| `root_cause_id` | string or null | Pipe or node id, for example `"P5"` |
| `root_cause_type` | string or null | `pipe` or `node` |
| `root_cause_label` | string or null | For example `"Branch B Leak"` |
| `root_cause_confidence` | number or null | 0.0 to 1.0 |
| `recommended_valve_id` | string or null | For example `"V3"`. Null when no valve isolates the root cause |
| `crew_id` | string or null | Assigned crew. Kept after the incident is resolved |
| `created_at` | string | ISO 8601 UTC |
| `updated_at` | string | ISO 8601 UTC |

An IncidentDetail object has all summary fields plus:

| Field | Type | Notes |
|---|---|---|
| `isolation` | IsolationResult or null | The `simulate_valve` result for `recommended_valve_id`: `valve_id`, `starved_nodes`, `unaffected_nodes`, `impact_count` |
| `reports` | array of Report | The linked reports |
| `crew` | Crew or null | The crew referenced by `crew_id` |
| `history` | array of HistoryEntry | Ordered by timestamp ascending |

A HistoryEntry has `id` (integer), `incident_id` (integer), `kind`, `details` (object), and `created_at`. The `details` object depends on `kind`:

| `kind` | `details` |
|---|---|
| `created` | `{"title": string, "report_ids": [int], "source": string}` |
| `status_changed` | `{"previous_status": string, "new_status": string}` |
| `valve_action` | `{"valve_id": string, "action": "closed" or "opened"}` |
| `crew_assigned` | `{"crew_id": string}` |

Incident detail example (the incident produced by the Mainline B Rupture scenario, with the `reports` array shortened to two of the nine entries):

```json
{
  "id": 1,
  "title": "Mainline B Rupture: Wing B pressure loss",
  "status": "crew_assigned",
  "source": "simulator",
  "root_cause_id": "P5",
  "root_cause_type": "pipe",
  "root_cause_label": "Branch B Leak",
  "root_cause_confidence": 0.95,
  "recommended_valve_id": "V3",
  "crew_id": "C1",
  "created_at": "2025-03-14T09:30:15.002114Z",
  "updated_at": "2025-03-14T09:31:40.870201Z",
  "isolation": {
    "valve_id": "V3",
    "starved_nodes": ["B1", "B2", "B3", "WB"],
    "unaffected_nodes": ["T1", "J1", "A1", "A2", "WA"],
    "impact_count": 4
  },
  "reports": [
    {
      "id": 1,
      "building_id": "B1",
      "report_type": "low_pressure",
      "description": "Water pressure has dropped sharply on the ground floor of Block B1.",
      "reporter_name": "Ananya Rao",
      "status": "merged",
      "source": "simulator",
      "incident_id": 1,
      "created_at": "2025-03-14T09:30:12.481530Z",
      "updated_at": "2025-03-14T09:30:15.001870Z"
    },
    {
      "id": 9,
      "building_id": "B3",
      "report_type": "leak",
      "description": "Water is seeping out of the ground near the Hostel B3 entrance.",
      "reporter_name": "Divya Menon",
      "status": "merged",
      "source": "simulator",
      "incident_id": 1,
      "created_at": "2025-03-14T09:30:14.690012Z",
      "updated_at": "2025-03-14T09:30:15.001870Z"
    }
  ],
  "crew": {
    "id": "C1",
    "name": "Alpha Team",
    "specialty": "Pipe repair",
    "availability": "assigned",
    "incident_id": 1
  },
  "history": [
    {
      "id": 1,
      "incident_id": 1,
      "kind": "created",
      "details": {
        "title": "Mainline B Rupture: Wing B pressure loss",
        "report_ids": [1, 2, 3, 4, 5, 6, 7, 8, 9],
        "source": "simulator"
      },
      "created_at": "2025-03-14T09:30:15.002114Z"
    },
    {
      "id": 2,
      "incident_id": 1,
      "kind": "valve_action",
      "details": {"valve_id": "V3", "action": "closed"},
      "created_at": "2025-03-14T09:31:20.311570Z"
    },
    {
      "id": 3,
      "incident_id": 1,
      "kind": "crew_assigned",
      "details": {"crew_id": "C1"},
      "created_at": "2025-03-14T09:31:40.870201Z"
    }
  ]
}
```

#### `POST /api/incidents`

Creates an incident from existing reports. The service links the reports, sets each one to `merged`, calls `find_root_cause` through the graph adapter, picks the recommended valve with `simulate_valve`, stores both results, and writes a `created` history entry. Duplicate ids in `report_ids` are ignored. Reports that already belong to another incident are re-linked to the new one. Sends `incident.created`, then `topology.updated` if any status changed. The linked reports change status without a `report.updated` event.

Request body:

| Field | Type | Required | Rules |
|---|---|---|---|
| `title` | string | yes | 1 to 200 characters |
| `report_ids` | array of integers | yes | At least 1 id. Every id must exist |

```json
{"title": "Low pressure in Wing B", "report_ids": [1, 2, 3]}
```

Response 201: an IncidentDetail object with status `open`. Errors: 422. When a report id does not exist, `loc` is `["body", "report_ids"]`, the message lists the missing ids, and no incident is created.

#### `GET /api/incidents`

Query parameter: `status` (optional Incident status). Response 200: an array of IncidentSummary objects ordered by `id` ascending. An unknown status value returns 422.

#### `GET /api/incidents/{incident_id}`

Response 200: an IncidentDetail object. Errors: 404 `"Incident not found"`.

#### `PATCH /api/incidents/{incident_id}`

Sets the incident status.

```json
{"status": "resolved"}
```

`status` is required and must be an Incident status.

Behavior:

- If the status equals the current status, the incident is returned unchanged and no event is sent.
- Otherwise a `status_changed` history entry is written and `incident.updated` is sent.
- When the new status is `resolved`, every linked report is set to `resolved` and the assigned crew (if any) is set to `available`. `crew.updated` is sent for that crew. A resolved incident no longer marks its root cause as `fault`, so `topology.updated` is sent when statuses change.

Response 200: an IncidentDetail object. Errors: 404, 422 (missing or undefined status, `loc` is `["body", "status"]`).

#### `GET /api/incidents/{incident_id}/history`

Response 200: an array of HistoryEntry objects ordered by timestamp ascending. Errors: 404 `"Incident not found"`.

```json
[
  {
    "id": 1,
    "incident_id": 1,
    "kind": "status_changed",
    "details": {"previous_status": "open", "new_status": "investigating"},
    "created_at": "2025-03-14T09:31:02.114820Z"
  }
]
```

#### `POST /api/incidents/{incident_id}/assign-crew`

Assigns an available crew. The crew becomes `assigned`, the incident status becomes `crew_assigned`, and a `crew_assigned` history entry is written. Sends `incident.updated` and `crew.updated`.

```json
{"crew_id": "C1"}
```

`crew_id` is required and must be at least 1 character.

Response 200: an IncidentDetail object. Errors:

| Status | `detail` | Cause |
|---|---|---|
| 404 | `"Incident not found"` | Unknown incident id (checked first) |
| 404 | `"Crew not found"` | Unknown crew id |
| 409 | `"Crew already assigned"` | The crew's availability is `assigned`. The crew and the incident are not changed |
| 422 | validation list | Missing or empty `crew_id` |

### 2.4 Topology

#### `GET /api/topology`

Returns the network in React Flow shape. Statuses are derived on every request from the current valve states and from the root causes of incidents whose status is not `resolved`. They are never stored.

Response 200:

| Field | Type | Notes |
|---|---|---|
| `nodes` | array | One object per tank, junction, valve, wing, and building |
| `nodes[].id` | string | Unique across nodes. Edge ids (`P1`, `P2`, ...) are separate |
| `nodes[].type` | string | `tank`, `junction`, `building`, `wing`, or `valve` |
| `nodes[].label` | string | |
| `nodes[].position` | object | `{"x": number, "y": number}`, ready for React Flow |
| `nodes[].data.status` | string | `healthy`, `fault`, `isolated`, or `starved` |
| `nodes[].data.state` | string | Valve nodes only: `open` or `closed`. The key is absent on other nodes |
| `nodes[].data.is_academic` | boolean | Nodes of type `building` only. The key is absent on other nodes (wings do not carry it) |
| `edges` | array | One object per pipe |
| `edges[].id` | string | Pipe id, for example `P5` |
| `edges[].source` | string | Node id. Flow direction runs from source to target |
| `edges[].target` | string | Node id |
| `edges[].data.status` | string | `healthy`, `fault`, or `isolated` |
| `edges[].data.label` | string or null | Pipe name |

Status rules:

- A closed valve is `isolated`.
- A non-valve node with no open supply path from a tank is `starved`.
- A node or edge whose id is the root cause of an unresolved incident is `fault` (a closed valve stays `isolated`).
- An edge is `isolated` when either end is a closed valve or a starved node, unless it is the root cause (then `fault`).
- Everything else is `healthy`.

Example, taken after the Mainline B Rupture scenario with valve V3 closed. The seeded network has 12 nodes and 11 edges. This example shows 7 nodes and 6 edges:

```json
{
  "nodes": [
    {"id": "T1", "type": "tank", "label": "Tank T1",
     "position": {"x": 400.0, "y": 0.0},
     "data": {"status": "healthy"}},
    {"id": "V1", "type": "valve", "label": "Valve V1 (Mainline)",
     "position": {"x": 400.0, "y": 100.0},
     "data": {"status": "healthy", "state": "open"}},
    {"id": "V3", "type": "valve", "label": "Valve V3 (Branch B)",
     "position": {"x": 600.0, "y": 300.0},
     "data": {"status": "isolated", "state": "closed"}},
    {"id": "WA", "type": "wing", "label": "Wing A",
     "position": {"x": 200.0, "y": 400.0},
     "data": {"status": "healthy"}},
    {"id": "WB", "type": "wing", "label": "Wing B",
     "position": {"x": 600.0, "y": 400.0},
     "data": {"status": "starved"}},
    {"id": "A1", "type": "building", "label": "Block A1",
     "position": {"x": 100.0, "y": 520.0},
     "data": {"status": "healthy", "is_academic": true}},
    {"id": "B1", "type": "building", "label": "Block B1",
     "position": {"x": 480.0, "y": 520.0},
     "data": {"status": "starved", "is_academic": true}}
  ],
  "edges": [
    {"id": "P1", "source": "T1", "target": "V1",
     "data": {"status": "healthy", "label": "Tank outlet"}},
    {"id": "P4", "source": "J1", "target": "V3",
     "data": {"status": "isolated", "label": "Branch B feed"}},
    {"id": "P5", "source": "V3", "target": "WB",
     "data": {"status": "fault", "label": "Branch B"}},
    {"id": "P6", "source": "V2", "target": "WA",
     "data": {"status": "healthy", "label": "Branch A"}},
    {"id": "P7", "source": "WA", "target": "A1",
     "data": {"status": "healthy", "label": "Wing A to Block A1"}},
    {"id": "P9", "source": "WB", "target": "B1",
     "data": {"status": "isolated", "label": "Wing B to Block B1"}}
  ]
}
```

Seeded ids: node ids are `T1`, `V1`, `J1`, `V2`, `V3`, `WA`, `WB`, `A1` (Block A1), `A2` (CS Lab A2), `B1` (Block B1), `B2` (Block B2), `B3` (Hostel B3). Pipe ids are `P1` to `P11`. The pipe P5 (V3 to Wing B) is "Branch B", the root cause of the scenario.

#### `GET /api/topology/tanks`

Response 200: array of `{"id", "label", "capacity_litres", "pos_x", "pos_y"}`.

```json
[{"id": "T1", "label": "Tank T1", "capacity_litres": 50000.0, "pos_x": 400.0, "pos_y": 0.0}]
```

#### `GET /api/topology/pipes`

Response 200: array of `{"id", "label", "source_id", "target_id"}`.

```json
[{"id": "P5", "label": "Branch B", "source_id": "V3", "target_id": "WB"}]
```

#### `GET /api/topology/valves`

Response 200: array of `{"id", "label", "state", "pos_x", "pos_y"}`.

```json
[{"id": "V3", "label": "Valve V3 (Branch B)", "state": "open", "pos_x": 600.0, "pos_y": 300.0}]
```

#### `GET /api/topology/buildings`

Response 200: array of `{"id", "label", "kind", "is_academic", "pos_x", "pos_y"}`. `kind` is `wing`, `block`, `lab`, or `hostel`. The list includes the wings `WA` and `WB`. Use the building ids here as `building_id` in `POST /api/reports`.

```json
[{"id": "B1", "label": "Block B1", "kind": "block", "is_academic": true, "pos_x": 480.0, "pos_y": 520.0}]
```

These four list endpoints return the stored records, ordered by id, and do not include statuses.

### 2.5 Valves

A Valve object (`ValveRead`):

| Field | Type | Notes |
|---|---|---|
| `id` | string | `V1`, `V2`, `V3` |
| `label` | string | |
| `state` | string | `open` or `closed` |
| `controlled_nodes` | array of strings | The non-valve nodes that lose supply when this valve is closed, given the current state of the other valves. It comes from `simulate_valve` |

```json
{
  "id": "V3",
  "label": "Valve V3 (Branch B)",
  "state": "open",
  "controlled_nodes": ["B1", "B2", "B3", "WB"]
}
```

#### `GET /api/valves`

Response 200: an array of Valve objects ordered by id.

#### `GET /api/valves/{valve_id}`

Response 200: a Valve object. Errors: 404 `"Valve not found"`.

#### `POST /api/valves/{valve_id}/toggle`

Flips the valve between `open` and `closed` and persists it. Sends `valve.updated`, then `topology.updated` if any status changed.

The request body is optional. To record the action in an incident's history, send:

```json
{"incident_id": 1}
```

`incident_id` is an integer or null. When it is set, a `valve_action` history entry with `{"valve_id", "action"}` is written, where `action` is `closed` or `opened`.

Response 200: the updated Valve object. Errors: 404 `"Valve not found"`, 404 `"Incident not found"` (unknown `incident_id`, nothing changes), 422 (wrong body type).

#### `POST /api/valves/{valve_id}/simulate-close`

Previews closing the valve. It calls `simulate_valve` and returns the result. It does not change any stored data, write history, or send events. The optional body of the toggle endpoint is accepted and ignored.

Response 200 (IsolationResult):

```json
{
  "valve_id": "V3",
  "starved_nodes": ["B1", "B2", "B3", "WB"],
  "unaffected_nodes": ["T1", "J1", "A1", "A2", "WA"],
  "impact_count": 4
}
```

Errors: 404 `"Valve not found"`.

### 2.6 Crews

A Crew object (`CrewRead`):

| Field | Type | Notes |
|---|---|---|
| `id` | string | `C1`, `C2`, `C3` |
| `name` | string | |
| `specialty` | string | |
| `availability` | string | `available` or `assigned` |
| `incident_id` | integer or null | The unresolved incident the crew is working on. Null when the crew is `available` |

#### `GET /api/crews`

Query parameter: `availability` (optional, `available` or `assigned`).

Response 200: an array of Crew objects ordered by id.

```json
[
  {"id": "C1", "name": "Alpha Team", "specialty": "Pipe repair", "availability": "available", "incident_id": null},
  {"id": "C2", "name": "Bravo Team", "specialty": "Valve maintenance", "availability": "available", "incident_id": null},
  {"id": "C3", "name": "Charlie Team", "specialty": "Leak detection", "availability": "available", "incident_id": null}
]
```

Assigning a crew uses `POST /api/incidents/{incident_id}/assign-crew`. There is no separate release endpoint: a crew is released when its incident reaches `resolved`.

### 2.7 Fault simulator

The simulator stages the "Mainline B Rupture" demo. The state machine is `idle` to `running` to `completed`, and `reset` returns it to `idle`. The state is stored in the database and survives a restart.

#### `POST /api/simulator/mainline-b-rupture`

No request body. Only allowed when the state is `idle`. The call creates 9 reports (three each in B1, B2, and B3: two `low_pressure` and one `leak`), merges them into one incident titled "Mainline B Rupture: Wing B pressure loss", and asks the graph adapter for the root cause and the recommended valve. Wing A, Block A1, and CS Lab A2 stay `healthy`, and valve V3 stays `open` so the operator can close it from the dashboard. The call takes about `HYDROTRACE_SIM_STEP_DELAY_MS` x 8 milliseconds (default 300 ms, so about 2.4 s) because the reports are created one at a time.

Response 200 (`SimulatorResult`):

| Field | Type | Notes |
|---|---|---|
| `incident_id` | integer | |
| `report_ids` | array of integers | The 9 report ids |
| `root_cause` | object | `root_cause_id`, `root_cause_type`, `label`, `confidence` |
| `recommended_valve_id` | string or null | `"V3"` for this scenario |

```json
{
  "incident_id": 1,
  "report_ids": [1, 2, 3, 4, 5, 6, 7, 8, 9],
  "root_cause": {
    "root_cause_id": "P5",
    "root_cause_type": "pipe",
    "label": "Branch B Leak",
    "confidence": 0.95
  },
  "recommended_valve_id": "V3"
}
```

Errors:

- 409 `{"detail": "Simulation already running or completed"}`. Nothing is created.
- 500 if the run fails. The data created by that run is deleted and the state returns to `idle`, so the call can be retried.

The ids in the examples are illustrative. Use the ids from the response.

#### `POST /api/simulator/reset`

No request body. Returns the demo to a clean state:

- If the state is not `idle`, the reports, incidents, and history entries created by the simulator (`source` is `simulator`) are deleted. Reports and incidents with source `manual` are kept.
- In every case all valves are set to `open`, all crews to `available`, the `crew_id` of remaining incidents is cleared, and the state is set to `idle`.

Sends `topology.updated` (when statuses change) and `simulation.state_changed` with state `idle`.

Response 200 (`SimulatorStatus`):

```json
{"state": "idle", "incident_id": null}
```

#### `GET /api/simulator/status`

Response 200 (`SimulatorStatus`):

```json
{"state": "completed", "incident_id": 1}
```

`state` is `idle`, `running`, or `completed`. `incident_id` is the simulated incident, or null.

### 2.8 Dashboard

#### `GET /api/dashboard/summary`

Response 200 (`DashboardSummary`):

| Field | Type | Notes |
|---|---|---|
| `open_reports` | integer | Reports with status `open` |
| `active_incidents` | integer | Incidents whose status is not `resolved` |
| `closed_valves` | integer | Valves with state `closed` |
| `starved_nodes` | integer | Nodes whose derived status is `starved` |
| `simulation_state` | string | `idle`, `running`, or `completed` |
| `critical_alerts` | array | One entry for each starved building that is academic: `{"building_id", "label", "status"}`, where `status` is `"starved"` |

Example, after the scenario with V3 closed (B3 is a hostel, so it is not an alert):

```json
{
  "open_reports": 0,
  "active_incidents": 1,
  "closed_valves": 1,
  "starved_nodes": 4,
  "simulation_state": "completed",
  "critical_alerts": [
    {"building_id": "B1", "label": "Block B1", "status": "starved"},
    {"building_id": "B2", "label": "Block B2", "status": "starved"}
  ]
}
```

Right after the scenario, before any valve is closed, the counts are `open_reports` 0 (all 9 reports are `merged`), `active_incidents` 1, `closed_valves` 0, `starved_nodes` 0, and `critical_alerts` is `[]`.

---

## 3. Live WebSocket channel

### Connection

| Item | Value |
|---|---|
| URL | `ws://localhost:8000/ws/live` |
| Direction | The server pushes events. The client only needs to send `ping` |
| Authentication | None |

```js
const ws = new WebSocket("ws://localhost:8000/ws/live");
ws.onmessage = (msg) => {
  const { event, timestamp, data } = JSON.parse(msg.data);
  // handle event
};
```

On connect the server immediately sends `connection.established`. If the client sends the text `ping` (surrounding whitespace is ignored), the server replies with `pong`. Other client messages are ignored. The server does not send heartbeats and does not replay missed events, so after a reconnect fetch the current state again with REST. Each event is sent to every connected client. A client whose send fails is dropped without affecting the others.

### Envelope

Every message is a JSON text frame with exactly three fields:

```json
{
  "event": "valve.updated",
  "timestamp": "2025-03-14T09:31:20.311570Z",
  "data": {}
}
```

`event` is a string from the table below, `timestamp` is ISO 8601 UTC, and `data` is an object.

### Event list

| Event | Sent when | `data` |
|---|---|---|
| `connection.established` | A client connects (to that client only) | `{"simulation_state": string}` |
| `report.created` | `POST /api/reports`, and once for each simulator report | Report object |
| `report.updated` | `PATCH /api/reports/{id}` | Report object |
| `report.deleted` | `DELETE /api/reports/{id}` | `{"id": integer}` |
| `incident.created` | `POST /api/incidents`, and the simulator run | IncidentSummary object |
| `incident.updated` | Incident status change, crew assignment | IncidentSummary object |
| `valve.updated` | `POST /api/valves/{id}/toggle` | Valve object |
| `crew.updated` | A crew is assigned, or released when its incident is resolved | Crew object |
| `topology.updated` | Any node or edge status changed after a valve toggle, an incident change, or a simulator reset or failure cleanup | `{"nodes": {id: status}, "edges": {id: status}}` with changed ids only |
| `simulation.state_changed` | The simulation state changes (`running`, `completed`, `idle`) | `{"state": string, "incident_id": integer or null}` |
| `pong` | The client sent `ping` (to that client only) | `{}` |

Order of events within one operation: the entity event (`incident.created`, `valve.updated`, ...) is sent first, then `crew.updated` if relevant, then `topology.updated`. `topology.updated` is sent only when at least one status changed. Both the `nodes` and `edges` keys are always present in it, and either can be an empty object.

A mutating REST call broadcasts only after its database commit succeeds.

### Example payloads

`connection.established`:

```json
{
  "event": "connection.established",
  "timestamp": "2025-03-14T09:29:58.120344Z",
  "data": {"simulation_state": "idle"}
}
```

`report.created` (`report.updated` has the same shape):

```json
{
  "event": "report.created",
  "timestamp": "2025-03-14T09:30:12.482011Z",
  "data": {
    "id": 1,
    "building_id": "B1",
    "report_type": "low_pressure",
    "description": "Water pressure has dropped sharply on the ground floor of Block B1.",
    "reporter_name": "Ananya Rao",
    "status": "open",
    "source": "simulator",
    "incident_id": null,
    "created_at": "2025-03-14T09:30:12.481530Z",
    "updated_at": "2025-03-14T09:30:12.481530Z"
  }
}
```

`report.deleted`:

```json
{
  "event": "report.deleted",
  "timestamp": "2025-03-14T09:40:01.003210Z",
  "data": {"id": 12}
}
```

`incident.created` (`incident.updated` has the same shape):

```json
{
  "event": "incident.created",
  "timestamp": "2025-03-14T09:30:15.010442Z",
  "data": {
    "id": 1,
    "title": "Mainline B Rupture: Wing B pressure loss",
    "status": "open",
    "source": "simulator",
    "root_cause_id": "P5",
    "root_cause_type": "pipe",
    "root_cause_label": "Branch B Leak",
    "root_cause_confidence": 0.95,
    "recommended_valve_id": "V3",
    "crew_id": null,
    "created_at": "2025-03-14T09:30:15.002114Z",
    "updated_at": "2025-03-14T09:30:15.002114Z"
  }
}
```

`valve.updated`:

```json
{
  "event": "valve.updated",
  "timestamp": "2025-03-14T09:31:20.320118Z",
  "data": {
    "id": "V3",
    "label": "Valve V3 (Branch B)",
    "state": "closed",
    "controlled_nodes": ["B1", "B2", "B3", "WB"]
  }
}
```

`crew.updated`:

```json
{
  "event": "crew.updated",
  "timestamp": "2025-03-14T09:31:40.872903Z",
  "data": {
    "id": "C1",
    "name": "Alpha Team",
    "specialty": "Pipe repair",
    "availability": "assigned",
    "incident_id": 1
  }
}
```

`topology.updated`. The first example is sent when the scenario creates its incident (pipe P5 becomes `fault`). The second is sent when the operator closes V3:

```json
{
  "event": "topology.updated",
  "timestamp": "2025-03-14T09:30:15.020771Z",
  "data": {"nodes": {}, "edges": {"P5": "fault"}}
}
```

```json
{
  "event": "topology.updated",
  "timestamp": "2025-03-14T09:31:20.331009Z",
  "data": {
    "nodes": {"V3": "isolated", "WB": "starved", "B1": "starved", "B2": "starved", "B3": "starved"},
    "edges": {"P4": "isolated", "P9": "isolated", "P10": "isolated", "P11": "isolated"}
  }
}
```

`simulation.state_changed`:

```json
{
  "event": "simulation.state_changed",
  "timestamp": "2025-03-14T09:30:12.100583Z",
  "data": {"state": "running", "incident_id": null}
}
```

```json
{
  "event": "simulation.state_changed",
  "timestamp": "2025-03-14T09:30:15.030612Z",
  "data": {"state": "completed", "incident_id": 1}
}
```

`pong`:

```json
{
  "event": "pong",
  "timestamp": "2025-03-14T09:30:30.000417Z",
  "data": {}
}
```

### Event sequence of a simulator run

`POST /api/simulator/mainline-b-rupture` produces, in this order:

1. `simulation.state_changed` with `{"state": "running", "incident_id": null}`
2. Nine `report.created` events, about `HYDROTRACE_SIM_STEP_DELAY_MS` apart
3. `incident.created`
4. `topology.updated` with `{"nodes": {}, "edges": {"P5": "fault"}}`
5. `simulation.state_changed` with `{"state": "completed", "incident_id": <id>}`

`POST /api/simulator/reset` sends `topology.updated` (when something changed) and then `simulation.state_changed` with `{"state": "idle", "incident_id": null}`. It does not send `report.deleted` or `incident.updated` for the deleted data, so the dashboard should clear its report and incident lists when it receives the `idle` state.

### How the dashboard applies `topology.updated`

`topology.updated` is a patch on top of the last `GET /api/topology` response, not a full snapshot. For each entry in `data.nodes`, set the `data.status` of the node with that id. For each entry in `data.edges`, set the `data.status` of the edge with that id. Ids that are not listed keep their current status. The patch never adds or removes nodes or edges and does not change valve `state`. Valve `state` changes arrive in `valve.updated` (use `data.id` and `data.state`).

```js
function applyTopologyUpdate(topology, { nodes = {}, edges = {} }) {
  return {
    nodes: topology.nodes.map((n) =>
      n.id in nodes ? { ...n, data: { ...n.data, status: nodes[n.id] } } : n
    ),
    edges: topology.edges.map((e) =>
      e.id in edges ? { ...e, data: { ...e.data, status: edges[e.id] } } : e
    ),
  };
}
```

---

## 4. Frontend integration notes for Member 3 (React Flow)

- **Direct mapping.** Each object in `nodes` already has the React Flow node fields `id`, `type`, `position`, and `data`. Each edge has `id`, `source`, `target`, and `data`. Pass them to `<ReactFlow nodes={...} edges={...} />` without computing a layout. Register custom components for the node types `tank`, `junction`, `building`, `wing`, and `valve` in `nodeTypes`. `label` is a top-level field, so copy it into `data.label` if your custom node reads it from `data`.
- **Styling by status.** Read `data.status` on nodes and edges. Node status values are `healthy`, `fault`, `isolated`, `starved`. Edge status values are `healthy`, `fault`, `isolated`. A valve node also has `data.state` (`open` or `closed`).
- **Start-up order.** Open the WebSocket first, then call `GET /api/topology`, `GET /api/reports`, `GET /api/incidents`, `GET /api/crews`, and `GET /api/dashboard/summary`. Apply events that arrive while the REST calls are running after the responses are in. After every reconnect, repeat the REST calls, because the server does not replay events.
- **Keeping state in sync.** Use `topology.updated` as a patch (see above) and `valve.updated` for valve `state`. For lists, upsert by `id` on `report.created`, `report.updated`, `incident.created`, `incident.updated`, and `crew.updated`, and remove on `report.deleted`.
- **Merged reports.** When an incident is created or resolved, the linked reports change status but no `report.updated` event is sent. Refetch `GET /api/reports` (or update the linked reports locally) after `incident.created` and after `incident.updated` with status `resolved`.
- **Reset.** On `simulation.state_changed` with state `idle`, refetch topology, reports, incidents, crews, and the summary. Deleted simulator data is not announced one by one.
- **Closing a valve.** To preview, call `POST /api/valves/{id}/simulate-close` and highlight `starved_nodes`. To act, call `POST /api/valves/{id}/toggle` with `{"incident_id": <id>}` so the action appears in the incident history. The `valve.updated` and `topology.updated` events then update every open dashboard.
- **Demo flow.** `POST /api/simulator/mainline-b-rupture` (edge P5 turns `fault`, the incident recommends V3), then `POST /api/valves/V3/toggle` (V3 `isolated`, Wing B and its three buildings `starved`, Wing A unchanged), then `POST /api/incidents/{id}/assign-crew`, then `PATCH /api/incidents/{id}` with `{"status": "resolved"}`, then `POST /api/simulator/reset`. After resolving, the P5 fault clears, but V3 stays closed until you toggle it or reset.
- **Alerts.** Show `critical_alerts` from `GET /api/dashboard/summary` as the "academic blocks without water" banner. Refresh the summary after each `topology.updated`, `report.*`, `incident.*`, or `simulation.state_changed` event.
- **Errors.** Show `detail` when it is a string. When it is a list (422), show `detail[0].msg` and use `detail[0].loc[-1]` to find the field.
- **Cross-origin.** The browser origin must be in `HYDROTRACE_CORS_ORIGINS` (default ports 3000 and 5173).

---

## 5. Graph engine contract for Member 1

The backend calls Member 1's code only through `services/graph_adapter.py`. Routes and services never import the engine. The adapter imports the module named by `HYDROTRACE_GRAPH_ENGINE_MODULE` (default `graph_engine`) at startup. The module must be importable from the Python path of the backend (for example `graph_engine.py` in the project root) and must define two plain synchronous functions:

```python
def find_root_cause(graph: dict, reports: list[dict]) -> dict: ...
def simulate_valve(graph: dict, valve_id: str) -> dict: ...
```

Both are called with positional arguments. The adapter passes deep copies, so the engine can modify its inputs without side effects, but it should be pure anyway.

### Graph dictionary (input of both functions)

Built from the database on every call (`services/topology_service.py`, `load_graph`). Edges are directed in the flow direction, from the tank outward.

```json
{
  "nodes": [
    {"id": "T1", "type": "tank", "label": "Tank T1", "position": {"x": 400.0, "y": 0.0}},
    {"id": "J1", "type": "junction", "label": "Mainline Junction", "position": {"x": 400.0, "y": 200.0}},
    {"id": "V1", "type": "valve", "label": "Valve V1 (Mainline)", "state": "open", "position": {"x": 400.0, "y": 100.0}},
    {"id": "WB", "type": "wing", "label": "Wing B", "is_academic": false, "position": {"x": 600.0, "y": 400.0}},
    {"id": "B1", "type": "building", "label": "Block B1", "is_academic": true, "position": {"x": 480.0, "y": 520.0}}
  ],
  "edges": [
    {"id": "P1", "source": "T1", "target": "V1", "label": "Tank outlet"},
    {"id": "P9", "source": "WB", "target": "B1", "label": "Wing B to Block B1"}
  ]
}
```

(Abridged. The real graph has all 12 nodes and 11 edges of the seeded network.)

| Field | Type | Notes |
|---|---|---|
| `nodes` | list of dict | Order: tanks, junctions, valves, then wings and buildings, each group sorted by id (`A1`, `A2`, `B1`, `B2`, `B3`, `WA`, `WB`) |
| `nodes[].id` | str | Unique across nodes |
| `nodes[].type` | str | `tank`, `junction`, `valve`, `wing`, or `building` |
| `nodes[].label` | str | |
| `nodes[].position` | dict | `{"x": float, "y": float}` |
| `nodes[].state` | str | Valves only: `"open"` or `"closed"` |
| `nodes[].is_academic` | bool | Wings and buildings only |
| `edges` | list of dict | |
| `edges[].id` | str | Pipe id |
| `edges[].source` | str | Node id the water flows from |
| `edges[].target` | str | Node id the water flows to |
| `edges[].label` | str | Pipe name |

Supply semantics used by the backend: a node is supplied when it can be reached from a tank by following edges in direction, without passing through a closed valve (a closed valve itself is reached but not passed). The seeded network is a tree, so the supply path from the tank to a building is unique.

### `find_root_cause(graph, reports)`

Input `reports` is a list of dicts, one per report linked to the incident:

| Field | Type | Notes |
|---|---|---|
| `id` | int | Report id |
| `building_id` | str | A node id from the graph (a `building` node) |
| `report_type` | str | `"leak"`, `"overflow"`, or `"low_pressure"` |
| `created_at` | str | ISO 8601 UTC with `Z` suffix |

The description, reporter, and status are not passed.

Required output, a dict `RootCauseResult`:

| Field | Type | Rules |
|---|---|---|
| `root_cause_id` | str | Non-empty. The id of a pipe (edge id, such as `"P5"`) or of a node |
| `root_cause_type` | str | `"pipe"` or `"node"` |
| `label` | str | Human-readable name, for example `"Branch B Leak"` |
| `confidence` | float | A number from 0.0 to 1.0 (an int is accepted). `bool` is rejected |

```json
{"root_cause_id": "P5", "root_cause_type": "pipe", "label": "Branch B Leak", "confidence": 0.95}
```

Extra keys are dropped. The id should exist in the graph: a pipe id marks that edge as `fault` in `GET /api/topology`, and the backend uses the id to choose the recommended valve. For a root cause that is not in the graph, no valve is recommended (`recommended_valve_id` is null).

Expected result for the demo: nine reports in `B1`, `B2`, and `B3` give `P5`, `pipe`, `Branch B Leak`.

### `simulate_valve(graph, valve_id)`

`valve_id` is a valve node id such as `"V3"`. The function must evaluate the graph as if that valve were closed, in addition to the valves already `closed` in the `graph`.

Required output, a dict `IsolationResult`:

| Field | Type | Rules |
|---|---|---|
| `valve_id` | str | Must equal the requested `valve_id` |
| `starved_nodes` | list[str] | Ids of non-valve nodes (junctions, wings, buildings) that have no open supply path from a tank after the valve closes. Includes nodes that were already starved by other closed valves |
| `unaffected_nodes` | list[str] | Ids of the remaining non-valve nodes that are still supplied |
| `impact_count` | int | Non-negative integer (`bool` is rejected). The number of starved nodes whose type is `wing` or `building` |

```json
{
  "valve_id": "V3",
  "starved_nodes": ["B1", "B2", "B3", "WB"],
  "unaffected_nodes": ["T1", "J1", "A1", "A2", "WA"],
  "impact_count": 4
}
```

Together `starved_nodes` and `unaffected_nodes` should cover every non-valve node exactly once, and valve nodes appear in neither list. The adapter checks only types, not these semantics. The backend relies on them:

- `GET /api/valves` shows `starved_nodes` as `controlled_nodes`.
- The recommended valve for an incident is chosen by calling `simulate_valve` for every valve on the supply path from the tank to the root cause. A valve qualifies when both ends of the root cause pipe (or the root cause node) end up starved or behind a closed valve. The qualifying valve with the lowest `impact_count` wins, and the lowest valve id breaks ties. For the demo, V1 gives `impact_count` 7 and V3 gives 4, so V3 is recommended.

The function may raise for an unknown valve id. The backend checks that the valve exists before it calls the adapter.

### Validation and fallback behavior

The adapter exposes `find_root_cause(graph, reports)`, `simulate_valve(graph, valve_id)`, and `engine_mode()` (returns `"real"` or `"mock"`). The result has the same fields in both modes.

| Situation | Behavior |
|---|---|
| `HYDROTRACE_FORCE_MOCK=true` | Mock mode, even if `graph_engine` is importable. A warning is logged |
| The engine module cannot be imported | Mock mode and a warning in the log |
| The module lacks `find_root_cause` or `simulate_valve` | Mock mode and a warning in the log |
| Real mode, the engine raises an exception | The error is logged and the mock result for that call is returned |
| Real mode, the result is not a dict, misses a field, has a wrong type, `root_cause_type` is not `pipe` or `node`, `confidence` is outside 0 to 1, `valve_id` differs from the request, or `impact_count` is negative | The error is logged and the mock result for that call is returned |
| Real mode, valid result | Returned after normalization (`confidence` becomes a float, extra keys are dropped) |

The mock engine (`services/mock_engine.py`) works like this:

- `find_root_cause` finds the lowest common ancestor of the reported buildings in the supply tree, moves up to the wing (or junction) if the ancestor is a building or valve, and returns the pipe that feeds that node. The label is `Branch X Leak` for a wing named `Wing X`, `Mainline Leak` for the first junction, and `<node label> Feed Leak` otherwise. `confidence` is `min(0.95, 0.5 + 0.05 * number_of_reports)`. If no reported building is reachable from a tank, it blames the first tank (`root_cause_type` `"node"`).
- `simulate_valve` closes the valve in a copy of the graph, computes the supplied nodes, and splits all non-valve nodes into `starved_nodes` and `unaffected_nodes`.

To switch to the real engine, put `graph_engine.py` where the backend can import it, make sure the functions return the fields above, and start the backend without `HYDROTRACE_FORCE_MOCK`. Check `engine_mode()` or the start-up log to see which mode is active. No route changes are needed.
