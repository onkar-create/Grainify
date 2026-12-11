import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ResponsiveContainer,
  CartesianGrid,
  LabelList,
  ReferenceLine,
} from "recharts";

// Validated blue/amber pair (CVD- and contrast-safe on white).
const DELIVERED_COLOR = "#2563eb";
const SHORTAGE_COLOR = "#b45309";

const fmtTonnes = (v) => `${Math.round(v).toLocaleString()} t`;
const fmtRupeesPerTonne = (v) => `₹${Math.round(v).toLocaleString()}/t`;
const fmtAxis = (v) => (v >= 1000 ? `${Math.round(v / 1000).toLocaleString()}k` : `${Math.round(v)}`);
const prettyScenario = (name) => name.replace("El Nino", "El Niño");

function scenarioRows(comparison, district) {
  return comparison.map((s) => {
    const src = district ? s.districts.find((d) => d.district === district) : null;
    const demand = src ? src.demand : s.total_demand;
    const shortage = src ? src.optimized_unmet : s.optimized_unmet;
    const baselineShortage = src ? src.baseline_unmet : s.baseline_unmet;
    const cost = src ? src.optimized_cost : s.optimized_cost;
    const delivered = Math.max(0, demand - shortage);
    const metPct = demand > 0 ? (100 * delivered) / demand : 100;
    return {
      scenario: s.scenario,
      label: prettyScenario(s.scenario),
      rainfall: s.rainfall_anomaly_pct,
      stock: s.total_supply,
      demand,
      delivered,
      shortage,
      metPct,
      metLabel: `${metPct.toFixed(0)}% met`,
      costPerTonne: delivered > 0 ? cost / delivered : 0,
      unmetReductionPct: baselineShortage > 0 ? (100 * (baselineShortage - shortage)) / baselineShortage : 0,
    };
  });
}

/**
 * Impact Analysis: the same warehouse stock under Normal, Mild and Severe El Niño
 * conditions — statewide, or for one district when `district` is set.
 */
export default function ScenarioImpact({ comparison, district, currentScenario }) {
  const rows = scenarioRows(comparison, district);
  const stock = rows[0]?.stock;

  return (
    <>
      <ResponsiveContainer width="100%" height={320}>
        <BarChart data={rows} margin={{ top: 28, right: district ? 16 : 96, left: 8, bottom: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e7e2d6" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 12 }} />
          <YAxis tick={{ fontSize: 11 }} tickFormatter={fmtAxis} width={48} />
          <Tooltip itemSorter={null} formatter={(v, name) => [fmtTonnes(v), name]} />
          <Legend verticalAlign="top" itemSorter={null} wrapperStyle={{ fontSize: 12, paddingBottom: 8 }} />
          <Bar dataKey="delivered" name="Delivered (optimized plan)" stackId="demand" fill={DELIVERED_COLOR} stroke="#fff" strokeWidth={2} maxBarSize={110} />
          <Bar dataKey="shortage" name="Shortage (unmet demand)" stackId="demand" fill={SHORTAGE_COLOR} stroke="#fff" strokeWidth={2} radius={[4, 4, 0, 0]} maxBarSize={110}>
            <LabelList dataKey="metLabel" position="top" fontSize={12} fontWeight={700} fill="#23261f" />
          </Bar>
          {/* After the bars so the line stays visible across them; label sits in the
              right margin, clear of every bar. */}
          {!district && stock != null && (
            <ReferenceLine
              y={stock}
              stroke="#23261f"
              strokeDasharray="4 4"
              label={{ value: `Stock ${fmtAxis(stock)} t`, position: "right", fontSize: 11, fill: "#6b6558" }}
            />
          )}
        </BarChart>
      </ResponsiveContainer>
      <p className="card-note" style={{ marginTop: 4 }}>
        Each bar is the total predicted demand, split into what the optimized plan delivers and what is
        left short. Same warehouse stock in every scenario{!district && " (dashed line)"}.
      </p>

      <div className="table-wrapper" style={{ marginTop: 8 }}>
        <table>
          <thead>
            <tr>
              <th>Scenario</th>
              <th>Rainfall vs normal</th>
              <th>Demand</th>
              {!district && <th>Available stock</th>}
              <th>Delivered</th>
              <th>Shortage</th>
              <th>Demand met</th>
              <th>Transport cost / t</th>
              <th>Shortage cut vs baseline</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.scenario} className={r.scenario === currentScenario ? "table-row-current" : ""}>
                <td>
                  {r.label}
                  {r.scenario === currentScenario && <span style={{ color: "var(--text-muted)" }}> (selected)</span>}
                </td>
                <td>{r.rainfall === 0 ? "normal" : `${r.rainfall}%`}</td>
                <td>{fmtTonnes(r.demand)}</td>
                {!district && <td>{fmtTonnes(r.stock)}</td>}
                <td>{fmtTonnes(r.delivered)}</td>
                <td>{fmtTonnes(r.shortage)}</td>
                <td>{r.metPct.toFixed(1)}%</td>
                <td>{fmtRupeesPerTonne(r.costPerTonne)}</td>
                <td>{r.unmetReductionPct.toFixed(1)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
