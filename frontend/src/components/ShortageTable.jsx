import StatusBadge from "./StatusBadge";
import { riskLevel, shortagePct } from "../risk";

const fmt = (v) => `${Math.round(v).toLocaleString()} t`;

/**
 * Every district's demand, allocated stock and shortage, worst first. With a district
 * selected, only that district's row — unless `showAll`, which pins it to the top.
 */
export default function ShortageTable({ result, selectedDistrict = "", showAll = false }) {
  const onlySelected = Boolean(selectedDistrict) && !showAll;
  const rows = result.district_results
    .filter((d) => !onlySelected || d.district === selectedDistrict)
    .map((d) => ({
      ...d,
      pct: shortagePct(d.optimized_unmet, d.demand),
      level: riskLevel(d.optimized_unmet, d.demand),
    }))
    .sort((a, b) => {
      if (a.district === selectedDistrict) return -1;
      if (b.district === selectedDistrict) return 1;
      return b.pct - a.pct || b.optimized_unmet - a.optimized_unmet;
    });

  const total = (key) => rows.reduce((s, r) => s + r[key], 0);
  const totalDemand = total("demand");
  const totalShortage = total("optimized_unmet");

  return (
    <div className="table-wrapper">
      <table>
        <thead>
          <tr>
            <th>District</th>
            <th style={{ textAlign: "left" }}>Status</th>
            <th>Demand</th>
            <th>Available (allocated)</th>
            <th>Shortage</th>
            <th>Shortage %</th>
            <th>Before Grainify</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((d) => (
            <tr key={d.district} className={d.district === selectedDistrict ? "table-row-highlight" : ""}>
              <td>{d.district}</td>
              <td style={{ textAlign: "left" }}>
                <StatusBadge level={d.level} />
              </td>
              <td>{fmt(d.demand)}</td>
              <td>{fmt(d.optimized_allocation)}</td>
              <td>{fmt(d.optimized_unmet)}</td>
              <td>{d.pct.toFixed(1)}%</td>
              <td>{fmt(d.baseline_unmet)}</td>
            </tr>
          ))}
          {!onlySelected && (
            <tr className="table-total">
              <td>All districts</td>
              <td />
              <td>{fmt(totalDemand)}</td>
              <td>{fmt(total("optimized_allocation"))}</td>
              <td>{fmt(totalShortage)}</td>
              <td>{shortagePct(totalShortage, totalDemand).toFixed(1)}%</td>
              <td>{fmt(total("baseline_unmet"))}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
