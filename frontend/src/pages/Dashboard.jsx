import { useEffect, useState } from "react";
import { api } from "../api";
import KpiCard from "../components/KpiCard";
import DistrictChart from "../components/DistrictChart";
import DemandTrendChart from "../components/DemandTrendChart";
import BeforeAfter from "../components/BeforeAfter";
import AllocationMap from "../components/AllocationMap";
import RoutesTable from "../components/RoutesTable";
import ScenarioImpact from "../components/ScenarioImpact";
import WarehousePanel from "../components/WarehousePanel";
import Recommendations from "../components/Recommendations";
import RiskMap from "../components/RiskMap";
import ShortageTable from "../components/ShortageTable";
import StatusBadge from "../components/StatusBadge";
import { RISK_LEVELS, countByRisk } from "../risk";
import { downloadDistributionPlanCsv } from "../csvExport";

const fmtTonnes = (v) => `${Math.round(v).toLocaleString()} t`;
const fmtPct = (v) => `${v.toFixed(1)}%`;
const pct = (part, whole) => (whole > 0 ? (100 * part) / whole : null);
const prettyScenario = (name) => name.replace("El Nino", "El Niño");

function fmtMonth(isoDate) {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleString("en-IN", { month: "short", year: "numeric", timeZone: "UTC" });
}

function RetryBanner({ message, onRetry }) {
  return (
    <div className="error-banner">
      {message}{" "}
      <button className="btn btn-ghost" style={{ padding: "4px 14px", marginLeft: 8 }} onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}

export default function Dashboard() {
  const [scenarios, setScenarios] = useState([]);
  const [scenariosError, setScenariosError] = useState(null);
  const [scenario, setScenario] = useState("Severe El Nino");

  const [prediction, setPrediction] = useState(null);
  const [predicting, setPredicting] = useState(false);
  const [predictError, setPredictError] = useState(null);

  const [result, setResult] = useState(null);
  const [optimizing, setOptimizing] = useState(false);
  const [optimizeError, setOptimizeError] = useState(null);

  const [districts, setDistricts] = useState([]);
  const [selectedDistrict, setSelectedDistrict] = useState("");
  const [warehouses, setWarehouses] = useState([]);
  const [showMaharashtraCharts, setShowMaharashtraCharts] = useState(false);

  const [history, setHistory] = useState(null);
  const [historyError, setHistoryError] = useState(null);

  const [comparison, setComparison] = useState(null);
  const [comparing, setComparing] = useState(false);
  const [comparisonError, setComparisonError] = useState(null);

  const loadScenarios = () => {
    setScenariosError(null);
    api.getScenarios().then(setScenarios).catch((e) => setScenariosError(e.message));
  };

  useEffect(() => {
    api.getScenarios().then(setScenarios).catch((e) => setScenariosError(e.message));
    api.getDistricts().then(setDistricts).catch(() => {});
    api.getWarehouses().then(setWarehouses).catch(() => {});
  }, []);

  // Actual demand history for whatever is selected: one district, or all of Maharashtra.
  useEffect(() => {
    let ignore = false;
    api
      .getDemandHistory(selectedDistrict || null, 24)
      .then((h) => {
        if (!ignore) {
          setHistory(h);
          setHistoryError(null);
        }
      })
      .catch((e) => {
        if (!ignore) setHistoryError(e.message);
      });
    return () => {
      ignore = true;
    };
  }, [selectedDistrict]);

  const loadComparison = async () => {
    setComparing(true);
    setComparisonError(null);
    try {
      setComparison(await api.getScenarioComparison());
    } catch (e) {
      setComparisonError(e.message);
    } finally {
      setComparing(false);
    }
  };

  const handleScenarioChange = (name) => {
    setScenario(name);
    setPrediction(null);
    setResult(null);
    setPredictError(null);
    setOptimizeError(null);
  };

  const predictDemand = async () => {
    setPredicting(true);
    setPredictError(null);
    setResult(null);
    try {
      setPrediction(await api.predictDemand(scenario));
    } catch (e) {
      setPredictError(e.message);
    } finally {
      setPredicting(false);
    }
  };

  const optimizeDistribution = async () => {
    setOptimizing(true);
    setOptimizeError(null);
    try {
      setResult(await api.runScenario(scenario));
      // The scenario comparison doesn't depend on which scenario is selected, so it
      // is fetched once and reused.
      if (!comparison) loadComparison();
    } catch (e) {
      setOptimizeError(e.message);
    } finally {
      setOptimizing(false);
    }
  };

  // ---------- Scope: all of Maharashtra, or the selected district ----------
  const isDistrict = Boolean(selectedDistrict);
  const scopeLabel = selectedDistrict || "Maharashtra";

  const districtInfo = districts.find((d) => d.name === selectedDistrict);
  const districtResult = result?.district_results.find((d) => d.district === selectedDistrict);
  const districtPrediction = prediction?.district_demand.find((d) => d.district === selectedDistrict);
  const districtRoutes = (result?.routes || []).filter((r) => r.district === selectedDistrict);
  const stockByWarehouse = Object.fromEntries(warehouses.map((w) => [w.name, w.current_stock_tonnes]));
  const totalCurrentStock = warehouses.reduce((s, w) => s + (w.current_stock_tonnes || 0), 0);

  const baselineDelivered = result ? result.total_demand - result.baseline_unmet : 0;
  const optimizedDelivered = result ? result.total_demand - result.optimized_unmet : 0;

  const riskCounts = result ? countByRisk(result.district_results) : null;

  // ---------- 1. Scenario Dashboard KPIs ----------
  let kpiDemand = null;
  let kpiStock = null;
  let kpiShortage = null;
  let kpiEfficiency = null;
  let kpiBaselineEfficiency = null;
  if (isDistrict) {
    kpiDemand = districtResult?.demand ?? districtPrediction?.demand ?? null;
    if (districtResult) {
      kpiStock = districtResult.optimized_allocation;
      kpiShortage = districtResult.optimized_unmet;
      kpiEfficiency = pct(districtResult.optimized_allocation, districtResult.demand);
      kpiBaselineEfficiency = pct(districtResult.baseline_allocation, districtResult.demand);
    }
  } else {
    kpiDemand = result?.total_demand ?? prediction?.total_demand ?? null;
    kpiStock = result?.total_supply ?? prediction?.total_supply ?? (warehouses.length ? totalCurrentStock : null);
    if (result) {
      kpiShortage = result.optimized_unmet;
      kpiEfficiency = pct(optimizedDelivered, result.total_demand);
      kpiBaselineEfficiency = pct(baselineDelivered, result.total_demand);
    } else if (kpiDemand != null && kpiStock != null) {
      kpiShortage = Math.max(0, kpiDemand - kpiStock);
    }
  }
  const shortagePct = kpiShortage != null && kpiDemand ? pct(kpiShortage, kpiDemand) : null;

  // ---------- 3. Demand forecast ----------
  const forecastValue = isDistrict ? districtPrediction?.demand : prediction?.total_demand;
  const lastActualValue = isDistrict ? districtPrediction?.actual : prediction?.total_actual_demand;
  const forecastChangePct =
    forecastValue != null && lastActualValue ? pct(forecastValue - lastActualValue, lastActualValue) : null;
  const historyForScope =
    history && history.district === (selectedDistrict || null) ? history.series : null;
  const sortedPredictedDistricts = prediction
    ? prediction.district_demand.slice().sort((a, b) => b.demand - a.demand)
    : [];
  const forecastByDistrict = sortedPredictedDistricts.map((d) => ({
    district: d.district,
    actual: Math.round(d.actual),
    forecast: Math.round(d.demand),
  }));

  // ---------- 7. Before vs After figures ----------
  const beforeAfter = !result
    ? null
    : isDistrict
      ? districtResult && {
          baselineCost: districtResult.baseline_cost,
          optimizedCost: districtResult.optimized_cost,
          baselineDelivered: districtResult.baseline_allocation,
          optimizedDelivered: districtResult.optimized_allocation,
          baselineUnmet: districtResult.baseline_unmet,
          optimizedUnmet: districtResult.optimized_unmet,
        }
      : {
          baselineCost: result.baseline_cost,
          optimizedCost: result.optimized_cost,
          baselineDelivered,
          optimizedDelivered,
          baselineUnmet: result.baseline_unmet,
          optimizedUnmet: result.optimized_unmet,
        };

  // ---------- Allocation chart / supply-demand table ----------
  const sortedDistricts = result
    ? result.district_results.slice().sort((a, b) => {
        if (a.district === selectedDistrict) return -1;
        if (b.district === selectedDistrict) return 1;
        return b.demand - a.demand;
      })
    : [];
  const districtData = sortedDistricts.map((d) => ({
    district: d.district,
    demand: Math.round(d.demand),
    baseline: Math.round(d.baseline_allocation),
    optimized: Math.round(d.optimized_allocation),
  }));

  return (
    <div className="container" style={{ paddingTop: 32, paddingBottom: 56 }}>
      <div className="dashboard-header">
        <div>
          <h1 style={{ margin: "0 0 6px", fontSize: "1.7rem" }}>Scenario Dashboard</h1>
          <p style={{ color: "var(--text-muted)" }}>
            Select Region &rarr; Predict Demand &rarr; Optimize Distribution &rarr; Recommendations &rarr; Shortage
            Analysis &rarr; Before vs After &rarr; Optimized Routes Map &rarr; Impact Analysis &rarr; Generate Report
          </p>
        </div>
      </div>

      {/* 1 + 2. Scenario dashboard KPIs — follow the selected district */}
      <div className={`section-label${isDistrict ? " focused" : ""}`}>
        {isDistrict ? `${selectedDistrict} — selected district` : "Maharashtra overview"}
        {" · "}
        {prettyScenario(scenario)}
      </div>
      <div className="kpi-grid" style={{ marginBottom: 8 }}>
        <KpiCard
          label="Total demand"
          value={kpiDemand != null ? fmtTonnes(kpiDemand) : "Pending"}
          hint={kpiDemand != null ? "Forecast for next month" : "Run Predict Demand"}
        />
        <KpiCard
          label={isDistrict ? "Available stock (allocated)" : "Available stock"}
          value={kpiStock != null ? fmtTonnes(kpiStock) : "Pending"}
          hint={
            isDistrict
              ? kpiStock != null
                ? "Grain allocated to this district by the optimized plan"
                : "Allocated after Optimize Distribution"
              : `In ${warehouses.length || 7} FCI warehouses`
          }
        />
        <KpiCard
          label="Shortage"
          value={kpiShortage != null ? fmtTonnes(kpiShortage) : "Pending"}
          hint={
            shortagePct != null
              ? `${fmtPct(shortagePct)} of demand ${result ? "unmet after optimized distribution" : "exceeds available stock"}`
              : isDistrict
                ? "Known after Optimize Distribution"
                : "Run Predict Demand"
          }
          negative={kpiShortage != null && kpiShortage > 0.5}
        />
        <KpiCard
          label="Distribution efficiency"
          value={kpiEfficiency != null ? fmtPct(kpiEfficiency) : "Pending"}
          hint={
            kpiEfficiency != null
              ? `Share of demand delivered · baseline ${fmtPct(kpiBaselineEfficiency)}`
              : "Known after Optimize Distribution"
          }
          positive={kpiEfficiency != null && kpiEfficiency > kpiBaselineEfficiency + 0.05}
          negative={kpiEfficiency != null && kpiEfficiency < kpiBaselineEfficiency - 0.05}
        />
      </div>
      <p className="section-note">
        {districts.length || 35} districts · {warehouses.length || 7} FCI warehouses
        {riskCounts &&
          ` · after optimization: ${riskCounts.high} high shortage, ${riskCounts.medium} moderate, ${riskCounts.low} sufficient`}
      </p>

      <div className="card region-bar" style={{ marginBottom: 20 }}>
        <div className="field" style={{ minWidth: 220 }}>
          Select Region
          <select value={selectedDistrict} onChange={(e) => setSelectedDistrict(e.target.value)}>
            <option value="">All Maharashtra (35 districts)</option>
            {districts.map((d) => (
              <option key={d.name} value={d.name}>{d.name}</option>
            ))}
          </select>
        </div>
        <div className="control-bar">
          <select
            value={scenario}
            disabled={predicting || optimizing || scenarios.length === 0}
            onChange={(e) => handleScenarioChange(e.target.value)}
          >
            {scenarios.length === 0 && <option>Loading scenarios...</option>}
            {scenarios.map((s) => (
              <option key={s} value={s}>{prettyScenario(s)}</option>
            ))}
          </select>
          <button className="btn btn-primary" disabled={predicting || scenarios.length === 0} onClick={predictDemand}>
            {predicting ? "Predicting..." : "Predict Demand"}
          </button>
        </div>
      </div>

      {/* 4. District profile */}
      {isDistrict && districtInfo && (
        <div className="card district-profile" style={{ marginBottom: 24 }}>
          <h3 style={{ margin: "0 0 12px" }}>{selectedDistrict} district profile</h3>
          <div className="district-profile-grid">
            <div className="profile-item">
              <span className="profile-label">Population (Census 2011)</span>
              <span className="profile-value">{districtInfo.population.toLocaleString()}</span>
            </div>
            <div className="profile-item">
              <span className="profile-label">Food grain demand (forecast)</span>
              <span className="profile-value">{kpiDemand != null ? fmtTonnes(kpiDemand) : "Run Predict Demand"}</span>
              {kpiDemand != null && (
                <span className="kpi-hint">
                  ≈ {((kpiDemand * 1000) / districtInfo.population).toFixed(1)} kg per person per month
                </span>
              )}
            </div>
            <div className="profile-item">
              <span className="profile-label">Available stock (allocated)</span>
              <span className="profile-value">{kpiStock != null ? fmtTonnes(kpiStock) : "After Optimize Distribution"}</span>
            </div>
            <div className="profile-item">
              <span className="profile-label">Shortage</span>
              <span className="profile-value">
                {kpiShortage != null ? fmtTonnes(kpiShortage) : "After Optimize Distribution"}
              </span>
              {shortagePct != null && <span className="kpi-hint">{fmtPct(shortagePct)} of demand</span>}
            </div>
            <div className="profile-item">
              <span className="profile-label">Nearby FCI warehouses</span>
              <span className="profile-value" style={{ fontWeight: 500 }}>
                {districtInfo.serving_warehouses.length
                  ? districtInfo.serving_warehouses.map((w) => (
                      <span key={w.warehouse} style={{ display: "block" }}>
                        {w.warehouse.replace("WH_", "")} · {w.distance_km} km
                        {stockByWarehouse[w.warehouse] != null &&
                          ` · ${fmtTonnes(stockByWarehouse[w.warehouse])} in stock`}
                      </span>
                    ))
                  : "none configured"}
              </span>
            </div>
          </div>
        </div>
      )}

      {scenariosError && <RetryBanner message={`Couldn't load scenarios: ${scenariosError}`} onRetry={loadScenarios} />}
      {predictError && <RetryBanner message={predictError} onRetry={predictDemand} />}

      {predicting && (
        <div className="state">
          <div className="spinner" />
          Forecasting district-wise demand...
        </div>
      )}

      {!predicting && !prediction && !predictError && (
        <div className="card state">
          Pick a scenario above and click <strong>Predict Demand</strong> to forecast district-wise need.
        </div>
      )}

      {/* 3. Demand forecast vs actual history */}
      {prediction && (
        <div className="card chart-card" style={{ marginBottom: 24 }}>
          <div className="predict-header">
            <div>
              <h3 style={{ margin: "0 0 4px" }}>
                {scopeLabel} Demand Forecast — {prettyScenario(prediction.scenario)}
              </h3>
              <p style={{ color: "var(--text-muted)", fontSize: "0.88rem", margin: 0 }}>
                {forecastValue != null && <>Next month: <strong>{fmtTonnes(forecastValue)}</strong></>}
                {lastActualValue != null && (
                  <>
                    {" · "}last recorded month ({fmtMonth(prediction.actual_month)}): {fmtTonnes(lastActualValue)}
                  </>
                )}
                {forecastChangePct != null && ` (${forecastChangePct >= 0 ? "+" : ""}${forecastChangePct.toFixed(1)}%)`}
                {!isDistrict && <> · {fmtTonnes(prediction.total_supply)} in warehouses</>}
              </p>
            </div>
            {!result && (
              <button className="btn btn-primary" disabled={optimizing} onClick={optimizeDistribution}>
                {optimizing ? "Optimizing..." : "Optimize Distribution"}
              </button>
            )}
          </div>

          {optimizeError && (
            <div style={{ marginTop: 16 }}>
              <RetryBanner message={optimizeError} onRetry={optimizeDistribution} />
            </div>
          )}

          <div style={{ marginTop: 16 }}>
            {historyForScope ? (
              <DemandTrendChart history={historyForScope} forecast={forecastValue ?? null} />
            ) : historyError ? (
              <p className="card-note">Couldn't load demand history: {historyError}</p>
            ) : (
              <div className="state" style={{ padding: 24 }}>
                <div className="spinner" />
              </div>
            )}
            <p className="card-note" style={{ marginTop: 4 }}>
              Actual monthly PDS demand over the last 2 years, with the model&apos;s forecast for next month under
              the selected scenario. History is synthetic placeholder data until real PDS records are loaded.
            </p>
          </div>

          {isDistrict ? (
            <>
              <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => setShowMaharashtraCharts((v) => !v)}>
                {showMaharashtraCharts ? "Hide" : "Show"} forecast for every district
              </button>
              {showMaharashtraCharts && (
                <div style={{ marginTop: 16 }}>
                  <DistrictChart data={forecastByDistrict} seriesKeys={["actual", "forecast"]} />
                </div>
              )}
            </>
          ) : (
            <div style={{ marginTop: 16 }}>
              <h3>Forecast vs last recorded month, by district</h3>
              <DistrictChart data={forecastByDistrict} seriesKeys={["actual", "forecast"]} />
            </div>
          )}
        </div>
      )}

      {/* Warehouses: the supply nodes, with what's left once a plan exists */}
      {warehouses.length > 0 && (
        <WarehousePanel
          warehouses={warehouses}
          result={result}
          districts={districts}
          selectedDistrict={selectedDistrict}
        />
      )}

      {optimizing && !result && (
        <div className="state">
          <div className="spinner" />
          Solving the Min-Cost Max-Flow allocation network...
        </div>
      )}

      {result && (
        <>
          <Recommendations
            result={result}
            districts={districts}
            warehouses={warehouses}
            selectedDistrict={selectedDistrict}
          />

          {/* Shortage analysis: risk heatmap + table */}
          <h2 className="section-title">Food Grain Shortage Analysis</h2>
          <p className="section-note">
            Each district&apos;s shortage after the optimized plan, as a share of its predicted demand.
          </p>
          <div className="risk-summary">
            {RISK_LEVELS.map((l) => (
              <StatusBadge key={l.key} level={l}>
                {riskCounts[l.key]} {l.label.toLowerCase()} ({l.range})
              </StatusBadge>
            ))}
          </div>
          <div className="card chart-card" style={{ marginBottom: 24 }}>
            <h3>District-wise Risk Heatmap</h3>
            <RiskMap result={result} focusDistrict={selectedDistrict || null} onSelectDistrict={setSelectedDistrict} />
          </div>
          <div className="card chart-card" style={{ marginBottom: 24 }}>
            <h3>Shortage by district</h3>
            <p className="card-note">
              Highest shortage first. &ldquo;Before Grainify&rdquo; is the shortage with today&apos;s proportional method.
            </p>
            <ShortageTable result={result} selectedDistrict={selectedDistrict} />
          </div>

          {/* 7. Before vs After */}
          <h2 className="section-title">Before vs After Grainify — {scopeLabel}</h2>
          <p className="section-note">
            Before = today&apos;s proportional PDS split, each share sent from the nearest warehouse with stock.
            After = Grainify&apos;s optimized Min-Cost Max-Flow plan.
          </p>
          {beforeAfter && <BeforeAfter {...beforeAfter} />}
          {!isDistrict && result.cost_savings_pct < 0 && (
            <div className="error-banner" style={{ background: "#fff7ec", borderColor: "#fde3b8", color: "var(--primary-dark)" }}>
              Even on a fair cost-per-tonne basis, this run&apos;s optimized routing costs more than the baseline&apos;s.
              That can happen when supply is far short of demand and every district&apos;s equity floor forces routing
              through distant warehouses.
            </div>
          )}

          {/* 6. Optimized route map */}
          <div className="card chart-card" style={{ marginBottom: 24 }}>
            <h3>Optimized Routes Map — {scopeLabel}</h3>
            <p className="card-note">
              FCI warehouses, the districts they deliver to, and the optimized route between them. Click any
              warehouse, district or route for details.
            </p>
            <AllocationMap
              result={result}
              districts={districts}
              warehouses={warehouses}
              focusDistrict={selectedDistrict || null}
            />
            <div className="map-legend">
              <span className="legend-wh">W</span> FCI warehouse
              <span className="legend-dest" style={{ marginLeft: 12 }} /> Destination district
              <span className="legend-line" style={{ marginLeft: 12 }} /> Optimized route (thicker = more tonnes)
              <span style={{ marginLeft: 12 }}>District shading, share of demand unmet:</span>
              <span className="map-legend-swatch" style={{ background: "#cde2fb" }} /> less
              <span className="map-legend-swatch" style={{ background: "#3987e5" }} />
              <span className="map-legend-swatch" style={{ background: "#0d366b" }} /> more
            </div>
            <h3 style={{ marginTop: 24 }}>
              {isDistrict ? `Shipments to ${selectedDistrict}` : "All shipments in the optimized plan"}
            </h3>
            <RoutesTable routes={isDistrict ? districtRoutes : result.routes} />
          </div>

          {/* 5. Impact analysis across El Niño conditions */}
          <h2 className="section-title">Impact Analysis: Normal vs Mild vs Severe El Niño — {scopeLabel}</h2>
          <p className="section-note">
            The same warehouse stock under each rainfall condition, distributed with Grainify&apos;s optimized plan.
          </p>
          <div className="card chart-card" style={{ marginBottom: 24 }}>
            {comparing && (
              <div className="state" style={{ padding: 32 }}>
                <div className="spinner" />
                Running all three scenarios...
              </div>
            )}
            {comparisonError && <RetryBanner message={comparisonError} onRetry={loadComparison} />}
            {comparison && !comparing && (
              <ScenarioImpact comparison={comparison} district={selectedDistrict || null} currentScenario={result.scenario} />
            )}
          </div>

          <div className="card chart-card" style={{ marginBottom: 24 }}>
            <h3>{isDistrict ? `${selectedDistrict} allocation — before vs after` : "Allocation by district — before vs after"}</h3>
            {isDistrict && districtResult ? (
              <>
                <DistrictChart data={districtData.filter((d) => d.district === selectedDistrict)} height={320} />
                <button className="btn btn-ghost" style={{ marginTop: 12 }} onClick={() => setShowMaharashtraCharts((v) => !v)}>
                  {showMaharashtraCharts ? "Hide" : "Show"} every district
                </button>
                {showMaharashtraCharts && (
                  <div style={{ marginTop: 16 }}>
                    <DistrictChart data={districtData} />
                  </div>
                )}
              </>
            ) : (
              <DistrictChart data={districtData} />
            )}
          </div>

          <button className="btn btn-ghost" onClick={() => downloadDistributionPlanCsv(result)}>
            Generate Report (CSV)
          </button>
        </>
      )}
    </div>
  );
}
