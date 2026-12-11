// Formatting and change logic shared by the before/after comparisons (state, one
// district, and the per-district table).

export const fmtTonnes = (v) => `${Math.round(v).toLocaleString()} t`;
export const fmtRupees = (v) => `₹${Math.round(v).toLocaleString()}`;
export const fmtRupeesPerTonne = (v) => `₹${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}/t`;
export const fmtPct = (v) => `${v.toFixed(1)}%`;

// Differences smaller than these are rounding noise: shown as "No change".
export const EPSILON = { tonnes: 0.5, rupees: 0.5, perTonne: 0.005, pct: 0.05, count: 0.5 };

/**
 * One "Change" cell: direction arrow + amount (+ percent of the before value).
 * `better` says which direction is an improvement ("up" / "down"), or null when the
 * direction alone isn't good or bad (total cost depends on how much is moved).
 */
export function change(before, after, { fmt, epsilon, better, pct = true }) {
  if (before == null || after == null) return { text: "—", tone: null };
  const diff = after - before;
  if (Math.abs(diff) < epsilon) return { text: "No change", tone: null };
  const up = diff > 0;
  const relPct = before > 0 ? (100 * Math.abs(diff)) / before : null;
  // A real but tiny change would otherwise read "(0.0%)".
  const rel = pct && relPct != null ? ` (${relPct < 0.05 ? "<0.1%" : fmtPct(relPct)})` : "";
  const tone = better == null ? null : (up ? better === "up" : better === "down") ? "good" : "bad";
  return { text: `${up ? "▲" : "▼"} ${fmt(Math.abs(diff))}${rel}`, tone };
}

/** Cost per tonne delivered, or null when (almost) nothing was delivered. */
export const costPerTonne = (cost, tonnes) => (cost != null && tonnes > EPSILON.tonnes ? cost / tonnes : null);

/** "A", "A and B", "A, B and C". */
export function listNames(names) {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export const warehouseName = (wh) => wh.replace(/^WH_/, "");
