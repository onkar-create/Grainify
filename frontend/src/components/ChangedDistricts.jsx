import { EPSILON, change, costPerTonne, fmtPct, fmtRupeesPerTonne, fmtTonnes } from "../compare";

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * The districts whose grain or cost per tonne differs between today's proportional
 * split and Grainify's plan, with the before and after figures. Every other district
 * gets the same grain by the same routes, so this is where the optimization shows.
 * Clicking a district opens its own before/after view.
 */
export default function ChangedDistricts({ result, districts, onSelectDistrict }) {
  const rows = result.district_results.map((d) => {
    const before = costPerTonne(d.baseline_cost, d.baseline_allocation);
    const after = costPerTonne(d.optimized_cost, d.optimized_allocation);
    return {
      ...d,
      gain: d.optimized_allocation - d.baseline_allocation,
      cptBefore: before,
      cptAfter: after,
      cptDiff: before != null && after != null ? after - before : 0,
    };
  });
  const isChanged = (d) => Math.abs(d.gain) > EPSILON.tonnes || Math.abs(d.cptDiff) > EPSILON.perTonne;
  // Most grain gained first, then the largest cost-per-tonne cut.
  const changed = rows.filter(isChanged).sort((a, b) => b.gain - a.gain || a.cptDiff - b.cptDiff);
  const unchanged = rows.filter((d) => !isChanged(d));

  const routeCount = Object.fromEntries(districts.map((d) => [d.name, d.serving_warehouses?.length ?? 0]));
  const singleRoute = unchanged.filter((d) => routeCount[d.district] === 1).length;
  const sameRoutes = unchanged.length - singleRoute;
  const metPct = (tonnes, demand) => (demand > 0 ? fmtPct((100 * tonnes) / demand) : "—");

  return (
    <div className="card chart-card" style={{ marginBottom: 24 }}>
      <h3>Districts Grainify changes</h3>
      <p className="card-note">
        {changed.length > 0
          ? `${plural(changed.length, "district")} of ${rows.length} get more grain or a cheaper route than under ` +
            "today's split. Click a district to see its full before and after."
          : "In this run Grainify's plan gives every district the same grain by the same routes as today's split."}
      </p>
      {changed.length > 0 && (
        <div className="table-wrapper" style={{ maxHeight: "none" }}>
          <table className="results-table">
            <thead>
              <tr>
                <th>District</th>
                <th>
                  Grain delivered<span className="cell-sub">before → after</span>
                </th>
                <th>Change</th>
                <th>
                  Cost per tonne<span className="cell-sub">before → after</span>
                </th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              {changed.map((d) => {
                const grain = change(d.baseline_allocation, d.optimized_allocation, {
                  fmt: fmtTonnes,
                  epsilon: EPSILON.tonnes,
                  better: "up",
                });
                const cpt = change(d.cptBefore, d.cptAfter, {
                  fmt: fmtRupeesPerTonne,
                  epsilon: EPSILON.perTonne,
                  better: "down",
                });
                return (
                  <tr key={d.district}>
                    <td>
                      <button type="button" className="link-button" onClick={() => onSelectDistrict(d.district)}>
                        {d.district}
                      </button>
                    </td>
                    <td>
                      {fmtTonnes(d.baseline_allocation)} → <strong>{fmtTonnes(d.optimized_allocation)}</strong>
                      <span className="cell-sub">
                        {metPct(d.baseline_allocation, d.demand)} → {metPct(d.optimized_allocation, d.demand)} of demand
                      </span>
                    </td>
                    <td className={grain.tone ? `change-${grain.tone}` : "change-neutral"}>{grain.text}</td>
                    <td>
                      {d.cptBefore != null ? fmtRupeesPerTonne(d.cptBefore) : "—"} →{" "}
                      <strong>{d.cptAfter != null ? fmtRupeesPerTonne(d.cptAfter) : "—"}</strong>
                    </td>
                    <td className={cpt.tone ? `change-${cpt.tone}` : "change-neutral"}>{cpt.text}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {unchanged.length > 0 && (
        <p className="card-note" style={{ marginTop: 8 }}>
          The other {plural(unchanged.length, "district")} get the same grain at the same cost per tonne under both
          plans
          {singleRoute > 0 &&
            `: ${singleRoute} can only be supplied from one warehouse, which today's split already uses` +
              (sameRoutes > 0 ? `, and for ${sameRoutes} more today's split already picks Grainify's routes` : "")}
          {singleRoute === 0 && sameRoutes > 0 && ": today's split already picks Grainify's routes for them"}. The
          state&apos;s stock is fixed, so more grain for one of them would mean less for another.
        </p>
      )}
    </div>
  );
}
