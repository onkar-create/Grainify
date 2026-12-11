"""
Core optimization layer: models the warehouse -> district supply chain as a flow network
and solves it with Min-Cost Max-Flow (NetworkX), compared against a naive proportional
baseline that mirrors how conventional PDS allocation works today.
"""
import networkx as nx

from src.config import (
    WAREHOUSE_DISTRICT_DISTANCE_KM,
    COST_PER_TONNE_PER_KM,
    EQUITY_SHARE,
    MIN_SERVICE_LEVEL,
)

SOURCE = "SOURCE"
SINK = "SINK"


def route_cost_per_tonne(km: float) -> float:
    """
    Transport cost (INR) to move one tonne `km` kilometres. Both the optimized plan
    and the baseline are priced with this exact figure, so a district supplied over
    the same route costs the same per tonne in both.
    """
    return km * COST_PER_TONNE_PER_KM


def _solver_weight(km: float) -> int:
    """
    The same cost in paise per tonne. NetworkX's min-cost flow needs integer edge
    weights; paise keep them exact (rounding to whole rupees made a 5 km route cost
    ₹12 instead of ₹12.50, so the optimizer looked cheaper than it was).
    """
    return int(round(route_cost_per_tonne(km) * 100))


# The solver needs integer capacities, so flow is measured in kilograms. Stock and
# demand are rounded *down* to the kilogram: a plan can then never dispatch more than
# a warehouse holds or deliver more than a district needs (whole tonnes, rounded to
# nearest, let totals drift a tonne or two past the real stock).
FLOW_UNITS_PER_TONNE = 1000


def _flow_units(tonnes: float) -> int:
    return max(0, int(tonnes * FLOW_UNITS_PER_TONNE))


def build_flow_graph(supply: dict, demand: dict) -> nx.DiGraph:
    """
    supply: {warehouse_name: stock_tonnes}
    demand: {district_name: predicted_demand_tonnes}
    Capacities are in kilograms (see FLOW_UNITS_PER_TONNE); weights are paise per tonne,
    which ranks routes exactly as the true cost does.
    """
    G = nx.DiGraph()

    for wh, stock in supply.items():
        G.add_edge(SOURCE, wh, capacity=_flow_units(stock), weight=0)

    # Route edges are bounded by what their warehouse can send anyway.
    route_capacity = _flow_units(sum(supply.values())) + 1
    for wh, districts in WAREHOUSE_DISTRICT_DISTANCE_KM.items():
        if wh not in supply:
            continue
        for district, km in districts.items():
            if district not in demand:
                continue
            G.add_edge(wh, district, capacity=route_capacity, weight=_solver_weight(km))

    for district, dem in demand.items():
        G.add_edge(district, SINK, capacity=_flow_units(dem), weight=0)

    return G


def _min_cost_max_flow(supply: dict, demand: dict) -> dict:
    """
    Runs plain Min-Cost Max-Flow. On its own this only minimizes total transport
    cost among all ways of achieving the maximum possible flow — with no competing
    objective for spread, it will happily allocate 0 to a far/expensive district to
    keep cheaper, closer ones at 100%. See `optimized_allocation` for the
    equity-aware version actually used by the simulation.
    """
    G = build_flow_graph(supply, demand)
    flow_dict = nx.max_flow_min_cost(G, SOURCE, SINK)

    fulfilled = {d: 0.0 for d in demand}
    routes = {}
    total_cost = 0.0
    for wh in supply:
        for district, units in flow_dict.get(wh, {}).items():
            if district in fulfilled and units > 0:
                amt = units / FLOW_UNITS_PER_TONNE
                fulfilled[district] += amt
                routes[(wh, district)] = routes.get((wh, district), 0.0) + amt
                total_cost += amt * route_cost_per_tonne(WAREHOUSE_DISTRICT_DISTANCE_KM[wh][district])

    warehouse_usage = {wh: flow_dict.get(SOURCE, {}).get(wh, 0) / FLOW_UNITS_PER_TONNE for wh in supply}

    unmet = {d: max(0.0, demand[d] - fulfilled[d]) for d in demand}
    return {
        "allocation": fulfilled,
        "cost": total_cost,
        "unmet": unmet,
        "total_unmet": sum(unmet.values()),
        "total_cost": total_cost,
        "warehouse_usage": warehouse_usage,
        "routes": routes,
    }


def _floors(demand: dict, level: float, protect: dict = None) -> dict:
    """What stage 1 must give each district: `level` of its demand, or its `protect`
    amount if that is more (never more than the demand itself)."""
    protect = protect or {}
    return {d: min(dem, max(dem * level, protect.get(d, 0.0))) for d, dem in demand.items()}


def min_cost_routing(supply: dict, allocation: dict) -> dict:
    """
    The cheapest way to deliver exactly `allocation` ({district: tonnes}) from these
    warehouses: one Min-Cost Max-Flow with each district's demand set to its amount.

    Run on the baseline's own allocation, this is the like-for-like cost comparison:
    the same grain to the same districts, routed by the baseline's greedy rule or by
    Min-Cost Max-Flow. Since the baseline's routing is one feasible flow for those
    amounts, this can never cost more than the baseline.
    """
    plan = _min_cost_max_flow(supply, allocation)
    district_cost = {d: 0.0 for d in allocation}
    for (wh, district), qty in plan["routes"].items():
        district_cost[district] += qty * route_cost_per_tonne(WAREHOUSE_DISTRICT_DISTANCE_KM[wh][district])
    return {
        "allocation": plan["allocation"],
        "total_cost": plan["total_cost"],
        "district_cost": district_cost,
    }


def _can_serve_everyone(supply: dict, demand: dict, level: float, protect: dict = None) -> bool:
    """True if every district can get `level` of its demand (and at least its `protect`
    amount) at the same time, given the stock in each warehouse and which warehouses
    reach which districts."""
    floor = _floors(demand, level, protect)
    G = build_flow_graph(supply, floor)
    return nx.maximum_flow_value(G, SOURCE, SINK) >= sum(_flow_units(v) for v in floor.values())


def max_uniform_service_level(
    supply: dict, demand: dict, upper: float = 1.0, protect: dict = None
) -> float:
    """
    The highest share of its demand that every district can receive simultaneously
    (searched up to `upper`), while each still gets at least its `protect` amount.
    Usually below the statewide stock/demand ratio, because a region's warehouses may
    not hold enough for every district they reach.
    """
    if _can_serve_everyone(supply, demand, upper, protect):
        return upper
    low, high = 0.0, upper
    for _ in range(30):  # binary search to well under 0.0001%
        mid = (low + high) / 2
        if _can_serve_everyone(supply, demand, mid, protect):
            low = mid
        else:
            high = mid
    return low


def guaranteed_service_level(
    supply: dict,
    demand: dict,
    equity_share: float = EQUITY_SHARE,
    min_service_level: float = MIN_SERVICE_LEVEL,
    protect: dict = None,
) -> float:
    """
    The share of its demand every district is guaranteed, set from the available stock:
    `equity_share` of an even split (stock / demand), never below `min_service_level` —
    and capped at what the warehouses can actually deliver to every district at once,
    so the guarantee holds for all of them instead of some taking the whole shortfall.
    With `protect` ({district: tonnes}), it is also capped so every district can still
    get its protected amount.

    A fixed 50% guarantee cut far districts to half their demand even when stock
    covered three quarters of it; this one rises and falls with the stock.
    """
    total_demand = sum(demand.values())
    if total_demand <= 0:
        return 0.0
    coverage = min(1.0, sum(supply.values()) / total_demand)
    target = min(1.0, max(min_service_level, equity_share * coverage))
    return max_uniform_service_level(supply, demand, upper=target, protect=protect)


def optimized_allocation(
    supply: dict, demand: dict, service_level: float = None, protect: dict = None
) -> dict:
    """
    Equity-aware Min-Cost Max-Flow, run in two stages so no district can be starved
    just because it's expensive to reach:

    Stage 1 (guaranteed minimum): give every district `service_level` of its demand
    (by default `guaranteed_service_level`, which follows the available stock), solved
    as its own Min-Cost Max-Flow so the guarantee is still delivered as cheaply as
    possible. With `protect` ({district: tonnes}, the baseline's allocation in the
    simulation), every district also gets at least that amount: the plan never leaves
    a district worse off than the method it is compared with, and the guaranteed share
    is the highest that allows it.
    Stage 2 (efficiency top-up): whatever warehouse stock is left after the guarantee
    is allocated to remaining unmet demand, again cost-minimized.

    This keeps the "minimize cost" objective from the report while also satisfying
    the "ensure equitable distribution" objective: every district gets the guaranteed
    share before any district is topped up further.
    """
    if service_level is None:
        service_level = guaranteed_service_level(supply, demand, protect=protect)
    floor_demand = _floors(demand, service_level, protect)
    stage1 = _min_cost_max_flow(supply, floor_demand)

    remaining_supply = {
        wh: max(0.0, supply[wh] - stage1["warehouse_usage"].get(wh, 0.0)) for wh in supply
    }
    remaining_demand = {
        d: max(0.0, demand[d] - stage1["allocation"].get(d, 0.0)) for d in demand
    }
    stage2 = _min_cost_max_flow(remaining_supply, remaining_demand)

    allocation = {d: stage1["allocation"][d] + stage2["allocation"][d] for d in demand}
    total_cost = stage1["cost"] + stage2["cost"]
    unmet = {d: max(0.0, demand[d] - allocation[d]) for d in demand}

    routes = dict(stage1["routes"])
    for key, amt in stage2["routes"].items():
        routes[key] = routes.get(key, 0.0) + amt

    # Transport cost per district at the same exact per-tonne rates, so the district
    # figures sum to total_cost.
    district_cost = {d: 0.0 for d in demand}
    for (wh, district), qty in routes.items():
        district_cost[district] += qty * route_cost_per_tonne(WAREHOUSE_DISTRICT_DISTANCE_KM[wh][district])

    return {
        "allocation": allocation,
        "cost": total_cost,
        "unmet": unmet,
        "total_unmet": sum(unmet.values()),
        "total_cost": total_cost,
        "district_cost": district_cost,
        # Share of its demand every district was guaranteed in stage 1.
        "service_level": service_level,
        # {(warehouse, district): tonnes} — the actual routing plan, for the map view
        "routes": [
            {"warehouse": wh, "district": district, "quantity": qty}
            for (wh, district), qty in routes.items()
        ],
    }


def baseline_proportional_allocation(supply: dict, demand: dict) -> dict:
    """
    Mirrors conventional PDS allocation: split total available stock across districts
    proportional to their demand share, then deliver each share from its nearest
    warehouse with remaining stock (greedy, no global cost optimization).
    """
    total_supply = sum(supply.values())
    total_demand = sum(demand.values())
    scale = min(1.0, total_supply / total_demand) if total_demand > 0 else 0.0
    target_allocation = {d: dem * scale for d, dem in demand.items()}

    remaining_supply = dict(supply)
    fulfilled = {d: 0.0 for d in demand}
    district_cost = {d: 0.0 for d in demand}
    total_cost = 0.0
    routes = {}  # {(warehouse, district): tonnes}, the shipments it makes

    for district, target in target_allocation.items():
        candidates = sorted(
            (
                (wh, km) for wh, districts in WAREHOUSE_DISTRICT_DISTANCE_KM.items()
                if district in districts and wh in supply
                for km in [districts[district]]
            ),
            key=lambda x: x[1],
        )
        need = target
        for wh, km in candidates:
            if need <= 0:
                break
            available = remaining_supply.get(wh, 0.0)
            take = min(available, need)
            if take > 0:
                remaining_supply[wh] -= take
                routes[(wh, district)] = routes.get((wh, district), 0.0) + take
                fulfilled[district] += take
                district_cost[district] += take * route_cost_per_tonne(km)
                total_cost += take * route_cost_per_tonne(km)
                need -= take

    unmet = {d: max(0.0, demand[d] - fulfilled[d]) for d in demand}
    return {
        "allocation": fulfilled,
        "cost": total_cost,
        "unmet": unmet,
        "total_unmet": sum(unmet.values()),
        "total_cost": total_cost,
        "district_cost": district_cost,
        # The shipments behind those totals, in the same shape as the optimized plan's.
        "routes": [
            {"warehouse": wh, "district": district, "quantity": qty}
            for (wh, district), qty in routes.items()
        ],
    }
