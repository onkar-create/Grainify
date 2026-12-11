"""Bridges the API layer to the existing ML/optimization pipeline in src/, and persists runs."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from sqlalchemy.orm import Session

from src.simulation import (
    run_scenario,
    predict_demand_only,
    demand_history as _demand_history,
    compare_scenarios as _compare_scenarios,
    latest_warehouse_stock,
)
from src.config import SCENARIOS, DISTRICTS
from backend.models import ScenarioRun, DistrictResult, AllocationRoute


def list_scenarios():
    return list(SCENARIOS.keys())


def warehouse_stock() -> dict:
    return latest_warehouse_stock()


def demand_history(district: str = None, months: int = 24) -> dict:
    if district is not None and district not in DISTRICTS:
        raise ValueError(f"Unknown district: {district}")
    return {"district": district, "series": _demand_history(district, months)}


def compare_scenarios() -> list:
    return _compare_scenarios()


def predict_demand(scenario_name: str) -> dict:
    if scenario_name not in SCENARIOS:
        raise ValueError(f"Unknown scenario: {scenario_name}")

    result = predict_demand_only(scenario_name)
    return {
        "scenario": scenario_name,
        "total_demand": result["total_demand"],
        "total_actual_demand": result["total_actual_demand"],
        "actual_month": result["actual_month"],
        "total_supply": result["total_supply"],
        "district_demand": [
            {"district": d, "demand": v, "actual": result["actual_demand"][d]}
            for d, v in result["demand"].items()
        ],
    }


def execute_and_save_scenario(db: Session, scenario_name: str) -> ScenarioRun:
    if scenario_name not in SCENARIOS:
        raise ValueError(f"Unknown scenario: {scenario_name}")

    result = run_scenario(scenario_name)

    run = ScenarioRun(
        scenario=scenario_name,
        total_demand=sum(result["demand"].values()),
        total_supply=sum(result["supply"].values()),
        baseline_cost=result["baseline"]["total_cost"],
        optimized_cost=result["optimized"]["total_cost"],
        baseline_unmet=result["baseline"]["total_unmet"],
        optimized_unmet=result["optimized"]["total_unmet"],
        cost_savings_pct=result["cost_savings_pct"],
        unmet_reduction_pct=result["unmet_reduction_pct"],
    )

    for district in result["demand"]:
        run.district_results.append(DistrictResult(
            district=district,
            demand=result["demand"][district],
            baseline_allocation=result["baseline"]["allocation"][district],
            baseline_unmet=result["baseline"]["unmet"][district],
            optimized_allocation=result["optimized"]["allocation"][district],
            optimized_unmet=result["optimized"]["unmet"][district],
            baseline_cost=result["baseline"]["district_cost"][district],
            optimized_cost=result["optimized"]["district_cost"][district],
        ))

    for route in result["optimized"]["routes"]:
        run.routes.append(AllocationRoute(
            warehouse=route["warehouse"],
            district=route["district"],
            quantity=route["quantity"],
        ))

    db.add(run)
    db.commit()
    db.refresh(run)
    return run
