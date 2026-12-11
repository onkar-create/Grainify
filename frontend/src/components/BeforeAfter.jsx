import KpiCard from "./KpiCard";
import ComparisonBarChart from "./ComparisonBarChart";

const fmtTonnes = (v) => `${Math.round(v).toLocaleString()} t`;
const fmtRupees = (v) => `₹${Math.round(v).toLocaleString()}`;
const fmtRupeesPerTonne = (v) => `₹${Math.round(v).toLocaleString()}/t`;
const fmtSigned = (v, fmt) => (v < 0 ? `−${fmt(-v)}` : `+${fmt(v)}`);

/**
 * Baseline (proportional PDS split) vs Grainify's optimized plan: transport cost,
 * delivered quantity, cost per tonne and unmet demand — for the state or one district.
 */
export default function BeforeAfter({
  baselineCost,
  optimizedCost,
  baselineDelivered,
  optimizedDelivered,
  baselineUnmet,
  optimizedUnmet,
}) {
  const hasCosts = baselineCost != null && optimizedCost != null;
  const baselineCpt = hasCosts && baselineDelivered > 0 ? baselineCost / baselineDelivered : null;
  const optimizedCpt = hasCosts && optimizedDelivered > 0 ? optimizedCost / optimizedDelivered : null;
  const cptSavingsPct =
    baselineCpt != null && optimizedCpt != null && baselineCpt > 0
      ? (100 * (baselineCpt - optimizedCpt)) / baselineCpt
      : null;
  // What moving Grainify's tonnage would have cost at the baseline's per-tonne rate,
  // minus what it actually costs: a like-for-like saving.
  const rupeesSaved =
    baselineCpt != null && optimizedCpt != null ? (baselineCpt - optimizedCpt) * optimizedDelivered : null;
  const extraDelivered = optimizedDelivered - baselineDelivered;
  const unmetReductionPct = baselineUnmet > 0 ? (100 * (baselineUnmet - optimizedUnmet)) / baselineUnmet : 0;

  return (
    <>
      <div className="kpi-grid">
        <KpiCard
          label="Cost savings (same tonnage)"
          value={rupeesSaved != null ? fmtSigned(rupeesSaved, fmtRupees) : "—"}
          hint={
            cptSavingsPct != null
              ? `${Math.abs(cptSavingsPct).toFixed(1)}% ${cptSavingsPct >= 0 ? "lower" : "higher"} cost per tonne than baseline`
              : "Cost data not available for this run"
          }
          positive={rupeesSaved != null && rupeesSaved > 0}
          negative={rupeesSaved != null && rupeesSaved < 0}
        />
        <KpiCard
          label="Extra grain delivered"
          value={fmtSigned(extraDelivered, fmtTonnes)}
          hint={`${fmtTonnes(optimizedDelivered)} vs ${fmtTonnes(baselineDelivered)} with baseline`}
          positive={extraDelivered > 0.5}
          negative={extraDelivered < -0.5}
        />
        <KpiCard
          label="Shortage reduction"
          value={`${unmetReductionPct.toFixed(1)}%`}
          hint={`${fmtTonnes(optimizedUnmet)} unmet vs ${fmtTonnes(baselineUnmet)} with baseline`}
          positive={unmetReductionPct > 0.05}
          negative={unmetReductionPct < -0.05}
        />
      </div>

      <div className="chart-grid">
        <div className="card chart-card">
          <h3>Transportation cost (total)</h3>
          <p className="card-note">The two plans deliver different tonnage, so compare cost per tonne too.</p>
          {hasCosts ? (
            <ComparisonBarChart baselineValue={baselineCost} optimizedValue={optimizedCost} valueFormatter={fmtRupees} />
          ) : (
            <p className="card-note">Not available for this run.</p>
          )}
        </div>
        <div className="card chart-card">
          <h3>Delivery quantity (grain delivered)</h3>
          <p className="card-note">Tonnes that reach districts under each plan.</p>
          <ComparisonBarChart
            baselineValue={baselineDelivered}
            optimizedValue={optimizedDelivered}
            valueFormatter={fmtTonnes}
          />
        </div>
        <div className="card chart-card">
          <h3>Transport cost per tonne delivered</h3>
          <p className="card-note">The fair efficiency comparison between the two plans.</p>
          {baselineCpt != null && optimizedCpt != null ? (
            <ComparisonBarChart
              baselineValue={baselineCpt}
              optimizedValue={optimizedCpt}
              valueFormatter={fmtRupeesPerTonne}
            />
          ) : (
            <p className="card-note">Not available for this run.</p>
          )}
        </div>
        <div className="card chart-card">
          <h3>Unmet demand (shortage)</h3>
          <p className="card-note">Demand left without grain after distribution.</p>
          <ComparisonBarChart baselineValue={baselineUnmet} optimizedValue={optimizedUnmet} valueFormatter={fmtTonnes} />
        </div>
      </div>
    </>
  );
}
