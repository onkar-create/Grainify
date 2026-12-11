import { useMemo, useState } from "react";
import StatusBadge from "./StatusBadge";
import { buildRecommendations, districtSummary } from "../recommendations";

const fmt = (v) => Math.round(v).toLocaleString();
const VISIBLE = 8;

/** Plain-language recommendations generated from the optimization run. */
export default function Recommendations({ result, districts, warehouses, selectedDistrict = "" }) {
  const [showAll, setShowAll] = useState(false);
  const rec = useMemo(
    () => buildRecommendations({ result, districts, warehouses }),
    [result, districts, warehouses]
  );

  const scoped = selectedDistrict ? rec.supplies.find((s) => s.district === selectedDistrict) : null;
  const summary = scoped ? districtSummary(scoped, rec.hasSplit) : rec.summary;
  const visible = showAll ? rec.supplies : rec.supplies.slice(0, VISIBLE);

  return (
    <div className="card chart-card" style={{ marginBottom: 24 }}>
      <h3 style={{ margin: "0 0 4px" }}>Distribution Recommendations — {selectedDistrict || "Maharashtra"}</h3>
      <p className="card-note">Generated from this optimization run.</p>
      <ul className="rec-summary">
        {summary.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>

      {!scoped && (
        <>
          <h4 style={{ margin: "20px 0 4px" }}>Supply plan, neediest districts first</h4>
          <ol className="rec-list">
            {visible.map((s) => (
              <li key={s.district}>
                <div className="rec-row">
                  <div>
                    <strong>
                      Supply {s.district} with {fmt(s.quantity)} t
                    </strong>
                    {rec.hasSplit && s.quantity > 0 && (
                      <span className="rec-split">
                        {" "}
                        ≈ {fmt(s.wheat)} t wheat, {fmt(s.rice)} t rice
                      </span>
                    )}
                    <span className="cell-sub">
                      {s.routes.length
                        ? s.routes.map((r) => `${fmt(r.quantity)} t from ${r.warehouse} (${r.km} km)`).join(" + ")
                        : "No warehouse supplies it in this plan"}
                      {s.allFromNearest
                        ? " · nearest warehouse"
                        : s.nearest && s.routes.length
                          ? ` · nearest is ${s.nearest.warehouse} (${s.nearest.km} km)`
                          : ""}
                    </span>
                  </div>
                  <StatusBadge level={s.level}>
                    {s.shortage > 0.5 ? `${fmt(s.shortage)} t short (${s.pct.toFixed(0)}%)` : "Demand met"}
                  </StatusBadge>
                </div>
              </li>
            ))}
          </ol>
          {rec.supplies.length > VISIBLE && (
            <button className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => setShowAll((v) => !v)}>
              {showAll ? "Show fewer" : `Show all ${rec.supplies.length} districts`}
            </button>
          )}
        </>
      )}
      {rec.hasSplit && (
        <p className="card-note" style={{ marginTop: 12 }}>
          Wheat/rice amounts use each warehouse&apos;s illustrative wheat share; the optimizer plans total grain.
        </p>
      )}
    </div>
  );
}
