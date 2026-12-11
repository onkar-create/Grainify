// Food grain shortage risk, from a district's unmet demand as a share of its demand
// after the optimized plan. Shared by the shortage table, the risk heatmap, the
// recommendations and the CSV report so they always agree.
//
// Colours are the dataviz status palette (good / warning / critical). A status colour
// never carries meaning alone: it always comes with its icon and label.
export const RISK_LEVELS = [
  { key: "low", label: "Sufficient stock", risk: "Low risk", icon: "✓", color: "#0aac23", maxPct: 5, range: "up to 5% short" },
  { key: "medium", label: "Moderate shortage", risk: "Medium risk", icon: "!", color: "#fbb315", maxPct: 20, range: "5–20% short" },
  { key: "high", label: "High shortage", risk: "High risk", icon: "✕", color: "#dc3c3d", maxPct: Infinity, range: "over 20% short" },
];

export function shortagePct(shortage, demand) {
  return demand > 0 ? (100 * shortage) / demand : 0;
}

export function riskLevel(shortage, demand) {
  const pct = shortagePct(shortage, demand);
  return RISK_LEVELS.find((level) => pct <= level.maxPct);
}

/** {low, medium, high} counts of districts for a run's district_results. */
export function countByRisk(districtResults) {
  const counts = { low: 0, medium: 0, high: 0 };
  for (const d of districtResults) counts[riskLevel(d.optimized_unmet, d.demand).key] += 1;
  return counts;
}
