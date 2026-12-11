import { useEffect, useState } from "react";
import { api } from "../api";
import KpiCard from "../components/KpiCard";
import DistrictChart from "../components/DistrictChart";
import DemandTrendChart from "../components/DemandTrendChart";
import BeforeAfter from "../components/BeforeAfter";
import ChangedDistricts from "../components/ChangedDistricts";
import AllocationMap from "../components/AllocationMap";
import RoutesTable from "../components/RoutesTable";
import WarehousePanel from "../components/WarehousePanel";
import RiskMap from "../components/RiskMap";
import ShortageTable from "../components/ShortageTable";
import StatusBadge from "../components/StatusBadge";
import { RISK_LEVELS, countByRisk, riskLevel, shortagePct } from "../risk";
import { downloadDistributionPlanCsv } from "../csvExport";

const fmtTonnes = (v) => `${Math.round(v).toLocaleString()} t`;
const fmtPct = (v) => `${v.toFixed(1)}%`;
const pct = (part, whole) => (whole > 0 ? (100 * part) / whole : null);
const prettyScenario = (name) => name.replace("El Nino", "El Niño");

// A figure that isn't calculated yet: a dash in the card, and the hint names the button.
const PENDING = "—";
const AFTER_PREDICTION = "After Predict Demand";
const AFTER_OPTIMIZATION = "After Optimize Distribution";
const NOT_AVAILABLE = "Not available";

const SECTIONS = [
  { id: "overview", title: "Overview" },
  { id: "demand", title: "Demand & Shortage Analysis" },
  { id: "distribution", title: "Warehouse & Distribution" },
  { id: "results", title: "Optimization Results" },
];

/**
 * CSV downloads of the optimized plan: the selected district only, or all of
 * Maharashtra. Shown before a plan exists too (disabled), so the option is always
 * visible; the selected-district button is disabled while All Maharashtra is selected.
 */
function CsvButtons({ result, selectedDistrict }) {
  const noPlan = !result;
  return (
    <div className="csv-buttons">
      <button
        className="btn btn-ghost"
        disabled={noPlan || !selectedDistrict}
        title={
          noPlan
            ? "Click Optimize Distribution first"
            : selectedDistrict
              ? undefined
              : "All districts are selected: choose a district first"
        }
        onClick={() => downloadDistributionPlanCsv(result, selectedDistrict)}
      >
        {selectedDistrict ? `Download ${selectedDistrict} CSV` : "Download selected district CSV"}
      </button>
      <button
        className="btn btn-ghost"
        disabled={noPlan}
        title={noPlan ? "Click Optimize Distribution first" : undefined}
        onClick={() => downloadDistributionPlanCsv(result)}
      >
        Download all districts CSV
      </button>
    </div>
  );
}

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

function Section({ index, note, children }) {
  const { id, title } = SECTIONS[index];
  return (
    <section id={id} className="dash-section">
      <h2 className="section-title">
        <span className="section-num">{index + 1}</span>
        {title}
      </h2>
      {note && <p className="section-note">{note}</p>}
      {children}
    </section>
  );
}

/** Stands in for a result that needs a step the user hasn't run yet. */
function Waiting({ busy, busyText, children }) {
  return (
    <div className="card waiting-card">
      {busy ? (
        <>
          <div className="spinner" />
          {busyText}
        </>
      ) : (
        children
      )}
    </div>
  );
}

function ToggleAll({ open, onToggle, children }) {
  return (
    <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={onToggle}>
      {open ? "Show only the selected district" : children}
    </button>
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
  const [warehousesError, setWarehousesError] = useState(false);

  const [history, setHistory] = useState(null);
  const [historyError, setHistoryError] = useState(null);

  // "Show every district" toggles for the sections that narrow to the selected district.
  const [showAllForecast, setShowAllForecast] = useState(false);
  const [showAllShortage, setShowAllShortage] = useState(false);
  // Statewide shipments table: Grainify's plan ("after") or today's method ("before").
  const [shipmentsPlan, setShipmentsPlan] = useState("after");

  const loadScenarios = () => {
    setScenariosError(null);
    api.getScenarios().then(setScenarios).catch((e) => setScenariosError(e.message));
  };

  useEffect(() => {
    api.getScenarios().then(setScenarios).catch((e) => setScenariosError(e.message));
    api.getDistricts().then(setDistricts).catch(() => {});
    api.getWarehouses().then(setWarehouses).catch(() => setWarehousesError(true));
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

  // Optimizing predicts demand itself on the server, so it doesn't need Predict Demand
  // first. When the forecast hasn't been fetched, fetch it alongside so the forecast
  // section fills in too: one click runs prediction through to final allocation.
  const optimizeDistribution = async () => {
    setOptimizing(true);
    setOptimizeError(null);
    const forecast = prediction
      ? null
      : api
          .predictDemand(scenario)
          .then(setPrediction)
          .catch((e) => setPredictError(e.message));
    try {
      setResult(await api.runScenario(scenario));
    } catch (e) {
      setOptimizeError(e.message);
    } finally {
      await forecast;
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
  // Today's method's shipments (runs saved before they were recorded have none).
  const baselineRoutes = result?.baseline_routes || [];
  const hasBaselineRoutes = baselineRoutes.length > 0;
  const districtBaselineRoutes = baselineRoutes.filter((r) => r.district === selectedDistrict);
  const baselineSharePct = result && result.total_demand > 0 ? Math.min(100, (100 * result.total_supply) / result.total_demand) : null;
  const stockByWarehouse = Object.fromEntries(warehouses.map((w) => [w.name, w.current_stock_tonnes]));
  const totalCurrentStock = warehouses.reduce((s, w) => s + (w.current_stock_tonnes || 0), 0);

  const baselineDelivered = result ? result.total_demand - result.baseline_unmet : 0;
  const optimizedDelivered = result ? result.total_demand - result.optimized_unmet : 0;
  const riskCounts = result ? countByRisk(result.district_results) : null;
  const districtLevel = districtResult ? riskLevel(districtResult.optimized_unmet, districtResult.demand) : null;

  // ---------- 1. Overview: the four headline figures ----------
  // A value is a number once its step has run; until then the card names the step.
  const kpiDemand = isDistrict
    ? (districtResult?.demand ?? districtPrediction?.demand ?? null)
    : (result?.total_demand ?? prediction?.total_demand ?? null);

  let kpiStock = null;
  if (isDistrict) kpiStock = districtResult ? districtResult.optimized_allocation : null;
  else kpiStock = result?.total_supply ?? prediction?.total_supply ?? (warehouses.length ? totalCurrentStock : null);

  let kpiShortage = null;
  if (isDistrict) kpiShortage = districtResult ? districtResult.optimized_unmet : null;
  else if (result) kpiShortage = result.optimized_unmet;
  else if (kpiDemand != null && kpiStock != null) kpiShortage = Math.max(0, kpiDemand - kpiStock);

  let kpiSatisfaction = null;
  if (isDistrict && districtResult) kpiSatisfaction = pct(districtResult.optimized_allocation, districtResult.demand);
  else if (!isDistrict && result) kpiSatisfaction = pct(optimizedDelivered, result.total_demand);

  const shortageShare = kpiShortage != null && kpiDemand ? pct(kpiShortage, kpiDemand) : null;
  const stockMissing = isDistrict ? PENDING : warehousesError ? NOT_AVAILABLE : "Loading…";

  // ---------- 2. Demand forecast ----------
  const forecastValue = isDistrict ? districtPrediction?.demand : prediction?.total_demand;
  const lastActualValue = isDistrict ? districtPrediction?.actual : prediction?.total_actual_demand;
  const forecastChangePct =
    forecastValue != null && lastActualValue ? pct(forecastValue - lastActualValue, lastActualValue) : null;
  const historyForScope = history && history.district === (selectedDistrict || null) ? history.series : null;
  const forecastByDistrict = prediction
    ? prediction.district_demand
        .slice()
        .sort((a, b) => b.demand - a.demand)
        .map((d) => ({ district: d.district, actual: Math.round(d.actual), forecast: Math.round(d.demand) }))
    : [];

  // ---------- 3. Allocation by district (statewide) ----------
  const allocationData = result
    ? result.district_results
        .slice()
        .sort((a, b) => b.demand - a.demand)
        .map((d) => ({
          district: d.district,
          demand: Math.round(d.demand),
          baseline: Math.round(d.baseline_allocation),
          optimized: Math.round(d.optimized_allocation),
        }))
    : [];

  // ---------- 4. Optimization results: before vs after ----------
  const fullyMet = (key) => result.district_results.filter((d) => d[key] < 0.5).length;
  // The district that gets the smallest share of its demand under a plan.
  const leastSupplied = (key) =>
    result.district_results
      .filter((d) => d.demand > 0)
      .map((d) => ({ district: d.district, pct: (100 * d[key]) / d.demand }))
      .reduce((low, d) => (d.pct < low.pct ? d : low));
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
          demand: districtResult.demand,
          district: districtResult.district,
          serving: districtInfo?.serving_warehouses || [],
          routes: districtRoutes,
          sameGrainCost: districtResult.same_grain_cost ?? null,
        }
      : {
          baselineCost: result.baseline_cost,
          optimizedCost: result.optimized_cost,
          baselineDelivered,
          optimizedDelivered,
          baselineUnmet: result.baseline_unmet,
          optimizedUnmet: result.optimized_unmet,
          demand: result.total_demand,
          sameGrainCost: result.same_grain_cost ?? null,
          fullySupplied: {
            baseline: fullyMet("baseline_unmet"),
            optimized: fullyMet("optimized_unmet"),
            of: result.district_results.length,
          },
          leastSupplied: {
            baseline: leastSupplied("baseline_allocation"),
            optimized: leastSupplied("optimized_allocation"),
          },
        };

  const busy = predicting || optimizing;
  const needOptimization = (what) => (
    <Waiting busy={optimizing} busyText="Solving the Min-Cost Max-Flow allocation network...">
      Click <strong>Optimize Distribution</strong> above to {what}.
    </Waiting>
  );

  return (
    <div className="container" style={{ paddingTop: 32, paddingBottom: 56 }}>
      <div className="dashboard-header">
        <div>
          <h1 style={{ margin: "0 0 6px", fontSize: "1.7rem" }}>Scenario Dashboard</h1>
          <p style={{ color: "var(--text-muted)" }}>
            Maharashtra food grain distribution under Normal, Mild El Niño and Severe El Niño conditions. Every
            section follows the scenario and district you select.
          </p>
        </div>
      </div>

      <nav className="section-nav" aria-label="Dashboard sections">
        {SECTIONS.map((s, i) => (
          <a key={s.id} href={`#${s.id}`}>
            <span className="section-num">{i + 1}</span>
            {s.title}
          </a>
        ))}
      </nav>

      {/* ================= 1. Overview ================= */}
      <Section index={0}>
        <div className="card region-bar" style={{ marginBottom: 12 }}>
          <div className="control-bar">
            <label className="field" style={{ minWidth: 200 }}>
              Scenario
              <select
                value={scenario}
                disabled={busy || scenarios.length === 0}
                onChange={(e) => handleScenarioChange(e.target.value)}
              >
                {scenarios.length === 0 && <option>Loading scenarios...</option>}
                {scenarios.map((s) => (
                  <option key={s} value={s}>{prettyScenario(s)}</option>
                ))}
              </select>
            </label>
            <label className="field" style={{ minWidth: 220 }}>
              District
              <select value={selectedDistrict} onChange={(e) => setSelectedDistrict(e.target.value)}>
                <option value="">All Maharashtra (35 districts)</option>
                {districts.map((d) => (
                  <option key={d.name} value={d.name}>{d.name}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="control-bar">
            <button className="btn btn-ghost" disabled={busy || scenarios.length === 0} onClick={predictDemand}>
              {predicting ? "Predicting..." : "Predict Demand"}
            </button>
            <button
              className="btn btn-primary"
              disabled={busy || scenarios.length === 0 || Boolean(result)}
              onClick={optimizeDistribution}
            >
              {optimizing ? "Optimizing..." : result ? "Distribution optimized ✓" : "Optimize Distribution"}
            </button>
            <CsvButtons result={result} selectedDistrict={selectedDistrict} />
          </div>
        </div>
        <ol className="workflow-steps">
          <li className="done">Choose scenario &amp; district</li>
          <li className={prediction ? "done" : ""}>Predict demand (CatBoost forecast)</li>
          <li className={result ? "done" : ""}>Optimize distribution (Min-Cost Max-Flow)</li>
        </ol>

        {scenariosError && <RetryBanner message={`Couldn't load scenarios: ${scenariosError}`} onRetry={loadScenarios} />}
        {predictError && <RetryBanner message={predictError} onRetry={predictDemand} />}
        {optimizeError && <RetryBanner message={optimizeError} onRetry={optimizeDistribution} />}

        <div className={`section-label${isDistrict ? " focused" : ""}`}>
          {isDistrict ? `${selectedDistrict} — selected district` : "All Maharashtra"} · {prettyScenario(scenario)}
        </div>
        {!prediction && !result && !busy && (
          <p className="section-note" style={{ marginTop: 0 }}>
            No results yet for {prettyScenario(scenario)}. <strong>Predict Demand</strong> fills in the demand forecast
            and shortage; <strong>Optimize Distribution</strong> runs the forecast and the Min-Cost Max-Flow plan and fills
            in every section.
          </p>
        )}
        <div className="kpi-grid">
          <KpiCard
            label="Total grain demand"
            value={kpiDemand != null ? fmtTonnes(kpiDemand) : PENDING}
            muted={kpiDemand == null}
            hint={kpiDemand != null ? "CatBoost forecast for next month" : "Fills in after Predict Demand (or Optimize Distribution)"}
          />
          <KpiCard
            label={isDistrict ? "Available grain stock (allocated)" : "Available grain stock"}
            value={kpiStock != null ? fmtTonnes(kpiStock) : stockMissing}
            muted={kpiStock == null}
            hint={
              isDistrict
                ? kpiStock != null
                  ? `Allocated to ${selectedDistrict} by the optimized plan`
                  : "Fills in after Optimize Distribution"
                : `In ${warehouses.length || 7} FCI warehouses`
            }
          />
          <KpiCard
            label="Total grain shortage"
            value={kpiShortage != null ? fmtTonnes(kpiShortage) : PENDING}
            muted={kpiShortage == null}
            negative={kpiShortage != null && kpiShortage > 0.5}
            hint={
              shortageShare != null
                ? `${fmtPct(shortageShare)} of demand ${result ? "unmet after optimized distribution" : "exceeds available stock"}`
                : kpiDemand == null
                  ? "Fills in after Predict Demand"
                  : "Fills in after Optimize Distribution"
            }
          />
          <KpiCard
            label="Demand satisfaction"
            value={kpiSatisfaction != null ? fmtPct(kpiSatisfaction) : PENDING}
            muted={kpiSatisfaction == null}
            hint={
              kpiSatisfaction != null
                ? `${fmtTonnes(isDistrict ? districtResult.optimized_allocation : optimizedDelivered)} of ${fmtTonnes(kpiDemand)} delivered by the optimized plan`
                : "Fills in after Optimize Distribution"
            }
          />
        </div>
      </Section>

      {/* ================= 2. Demand & Shortage Analysis ================= */}
      <Section index={1}>
        {isDistrict && districtInfo && (
          <div className="card district-profile" style={{ marginBottom: 24 }}>
            <h3 style={{ margin: "0 0 12px" }}>{selectedDistrict} district profile</h3>
            <div className="district-profile-grid">
              <div className="profile-item">
                <span className="profile-label">Population (Census 2011)</span>
                <span className="profile-value">{districtInfo.population.toLocaleString()}</span>
              </div>
              <div className="profile-item">
                <span className="profile-label">Demand per person</span>
                <span className="profile-value">
                  {kpiDemand != null
                    ? `${((kpiDemand * 1000) / districtInfo.population).toFixed(1)} kg / month`
                    : AFTER_PREDICTION}
                </span>
              </div>
              <div className="profile-item">
                <span className="profile-label">Shortage risk</span>
                <span className="profile-value">
                  {districtLevel ? (
                    <StatusBadge level={districtLevel}>
                      {districtLevel.risk} · {fmtPct(shortagePct(districtResult.optimized_unmet, districtResult.demand))} short
                    </StatusBadge>
                  ) : (
                    AFTER_OPTIMIZATION
                  )}
                </span>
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

        {/* Demand: actual history for the scope, plus next month's forecast once predicted */}
        <div className="card chart-card" style={{ marginBottom: 24 }}>
          <div className="predict-header">
            <div>
              <h3 style={{ margin: "0 0 4px" }}>
                {prediction
                  ? `${scopeLabel} demand forecast — ${prettyScenario(prediction.scenario)}`
                  : `${scopeLabel} demand history`}
              </h3>
              <p style={{ color: "var(--text-muted)", fontSize: "0.88rem", margin: 0 }}>
                {prediction ? (
                  <>
                    {forecastValue != null && <>Next month: <strong>{fmtTonnes(forecastValue)}</strong></>}
                    {lastActualValue != null && (
                      <> · last recorded month ({fmtMonth(prediction.actual_month)}): {fmtTonnes(lastActualValue)}</>
                    )}
                    {forecastChangePct != null &&
                      ` (${forecastChangePct >= 0 ? "+" : ""}${forecastChangePct.toFixed(1)}%)`}
                  </>
                ) : predicting ? (
                  "Forecasting district-wise demand..."
                ) : (
                  <>Click <strong>Predict Demand</strong> to add next month&apos;s forecast.</>
                )}
              </p>
            </div>
          </div>
          <div style={{ marginTop: 16 }}>
            {historyForScope ? (
              <DemandTrendChart history={historyForScope} forecast={forecastValue ?? null} />
            ) : historyError ? (
              <p className="card-note">Couldn&apos;t load demand history: {historyError}</p>
            ) : (
              <div className="state" style={{ padding: 24 }}>
                <div className="spinner" />
              </div>
            )}
            <p className="card-note" style={{ marginTop: 4 }}>
              Actual monthly PDS demand over the last 2 years
              {prediction && ", with the model's forecast for next month under the selected scenario"}. History is
              synthetic placeholder data until real PDS records are loaded.
            </p>
          </div>
          {prediction &&
            (isDistrict ? (
              <>
                <ToggleAll open={showAllForecast} onToggle={() => setShowAllForecast((v) => !v)}>
                  Compare with the forecast for every district
                </ToggleAll>
                {showAllForecast && (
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
            ))}
        </div>

        {/* Shortage: risk classification, heatmap and table — need the optimized allocation */}
        <h3 className="subsection-title">Food grain shortage analysis</h3>
        {result ? (
          <>
            <p className="section-note">
              Shortage after the optimized plan, as a share of predicted demand.
            </p>
            <div className="risk-summary">
              {isDistrict && districtLevel ? (
                <StatusBadge level={districtLevel}>
                  {selectedDistrict}: {districtLevel.label.toLowerCase()} ({districtLevel.range})
                </StatusBadge>
              ) : (
                RISK_LEVELS.map((l) => (
                  <StatusBadge key={l.key} level={l}>
                    {riskCounts[l.key]} {l.label.toLowerCase()} ({l.range})
                  </StatusBadge>
                ))
              )}
            </div>
            <div className="card chart-card" style={{ marginBottom: 24 }}>
              <h3>District-wise risk heatmap</h3>
              <p className="card-note">
                {isDistrict
                  ? `${selectedDistrict} is outlined. Click any district to select it instead.`
                  : "Click a district for its demand, available stock and shortage, and to select it."}
              </p>
              <RiskMap result={result} focusDistrict={selectedDistrict || null} onSelectDistrict={setSelectedDistrict} />
            </div>
            <div className="card chart-card" style={{ marginBottom: 24 }}>
              <h3>{isDistrict && !showAllShortage ? `Shortage — ${selectedDistrict}` : "Shortage by district"}</h3>
              <p className="card-note">
                {isDistrict && !showAllShortage ? "" : "Highest shortage first. "}
                &ldquo;Before Grainify&rdquo; is the shortage with today&apos;s proportional method.
              </p>
              <ShortageTable result={result} selectedDistrict={selectedDistrict} showAll={showAllShortage} />
              {isDistrict && (
                <ToggleAll open={showAllShortage} onToggle={() => setShowAllShortage((v) => !v)}>
                  Show all {result.district_results.length} districts
                </ToggleAll>
              )}
            </div>
          </>
        ) : (
          needOptimization("classify each district's shortage risk and draw the heatmap")
        )}
      </Section>

      {/* ================= 3. Warehouse & Distribution ================= */}
      <Section index={2}>
        {warehouses.length > 0 ? (
          <WarehousePanel
            warehouses={warehouses}
            result={result}
            districts={districts}
            selectedDistrict={selectedDistrict}
          />
        ) : (
          <div className="card waiting-card" style={{ marginBottom: 24 }}>
            {warehousesError ? "Warehouse data is not available." : "Loading warehouses..."}
          </div>
        )}

        {result ? (
          <>
            {!isDistrict && (
              <div className="card chart-card" style={{ marginBottom: 24 }}>
                <h3>Grain allocation by district — before vs after</h3>
                <DistrictChart data={allocationData} />
              </div>
            )}
            <div className="card chart-card" style={{ marginBottom: 24 }}>
              <div className="predict-header">
                <h3>
                  {isDistrict
                    ? `Shipments to ${selectedDistrict}: before vs after`
                    : shipmentsPlan === "after"
                      ? "Shipments in the optimized plan"
                      : "Shipments with today's method"}
                </h3>
                <CsvButtons result={result} selectedDistrict={selectedDistrict} />
              </div>
              {!isDistrict && (
                <p className="card-note" style={{ marginTop: 0 }}>
                  All districts are selected. Choose a district in the District menu to download only its shipments.
                </p>
              )}
              <p className="card-note" style={{ marginTop: 0 }}>
                Before = today&apos;s proportional method, calculated by Grainify on the same stock and routes: every
                district gets the same share of its demand
                {baselineSharePct != null && ` (${baselineSharePct.toFixed(1)}%)`}, filled one district at a time from
                the nearest warehouse that still has stock. After = Grainify&apos;s Min-Cost Max-Flow plan. The CSV
                downloads contain the After plan.
              </p>
              {!hasBaselineRoutes && (
                <p className="card-note">
                  Today&apos;s method&apos;s shipments are not stored for this run. Restart the backend and click
                  Optimize Distribution again to see them.
                </p>
              )}
              {isDistrict ? (
                <div className="shipments-compare">
                  <div>
                    <h4 className="mini-chart-title">Before: today&apos;s method</h4>
                    {hasBaselineRoutes ? (
                      <RoutesTable
                        routes={districtBaselineRoutes}
                        compact
                        emptyText={`Today's method sends nothing to ${selectedDistrict}: the warehouses that reach it run out first.`}
                      />
                    ) : (
                      <p className="card-note" style={{ margin: 0 }}>Not available for this run.</p>
                    )}
                  </div>
                  <div>
                    <h4 className="mini-chart-title">After: Grainify</h4>
                    <RoutesTable
                      routes={districtRoutes}
                      compact
                      emptyText={`Grainify's plan sends nothing to ${selectedDistrict}.`}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <div className="plan-toggle" role="group" aria-label="Whose shipments to show">
                    <button
                      className={`btn ${shipmentsPlan === "after" ? "btn-primary" : "btn-ghost"}`}
                      aria-pressed={shipmentsPlan === "after"}
                      onClick={() => setShipmentsPlan("after")}
                    >
                      After: Grainify ({result.routes.length} shipments)
                    </button>
                    <button
                      className={`btn ${shipmentsPlan === "before" ? "btn-primary" : "btn-ghost"}`}
                      aria-pressed={shipmentsPlan === "before"}
                      disabled={!hasBaselineRoutes}
                      onClick={() => setShipmentsPlan("before")}
                    >
                      Before: today&apos;s method ({baselineRoutes.length} shipments)
                    </button>
                  </div>
                  <RoutesTable
                    routes={shipmentsPlan === "before" && hasBaselineRoutes ? baselineRoutes : result.routes}
                  />
                </>
              )}
            </div>
          </>
        ) : (
          needOptimization("allocate warehouse stock to districts and list the shipments")
        )}
      </Section>

      {/* ================= 4. Optimization Results ================= */}
      <Section
        index={3}
        note={
          result &&
          "Before = today's proportional PDS split, each share sent from the nearest warehouse with stock. After = Grainify's Min-Cost Max-Flow plan, which gives no district less grain than Before. Both use the same demand, warehouse stock, routes and ₹2.5 per tonne-km rate."
        }
      >
        {result ? (
          <>
            <h3 className="subsection-title">Before vs after — {scopeLabel}</h3>
            {beforeAfter && (
              <BeforeAfter {...beforeAfter}>
                {!isDistrict && (
                  <ChangedDistricts result={result} districts={districts} onSelectDistrict={setSelectedDistrict} />
                )}
              </BeforeAfter>
            )}
            {!isDistrict && result.cost_savings_pct < 0 && (
              <div
                className="error-banner"
                style={{ background: "#fff7ec", borderColor: "#fde3b8", color: "var(--primary-dark)" }}
              >
                Even on a fair cost-per-tonne basis, this run&apos;s optimized routing costs more than the
                baseline&apos;s. That can happen when supply is far short of demand and the minimum guaranteed to every
                district, on top of keeping each one at least at its baseline amount, forces routing through distant
                warehouses.
              </div>
            )}

            <div className="card chart-card" style={{ marginBottom: 24 }}>
              <h3>Optimized routes map — {scopeLabel}</h3>
              <p className="card-note">
                Every line is one shipment from the Min-Cost Max-Flow plan, from an FCI warehouse to the district it
                supplies; the arrow shows the direction. A small loop beside a warehouse is grain for its own district.
                Click a route for its quantity, cost and distance.
                {isDistrict &&
                  (districtRoutes.length
                    ? ` Bold: ${selectedDistrict}'s ${districtRoutes.length === 1 ? "route" : `${districtRoutes.length} routes`} (${districtRoutes
                        .slice()
                        .sort((a, b) => b.quantity - a.quantity)
                        .map((r) => {
                          const wh = r.warehouse.replace("WH_", "");
                          const how = wh === selectedDistrict ? "local delivery" : `${r.distance_km} km`;
                          return `${fmtTonnes(r.quantity)} from ${wh}, ${how}`;
                        })
                        .join("; ")}); other districts' routes are lighter.`
                    : ` ${selectedDistrict} receives no shipment in this plan.`)}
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
                <svg className="legend-route" width="34" height="14" viewBox="0 0 34 14" style={{ marginLeft: 12 }} aria-hidden="true">
                  <path d="M2 11 Q17 1 32 11" fill="none" stroke="#fff" strokeWidth="4" />
                  <path d="M2 11 Q17 1 32 11" fill="none" stroke="#b45309" strokeWidth="1.8" />
                  <path d="M14 3.4 L21 6 L14 8.6 L15.8 6 Z" fill="#b45309" stroke="#fff" strokeWidth="0.8" />
                </svg>{" "}
                Optimized route (arrow = direction of transport)
                <span style={{ marginLeft: 12 }}>District shading, share of demand unmet:</span>
                <span className="map-legend-swatch" style={{ background: "#cde2fb" }} /> less
                <span className="map-legend-swatch" style={{ background: "#3987e5" }} />
                <span className="map-legend-swatch" style={{ background: "#0d366b" }} /> more
              </div>
            </div>
          </>
        ) : (
          needOptimization("compare it with today's proportional distribution and map the optimized routes")
        )}
      </Section>
    </div>
  );
}
