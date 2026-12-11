const fmtTonnes = (v) => `${Math.round(v).toLocaleString()} t`;
const fmtRupees = (v) => `₹${Math.round(v).toLocaleString()}`;
const fmtPerTonne = (v) => `₹${v.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

/**
 * Warehouse -> district shipments of one plan (Grainify's, or today's method's),
 * largest first, with a total row. A warehouse's route to its own district is a real
 * 5-10 km local delivery (priced at that distance), labelled as such so it doesn't
 * read as grain going nowhere. `compact` drops the district column, for a table that
 * is already about one district.
 */
export default function RoutesTable({
  routes,
  compact = false,
  emptyText = "No shipments to this district in the optimized plan.",
}) {
  const rows = routes.slice().sort((a, b) => b.quantity - a.quantity);
  const totalQty = rows.reduce((s, r) => s + r.quantity, 0);
  const totalCost = rows.reduce((s, r) => s + (r.cost || 0), 0);
  const isLocal = (r) => r.warehouse.replace("WH_", "") === r.district;

  if (rows.length === 0) {
    return <p className="card-note" style={{ margin: 0 }}>{emptyText}</p>;
  }

  return (
    <div className="table-wrapper" style={{ maxHeight: 360 }}>
      <table>
        <thead>
          <tr>
            <th>From warehouse</th>
            {!compact && <th style={{ textAlign: "left" }}>To district</th>}
            <th>Quantity</th>
            <th>Distance</th>
            <th>Transport cost</th>
            <th>Cost / t</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.warehouse}-${r.district}`}>
              <td>
                {r.warehouse.replace("WH_", "")}
                {compact && isLocal(r) && <span className="cell-sub">local delivery</span>}
              </td>
              {!compact && (
                <td style={{ textAlign: "left" }}>
                  {r.district}
                  {isLocal(r) && <span className="cell-sub">local delivery</span>}
                </td>
              )}
              <td>{fmtTonnes(r.quantity)}</td>
              <td>{r.distance_km != null ? `${r.distance_km} km` : "—"}</td>
              <td>{r.cost != null ? fmtRupees(r.cost) : "—"}</td>
              <td>{r.cost != null && r.quantity > 0 ? fmtPerTonne(r.cost / r.quantity) : "—"}</td>
            </tr>
          ))}
          <tr className="table-total">
            <td>
              Total
              {compact && <span className="cell-sub">{rows.length} route{rows.length === 1 ? "" : "s"}</span>}
            </td>
            {!compact && <td style={{ textAlign: "left" }}>{rows.length} route{rows.length === 1 ? "" : "s"}</td>}
            <td>{fmtTonnes(totalQty)}</td>
            <td />
            <td>{fmtRupees(totalCost)}</td>
            <td>{totalQty > 0 ? fmtPerTonne(totalCost / totalQty) : "—"}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
