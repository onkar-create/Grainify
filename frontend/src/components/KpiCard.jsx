/**
 * One headline figure. `muted` is for a value that isn't a number yet — the step
 * to run ("Run Prediction") or "Not available" — so it never reads as a result.
 */
export default function KpiCard({ label, value, hint = null, positive = false, negative = false, muted = false }) {
  const tone = muted ? " muted" : positive ? " positive" : negative ? " negative" : "";
  return (
    <div className="card kpi-card">
      <div className="kpi-label">{label}</div>
      <div className={`kpi-value${tone}`}>{value}</div>
      {hint && <div className="kpi-hint">{hint}</div>}
    </div>
  );
}
