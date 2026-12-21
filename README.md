# campus-water-network-leak-and-overflow-management-system

## HydroTrace Backend

HydroTrace is a campus water network leak and overflow management system built by a four-member team. This repository holds the backend (Member 2: Backend API and Mock Data).

The backend is a single FastAPI process. It:

- stores reports, incidents, incident history, topology, valves, and crews in SQLite through SQLAlchemy;
- serves a REST API under `/api` and a WebSocket channel at `/ws/live`;
- reaches Member 1's graph engine (`find_root_cause()` and `simulate_valve()`) only through `services/graph_adapter.py`, which falls back to mock implementations when the engine is missing;
- includes a Fault Simulator that stages the "Mainline B Rupture" scenario for demos.

Member 3's React Flow dashboard and Member 4's reporting portal are the clients of this backend.

Full endpoint and event reference: [API_DOCUMENTATION.md](API_DOCUMENTATION.md).

## Python version

Python 3.11 or newer is supported. The development environment uses Python 3.14.5 through the Windows `py` launcher.

## Installation (Windows, PowerShell)

Run these commands from the repository root:

```powershell
py -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

To run the tests, also install the development dependencies (pytest, httpx, hypothesis, networkx):

```powershell
pip install -r requirements-dev.txt
```

## Running the server

```powershell
uvicorn main:app --reload --port 8000
```

or:

```powershell
python main.py
```

`python main.py` listens on `0.0.0.0` and uses the `PORT` environment variable (default 8000).

Once the server is running:

| URL | What it serves |
|---|---|
| `http://localhost:8000/docs` | Interactive OpenAPI (Swagger) UI |
| `http://localhost:8000/health` | Health check, returns `{"status": "ok"}` |
| `ws://localhost:8000/ws/live` | Live event WebSocket |

On first start the backend creates the SQLite tables and loads the seed network (12 nodes, 11 pipes, 3 crews). On later starts it keeps the existing data.

## Environment variables

All variables are optional.

| Variable | Default | Purpose |
|---|---|---|
| `HYDROTRACE_DB_PATH` | `./hydrotrace.db` | Path of the SQLite file |
| `HYDROTRACE_CORS_ORIGINS` | `http://localhost:3000,http://localhost:5173` | Comma-separated list of allowed CORS origins |
| `HYDROTRACE_FORCE_MOCK` | `false` | Set to `true` (also `1`, `yes`, `on`) to use the mock graph engine even if `graph_engine` is importable |
| `HYDROTRACE_GRAPH_ENGINE_MODULE` | `graph_engine` | Name of the module that provides Member 1's functions |
| `HYDROTRACE_SIM_STEP_DELAY_MS` | `300` | Pause in milliseconds between the simulated reports, so the dashboard receives them one by one |
| `PORT` | `8000` | Port used by `python main.py` |

PowerShell example:

```powershell
$env:HYDROTRACE_FORCE_MOCK = "true"
$env:HYDROTRACE_DB_PATH = ".\demo.db"
uvicorn main:app --reload --port 8000
```

## Running the tests

```powershell
.venv\Scripts\python.exe -m pytest -q
```

Each test uses a temporary SQLite file and sets the simulator step delay to 0.

## Project layout

```
.
├── main.py                 FastAPI app, CORS, routers, error handlers, startup
├── database.py             SQLAlchemy engine, session, init_db (create tables, seed)
├── config.py               Environment settings
├── requirements.txt        Runtime dependencies
├── requirements-dev.txt    Test dependencies (includes requirements.txt)
├── README.md
├── API_DOCUMENTATION.md    REST endpoints, live events, graph engine schemas
├── routes/                 reports, incidents, topology, valves, crews, simulator, dashboard, live
├── models/                 SQLAlchemy models
├── schemas/                Pydantic request and response models
├── services/               Business logic, graph adapter, mock engine, live manager
├── data/                   seed_data.py, simulator_scenario.py
└── tests/                  pytest suite
```

## Plugging in Member 1's graph engine

The backend calls the graph engine only through `services/graph_adapter.py`.

1. Place Member 1's module in the repository root (or anywhere on `PYTHONPATH`) with the name `graph_engine`. To use a different name, set `HYDROTRACE_GRAPH_ENGINE_MODULE`.
2. The module must provide these two functions:

   ```python
   def find_root_cause(graph: dict, reports: list[dict]) -> dict: ...
   def simulate_valve(graph: dict, valve_id: str) -> dict: ...
   ```

   The exact input and output fields are listed in [API_DOCUMENTATION.md](API_DOCUMENTATION.md).
3. Restart the server. At startup the adapter imports the module and uses it when both functions exist.

The adapter uses the mock engine, and logs a warning, in these cases:

- `HYDROTRACE_FORCE_MOCK=true` is set.
- The module cannot be imported.
- The module lacks `find_root_cause` or `simulate_valve`.

In real mode, if a call raises an exception or returns a result with missing or wrongly typed fields, the adapter logs an error and returns the mock result for that call. Routes do not change when the real engine arrives.

### Which mode is active?

Check the startup log:

- Mock mode logs a warning that begins with `Graph adapter is in mock mode:` and gives the reason (forced mock, import failure, or missing functions).
- Real mode logs `Graph adapter is in real mode using 'graph_engine'` at INFO level. Uvicorn does not enable INFO output for application loggers by default, so the absence of the mock warning also means real mode is active.

## Demo: Mainline B Rupture

The simulator stages a rupture of the Wing B branch pipe (P5, "Branch B Leak"). Start the server first. Use a WebSocket client such as `wscat`, Postman, or the browser console, and use the `/docs` page or any HTTP client for the POST requests.

1. **Connect a WebSocket** to `ws://localhost:8000/ws/live`. You receive a `connection.established` event with `{"simulation_state": "idle"}`.
2. **Trigger the scenario**:

   ```powershell
   curl.exe -X POST http://localhost:8000/api/simulator/mainline-b-rupture
   ```

   The WebSocket shows, in order:
   - `simulation.state_changed` with state `running`;
   - 9 `report.created` events (reports from Block B1, Block B2, and Hostel B3);
   - `incident.created` for the single incident that merges all 9 reports;
   - `topology.updated` for the root cause pipe;
   - `simulation.state_changed` with state `completed`.

3. **Read the result.** The HTTP response contains the incident id, the 9 report ids, the root cause, and the recommended valve:
   - the root cause is **Branch B Leak** (pipe P5);
   - the recommended valve is **V3**, the valve with the lowest impact on the supply path (it starves Wing B only, where V1 would starve every wing and building).

   At this point Wing A, Block A1, and CS Lab A2 are `healthy`, and V3 is still `open`. You can confirm with `GET http://localhost:8000/api/topology`.
4. **Isolate the fault** by toggling the recommended valve:

   ```powershell
   curl.exe -X POST http://localhost:8000/api/valves/V3/toggle
   ```

   The WebSocket shows `valve.updated` and a `topology.updated` event. V3 becomes `isolated`, and Wing B, Block B1, Block B2, and Hostel B3 become `starved`. Wing A, Block A1, and CS Lab A2 stay `healthy`. `GET /api/dashboard/summary` now lists the starved academic buildings in `critical_alerts`.
5. **Reset and repeat**:

   ```powershell
   curl.exe -X POST http://localhost:8000/api/simulator/reset
   ```

   This deletes the simulated reports, incidents, and history, opens every valve, frees every crew, and sets the state to `idle`. The WebSocket shows `simulation.state_changed` with state `idle`. You can then run step 2 again and get the same results.

Triggering the scenario while the state is `running` or `completed` returns HTTP 409. Use `GET /api/simulator/status` to see the current state.
