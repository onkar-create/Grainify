import ComparisonBarChart, { AFTER_COLOR, BEFORE_COLOR } from "./ComparisonBarChart";
import {
  EPSILON,
  change,
  costPerTonne,
  fmtPct,
  fmtRupees,
  fmtRupeesPerTonne,
  fmtTonnes,
  listNames,
  warehouseName,
} from "../compare";

/**
 * Whether a change in total transport cost can be called good or bad. Moving more
 * grain costs more, so a higher total that buys more delivery (or a lower one that
 * comes from delivering less) is explained by tonnage: neither, shown neutral.
 */
function totalCostBetter(costDiff, deliveredDiff) {
  if (deliveredDiff > EPSILON.tonnes && costDiff > 0) return null;
  if (deliveredDiff < -EPSILON.tonnes && costDiff < 0) return null;
  return "down";
}

const routeText = (r) => `${warehouseName(r.warehouse)}${r.distance_km != null ? ` (${Math.round(r.distance_km)} km)` : ""}`;

/**
 * Why one district's figures changed or didn't, written from its routes and the two
 * plans' figures so it names what actually happened to that district.
 * `serving`: every warehouse that can supply it ({ warehouse, distance_km }, nearest
 * first); `routes`: the optimized plan's shipments to it.
 */
function districtReason({
  district,
  serving,
  routes,
  baselineDelivered,
  optimizedDelivered,
  baselineCpt,
  optimizedCpt,
  baselineCost,
  optimizedCost,
  sameGrainCost,
}) {
  const shipped = routes.filter((r) => r.quantity > EPSILON.tonnes);
  const from = shipped.length > 0 ? ` from ${listNames(shipped.map(routeText))}` : "";
  const grainDiff = optimizedDelivered - baselineDelivered;
  const fixedStock = "the state's stock is fixed: more grain here would mean less for another district.";
  const keeps = `It keeps the same ${fmtTonnes(optimizedDelivered)} because ${fixedStock}`;
  const stays = `Its amount stays the same because ${fixedStock}`;

  if (grainDiff > EPSILON.tonnes) {
    if (baselineDelivered < EPSILON.tonnes) {
      const names = listNames(serving.map((w) => warehouseName(w.warehouse)));
      const whose =
        serving.length === 1 ? `its only warehouse, ${names}, gives all its` : `its warehouses, ${names}, give all their`;
      return (
        `Today's split leaves ${district} with nothing: ${whose} stock to other districts first. ` +
        `Grainify delivers ${fmtTonnes(optimizedDelivered)}${from}, out of the stock that split leaves in the warehouses.`
      );
    }
    // A bigger transport bill for more grain is not a worse plan: say what the same grain costs.
    const bill =
      baselineCost != null && optimizedCost != null && sameGrainCost != null && optimizedCost - baselineCost > EPSILON.rupees
        ? ` Its transport bill rises by ${fmtRupees(optimizedCost - baselineCost)} only because it receives more grain: ` +
          (Math.abs(sameGrainCost - baselineCost) < EPSILON.rupees
            ? `today's ${fmtTonnes(baselineDelivered)} cost ${fmtRupees(baselineCost)} under both plans.`
            : `today's ${fmtTonnes(baselineDelivered)} cost ${fmtRupees(sameGrainCost)} by Grainify's routes, ` +
              `against ${fmtRupees(baselineCost)} today.`)
        : "";
    return (
      `${district} gets ${fmtTonnes(grainDiff)} more than under today's split, sent${from}. That grain is part of ` +
      "the stock today's split leaves in the warehouses: Grainify delivers it without taking any from other districts." +
      bill
    );
  }
  if (grainDiff < -EPSILON.tonnes) {
    return (
      `${district} gets ${fmtTonnes(-grainDiff)} less than under today's split: that grain goes to the districts ` +
      "today's split serves worst."
    );
  }

  const cptDiff = baselineCpt != null && optimizedCpt != null ? optimizedCpt - baselineCpt : 0;
  if (cptDiff < -EPSILON.perTonne) {
    return (
      `${district} gets the same ${fmtTonnes(optimizedDelivered)} as under today's split, ` +
      `${fmtPct((100 * -cptDiff) / baselineCpt)} cheaper per tonne: Grainify sends it${from} at ` +
      `${fmtRupeesPerTonne(optimizedCpt)}, while today's split, which fills one district at a time from whatever ` +
      `stock is left, pays ${fmtRupeesPerTonne(baselineCpt)}. ${stays}`
    );
  }
  if (cptDiff > EPSILON.perTonne) {
    const byDistance = [...shipped].sort((a, b) => (a.distance_km ?? 0) - (b.distance_km ?? 0));
    const split =
      byDistance.length === 1
        ? `all of it from ${routeText(byDistance[0])}`
        : listNames(byDistance.map((r, i) => `${fmtTonnes(r.quantity)}${i === 0 ? " of it" : ""} from ${routeText(r)}`));
    return (
      `${district} gets the same ${fmtTonnes(optimizedDelivered)} as under today's split at a higher cost per tonne ` +
      `(${fmtRupeesPerTonne(baselineCpt)} → ${fmtRupeesPerTonne(optimizedCpt)}): Grainify sends ${split}, so that ` +
      `nearer stock can go to districts with fewer routes. ${stays}`
    );
  }

  if (serving.length === 1) {
    return (
      `${district} can only be supplied from the ${warehouseName(serving[0].warehouse)} warehouse ` +
      `(${serving[0].distance_km} km), and today's split already uses ` +
      `that route, so no plan can deliver it more cheaply. ${keeps}`
    );
  }
  if (serving.length > 1) {
    const options = listNames(serving.map(routeText));
    const nearestKm = Math.min(...serving.map((w) => w.distance_km));
    const shippedText = listNames(shipped.map(routeText));
    const nearestOnly = shipped.length > 0 && shipped.every((r) => r.distance_km === nearestKm);
    return (
      `${district} can be supplied from ${options}. ` +
      (nearestOnly
        ? `Today's split already sends its grain from ${
            serving.filter((w) => w.distance_km === nearestKm).length > 1
              ? `${shippedText}, as near as any other option`
              : `the nearest, ${shippedText}`
          }, so no plan can deliver it more cheaply. `
        : `Today's split already sends its grain by the same ${shipped.length === 1 ? "route" : "routes"} as ` +
          `Grainify, ${shippedText}, so its cost is unchanged. `) +
      keeps
    );
  }
  return `${district} gets the same grain at the same cost per tonne under both plans.`;
}

/**
 * Optimization results for the state or one district: a before/after summary table
 * (every figure computed from the run) and the four comparison charts, each labelled
 * with what it demonstrates.
 *
 * Before = today's proportional PDS split; After = Grainify's Min-Cost Max-Flow plan.
 */
/**
 * The statewide result in two or three sentences, from the same figures as the table:
 * grain and unmet demand first, then cost per tonne, then the total bill and why it
 * moved. Nothing is claimed that the numbers don't show.
 */
function overallSummary({
  baselineDelivered,
  optimizedDelivered,
  baselineUnmet,
  optimizedUnmet,
  baselineCpt,
  optimizedCpt,
  baselineCost,
  optimizedCost,
  sameGrainCost,
}) {
  const parts = [];
  // "Each tonne costs ₹253.78": the sentence already says per tonne.
  const rupees2 = (v) => `₹${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  const grainDiff = optimizedDelivered - baselineDelivered;
  const moreGrain = grainDiff > EPSILON.tonnes;
  let first =
    Math.abs(grainDiff) <= EPSILON.tonnes
      ? `Grainify delivers the same ${fmtTonnes(baselineDelivered)} as today's split`
      : `Grainify delivers ${fmtTonnes(Math.abs(grainDiff))} ${moreGrain ? "more" : "less"} grain than today's split ` +
        `(${fmtTonnes(optimizedDelivered)} instead of ${fmtTonnes(baselineDelivered)})`;
  const unmetCut = baselineUnmet - optimizedUnmet;
  if (unmetCut > EPSILON.tonnes && baselineUnmet > 0) {
    first += ` and cuts unmet demand by ${fmtTonnes(unmetCut)} (${fmtPct((100 * unmetCut) / baselineUnmet)})`;
  }
  parts.push(`${first}.`);

  if (baselineCpt != null && optimizedCpt != null) {
    const d = optimizedCpt - baselineCpt;
    parts.push(
      Math.abs(d) < EPSILON.perTonne
        ? `Each tonne costs the same ${rupees2(baselineCpt)} to move.`
        : `Each tonne costs ${rupees2(optimizedCpt)} to move instead of ${rupees2(baselineCpt)} ` +
            `(${fmtPct((100 * Math.abs(d)) / baselineCpt)} ${d < 0 ? "less" : "more"}).`
    );
  }

  if (baselineCost != null && optimizedCost != null) {
    const d = optimizedCost - baselineCost;
    if (d <= -EPSILON.rupees) {
      parts.push(
        `The total transport bill falls by ${fmtRupees(-d)} (${fmtPct((100 * -d) / baselineCost)})` +
          `${moreGrain ? " even though more grain moves" : ""}.`
      );
    } else if (d >= EPSILON.rupees) {
      let text = `The total transport bill rises by ${fmtRupees(d)}${moreGrain ? " because more grain moves" : ""}`;
      if (sameGrainCost != null && sameGrainCost < baselineCost - EPSILON.rupees) {
        text += `; today's ${fmtTonnes(baselineDelivered)} alone would cost ${fmtRupees(baselineCost - sameGrainCost)} less by Grainify's routes`;
      }
      parts.push(`${text}.`);
    }
  }
  return parts.join(" ");
}

export default function BeforeAfter({
  baselineCost,
  optimizedCost,
  baselineDelivered,
  optimizedDelivered,
  baselineUnmet,
  optimizedUnmet,
  demand,
  fullySupplied = null, // { baseline, optimized, of } — statewide only
  leastSupplied = null, // { baseline: { district, pct }, optimized: { district, pct } } — statewide only
  district = null, // the selected district's name — district view only
  serving = [], // warehouses that can supply that district — district view only
  routes = [], // the optimized plan's shipments to that district — district view only
  sameGrainCost = null, // today's exact amounts routed by Min-Cost Max-Flow (null for older runs)
  children = null, // shown between the summary table and the charts
}) {
  const hasCosts = baselineCost != null && optimizedCost != null;
  const baselineCpt = hasCosts ? costPerTonne(baselineCost, baselineDelivered) : null;
  const optimizedCpt = hasCosts ? costPerTonne(optimizedCost, optimizedDelivered) : null;
  const cptSavingsPct =
    baselineCpt != null && optimizedCpt != null && baselineCpt > 0
      ? (100 * (baselineCpt - optimizedCpt)) / baselineCpt
      : null;
  // What moving Grainify's tonnage would have cost at the baseline's per-tonne rate,
  // minus what it actually costs: a like-for-like saving.
  const rupeesSaved =
    baselineCpt != null && optimizedCpt != null ? (baselineCpt - optimizedCpt) * optimizedDelivered : null;
  const sameCost = rupeesSaved != null && Math.abs(rupeesSaved) < EPSILON.rupees;
  const baselineMet = demand > 0 ? (100 * baselineDelivered) / demand : null;
  const optimizedMet = demand > 0 ? (100 * optimizedDelivered) / demand : null;
  const NA = "Not available";
  // Most districts' figures don't change, so the district view says why, for that district.
  const reason =
    district != null
      ? districtReason({
          district,
          serving,
          routes,
          baselineDelivered,
          optimizedDelivered,
          baselineCpt,
          optimizedCpt,
          baselineCost,
          optimizedCost,
          sameGrainCost,
        })
      : overallSummary({
          baselineDelivered,
          optimizedDelivered,
          baselineUnmet,
          optimizedUnmet,
          baselineCpt,
          optimizedCpt,
          baselineCost: hasCosts ? baselineCost : null,
          optimizedCost: hasCosts ? optimizedCost : null,
          sameGrainCost,
        });
  const grainDiff = optimizedDelivered - baselineDelivered;
  // "268 t more grain": what separates the two totals when the plans move different amounts.
  const grainPhrase =
    Math.abs(grainDiff) > EPSILON.tonnes ? `${fmtTonnes(Math.abs(grainDiff))} ${grainDiff > 0 ? "more" : "less"} grain` : null;
  const costDiff = hasCosts ? optimizedCost - baselineCost : 0;
  // A total that moves with the tonnage is "for" it; one that moves against it is "while carrying" it.
  const costNote =
    grainPhrase && Math.abs(costDiff) >= EPSILON.rupees
      ? `${costDiff > 0 === grainDiff > 0 ? "for" : "while carrying"} ${grainPhrase}`
      : null;

  const rows = [
    {
      metric: "Grain distributed",
      shows: "Total grain transported",
      before: fmtTonnes(baselineDelivered),
      after: fmtTonnes(optimizedDelivered),
      change: change(baselineDelivered, optimizedDelivered, { fmt: fmtTonnes, epsilon: EPSILON.tonnes, better: "up" }),
    },
    {
      metric: "Unmet demand",
      shows: "Remaining unsatisfied demand",
      before: fmtTonnes(baselineUnmet),
      after: fmtTonnes(optimizedUnmet),
      change: change(baselineUnmet, optimizedUnmet, { fmt: fmtTonnes, epsilon: EPSILON.tonnes, better: "down" }),
    },
    fullySupplied
      ? {
          metric: "Districts fully supplied",
          shows: "Districts whose whole demand is met",
          before: `${fullySupplied.baseline} of ${fullySupplied.of}`,
          after: `${fullySupplied.optimized} of ${fullySupplied.of}`,
          change: change(fullySupplied.baseline, fullySupplied.optimized, {
            fmt: (v) => `${Math.round(v)}`,
            epsilon: EPSILON.count,
            better: "up",
            pct: false,
          }),
        }
      : {
          metric: "Demand satisfaction",
          shows: "Share of demand delivered",
          before: baselineMet != null ? fmtPct(baselineMet) : NA,
          after: optimizedMet != null ? fmtPct(optimizedMet) : NA,
          change: change(baselineMet, optimizedMet, {
            fmt: (v) => `${v.toFixed(1)} pts`,
            epsilon: EPSILON.pct,
            better: "up",
            pct: false,
          }),
        },
    ...(leastSupplied
      ? [
          {
            metric: "Least-supplied district",
            shows: "Lowest share of demand any district gets",
            before: (
              <>
                {fmtPct(leastSupplied.baseline.pct)}
                <span className="cell-sub">{leastSupplied.baseline.district}</span>
              </>
            ),
            after: (
              <>
                {fmtPct(leastSupplied.optimized.pct)}
                <span className="cell-sub">every district gets at least this</span>
              </>
            ),
            change: change(leastSupplied.baseline.pct, leastSupplied.optimized.pct, {
              fmt: (v) => `${v.toFixed(1)} pts`,
              epsilon: EPSILON.pct,
              better: "up",
              pct: false,
            }),
          },
        ]
      : []),
    {
      metric: "Cost per tonne delivered",
      shows: "Transportation efficiency: the fair measure",
      key: true,
      before: baselineCpt != null ? fmtRupeesPerTonne(baselineCpt) : NA,
      after: optimizedCpt != null ? fmtRupeesPerTonne(optimizedCpt) : NA,
      change: change(baselineCpt, optimizedCpt, { fmt: fmtRupeesPerTonne, epsilon: EPSILON.perTonne, better: "down" }),
    },
    {
      metric: "Transportation cost",
      shows: "Total money spent",
      before: hasCosts ? fmtRupees(baselineCost) : NA,
      after: hasCosts ? fmtRupees(optimizedCost) : NA,
      change: change(hasCosts ? baselineCost : null, hasCosts ? optimizedCost : null, {
        fmt: fmtRupees,
        epsilon: EPSILON.rupees,
        better: totalCostBetter(optimizedCost - baselineCost, optimizedDelivered - baselineDelivered),
      }),
      changeNote: costNote,
    },
    {
      // The fair comparison: identical grain to identical districts, so only the routing differs.
      metric: "Cost for the same grain",
      shows: `Today's ${fmtTonnes(baselineDelivered)}, routed by each method`,
      before: hasCosts ? fmtRupees(baselineCost) : NA,
      after: sameGrainCost != null ? fmtRupees(sameGrainCost) : `${NA} (run again)`,
      change: change(hasCosts ? baselineCost : null, sameGrainCost, {
        fmt: fmtRupees,
        epsilon: EPSILON.rupees,
        better: "down",
      }),
    },
    {
      metric: "Cost savings",
      shows: "Moving Grainify's tonnage at each plan's rate",
      before: "—",
      after:
        rupeesSaved == null
          ? NA
          : sameCost
            ? "₹0"
            : rupeesSaved > 0
              ? `${fmtRupees(rupeesSaved)} saved`
              : `${fmtRupees(-rupeesSaved)} extra`,
      change:
        cptSavingsPct == null || sameCost
          ? { text: cptSavingsPct == null ? "—" : "Same cost per tonne", tone: null }
          : {
              text: `${fmtPct(Math.abs(cptSavingsPct))} ${cptSavingsPct > 0 ? "lower" : "higher"} cost per tonne`,
              tone: cptSavingsPct > 0 ? "good" : "bad",
            },
    },
  ];

  return (
    <>
      <div className="card chart-card" style={{ marginBottom: 24 }}>
        <h3>Optimization results summary</h3>
        {reason && <p className="district-reason" style={{ margin: "4px 0 12px" }}>{reason}</p>}
        <div className="table-wrapper">
          <table className="results-table">
            <thead>
              <tr>
                <th>Metric</th>
                <th>
                  Before Grainify<span className="cell-sub">proportional split</span>
                </th>
                <th>
                  After Grainify<span className="cell-sub">Min-Cost Max-Flow</span>
                </th>
                <th>Change</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.metric} className={r.key ? "row-key" : undefined}>
                  <td>
                    {r.metric}
                    <span className="cell-sub">{r.shows}</span>
                  </td>
                  <td>{r.before}</td>
                  <td className="results-after">{r.after}</td>
                  <td className={r.change.tone ? `change-${r.change.tone}` : "change-neutral"}>
                    {r.change.text}
                    {r.changeNote && <span className="cell-sub">{r.changeNote}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="card-note" style={{ marginTop: 8 }}>
          ▲/▼ is the direction of the change; green is an improvement, red is worse. Total transportation cost
          rises with the grain moved, so compare the cost for the same grain, or the cost per tonne, for efficiency.
        </p>
      </div>

      {children}

      <div className="card chart-card" style={{ marginBottom: 24 }}>
        <h3>Before vs after at a glance</h3>
        <p className="card-note">
          <span className="map-legend-swatch" style={{ background: BEFORE_COLOR }} /> Before: proportional split
          <span className="map-legend-swatch" style={{ background: AFTER_COLOR, marginLeft: 14 }} /> After: Min-Cost
          Max-Flow. Exact figures are in the table above.
        </p>
        <div className="mini-chart-grid">
          <div>
            <h4 className="mini-chart-title">Transportation cost</h4>
            {hasCosts ? (
              <ComparisonBarChart baselineValue={baselineCost} optimizedValue={optimizedCost} valueFormatter={fmtRupees} />
            ) : (
              <p className="card-note">{NA}</p>
            )}
          </div>
          <div>
            <h4 className="mini-chart-title">Delivery quantity</h4>
            <ComparisonBarChart baselineValue={baselineDelivered} optimizedValue={optimizedDelivered} valueFormatter={fmtTonnes} />
          </div>
          <div>
            <h4 className="mini-chart-title">Cost per tonne</h4>
            {baselineCpt != null && optimizedCpt != null ? (
              <ComparisonBarChart
                baselineValue={baselineCpt}
                optimizedValue={optimizedCpt}
                valueFormatter={fmtRupeesPerTonne}
              />
            ) : (
              <p className="card-note">{NA}</p>
            )}
          </div>
          <div>
            <h4 className="mini-chart-title">Unmet demand</h4>
            <ComparisonBarChart baselineValue={baselineUnmet} optimizedValue={optimizedUnmet} valueFormatter={fmtTonnes} />
          </div>
        </div>
      </div>
    </>
  );
}
