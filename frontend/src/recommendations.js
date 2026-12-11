// Turns an optimization run into plain-language distribution recommendations.
// Everything here is derived from the run's routes and district results — no
// hand-written advice.
import { countByRisk, riskLevel, shortagePct } from "./risk";

const fmt = (v) => Math.round(v).toLocaleString();
const shortName = (wh) => wh.replace("WH_", "");
const sumBy = (items, fn) => items.reduce((s, x) => s + fn(x), 0);

/**
 * One supply instruction per district (neediest first) plus a statewide summary.
 * `warehouses` supplies stock and wheat shares; `districts` supplies each
 * district's nearest warehouse.
 */
export function buildRecommendations({ result, districts, warehouses }) {
  const whByName = Object.fromEntries(warehouses.map((w) => [w.name, w]));
  // A district's nearest warehouse(s): several when they are the same distance away.
  const nearestOf = Object.fromEntries(
    districts.map((d) => {
      const options = d.serving_warehouses || [];
      if (options.length === 0) return [d.name, null];
      const km = Math.min(...options.map((w) => w.distance_km));
      return [d.name, { km, names: options.filter((w) => w.distance_km === km).map((w) => w.warehouse) }];
    })
  );
  const hasSplit = warehouses.length > 0;

  const dispatchedBy = {};
  const routesTo = {};
  for (const r of result.routes) {
    dispatchedBy[r.warehouse] = (dispatchedBy[r.warehouse] || 0) + r.quantity;
    (routesTo[r.district] ||= []).push(r);
  }
  const spareAt = (wh) => (whByName[wh]?.current_stock_tonnes ?? 0) - (dispatchedBy[wh] || 0);

  const supplies = result.district_results
    .map((d) => {
      const routes = (routesTo[d.district] || []).slice().sort((a, b) => b.quantity - a.quantity);
      const quantity = sumBy(routes, (r) => r.quantity);
      const wheat = sumBy(routes, (r) => r.quantity * (whByName[r.warehouse]?.wheat_share ?? 0));
      const nearest = nearestOf[d.district];
      const isNearest = (wh) => Boolean(nearest?.names.includes(wh));
      const fromNearest = sumBy(routes.filter((r) => isNearest(r.warehouse)), (r) => r.quantity);
      return {
        district: d.district,
        demand: d.demand,
        shortage: d.optimized_unmet,
        baselineShortage: d.baseline_unmet,
        pct: shortagePct(d.optimized_unmet, d.demand),
        level: riskLevel(d.optimized_unmet, d.demand),
        quantity,
        wheat,
        rice: quantity - wheat,
        cost: sumBy(routes, (r) => r.cost ?? 0),
        routes: routes.map((r) => ({
          warehouse: shortName(r.warehouse),
          quantity: r.quantity,
          km: r.distance_km,
          fromNearest: isNearest(r.warehouse),
        })),
        nearest: nearest && {
          warehouse: nearest.names.map(shortName).join(" / "),
          many: nearest.names.length > 1,
          km: nearest.km,
          quantity: fromNearest,
          noStockLeft: nearest.names.every((wh) => spareAt(wh) < 1),
        },
        allFromNearest: routes.length > 0 && fromNearest >= quantity - 0.5,
      };
    })
    .sort((a, b) => b.pct - a.pct || b.shortage - a.shortage);

  return { supplies, hasSplit, summary: statewideSummary(result, supplies, hasSplit) };
}

function statewideSummary(result, supplies, hasSplit) {
  const lines = [];
  const supplied = supplies.filter((s) => s.quantity > 0);
  const total = sumBy(supplied, (s) => s.quantity);
  const warehousesUsed = new Set(result.routes.map((r) => r.warehouse)).size;

  lines.push(
    `Dispatch ${fmt(total)} t from ${warehousesUsed} warehouses to ${supplied.length} districts over ` +
      `${result.routes.length} routes, at ₹${fmt(sumBy(supplied, (s) => s.cost))} in transport cost.`
  );
  if (hasSplit) {
    lines.push(
      `That is about ${fmt(sumBy(supplied, (s) => s.wheat))} t of wheat and ${fmt(sumBy(supplied, (s) => s.rice))} t of rice.`
    );
  }

  const short = supplies.filter((s) => s.shortage > 0.5);
  if (short.length > 0) {
    const high = countByRisk(result.district_results).high;
    const covered = 100 - shortagePct(result.optimized_unmet, result.total_demand);
    lines.push(
      `Available stock covers ${covered.toFixed(0)}% of predicted demand, so ${fmt(result.optimized_unmet)} t will ` +
        `still be short across ${short.length} district${short.length === 1 ? "" : "s"}. Request additional allocation, starting with ` +
        (high > 0 && high < short.length
          ? `the ${high} high-shortage districts at the top of the list below.`
          : "the districts at the top of the list below.")
    );
  } else {
    lines.push("Available stock covers all predicted demand.");
  }

  const fromNearest = supplied.filter((s) => s.allFromNearest);
  const farther = supplied.filter((s) => !s.allFromNearest && s.nearest);
  let line =
    fromNearest.length === supplied.length
      ? `All ${supplied.length} districts get their grain from their nearest warehouse.`
      : `${fromNearest.length} of ${supplied.length} districts get all their grain from their nearest warehouse.`;
  if (farther.length > 0) {
    // The largest single delivery from a warehouse that isn't the district's nearest.
    const example = farther
      .flatMap((s) => s.routes.filter((r) => !r.fromNearest).map((r) => ({ s, r })))
      .sort((a, b) => b.r.quantity - a.r.quantity)[0];
    line +=
      farther.length === 1
        ? " The other one also draws on a farther warehouse"
        : ` The other ${farther.length} also draw on a farther warehouse`;
    if (example) {
      const { s, r } = example;
      const { warehouse, km, many, noStockLeft } = s.nearest;
      line +=
        `: for example, ${s.district} gets ${fmt(r.quantity)} t from ${r.warehouse} (${r.km} km) because its nearest ` +
        `warehouse${many ? "s" : ""}, ${warehouse} (${km} km), ` +
        (noStockLeft
          ? `${many ? "have" : "has"} no stock left after serving other districts.`
          : `can't cover it at lower total cost.`);
    } else {
      line += ".";
    }
  }
  lines.push(line);

  const none = supplies.filter((s) => s.quantity <= 0);
  if (none.length > 0) lines.push(`${none.map((s) => s.district).join(", ")} receive no grain in this plan.`);
  return lines;
}

/** The same recommendations, for one district. */
export function districtSummary(s, hasSplit) {
  const lines = [];
  if (s.quantity <= 0) {
    lines.push(`${s.district} receives no grain in this plan.`);
  } else {
    lines.push(
      `Supply ${s.district} with ${fmt(s.quantity)} t` +
        (hasSplit ? ` (about ${fmt(s.wheat)} t of wheat and ${fmt(s.rice)} t of rice)` : "") +
        `: ${s.routes.map((r) => `${fmt(r.quantity)} t from ${r.warehouse} (${r.km} km)`).join(" and ")}, ` +
        `at ₹${fmt(s.cost)} in transport cost.`
    );
    if (s.nearest) {
      const { warehouse, km, many } = s.nearest;
      const nearestName = `its nearest warehouse${many ? "s" : ""}, ${warehouse} (${km} km)`;
      if (s.allFromNearest) {
        lines.push(`All of it comes from ${nearestName}.`);
      } else {
        const reason = s.nearest.noStockLeft
          ? `${warehouse} ${many ? "have" : "has"} no stock left after serving other districts`
          : "that costs less for the network as a whole";
        lines.push(
          s.nearest.quantity > 0
            ? `${fmt(s.nearest.quantity)} t comes from ${nearestName}; the rest comes from farther away because ${reason}.`
            : `It is supplied from farther away than ${nearestName}, because ${reason}.`
        );
      }
    }
  }
  lines.push(
    s.shortage > 0.5
      ? `It will still be ${fmt(s.shortage)} t short (${s.pct.toFixed(1)}% of demand: ${s.level.label.toLowerCase()}). Request additional allocation for ${s.district}.`
      : "Its predicted demand is fully met."
  );
  lines.push(`With the current proportional method it would be ${fmt(s.baselineShortage)} t short.`);
  return lines;
}
