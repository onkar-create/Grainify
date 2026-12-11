import { riskLevel } from "./risk";

function toCsvValue(v) {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function triggerDownload(filename, content) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Exports the optimized warehouse -> district routing plan of a scenario run, straight
 * from the run's own routes and district results. With `district`, only that district's
 * shipments and summary row are written; without it, the whole Maharashtra plan.
 */
export function downloadDistributionPlanCsv(result, district = null) {
  const round = (v) => (v == null ? "" : Math.round(v));
  const routes = (district ? result.routes.filter((r) => r.district === district) : result.routes)
    .slice()
    // Same order as the shipments table on the dashboard: largest shipment first.
    .sort((a, b) => b.quantity - a.quantity);
  const districtResults = district
    ? result.district_results.filter((d) => d.district === district)
    : result.district_results;

  const rows = [["Warehouse", "District", "Quantity (tonnes)", "Distance (km)", "Transport cost (INR)"]];
  for (const r of routes) {
    rows.push([r.warehouse.replace("WH_", ""), r.district, Math.round(r.quantity), r.distance_km ?? "", round(r.cost)]);
  }
  rows.push([]);
  rows.push([
    "District",
    "Demand (t)",
    "Baseline Allocation (t)",
    "Baseline Unmet (t)",
    "Baseline Transport Cost (INR)",
    "Optimized Allocation (t)",
    "Optimized Unmet (t)",
    "Optimized Transport Cost (INR)",
    "Status",
  ]);
  for (const d of districtResults) {
    rows.push([
      d.district,
      Math.round(d.demand),
      Math.round(d.baseline_allocation),
      Math.round(d.baseline_unmet),
      round(d.baseline_cost),
      Math.round(d.optimized_allocation),
      Math.round(d.optimized_unmet),
      round(d.optimized_cost),
      riskLevel(d.optimized_unmet, d.demand).label,
    ]);
  }

  const csv = rows.map((row) => row.map(toCsvValue).join(",")).join("\n");
  const scope = (district || "All_Maharashtra").replace(/\s+/g, "_");
  const filename = `grainify-distribution-plan-${result.scenario.replace(/\s+/g, "_")}-${scope}-run${result.id}.csv`;
  triggerDownload(filename, csv);
}
