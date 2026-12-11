"""
Orchestrates one end-to-end run: apply a scenario (e.g. El Nino drought) to the latest
district data, forecast demand, then compare Min-Cost Max-Flow optimized allocation
against the naive proportional baseline.
"""
import pandas as pd

from src.config import SCENARIOS, WAREHOUSES
from src.preprocessing import get_master_dataset
from src.forecasting import load_model, predict_demand, FEATURES
from src.network_optimizer import optimized_allocation, baseline_proportional_allocation, min_cost_routing
from src.generate_synthetic_data import generate_all


def _latest_district_snapshot(df: pd.DataFrame) -> pd.DataFrame:
    return df.sort_values("date").groupby("district").tail(1).reset_index(drop=True)


def latest_warehouse_stock() -> dict:
    """{warehouse: tonnes in stock} from the most recent FCI stock reading."""
    paths = generate_all()
    fci = pd.read_csv(paths["fci_stock"], parse_dates=["date"])
    fci = fci[fci["warehouse"].isin(WAREHOUSES)]  # Maharashtra warehouses only
    latest = fci.sort_values("date").groupby("warehouse").tail(1)
    return dict(zip(latest["warehouse"], latest["stock_tonnes"]))


def apply_scenario(snapshot: pd.DataFrame, scenario_name: str) -> pd.DataFrame:
    scenario = SCENARIOS[scenario_name]
    df = snapshot.copy()
    df["rainfall_mm"] = df["normal_rainfall_mm"] * (1 + scenario["rainfall_anomaly_pct"] / 100)
    df["rainfall_anomaly_pct"] = scenario["rainfall_anomaly_pct"]
    df["mandi_arrivals_tonnes"] = df["mandi_arrivals_tonnes"] * (1 - abs(scenario["rainfall_anomaly_pct"]) / 150)
    return df


def predict_demand_only(scenario_name: str = "Severe El Nino") -> dict:
    """Runs just the forecasting step (no optimization) — for the 'Predict Demand'
    step of the workflow, before the user commits to running the full optimizer."""
    df = get_master_dataset()
    snapshot = _latest_district_snapshot(df)
    scenario_df = apply_scenario(snapshot, scenario_name)

    model = load_model()
    predicted = predict_demand(model, scenario_df) * SCENARIOS[scenario_name]["demand_multiplier"]
    demand = dict(zip(scenario_df["district"], predicted))
    supply = latest_warehouse_stock()

    # The most recent recorded (actual) month, so the forecast can be shown next to it.
    actual_demand = dict(zip(snapshot["district"], snapshot["demand_tonnes"]))

    return {
        "scenario": scenario_name,
        "demand": demand,
        "actual_demand": actual_demand,
        "actual_month": snapshot["date"].max().strftime("%Y-%m-%d"),
        "total_demand": sum(demand.values()),
        "total_actual_demand": sum(actual_demand.values()),
        "total_supply": sum(supply.values()),
    }


def demand_history(district: str = None, months: int = 24) -> list:
    """
    Actual monthly PDS demand (tonnes) for the last `months` months — for one district,
    or summed across all of Maharashtra when `district` is None.
    """
    df = get_master_dataset()
    if district is not None:
        df = df[df["district"] == district]
    monthly = df.groupby("date", as_index=False)["demand_tonnes"].sum().sort_values("date").tail(months)
    return [
        {"date": d.strftime("%Y-%m-%d"), "demand": float(v)}
        for d, v in zip(monthly["date"], monthly["demand_tonnes"])
    ]


def run_scenario(scenario_name: str = "Severe El Nino") -> dict:
    df = get_master_dataset()
    snapshot = _latest_district_snapshot(df)
    scenario_df = apply_scenario(snapshot, scenario_name)

    model = load_model()
    predicted = predict_demand(model, scenario_df) * SCENARIOS[scenario_name]["demand_multiplier"]
    demand = dict(zip(scenario_df["district"], predicted))

    supply = latest_warehouse_stock()

    baseline = baseline_proportional_allocation(supply, demand)
    # No district may get less from Grainify than from today's method: the plan keeps
    # each district's baseline amount (routed more cheaply) and gives the stock the
    # baseline leaves in the warehouses to the districts it serves worst.
    optimized = optimized_allocation(supply, demand, protect=baseline["allocation"])
    # Like-for-like check: the baseline's exact amounts, routed by Min-Cost Max-Flow.
    same_grain = min_cost_routing(supply, baseline["allocation"])

    # Compare cost per tonne actually delivered, not raw total cost. Grainify's equity
    # floor typically delivers more total tonnes than the naive baseline (which just
    # shorts whichever districts are most expensive to reach) — so its total transport
    # bill can be higher even when it is MORE cost-efficient per tonne moved. Comparing
    # raw totals across two runs that deliver different amounts of grain is misleading;
    # cost per tonne delivered is the fair efficiency comparison.
    total_demand = sum(demand.values())
    baseline_delivered = total_demand - baseline["total_unmet"]
    optimized_delivered = total_demand - optimized["total_unmet"]
    baseline_cost_per_tonne = baseline["total_cost"] / baseline_delivered if baseline_delivered > 0 else 0
    optimized_cost_per_tonne = optimized["total_cost"] / optimized_delivered if optimized_delivered > 0 else 0

    cost_savings_pct = (
        100 * (baseline_cost_per_tonne - optimized_cost_per_tonne) / baseline_cost_per_tonne
        if baseline_cost_per_tonne > 0 else 0
    )
    unmet_reduction_pct = (
        100 * (baseline["total_unmet"] - optimized["total_unmet"]) / baseline["total_unmet"]
        if baseline["total_unmet"] > 0 else 0
    )

    return {
        "scenario": scenario_name,
        "demand": demand,
        "supply": supply,
        "optimized": optimized,
        "baseline": baseline,
        "cost_savings_pct": cost_savings_pct,
        "unmet_reduction_pct": unmet_reduction_pct,
        "same_grain": same_grain,
    }


def compare_scenarios() -> list:
    """
    Runs every El Nino scenario (Normal, Mild, Severe) against the same warehouse stock
    and returns, for each one, statewide totals plus per-district figures — the data
    behind the dashboard's Impact Analysis. Nothing is saved to run history.
    """
    comparison = []
    for name, params in SCENARIOS.items():
        result = run_scenario(name)
        demand, opt, base = result["demand"], result["optimized"], result["baseline"]
        total_demand = sum(demand.values())
        comparison.append({
            "scenario": name,
            "rainfall_anomaly_pct": params["rainfall_anomaly_pct"],
            "total_demand": total_demand,
            "total_supply": sum(result["supply"].values()),
            "baseline_unmet": base["total_unmet"],
            "optimized_unmet": opt["total_unmet"],
            "baseline_cost": base["total_cost"],
            "optimized_cost": opt["total_cost"],
            "cost_savings_pct": result["cost_savings_pct"],
            "unmet_reduction_pct": result["unmet_reduction_pct"],
            "districts": [
                {
                    "district": d,
                    "demand": demand[d],
                    "baseline_unmet": base["unmet"][d],
                    "optimized_unmet": opt["unmet"][d],
                    "baseline_cost": base["district_cost"][d],
                    "optimized_cost": opt["district_cost"][d],
                }
                for d in demand
            ],
        })
    return comparison


def print_summary(result: dict):
    print(f"\nScenario: {result['scenario']}")
    print(f"Total predicted demand: {sum(result['demand'].values()):.0f} tonnes")
    print(f"Total warehouse supply: {sum(result['supply'].values()):.0f} tonnes")
    print("\n--- Baseline (proportional) allocation ---")
    print(f"Total cost: Rs {result['baseline']['total_cost']:.0f}")
    print(f"Total unmet demand: {result['baseline']['total_unmet']:.0f} tonnes")
    print("\n--- Optimized (Min-Cost Max-Flow) allocation ---")
    print(f"Total cost: Rs {result['optimized']['total_cost']:.0f}")
    print(f"Total unmet demand: {result['optimized']['total_unmet']:.0f} tonnes")
    print(f"\nCost reduction vs baseline: {result['cost_savings_pct']:.1f}%")
    print(f"Unmet demand reduction vs baseline: {result['unmet_reduction_pct']:.1f}%")


if __name__ == "__main__":
    result = run_scenario("Severe El Nino")
    print_summary(result)
