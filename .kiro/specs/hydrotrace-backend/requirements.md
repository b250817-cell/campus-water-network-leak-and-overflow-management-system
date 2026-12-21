# Requirements Document

## Introduction

HydroTrace is a campus water network leak and overflow management system built by a four-member hackathon team. This document specifies the backend owned by Member 2 (Backend API and Mock Data). The backend is a Python FastAPI service that stores data in SQLite through SQLAlchemy, exposes REST endpoints and a WebSocket channel, wraps Member 1's graph engine functions `find_root_cause()` and `simulate_valve()` behind an adapter with mock implementations, and includes a Fault Scenario Simulator that demonstrates the "Mainline B Rupture" scenario. Member 3's React Flow dashboard and Member 4's reporting portal consume the backend.

The sample campus network is: Tank T1 supplies Wing A and Wing B. Wing A contains Block A1 and CS Lab A2. Wing B contains Block B1, Block B2 and Hostel B3. Valve V1 is the mainline valve. Valve V2 controls the Wing A branch and Valve V3 controls the Wing B branch.

## Glossary

- **Backend**: The HydroTrace FastAPI application, including its REST routes, WebSocket endpoint, services, and SQLite database.
- **Database**: The SQLite database accessed through SQLAlchemy that persists all Backend data.
- **Report**: A complaint submitted about a leak, overflow, or low-pressure condition at a building.
- **Report_Type**: One of `leak`, `overflow`, or `low_pressure`.
- **Report_Status**: One of `open`, `merged`, `resolved`, or `dismissed`.
- **Incident**: A record that groups related Reports and tracks a suspected network fault.
- **Incident_Status**: One of `open`, `investigating`, `crew_assigned`, `isolated`, or `resolved`.
- **Incident_History**: The ordered log of events recorded for an Incident, such as creation, status changes, valve actions, and crew assignments.
- **Topology**: The campus water network made up of Nodes and Edges.
- **Node**: A Topology element that is a tank, junction, building, or valve.
- **Edge**: A Topology pipe connecting two Nodes.
- **Node_Status**: One of `healthy`, `fault`, `isolated`, or `starved`.
- **Edge_Status**: One of `healthy`, `fault`, or `isolated`.
- **Valve**: A controllable Node with a state of `open` or `closed`.
- **Crew**: A maintenance crew with a name and an availability of `available` or `assigned`.
- **Graph_Engine**: Member 1's Python module providing `find_root_cause()` and `simulate_valve()`.
- **Graph_Adapter**: The Backend module that is the only caller of Graph_Engine functions and provides a mock implementation of each function.
- **Root_Cause_Result**: The output of `find_root_cause()`, containing the root cause Node or Edge identifier, a label, and a confidence value.
- **Isolation_Result**: The output of `simulate_valve()`, containing the Valve identifier, the list of starved Nodes, the list of unaffected Nodes, and an impact count.
- **Fault_Simulator**: The Backend component that runs the Mainline B Rupture scenario.
- **Mainline_B_Scenario**: The simulated rupture of the Wing B branch pipe, labelled "Branch B Leak".
- **Simulation_State**: One of `idle`, `running`, or `completed`.
- **Live_Channel**: The WebSocket endpoint at `/ws/live`.
- **Live_Event**: A JSON message sent over the Live_Channel, containing an `event` name, a `timestamp`, and a `data` payload.
- **Dashboard**: Member 3's React Flow web application, which acts as a client of the Backend.
- **Seed_Data**: The sample network, buildings, Valves, and Crews that the Backend loads into the Database.

## Requirements

### Requirement 1: Project Structure and Startup

**User Story:** As a team member, I want a clearly organized backend that starts with one command, so that I and my teammates can run and extend it locally.

#### Acceptance Criteria

1. THE Backend SHALL organize source code into separate `routes`, `models`, `schemas`, `services`, and `data` folders.
2. THE Backend SHALL provide `main.py`, `database.py`, `requirements.txt`, `README.md`, and `API_DOCUMENTATION.md` in the project root.
3. WHEN the Backend process starts, THE Backend SHALL create all Database tables that do not yet exist.
4. WHEN the Backend process starts and the Database contains no Topology data, THE Backend SHALL load the Seed_Data into the Database.
5. WHEN the Backend process starts and the Database already contains Topology data, THE Backend SHALL NOT overwrite the existing data with Seed_Data.
6. THE Backend SHALL serve its HTTP API and WebSocket endpoint on a single configurable port, defaulting to 8000.
7. THE Backend SHALL expose a `GET /health` endpoint that returns HTTP 200 with a JSON body containing a `status` field.

### Requirement 2: Data Persistence

**User Story:** As a developer, I want all operational data stored in SQLite, so that the state survives restarts and can be inspected.

#### Acceptance Criteria

1. THE Backend SHALL store Reports, Incidents, Incident_History entries, tanks, pipes, Valves, buildings, and Crews in the Database through SQLAlchemy models.
2. THE Backend SHALL store the Database in a single SQLite file whose path is configurable through an environment variable.
3. WHEN a Report is linked to an Incident, THE Database SHALL record the relationship so that the Reports of an Incident can be retrieved.
4. WHEN the Backend process restarts, THE Backend SHALL return previously stored Reports, Incidents, Valve states, Crew assignments, and the Simulation_State unchanged.
5. IF a Database write fails, THEN THE Backend SHALL roll back the transaction and return HTTP 500 with a JSON error body.

### Requirement 3: Seed Network Data

**User Story:** As a frontend developer, I want a ready sample campus network, so that I can build the dashboard before real data exists.

#### Acceptance Criteria

1. THE Seed_Data SHALL define tank T1, Wing A, Wing B, Block A1, CS Lab A2, Block B1, Block B2, Hostel B3, Valve V1, Valve V2, and Valve V3.
2. THE Seed_Data SHALL connect T1 to V1, V1 to a mainline junction, the junction to V2 and V3, V2 to Wing A, V3 to Wing B, Wing A to Block A1 and CS Lab A2, and Wing B to Block B1, Block B2, and Hostel B3.
3. THE Seed_Data SHALL set the initial state of V1, V2, and V3 to `open`.
4. THE Seed_Data SHALL set the initial Node_Status of every Node and the initial Edge_Status of every Edge to `healthy`.
5. THE Seed_Data SHALL define at least three Crews, each with an initial availability of `available`.
6. THE Seed_Data SHALL assign every Node a two-dimensional position so that the Dashboard can draw the Topology without computing a layout.

### Requirement 4: Reports API

**User Story:** As a campus user or reporting portal, I want to submit and track leak, overflow, and low-pressure complaints, so that maintenance staff can act on them.

#### Acceptance Criteria

1. WHEN a client sends `POST /api/reports` with a valid building identifier, Report_Type, and description, THE Backend SHALL store the Report with Report_Status `open` and return HTTP 201 with the stored Report.
2. WHEN a client sends `GET /api/reports`, THE Backend SHALL return all stored Reports.
3. WHERE the `status`, `type`, or `building_id` query parameter is supplied to `GET /api/reports`, THE Backend SHALL return only Reports matching every supplied parameter.
4. WHEN a client sends `GET /api/reports/{report_id}` for an existing Report, THE Backend SHALL return that Report.
5. WHEN a client sends `PATCH /api/reports/{report_id}` with a valid Report_Status, THE Backend SHALL update the Report and return the updated Report.
6. WHEN a client sends `DELETE /api/reports/{report_id}` for an existing Report, THE Backend SHALL delete the Report and return HTTP 204.
7. IF a Report submission references a building identifier that does not exist, THEN THE Backend SHALL return HTTP 422 with a JSON error body naming the invalid field.
8. IF a Report submission contains a Report_Type that is not `leak`, `overflow`, or `low_pressure`, THEN THE Backend SHALL return HTTP 422 with a JSON error body naming the invalid field.
9. IF a request references a Report identifier that does not exist, THEN THE Backend SHALL return HTTP 404 with a JSON error body.
10. WHEN a Report is created, updated, or deleted, THE Backend SHALL send a `report.created`, `report.updated`, or `report.deleted` Live_Event respectively.

### Requirement 5: Incidents API

**User Story:** As a maintenance coordinator, I want to create incidents from reports, view their details, and update their status, so that I can manage faults end to end.

#### Acceptance Criteria

1. WHEN a client sends `POST /api/incidents` with a title and a list of existing Report identifiers, THE Backend SHALL create an Incident with Incident_Status `open`, link the Reports to it, set their Report_Status to `merged`, and return HTTP 201 with the Incident.
2. WHEN a client sends `GET /api/incidents`, THE Backend SHALL return all Incidents.
3. WHERE the `status` query parameter is supplied to `GET /api/incidents`, THE Backend SHALL return only Incidents with that Incident_Status.
4. WHEN a client sends `GET /api/incidents/{incident_id}`, THE Backend SHALL return the Incident with its linked Reports, root cause, recommended Valve, assigned Crew, and Incident_History.
5. WHEN a client sends `PATCH /api/incidents/{incident_id}` with a valid Incident_Status, THE Backend SHALL update the Incident and return the updated Incident.
6. WHEN an Incident is created with at least one linked Report, THE Backend SHALL call the Graph_Adapter `find_root_cause` function and store the returned Root_Cause_Result on the Incident.
7. WHEN an Incident has a stored Root_Cause_Result, THE Backend SHALL call the Graph_Adapter `simulate_valve` function and store the recommended Valve identifier on the Incident.
8. WHEN an Incident reaches Incident_Status `resolved`, THE Backend SHALL set the Report_Status of every linked Report to `resolved`.
9. IF an Incident creation request lists a Report identifier that does not exist, THEN THE Backend SHALL return HTTP 422 and SHALL NOT create the Incident.
10. IF a client requests an Incident identifier that does not exist, THEN THE Backend SHALL return HTTP 404 with a JSON error body.
11. IF an Incident update contains an Incident_Status that is not defined, THEN THE Backend SHALL return HTTP 422 and SHALL NOT change the Incident.
12. WHEN an Incident is created or updated, THE Backend SHALL send an `incident.created` or `incident.updated` Live_Event respectively.

### Requirement 6: Incident History

**User Story:** As a coordinator, I want a timeline of everything that happened to an incident, so that I can audit decisions during and after the event.

#### Acceptance Criteria

1. WHEN an Incident is created, THE Backend SHALL append an Incident_History entry of kind `created`.
2. WHEN an Incident_Status changes, THE Backend SHALL append an Incident_History entry of kind `status_changed` containing the previous and new Incident_Status.
3. WHEN a Valve is toggled or a valve closure is simulated for an Incident, THE Backend SHALL append an Incident_History entry of kind `valve_action` containing the Valve identifier and action.
4. WHEN a Crew is assigned to an Incident, THE Backend SHALL append an Incident_History entry of kind `crew_assigned` containing the Crew identifier.
5. WHEN a client sends `GET /api/incidents/{incident_id}/history`, THE Backend SHALL return the Incident_History entries of that Incident ordered by timestamp ascending.
6. THE Backend SHALL record a UTC timestamp on every Incident_History entry.

### Requirement 7: Topology API for the Dashboard

**User Story:** As the Dashboard developer, I want topology data with node and edge statuses in a React Flow-friendly shape, so that I can render the live map directly.

#### Acceptance Criteria

1. WHEN a client sends `GET /api/topology`, THE Backend SHALL return JSON containing a `nodes` list and an `edges` list.
2. THE Backend SHALL include in each Node object an `id`, `type`, `label`, `position` with `x` and `y`, and `data` containing `status`.
3. THE Backend SHALL include in each Edge object an `id`, `source`, `target`, and `data` containing `status`.
4. THE Backend SHALL set the Node `type` to one of `tank`, `junction`, `building`, `wing`, or `valve`.
5. WHERE a Node is a Valve, THE Backend SHALL include the Valve `state` of `open` or `closed` in the Node `data`.
6. WHEN a client sends `GET /api/topology/tanks`, `GET /api/topology/pipes`, `GET /api/topology/valves`, or `GET /api/topology/buildings`, THE Backend SHALL return the stored records of the corresponding kind.
7. WHILE an Incident that is not `resolved` has a Root_Cause_Result, THE Backend SHALL report the root cause Node or Edge with status `fault` in `GET /api/topology`.
8. WHILE a Valve is `closed`, THE Backend SHALL report each Node that has lost its supply path from a tank as `starved` and the closed Valve as `isolated` in `GET /api/topology`.
9. THE Backend SHALL derive Node_Status and Edge_Status from the current Valve states and active Incidents on every `GET /api/topology` request.

### Requirement 8: Valves API

**User Story:** As an operator, I want to view valves, toggle them, and preview closing a valve, so that I can isolate a fault with minimal impact.

#### Acceptance Criteria

1. WHEN a client sends `GET /api/valves`, THE Backend SHALL return every Valve with its identifier, label, state, and the Nodes it controls.
2. WHEN a client sends `GET /api/valves/{valve_id}` for an existing Valve, THE Backend SHALL return that Valve.
3. WHEN a client sends `POST /api/valves/{valve_id}/toggle`, THE Backend SHALL change the Valve state from `open` to `closed` or from `closed` to `open`, persist it, and return the updated Valve.
4. WHEN a client sends `POST /api/valves/{valve_id}/simulate-close`, THE Backend SHALL call the Graph_Adapter `simulate_valve` function and return the Isolation_Result.
5. WHEN a client sends `POST /api/valves/{valve_id}/simulate-close`, THE Backend SHALL leave the Valve state and all stored data unchanged.
6. WHEN a Valve state changes, THE Backend SHALL send a `valve.updated` Live_Event containing the new Valve state.
7. IF a request references a Valve identifier that does not exist, THEN THE Backend SHALL return HTTP 404 with a JSON error body.
8. WHERE an `incident_id` is supplied to a toggle request, THE Backend SHALL record the toggle in that Incident's Incident_History.

### Requirement 9: Maintenance Crews API

**User Story:** As a coordinator, I want to see crews and assign them to incidents, so that repairs begin quickly.

#### Acceptance Criteria

1. WHEN a client sends `GET /api/crews`, THE Backend SHALL return all Crews with their availability and assigned Incident, if any.
2. WHERE the `availability` query parameter is supplied to `GET /api/crews`, THE Backend SHALL return only Crews with that availability.
3. WHEN a client sends `POST /api/incidents/{incident_id}/assign-crew` with the identifier of an `available` Crew, THE Backend SHALL assign the Crew to the Incident, set the Crew availability to `assigned`, set the Incident_Status to `crew_assigned`, and return the updated Incident.
4. IF an assignment request names a Crew whose availability is `assigned`, THEN THE Backend SHALL return HTTP 409 and SHALL NOT change the Crew or the Incident.
5. IF an assignment request names a Crew or an Incident that does not exist, THEN THE Backend SHALL return HTTP 404 with a JSON error body.
6. WHEN an Incident with an assigned Crew reaches Incident_Status `resolved`, THE Backend SHALL set the Crew availability to `available`.
7. WHEN a Crew is assigned or released, THE Backend SHALL send a `crew.updated` Live_Event.

### Requirement 10: Graph Engine Adapter

**User Story:** As Member 2, I want Member 1's functions behind a single adapter with mock fallbacks, so that I can build and demo now and switch to the real engine later without changing routes.

#### Acceptance Criteria

1. THE Graph_Adapter SHALL be a separate module that provides `find_root_cause` and `simulate_valve` functions with fixed input and output schemas.
2. THE Backend SHALL call Graph_Engine functions only through the Graph_Adapter.
3. WHERE the Graph_Engine module can be imported at startup, THE Graph_Adapter SHALL delegate to the real `find_root_cause()` and `simulate_valve()` functions.
4. IF the Graph_Engine module cannot be imported at startup, THEN THE Graph_Adapter SHALL use its mock implementations and log a warning that mock mode is active.
5. THE Graph_Adapter SHALL accept an environment setting that forces mock mode regardless of Graph_Engine availability.
6. WHEN the Graph_Adapter mock `find_root_cause` receives Reports whose buildings are all in Wing B, THE Graph_Adapter SHALL return a Root_Cause_Result identifying "Branch B Leak".
7. WHEN the Graph_Adapter mock `simulate_valve` receives Valve V3, THE Graph_Adapter SHALL return an Isolation_Result in which Block B1, Block B2, and Hostel B3 are starved and Block A1 and CS Lab A2 are unaffected.
8. WHEN the Graph_Adapter mock `simulate_valve` receives any Valve, THE Graph_Adapter SHALL compute the starved Nodes as the Nodes that have no open supply path from a tank after that Valve closes.
9. IF a Graph_Engine function raises an exception, THEN THE Graph_Adapter SHALL log the error and return the mock result for that call.
10. THE Graph_Adapter SHALL return the same output fields in mock mode and in real mode.

### Requirement 11: Mainline B Rupture Simulator Trigger

**User Story:** As a presenter, I want one API call that stages the Mainline B Rupture, so that I can demonstrate the full detection and isolation flow live.

#### Acceptance Criteria

1. WHEN a client sends `POST /api/simulator/mainline-b-rupture`, THE Fault_Simulator SHALL set the Simulation_State to `running`.
2. WHEN the Fault_Simulator starts, THE Fault_Simulator SHALL create 9 Reports with Report_Status `open` located in Block B1, Block B2, and Hostel B3, using Report_Types `leak` and `low_pressure`.
3. WHEN the Fault_Simulator has created the 9 Reports, THE Fault_Simulator SHALL merge all 9 Reports into exactly 1 Incident.
4. WHEN the Fault_Simulator creates the Incident, THE Fault_Simulator SHALL obtain the root cause through the Graph_Adapter and the Incident SHALL identify "Branch B Leak" as its root cause.
5. WHEN the Incident identifies "Branch B Leak", THE Fault_Simulator SHALL obtain the recommendation through the Graph_Adapter and the Incident SHALL recommend Valve V3 as the minimum-impact isolation Valve.
6. WHEN the Fault_Simulator completes, THE Fault_Simulator SHALL leave Wing A, Block A1, and CS Lab A2 with Node_Status `healthy`.
7. WHEN the Fault_Simulator completes, THE Fault_Simulator SHALL leave Valve V3 in state `open` so that the operator can toggle it from the Dashboard.
8. WHEN the Fault_Simulator completes, THE Fault_Simulator SHALL set the Simulation_State to `completed` and return HTTP 200 with the Incident identifier, the 9 Report identifiers, the root cause, and the recommended Valve.
9. IF a client triggers the simulator while the Simulation_State is `running` or `completed`, THEN THE Backend SHALL return HTTP 409 and SHALL NOT create additional Reports or Incidents.
10. WHEN the Fault_Simulator creates each Report and the Incident, THE Backend SHALL send the corresponding `report.created` and `incident.created` Live_Events.
11. WHEN the Simulation_State changes, THE Backend SHALL send a `simulation.state_changed` Live_Event containing the new Simulation_State.
12. WHEN a client sends `GET /api/simulator/status`, THE Backend SHALL return the current Simulation_State and the identifier of the simulated Incident, if any.

### Requirement 12: Simulator Reset

**User Story:** As a presenter, I want to reset the demo to a clean state, so that I can run it repeatedly.

#### Acceptance Criteria

1. WHEN a client sends `POST /api/simulator/reset`, THE Fault_Simulator SHALL delete the Reports, Incidents, and Incident_History entries created by the simulation.
2. WHEN a client sends `POST /api/simulator/reset`, THE Fault_Simulator SHALL set every Valve to `open`, every Node_Status and Edge_Status to `healthy`, and every Crew availability to `available`.
3. WHEN a client sends `POST /api/simulator/reset`, THE Fault_Simulator SHALL set the Simulation_State to `idle` and return HTTP 200.
4. WHEN the reset completes, THE Backend SHALL send a `simulation.state_changed` Live_Event with Simulation_State `idle`.
5. WHEN a client sends `POST /api/simulator/reset` while the Simulation_State is `idle`, THE Backend SHALL return HTTP 200 and leave Reports, Incidents, and Incident_History entries unchanged.
6. WHEN the reset completes, THE Backend SHALL allow the Mainline_B_Scenario to be triggered again with the same results as the first run.

### Requirement 13: Live WebSocket Channel

**User Story:** As the Dashboard developer, I want real-time pushes, so that the map and alerts update without polling.

#### Acceptance Criteria

1. THE Backend SHALL accept WebSocket connections at `/ws/live`.
2. WHEN a client connects to the Live_Channel, THE Backend SHALL send a `connection.established` Live_Event containing the current Simulation_State.
3. WHEN a Report is created or updated, THE Backend SHALL broadcast a Live_Event to every connected Live_Channel client.
4. WHEN an Incident is created or updated, THE Backend SHALL broadcast a Live_Event to every connected Live_Channel client.
5. WHEN a Valve state changes, THE Backend SHALL broadcast a Live_Event to every connected Live_Channel client.
6. WHEN the Simulation_State changes, THE Backend SHALL broadcast a Live_Event to every connected Live_Channel client.
7. WHEN a Valve state change or Incident change alters any Node_Status or Edge_Status, THE Backend SHALL broadcast a `topology.updated` Live_Event containing the changed Node and Edge statuses.
8. THE Backend SHALL format every Live_Event as JSON with the fields `event`, `timestamp`, and `data`.
9. WHEN a Live_Channel client disconnects, THE Backend SHALL remove that client from the broadcast list without affecting other clients.
10. IF sending a Live_Event to one client fails, THEN THE Backend SHALL remove that client and continue sending to the remaining clients.
11. WHEN a Live_Channel client sends the text `ping`, THE Backend SHALL reply with a `pong` Live_Event.

### Requirement 14: Frontend Compatibility and CORS

**User Story:** As the Dashboard developer, I want a stable and browser-accessible API contract, so that my React app works against the backend without proxies.

#### Acceptance Criteria

1. THE Backend SHALL send CORS headers permitting requests from the origins listed in a configurable setting, defaulting to `http://localhost:3000` and `http://localhost:5173`.
2. THE Backend SHALL permit the HTTP methods GET, POST, PATCH, PUT, DELETE, and OPTIONS and all request headers in CORS responses.
3. THE Backend SHALL return all JSON field names in `snake_case`.
4. THE Backend SHALL return every timestamp in ISO 8601 UTC format.
5. THE Backend SHALL return every error as JSON containing a `detail` field.
6. WHEN a client requests `GET /docs`, THE Backend SHALL serve the interactive OpenAPI documentation.
7. WHEN a client sends `GET /api/dashboard/summary`, THE Backend SHALL return the count of open Reports, the count of active Incidents, the count of closed Valves, the count of starved Nodes, and the Simulation_State.
8. WHILE a Node has Node_Status `starved` and is a building flagged as an academic block, THE Backend SHALL include that building in the `critical_alerts` list of `GET /api/dashboard/summary`.

### Requirement 15: Documentation

**User Story:** As a teammate, I want setup and API documentation, so that I can run the backend and integrate with it quickly.

#### Acceptance Criteria

1. THE Backend SHALL include a `README.md` that states the Python version, installation steps, the run command, environment variables, and the demo steps for the Mainline_B_Scenario.
2. THE Backend SHALL include an `API_DOCUMENTATION.md` that lists every REST endpoint with its method, path, request body, response body, and error responses.
3. THE `API_DOCUMENTATION.md` SHALL describe the Live_Channel connection URL, every Live_Event name, and an example payload for each Live_Event.
4. THE `API_DOCUMENTATION.md` SHALL describe the input and output schemas that the Graph_Adapter expects from Member 1's `find_root_cause()` and `simulate_valve()` functions.
5. THE `requirements.txt` SHALL list every third-party package that the Backend imports.

### Requirement 16: Automated Verification

**User Story:** As Member 2, I want automated tests of the endpoints and the scenario, so that I can trust the backend before integration.

#### Acceptance Criteria

1. THE Backend SHALL include automated tests that call every REST endpoint listed in `API_DOCUMENTATION.md` against a temporary test Database.
2. THE Backend SHALL include an automated test that runs the Mainline_B_Scenario end to end and checks the 9 Reports, 1 Incident, the root cause "Branch B Leak", the recommended Valve V3, and the `healthy` status of Wing A.
3. THE Backend SHALL include an automated test that connects to the Live_Channel and checks that the Mainline_B_Scenario produces `report.created`, `incident.created`, and `simulation.state_changed` Live_Events.
4. THE Backend SHALL include an automated test that triggers the reset and then triggers the Mainline_B_Scenario a second time with the same results.
5. THE Backend SHALL include automated tests for the error responses defined in Requirements 4, 5, 8, 9, and 11.
