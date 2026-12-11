"""ORM models for persisted scenario runs and their per-district results."""
from datetime import datetime

from sqlalchemy import Column, Integer, String, Float, DateTime, ForeignKey
from sqlalchemy.orm import relationship

from backend.database import Base
from src.config import WAREHOUSE_DISTRICT_DISTANCE_KM
from src.network_optimizer import route_cost_per_tonne


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String, unique=True, nullable=False, index=True)
    hashed_password = Column(String, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)


class ScenarioRun(Base):
    __tablename__ = "scenario_runs"

    id = Column(Integer, primary_key=True, index=True)
    scenario = Column(String, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    total_demand = Column(Float)
    total_supply = Column(Float)
    baseline_cost = Column(Float)
    optimized_cost = Column(Float)
    baseline_unmet = Column(Float)
    optimized_unmet = Column(Float)
    cost_savings_pct = Column(Float)
    unmet_reduction_pct = Column(Float)
    # Cost of delivering the baseline's exact per-district amounts with Min-Cost
    # Max-Flow routing: the like-for-like comparison with baseline_cost. Nullable:
    # runs saved before this column existed don't have it.
    same_grain_cost = Column(Float, nullable=True)

    district_results = relationship(
        "DistrictResult", back_populates="run", cascade="all, delete-orphan"
    )
    routes = relationship(
        "AllocationRoute", back_populates="run", cascade="all, delete-orphan"
    )
    # Today's proportional method's shipments, for the before/after comparison.
    # Empty for runs saved before this table existed.
    baseline_routes = relationship(
        "BaselineRoute", back_populates="run", cascade="all, delete-orphan"
    )


class DistrictResult(Base):
    __tablename__ = "district_results"

    id = Column(Integer, primary_key=True, index=True)
    run_id = Column(Integer, ForeignKey("scenario_runs.id"))
    district = Column(String, nullable=False)

    demand = Column(Float)
    baseline_allocation = Column(Float)
    baseline_unmet = Column(Float)
    optimized_allocation = Column(Float)
    optimized_unmet = Column(Float)
    # Transport cost (INR) of the grain delivered to this district under each plan.
    # Nullable: runs saved before these columns existed don't have them.
    baseline_cost = Column(Float, nullable=True)
    optimized_cost = Column(Float, nullable=True)
    # This district's share of ScenarioRun.same_grain_cost (its baseline amount,
    # routed by Min-Cost Max-Flow).
    same_grain_cost = Column(Float, nullable=True)

    run = relationship("ScenarioRun", back_populates="district_results")


class _RoutePricing:
    """Distance and transport cost of a warehouse -> district shipment."""

    @property
    def distance_km(self):
        return WAREHOUSE_DISTRICT_DISTANCE_KM.get(self.warehouse, {}).get(self.district)

    @property
    def cost(self):
        """Transport cost (INR) of this route, at the same rate the optimizer used."""
        km = self.distance_km
        return None if km is None else self.quantity * route_cost_per_tonne(km)


class AllocationRoute(_RoutePricing, Base):
    """One warehouse -> district edge in the optimized plan (map view, CSV export)."""

    __tablename__ = "allocation_routes"

    id = Column(Integer, primary_key=True, index=True)
    run_id = Column(Integer, ForeignKey("scenario_runs.id"))
    warehouse = Column(String, nullable=False)
    district = Column(String, nullable=False)
    quantity = Column(Float, nullable=False)

    run = relationship("ScenarioRun", back_populates="routes")


class BaselineRoute(_RoutePricing, Base):
    """One warehouse -> district shipment made by today's proportional method."""

    __tablename__ = "baseline_routes"

    id = Column(Integer, primary_key=True, index=True)
    run_id = Column(Integer, ForeignKey("scenario_runs.id"))
    warehouse = Column(String, nullable=False)
    district = Column(String, nullable=False)
    quantity = Column(Float, nullable=False)

    run = relationship("ScenarioRun", back_populates="baseline_routes")
