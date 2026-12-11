"""
Backend API tests. Uses a temporary SQLite file (not backend/grainify.db) so running
tests never touches or resets your real run history.
"""
import os
import sys

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from backend.database import Base, get_db
from backend import main as main_module


@pytest.fixture()
def client(tmp_path):
    """Fresh, isolated SQLite file per test — never touches backend/grainify.db."""
    engine = create_engine(
        f"sqlite:///{tmp_path / 'test.db'}", connect_args={"check_same_thread": False}
    )
    TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    Base.metadata.create_all(bind=engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    main_module.app.dependency_overrides[get_db] = override_get_db
    yield TestClient(main_module.app)
    main_module.app.dependency_overrides.clear()


def register(client, username, password="password123"):
    resp = client.post("/api/auth/register", json={"username": username, "password": password})
    assert resp.status_code == 200, resp.text
    return resp.json()["access_token"]


def auth_headers(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture()
def token(client):
    return register(client, "user1")


def test_health(client):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok"}


def test_register_and_login(client):
    token = register(client, "onkar", password="secret123")
    assert token

    resp = client.post("/api/auth/login", json={"username": "onkar", "password": "secret123"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["user"]["username"] == "onkar"

    resp = client.post("/api/auth/login", json={"username": "onkar", "password": "wrongpass"})
    assert resp.status_code == 401


def test_register_duplicate_username(client, token):
    resp = client.post("/api/auth/register", json={"username": "user1", "password": "password123"})
    assert resp.status_code == 400


def test_me_requires_token(client):
    resp = client.get("/api/auth/me")
    assert resp.status_code == 401


def test_me_with_token(client, token):
    resp = client.get("/api/auth/me", headers=auth_headers(token))
    assert resp.status_code == 200
    assert resp.json()["username"] == "user1"


def test_districts_requires_auth(client):
    assert client.get("/api/districts").status_code == 401


def test_districts(client, token):
    resp = client.get("/api/districts", headers=auth_headers(token))
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 35
    assert all("population" in d for d in data)


def test_warehouses(client, token):
    resp = client.get("/api/warehouses", headers=auth_headers(token))
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 7
    for w in data:
        assert w["current_stock_tonnes"] > 0
        # Stock never exceeds what the warehouse can store.
        assert w["current_stock_tonnes"] <= w["capacity_tonnes"]
        assert w["capacity_tonnes"] > 0
        assert w["region"]
        assert w["wheat_stock_tonnes"] > 0 and w["rice_stock_tonnes"] > 0
        # The wheat/rice split must add back up to the warehouse's total stock.
        assert abs(w["wheat_stock_tonnes"] + w["rice_stock_tonnes"] - w["current_stock_tonnes"]) < 0.2


def test_scenarios(client, token):
    resp = client.get("/api/scenarios", headers=auth_headers(token))
    assert resp.status_code == 200
    assert set(resp.json()) == {"Normal", "Mild El Nino", "Severe El Nino"}


def test_run_scenario_requires_auth(client):
    resp = client.post("/api/run-scenario", json={"scenario": "Mild El Nino"})
    assert resp.status_code == 401


def test_predict_demand_requires_auth(client):
    resp = client.post("/api/predict-demand", json={"scenario": "Mild El Nino"})
    assert resp.status_code == 401


def test_predict_demand(client, token):
    resp = client.post(
        "/api/predict-demand", json={"scenario": "Mild El Nino"}, headers=auth_headers(token)
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["scenario"] == "Mild El Nino"
    assert data["total_demand"] > 0
    assert len(data["district_demand"]) == 35
    # each forecast comes with the latest actual month for comparison
    assert data["actual_month"]
    assert data["total_actual_demand"] > 0
    assert all(d["actual"] > 0 for d in data["district_demand"])
    # prediction-only: no allocation/optimization fields, no DB row written
    assert "allocation" not in data
    history = client.get("/api/history", headers=auth_headers(token)).json()
    assert len(history) == 0


def test_run_scenario_success(client, token):
    resp = client.post(
        "/api/run-scenario", json={"scenario": "Mild El Nino"}, headers=auth_headers(token)
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["scenario"] == "Mild El Nino"
    assert data["total_demand"] > 0
    assert len(data["district_results"]) == 35
    # Grainify never gives a district less than today's method, and leaves none at 0%
    for d in data["district_results"]:
        assert d["optimized_allocation"] >= d["baseline_allocation"] - 0.01  # 1 kg solver resolution
        assert d["optimized_allocation"] >= 0.3 * d["demand"]
    # Like-for-like: the baseline's own grain, routed by Min-Cost Max-Flow, never costs more
    assert data["same_grain_cost"] <= data["baseline_cost"] + 1e-6
    assert sum(d["same_grain_cost"] for d in data["district_results"]) == pytest.approx(data["same_grain_cost"])
    # routes: every warehouse->district edge should carry a positive quantity
    assert len(data["routes"]) > 0
    for r in data["routes"]:
        assert r["quantity"] > 0
        assert r["warehouse"] and r["district"]


def test_district_and_route_costs_add_up(client, token):
    """Per-district and per-route transport costs must sum to the run's totals, so the
    dashboard's district-level Before vs After matches the statewide figures."""
    run = client.post(
        "/api/run-scenario", json={"scenario": "Severe El Nino"}, headers=auth_headers(token)
    ).json()
    districts = run["district_results"]
    assert sum(d["optimized_cost"] for d in districts) == pytest.approx(run["optimized_cost"], rel=1e-6)
    assert sum(d["baseline_cost"] for d in districts) == pytest.approx(run["baseline_cost"], rel=1e-6)
    assert all(r["distance_km"] is not None for r in run["routes"])
    assert sum(r["cost"] for r in run["routes"]) == pytest.approx(run["optimized_cost"], rel=1e-6)
    # Before (today's method) shipments: they add up to its per-district amounts and cost.
    before = run["baseline_routes"]
    assert len(before) > 0 and all(r["quantity"] > 0 and r["distance_km"] is not None for r in before)
    assert sum(r["cost"] for r in before) == pytest.approx(run["baseline_cost"], rel=1e-6)
    for d in districts:
        received = sum(r["quantity"] for r in before if r["district"] == d["district"])
        assert received == pytest.approx(d["baseline_allocation"], abs=1e-6)
    # Saved with the run, so History shows them too.
    detail = client.get(f"/api/history/{run['id']}", headers=auth_headers(token)).json()
    assert len(detail["baseline_routes"]) == len(before)


def test_demand_history(client, token):
    headers = auth_headers(token)
    state = client.get("/api/demand-history?months=12", headers=headers)
    assert state.status_code == 200
    state = state.json()
    assert state["district"] is None
    assert len(state["series"]) == 12
    dates = [p["date"] for p in state["series"]]
    assert dates == sorted(dates)

    latur = client.get("/api/demand-history?district=Latur&months=12", headers=headers).json()
    assert latur["district"] == "Latur"
    assert len(latur["series"]) == 12
    # one district is a part of the statewide total for the same month
    assert all(l["demand"] < s["demand"] for l, s in zip(latur["series"], state["series"]))


def test_demand_history_unknown_district(client, token):
    resp = client.get("/api/demand-history?district=Jodhpur", headers=auth_headers(token))
    assert resp.status_code == 404


def test_demand_history_requires_auth(client):
    assert client.get("/api/demand-history").status_code == 401


def test_scenario_comparison(client, token):
    from src.config import DISTRICTS

    headers = auth_headers(token)
    resp = client.get("/api/scenario-comparison", headers=headers)
    assert resp.status_code == 200
    data = resp.json()
    assert [s["scenario"] for s in data] == ["Normal", "Mild El Nino", "Severe El Nino"]
    # same warehouse stock in every scenario; drier scenarios need more grain
    assert len({round(s["total_supply"]) for s in data}) == 1
    demands = [s["total_demand"] for s in data]
    assert demands == sorted(demands)
    for s in data:
        assert {d["district"] for d in s["districts"]} == set(DISTRICTS)
    # comparison is analysis only — it doesn't add runs to history
    assert client.get("/api/history", headers=headers).json() == []


def test_scenario_comparison_requires_auth(client):
    assert client.get("/api/scenario-comparison").status_code == 401


def test_add_missing_columns_upgrades_old_database(tmp_path):
    """An existing grainify.db created before the cost columns existed gets them added
    on startup, keeping its rows."""
    from sqlalchemy import create_engine, inspect, text
    from backend.database import add_missing_columns

    engine = create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    with engine.begin() as conn:
        conn.execute(text(
            "CREATE TABLE district_results (id INTEGER PRIMARY KEY, run_id INTEGER, district VARCHAR, "
            "demand FLOAT, baseline_allocation FLOAT, baseline_unmet FLOAT, "
            "optimized_allocation FLOAT, optimized_unmet FLOAT)"
        ))
        conn.execute(text("INSERT INTO district_results (id, district, demand) VALUES (1, 'Latur', 100)"))

    add_missing_columns(engine)

    columns = {c["name"] for c in inspect(engine).get_columns("district_results")}
    assert {"baseline_cost", "optimized_cost", "same_grain_cost"} <= columns
    with engine.connect() as conn:
        assert conn.execute(text("SELECT district FROM district_results")).scalar() == "Latur"


def test_results_cover_only_maharashtra(client, token):
    """Every district and warehouse in a run must come from src/config.py (Maharashtra
    only) — even if data/raw still holds rows for other states from older data."""
    from src.config import DISTRICTS, WAREHOUSES

    predicted = client.post(
        "/api/predict-demand", json={"scenario": "Severe El Nino"}, headers=auth_headers(token)
    ).json()
    assert {d["district"] for d in predicted["district_demand"]} == set(DISTRICTS)

    run = client.post(
        "/api/run-scenario", json={"scenario": "Severe El Nino"}, headers=auth_headers(token)
    ).json()
    assert {d["district"] for d in run["district_results"]} == set(DISTRICTS)
    assert {r["warehouse"] for r in run["routes"]} <= set(WAREHOUSES)
    assert {r["district"] for r in run["routes"]} <= set(DISTRICTS)


def test_run_scenario_invalid(client, token):
    resp = client.post(
        "/api/run-scenario",
        json={"scenario": "Not A Real Scenario"},
        headers=auth_headers(token),
    )
    assert resp.status_code == 400


def test_history_after_run(client, token):
    client.post("/api/run-scenario", json={"scenario": "Normal"}, headers=auth_headers(token))
    resp = client.get("/api/history", headers=auth_headers(token))
    assert resp.status_code == 200
    history = resp.json()
    assert len(history) == 1
    assert history[0]["scenario"] == "Normal"

    run_id = history[0]["id"]
    detail_resp = client.get(f"/api/history/{run_id}", headers=auth_headers(token))
    assert detail_resp.status_code == 200
    assert len(detail_resp.json()["district_results"]) == 35


def test_history_detail_not_found(client, token):
    resp = client.get("/api/history/9999", headers=auth_headers(token))
    assert resp.status_code == 404
