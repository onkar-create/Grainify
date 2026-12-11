"""
Tests for the cost side of the optimizer and the baseline it is compared with.
"""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from src.config import COST_PER_TONNE_PER_KM, WAREHOUSE_DISTRICT_DISTANCE_KM
from src.network_optimizer import (
    baseline_proportional_allocation,
    optimized_allocation,
    guaranteed_service_level,
    min_cost_routing,
    route_cost_per_tonne,
)


def test_same_route_costs_the_same_in_both_plans():
    """Nashik can only be served from WH_Nashik (5 km). Both plans use that route, so
    they must cost exactly the same per tonne: 5 km x Rs 2.5 = Rs 12.50, not a rounded
    Rs 12 for the optimizer."""
    assert WAREHOUSE_DISTRICT_DISTANCE_KM["WH_Nashik"]["Nashik"] == 5
    supply = {"WH_Nashik": 1000.0}
    demand = {"Nashik": 800.0}

    optimized = optimized_allocation(supply, demand)
    baseline = baseline_proportional_allocation(supply, demand)

    expected = 800 * 5 * COST_PER_TONNE_PER_KM  # Rs 10,000
    assert optimized["allocation"]["Nashik"] == pytest.approx(800)
    assert baseline["allocation"]["Nashik"] == pytest.approx(800)
    assert optimized["district_cost"]["Nashik"] == pytest.approx(expected)
    assert baseline["district_cost"]["Nashik"] == pytest.approx(expected)
    assert optimized["total_cost"] == pytest.approx(expected)


def test_optimized_cost_is_exact_route_pricing():
    """The optimized plan's total is every route priced at exactly km x Rs 2.5."""
    supply = {wh: 5000.0 for wh in WAREHOUSE_DISTRICT_DISTANCE_KM}
    demand = {"Nashik": 3000.0, "Pune": 4000.0, "Solapur": 2500.0, "Latur": 1500.0}

    plan = optimized_allocation(supply, demand)
    exact = sum(
        r["quantity"] * WAREHOUSE_DISTRICT_DISTANCE_KM[r["warehouse"]][r["district"]] * COST_PER_TONNE_PER_KM
        for r in plan["routes"]
    )
    assert plan["total_cost"] == pytest.approx(exact)
    assert sum(plan["district_cost"].values()) == pytest.approx(exact)
    assert route_cost_per_tonne(5) == pytest.approx(12.5)


def test_plan_never_exceeds_stock_or_demand():
    """Fractional stock and demand: no warehouse may dispatch more than it holds and
    no district may receive more than it needs (whole-tonne rounding used to let the
    plan ship a tonne past the real stock)."""
    supply = {"WH_Nagpur": 1000.6, "WH_Amravati": 700.6, "WH_Nashik": 500.6}
    demand = {"Nagpur": 900.7, "Wardha": 600.7, "Amravati": 400.7, "Yavatmal": 700.7, "Nashik": 600.7}

    plan = optimized_allocation(supply, demand)

    sent = {wh: 0.0 for wh in supply}
    for r in plan["routes"]:
        sent[r["warehouse"]] += r["quantity"]
    for wh, stock in supply.items():
        assert sent[wh] <= stock + 1e-9
    for district, dem in demand.items():
        assert plan["allocation"][district] <= dem + 1e-9
    # Each warehouse can reach more demand than it holds, so all stock goes out (to
    # within the 1 kg solver resolution).
    assert sum(sent.values()) == pytest.approx(sum(supply.values()), abs=0.01)


def test_guarantee_follows_available_stock():
    """Stock covers 80% of demand, so every district is guaranteed 90% of that even
    share (72%), not a fixed 50% — far Wardha included."""
    supply = {"WH_Nagpur": 1600.0, "WH_Nashik": 800.0}
    demand = {"Nagpur": 1000.0, "Wardha": 1000.0, "Nashik": 1000.0}

    assert guaranteed_service_level(supply, demand) == pytest.approx(0.72)
    plan = optimized_allocation(supply, demand)
    assert plan["service_level"] == pytest.approx(0.72)
    for district, dem in demand.items():
        assert plan["allocation"][district] >= 0.72 * dem - 0.01


def test_guarantee_capped_at_what_the_warehouses_can_reach():
    """Nagpur and Wardha are reachable only from WH_Nagpur, which holds enough for half
    their demand. The guarantee drops to 50% for every district, and both get it,
    instead of one being filled while the other takes the whole shortfall."""
    supply = {"WH_Nagpur": 1000.0, "WH_Nashik": 5000.0}
    demand = {"Nagpur": 1000.0, "Wardha": 1000.0, "Nashik": 1000.0}

    plan = optimized_allocation(supply, demand)
    assert plan["service_level"] == pytest.approx(0.5, abs=1e-6)
    assert plan["allocation"]["Nagpur"] == pytest.approx(500, abs=0.01)
    assert plan["allocation"]["Wardha"] == pytest.approx(500, abs=0.01)
    assert plan["allocation"]["Nashik"] == pytest.approx(1000, abs=0.01)


def test_guarantee_never_below_the_old_minimum_when_stock_allows():
    """Stock covers 52%: 90% of that is under 50%, so the 50% minimum still applies."""
    supply = {"WH_Nagpur": 1040.0}
    demand = {"Nagpur": 1000.0, "Wardha": 1000.0}

    assert guaranteed_service_level(supply, demand) == pytest.approx(0.5)
    plan = optimized_allocation(supply, demand)
    assert min(plan["allocation"].values()) >= 500 - 0.01


def test_no_district_gets_less_than_the_baseline():
    """Stock covers 80% and the baseline gives every district exactly that. Left to
    itself, the optimizer guarantees 72% and tops up cheap Nagpur at far Wardha's
    expense; protecting the baseline amounts keeps Wardha at its 800 t."""
    supply = {"WH_Nagpur": 1600.0, "WH_Nashik": 800.0}
    demand = {"Nagpur": 1000.0, "Wardha": 1000.0, "Nashik": 1000.0}
    baseline = baseline_proportional_allocation(supply, demand)
    assert baseline["allocation"]["Wardha"] == pytest.approx(800)

    unprotected = optimized_allocation(supply, demand)
    assert unprotected["allocation"]["Wardha"] < 800 - 1

    plan = optimized_allocation(supply, demand, protect=baseline["allocation"])
    for district in demand:
        assert plan["allocation"][district] >= baseline["allocation"][district] - 0.001
    assert plan["total_cost"] <= baseline["total_cost"] + 1e-6


def test_protection_lowers_the_guarantee_only_as_far_as_needed():
    """Nagpur is promised its full 1000 t, so WH_Nagpur has 600 t left for Wardha: the
    shared guarantee drops from 72% to 60%, and every district still gets it."""
    supply = {"WH_Nagpur": 1600.0, "WH_Nashik": 800.0}
    demand = {"Nagpur": 1000.0, "Wardha": 1000.0, "Nashik": 1000.0}

    plan = optimized_allocation(supply, demand, protect={"Nagpur": 1000.0})
    assert plan["service_level"] == pytest.approx(0.6, abs=1e-6)
    assert plan["allocation"]["Nagpur"] == pytest.approx(1000, abs=0.01)
    assert plan["allocation"]["Wardha"] == pytest.approx(600, abs=0.01)
    assert plan["allocation"]["Nashik"] == pytest.approx(800, abs=0.01)


def test_same_grain_costs_less_with_min_cost_routing():
    """Like-for-like: the baseline's exact amounts, routed by Min-Cost Max-Flow. The
    baseline fills Jalna first from its nearest warehouse (Latur, 140 km), which leaves
    Beed to come 170 km from Nanded; Min-Cost Max-Flow sends Jalna from Nanded (150 km)
    and Beed from Latur (90 km): the same grain to the same districts, for less."""
    supply = {"WH_Latur": 1500.0, "WH_Nanded": 3000.0}
    demand = {"Jalna": 1500.0, "Beed": 1500.0, "Nanded": 1500.0}

    baseline = baseline_proportional_allocation(supply, demand)
    same = min_cost_routing(supply, baseline["allocation"])

    for district in demand:
        assert same["allocation"][district] == pytest.approx(baseline["allocation"][district], abs=0.001)
    assert baseline["total_cost"] == pytest.approx(1500 * (140 + 170 + 10) * COST_PER_TONNE_PER_KM)
    assert same["total_cost"] == pytest.approx(1500 * (150 + 90 + 10) * COST_PER_TONNE_PER_KM)
    assert sum(same["district_cost"].values()) == pytest.approx(same["total_cost"])


def test_baseline_shipments_match_its_totals():
    """The baseline's shipments (shown on the dashboard as Before) are the ones its
    totals come from: same example as above, Jalna from Latur and Beed from Nanded."""
    supply = {"WH_Latur": 1500.0, "WH_Nanded": 3000.0}
    demand = {"Jalna": 1500.0, "Beed": 1500.0, "Nanded": 1500.0}

    baseline = baseline_proportional_allocation(supply, demand)
    shipped = {(r["warehouse"], r["district"]): r["quantity"] for r in baseline["routes"]}

    assert shipped == pytest.approx({
        ("WH_Latur", "Jalna"): 1500.0,
        ("WH_Nanded", "Beed"): 1500.0,
        ("WH_Nanded", "Nanded"): 1500.0,
    })
    for district in demand:
        received = sum(q for (_, d), q in shipped.items() if d == district)
        assert received == pytest.approx(baseline["allocation"][district])
    cost = sum(q * route_cost_per_tonne(WAREHOUSE_DISTRICT_DISTANCE_KM[wh][d]) for (wh, d), q in shipped.items())
    assert cost == pytest.approx(baseline["total_cost"])


def test_optimized_plan_is_the_cheapest_routing_of_its_own_amounts():
    """The two-stage plan (guaranteed minimum, then top-up) must not cost more than one
    Min-Cost Max-Flow over the same final amounts."""
    supply = {"WH_Latur": 3000.0, "WH_Nanded": 3000.0}
    demand = {"Jalna": 2000.0, "Beed": 2000.0, "Osmanabad": 2000.0, "Nanded": 2000.0}
    baseline = baseline_proportional_allocation(supply, demand)

    plan = optimized_allocation(supply, demand, protect=baseline["allocation"])
    cheapest = min_cost_routing(supply, plan["allocation"])
    assert plan["total_cost"] == pytest.approx(cheapest["total_cost"])
