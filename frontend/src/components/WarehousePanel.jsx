const fmt = (v) => Math.round(v).toLocaleString();
const shortName = (wh) => wh.replace("WH_", "");

/**
 * FCI warehouses as the supply nodes of the network: wheat and rice in stock,
 * capacity, and — once a plan exists — what each one dispatches and has left.
 */
export default function WarehousePanel({ warehouses, result = null, districts = [], selectedDistrict = "" }) {
  const dispatched = {};
  const served = {};
  for (const r of result?.routes || []) {
    dispatched[r.warehouse] = (dispatched[r.warehouse] || 0) + r.quantity;
    (served[r.warehouse] ||= new Set()).add(r.district);
  }

  // Warehouses linked to the selected district: the ones that actually supply it in
  // the plan, or before optimizing, the ones within reach of it.
  let linked = new Set();
  if (selectedDistrict) {
    linked = result
      ? new Set(result.routes.filter((r) => r.district === selectedDistrict).map((r) => r.warehouse))
      : new Set(
          (districts.find((d) => d.name === selectedDistrict)?.serving_warehouses || []).map((w) => w.warehouse)
        );
  }

  const rows = warehouses
    .map((w) => {
      const sent = dispatched[w.name] || 0;
      return {
        ...w,
        sent,
        remaining: Math.max(0, w.current_stock_tonnes - sent),
        fillPct: w.capacity_tonnes > 0 ? (100 * w.current_stock_tonnes) / w.capacity_tonnes : 0,
        districtsServed: served[w.name]?.size || 0,
      };
    })
    .sort((a, b) => b.current_stock_tonnes - a.current_stock_tonnes);

  const sum = (key) => rows.reduce((s, r) => s + (r[key] || 0), 0);
  const totalStock = sum("current_stock_tonnes");
  const totalCapacity = sum("capacity_tonnes");
  const totalRemaining = sum("remaining");

  return (
    <div className="card chart-card" style={{ marginBottom: 24 }}>
      <h3 style={{ margin: "0 0 4px" }}>Warehouse Stock &amp; Capacity</h3>
      <p className="card-note">
        The {rows.length} FCI warehouses are the supply nodes of the distribution network.
        {selectedDistrict &&
          (result
            ? ` Highlighted: warehouses supplying ${selectedDistrict} in the optimized plan.`
            : ` Highlighted: warehouses within reach of ${selectedDistrict}.`)}
      </p>
      <div className="table-wrapper">
        <table>
          <thead>
            <tr>
              <th>Warehouse</th>
              <th>Wheat</th>
              <th>Rice</th>
              <th>Total stock</th>
              <th>Capacity</th>
              <th>Stock / capacity</th>
              <th>Dispatched</th>
              <th>Remaining</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((w) => (
              <tr key={w.name} className={linked.has(w.name) ? "table-row-highlight" : ""}>
                <td>
                  {shortName(w.name)}
                  <span className="cell-sub">{w.region}</span>
                </td>
                <td>{fmt(w.wheat_stock_tonnes)} t</td>
                <td>{fmt(w.rice_stock_tonnes)} t</td>
                <td>{fmt(w.current_stock_tonnes)} t</td>
                <td>{fmt(w.capacity_tonnes)} t</td>
                <td>
                  <span className="meter" aria-hidden="true">
                    <span className="meter-fill" style={{ width: `${Math.min(100, w.fillPct)}%` }} />
                  </span>
                  {w.fillPct.toFixed(0)}%
                </td>
                <td>
                  {result ? (
                    <>
                      {fmt(w.sent)} t
                      <span className="cell-sub">
                        to {w.districtsServed} district{w.districtsServed === 1 ? "" : "s"}
                      </span>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td>{result ? `${fmt(w.remaining)} t` : "—"}</td>
              </tr>
            ))}
            <tr className="table-total">
              <td>Total</td>
              <td>{fmt(sum("wheat_stock_tonnes"))} t</td>
              <td>{fmt(sum("rice_stock_tonnes"))} t</td>
              <td>{fmt(totalStock)} t</td>
              <td>{fmt(totalCapacity)} t</td>
              <td>{totalCapacity > 0 ? ((100 * totalStock) / totalCapacity).toFixed(0) : 0}%</td>
              <td>{result ? `${fmt(sum("sent"))} t` : "—"}</td>
              <td>{result ? `${fmt(totalRemaining)} t` : "—"}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="card-note" style={{ marginTop: 8 }}>
        Remaining is the stock left after the optimized distribution.{" "}
        {!result && "Dispatched and remaining stock fill in after Optimize Distribution. "}
        {result &&
          totalRemaining < 1 &&
          `All warehouse stock is dispatched: predicted demand (${fmt(result.total_demand)} t) is more than the total stock (${fmt(totalStock)} t). `}
        Stock is the latest FCI reading. The wheat/rice split is illustrative (a fixed share per warehouse); the
        optimizer plans total grain.
      </p>
    </div>
  );
}
