# Grainify

AI-assisted decision support system for optimizing food grain distribution through India's
Public Distribution System (PDS) during El Niño-induced scarcity. The system forecasts
district-wise grain demand with a CatBoost model and reallocates grain stocks from FCI
warehouses to districts using a Min-Cost Max-Flow network optimization, minimizing both
transport cost and unmet demand.

## PBL submission

**GrainyFy: Optimization of Food Grain Distribution Network using AI and Network Flow
Algorithms during El Niño Scarcity**
K J Somaiya Institute of Technology, Department of Artificial Intelligence and Data Science ·
Group 15: Arya Parmar, Shravani Dhuri, Onkar Gajulwar · Guide: Prof. Deepali Chavan

| # | Item | Where |
| --- | --- | --- |
| 1 | One page document | [Documents/1_One_Page_Document](Documents/1_One_Page_Document) |
| 2 | Scan copy of logbook | [Documents/2_Logbook](Documents/2_Logbook) |
| 3 | Report | [Documents/3_Report](Documents/3_Report) |
| 4 | PPT | [Documents/4_PPT](Documents/4_PPT) |
| 5 | Code with datasets | This repository: [`src/`](src) (forecasting and optimizer), [`backend/`](backend), [`frontend/`](frontend), [`tests/`](tests); datasets in [`data/`](data), trained model in [`models/`](models) |
| 6 | Research paper | [Documents/6_Research_Paper](Documents/6_Research_Paper) |
| 7 | Poster | [Documents/7_Poster](Documents/7_Poster) |
| 8 | IEEE-format paper | [Documents/8_IEEE_Paper](Documents/8_IEEE_Paper) |

## Project structure

```
grainify/
├── data/
│   ├── raw/            # source datasets (synthetic by default, swap in real data here)
│   ├── processed/      # cleaned, merged dataset used for training
│   └── external/       # real data checked into the repo (e.g. Census 2011 population)
├── models/             # trained model artifacts (.cbm)
├── src/
│   ├── config.py               # districts, warehouses, transport network definition
│   ├── generate_synthetic_data.py  # builds a realistic placeholder dataset
│   ├── preprocessing.py        # cleans + merges raw data into one table
│   ├── forecasting.py          # trains/loads the CatBoost demand model
│   ├── network_optimizer.py    # Min-Cost Max-Flow optimizer + baseline allocator
│   └── simulation.py           # runs a scenario end-to-end, returns comparison metrics
├── backend/             # FastAPI + SQLite API that powers the website
├── frontend/            # React (Vite) website: landing page, dashboard, history
├── tests/               # backend API tests (pytest)
├── dashboard/
│   └── app.py           # Streamlit dashboard (earlier standalone prototype)
├── run_pipeline.py      # CLI entry point to run the whole pipeline without the UI
└── requirements.txt
```

## Setup

```bash
python -m venv venv
venv\Scripts\activate        # Windows
pip install -r requirements.txt
```

## Quickstart (synthetic data)

The repo ships with a synthetic-but-realistic dataset generator so the full pipeline runs
end-to-end immediately, before real government datasets are plugged in.

```bash
python run_pipeline.py
```

This will:
1. Generate synthetic FCI stock, IMD rainfall, Agmarknet arrivals and Census population data
   into `data/raw/` (only if not already present).
2. Clean and merge them into `data/processed/master_dataset.csv`.
3. Train a CatBoost demand-forecasting model (saved to `models/demand_model.cbm`).
4. Run an El Niño drought scenario and compare Min-Cost Max-Flow optimized allocation
   against a naive proportional baseline, printing cost and unmet-demand savings.

## Dashboard (Streamlit prototype)

```bash
streamlit run dashboard/app.py
```

Lets you pick a drought severity, run the optimization, and see per-district allocation,
cost, and unmet-demand charts for optimized vs. baseline allocation.

## Backend API (FastAPI + SQLite)

Powers the full website (React frontend calls this). Every scenario run is persisted to
`backend/grainify.db` so past runs show up in the History page.

```bash
python -m uvicorn backend.main:app --reload --port 8000
```

Interactive API docs at `http://localhost:8000/docs`.

### Auth

Every endpoint except `/api/health`, `/api/auth/register` and `/api/auth/login` requires a
Bearer token. Any registered user can view data and run new scenarios — there's no role
distinction.

```bash
curl -X POST localhost:8000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"username": "user1", "password": "secret123"}'
# -> {"access_token": "...", "user": {...}}

curl localhost:8000/api/districts -H "Authorization: Bearer <access_token>"
```

### Key endpoints

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/districts`, `GET /api/warehouses`, `GET /api/scenarios`
- `POST /api/run-scenario` — body `{"scenario": "Severe El Nino"}`, runs forecasting +
  optimization, saves the run, returns full district-level results
- `GET /api/history` — list past runs; `GET /api/history/{run_id}` — one run's detail

## Frontend (React website)

The full website — landing page, scenario dashboard, and run history — lives in
`frontend/`. It talks to the FastAPI backend above.

```bash
cd frontend
npm install
npm run dev
```

Opens at `http://localhost:5173` by default. Make sure the backend
(`uvicorn backend.main:app --reload --port 8000`) is running first — the frontend calls
it at the URL in `frontend/.env` (`VITE_API_BASE_URL`, defaults to `http://localhost:8000`).

Pages:
- **`/`** — landing page (problem statement, objectives, tech stack, team)
- **`/login`**, **`/register`** — account required for the pages below
- **`/dashboard`** — a two-step workflow: **1. Predict Demand** (forecast only, no
  allocation) then **2. Optimize Distribution** (runs the full Min-Cost Max-Flow
  optimizer). Once optimized: KPIs, cost/unmet-demand charts, an interactive
  **Leaflet map** of Maharashtra (districts shaded by unmet-demand severity,
  warehouse markers, allocation routes — click a district for population/demand/
  allocation/serving-warehouse detail), the district table, and a **Download
  Distribution Plan (CSV)** button
- **`/history`** — every past run, click one to see its full district breakdown
- **`/reports`** — trends across every run: average cost/unmet reduction, line
  charts over time, full run log

## Tests

```bash
python -m pytest tests/ -v
```

Covers every endpoint, exact route pricing, the like-for-like cost check (the
baseline's exact amounts routed by Min-Cost Max-Flow, `min_cost_routing`, never cost
more than the baseline; the dashboard shows it as "Cost for the same grain"), and the
optimizer's two guarantees (`optimized_allocation` in `src/network_optimizer.py`):

- no district gets less grain than the proportional baseline gives it, so Grainify only
  reroutes the baseline's grain more cheaply and delivers the stock the baseline leaves
  in the warehouses;
- every district gets a shared minimum share of its demand (`guaranteed_service_level`):
  90% of an even split of the available stock (never under 50%), lowered only as far as
  the warehouses' reach and the first guarantee require. Tune it with `EQUITY_SHARE` and
  `MIN_SERVICE_LEVEL` in `src/config.py`.

## Data sources — what's real vs. synthetic right now

| Source | Status | Details |
|---|---|---|
| Census district population | **Real** | `data/external/census_2011_district_population.csv` — actual Census of India 2011 figures for all 35 Maharashtra districts (as they existed at the 2011 Census, before Palghar was carved out of Thane in 2014), sourced from the official Primary Census Abstract (mirrored on GitHub since censusindia.gov.in isn't reachable from this dev environment). Used automatically by `generate_census_data()`. |
| FCI stock & off-take | Synthetic | data.gov.in hosts "Daily FCI Stock Position of the Commodity", but data.gov.in/api.data.gov.in are not reachable from this environment and the full API needs a personal API key anyway. |
| IMD rainfall | Synthetic | mausam.imd.gov.in / IMD's CDSP portal have district rainfall, same reachability issue. |
| Agmarknet mandi arrivals/prices | Synthetic | agmarknet.gov.in's price/arrival reports are date-range form submissions, not a plain file download, on top of the same reachability issue. |

**To finish the real-data swap** (recommended before treating results as final "Key
Findings" for your report): from your own machine (not blocked the way this dev
environment is), download:

- FCI stock & off-take — data.gov.in → search "Daily FCI Stock Position of the Commodity",
  export CSV/JSON (needs a free data.gov.in account + API key for the full history)
- IMD rainfall — imdpune.gov.in's CDSP portal, or data.gov.in's rainfall catalog
- Agmarknet — agmarknet.gov.in → Price and Arrival Report, filter by state/commodity/date
  range, export

Drop the files into `data/raw/` using the column names `generate_synthetic_data.py`
produces (or send them to me and I'll write the cleaning/mapping code for whatever
format they actually come in — real government exports rarely match a schema exactly).
Then delete `data/processed/master_dataset.csv` and `models/demand_model.cbm` and re-run
`python run_pipeline.py` to retrain on real data.
