"""Pydantic request/response schemas for the API."""
from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, ConfigDict, field_validator


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str


class RegisterRequest(BaseModel):
    username: str
    password: str

    @field_validator("username")
    @classmethod
    def validate_username(cls, v):
        if len(v.strip()) < 3:
            raise ValueError("username must be at least 3 characters")
        return v.strip()

    @field_validator("password")
    @classmethod
    def validate_password(cls, v):
        if len(v) < 6:
            raise ValueError("password must be at least 6 characters")
        return v


class LoginRequest(BaseModel):
    username: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class DistrictResultOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    district: str
    demand: float
    baseline_allocation: float
    baseline_unmet: float
    optimized_allocation: float
    optimized_unmet: float
    baseline_cost: Optional[float] = None
    optimized_cost: Optional[float] = None
    same_grain_cost: Optional[float] = None


class AllocationRouteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    warehouse: str
    district: str
    quantity: float
    distance_km: Optional[float] = None
    cost: Optional[float] = None


class ScenarioRunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    scenario: str
    created_at: datetime
    total_demand: float
    total_supply: float
    baseline_cost: float
    optimized_cost: float
    baseline_unmet: float
    optimized_unmet: float
    cost_savings_pct: float
    unmet_reduction_pct: float
    same_grain_cost: Optional[float] = None
    district_results: List[DistrictResultOut] = []
    routes: List[AllocationRouteOut] = []
    # Today's proportional method's shipments (empty for runs saved before they were kept).
    baseline_routes: List[AllocationRouteOut] = []


class ScenarioRunSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    scenario: str
    created_at: datetime
    cost_savings_pct: float
    unmet_reduction_pct: float


class RunScenarioRequest(BaseModel):
    scenario: str


class DistrictDemandOut(BaseModel):
    district: str
    demand: float
    actual: float  # most recent recorded month's demand


class PredictDemandOut(BaseModel):
    scenario: str
    total_demand: float
    total_actual_demand: float
    actual_month: str
    total_supply: float
    district_demand: List[DistrictDemandOut]


class DemandPoint(BaseModel):
    date: str
    demand: float


class DemandHistoryOut(BaseModel):
    district: Optional[str]  # None = all of Maharashtra
    series: List[DemandPoint]


class ScenarioDistrictOut(BaseModel):
    district: str
    demand: float
    baseline_unmet: float
    optimized_unmet: float
    baseline_cost: float
    optimized_cost: float


class ScenarioComparisonOut(BaseModel):
    scenario: str
    rainfall_anomaly_pct: float
    total_demand: float
    total_supply: float
    baseline_unmet: float
    optimized_unmet: float
    baseline_cost: float
    optimized_cost: float
    cost_savings_pct: float
    unmet_reduction_pct: float
    districts: List[ScenarioDistrictOut]
