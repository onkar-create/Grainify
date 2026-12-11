import StatusBadge from "./StatusBadge";
import { RISK_LEVELS } from "../risk";

const fmt = (v) => Math.round(v).toLocaleString();
const LOW = RISK_LEVELS.find((l) => l.key === "low");
const HIGH = RISK_LEVELS.find((l) => l.key === "high");
const shortName = (wh) => wh.replace("WH_", "");

/**
 * FCI warehouses as the supply nodes of the network: wheat and rice in stock,
 * capacity, and — once a plan exists — what each one is allocated to send, what it
 * has left, and whether its stock covers the districts it supplies.
 */
export default function WarehousePanel({ warehouses, result = null, districts = [], selectedDistrict = "" }) {
  const dispatched = {};
  const served = {};
  for (const r of result?.routes || []) {
    dispatched[r.warehouse] = (dispatched[r.warehouse] || 0) + r.quantity;
    (served[r.warehouse] ||= new Set()).add(r.district);
  }
  const unmetByDistrict = Object.fromEntries((result?.district_results || []).map((d) => [d.district, d.optimized_unmet]));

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
      const remaining = Math.max(0, w.current_stock_tonnes - sent);
      // Demand still unmet in the districts this warehouse supplies in the plan.
      const stillShort = [...(served[w.name] || [])].reduce((s, d) => s + (unmetByDistrict[d] || 0), 0);
      return {
        ...w,
        sent,
        remaining,
        stillShort,
        insufficient: Boolean(result) && remaining < 0.5 && stillShort >= 0.5,
        usedPct: w.current_stock_tonnes > 0 ? (100 * sent) / w.current_stock_tonnes : 0,
        fillPct: w.capacity_tonnes > 0 ? (100 * w.current_stock_tonnes) / w.capacity_tonnes : 0,
        districtsServed: served[w.name]?.size || 0,
      };
    })
    // The selected district's warehouses first, then by stock.
    .sort((a, b) => linked.has(b.name) - linked.has(a.name) || b.current_stock_tonnes - a.current_stock_tonnes);

  const sum = (key) => rows.reduce((s, r) => s + (r[key] || 0), 0);
  const totalStock = sum("current_stock_tonnes");
  const totalCapacity = sum("capacity_tonnes");
  const totalRemaining = sum("remaining");
  const insufficientCount = rows.filter((r) => r.insufficient).length;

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
              <th>Initial stock</th>
              <th>Capacity</th>
              <th>Allocated</th>
              <th>Remaining</th>
              <th>Status</th>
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
                <td>
                  {fmt(w.capacity_tonnes)} t
                  <span className="cell-sub">
                    <span className="meter" aria-hidden="true">
                      <span className="meter-fill" style={{ width: `${Math.min(100, w.fillPct)}%` }} />
                    </span>
                    {w.fillPct.toFixed(0)}% full
                  </span>
                </td>
                <td>
                  {result ? (
                    <>
                      {fmt(w.sent)} t
                      <span className="cell-sub">
                        {w.usedPct.toFixed(0)}% of stock · {w.districtsServed} district{w.districtsServed === 1 ? "" : "s"}
                      </span>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                <td>{result ? `${fmt(w.remaining)} t` : "—"}</td>
                <td>
                  {!result ? (
                    "—"
                  ) : w.insufficient ? (
                    <>
                      <StatusBadge level={HIGH}>Insufficient</StatusBadge>
                      <span className="cell-sub">districts {fmt(w.stillShort)} t short</span>
                    </>
                  ) : (
                    <StatusBadge level={LOW}>Enough stock</StatusBadge>
                  )}
                </td>
              </tr>
            ))}
            <tr className="table-total">
              <td>Total</td>
              <td>{fmt(sum("wheat_stock_tonnes"))} t</td>
              <td>{fmt(sum("rice_stock_tonnes"))} t</td>
              <td>{fmt(totalStock)} t</td>
              <td>
                {fmt(totalCapacity)} t
                <span className="cell-sub">{totalCapacity > 0 ? ((100 * totalStock) / totalCapacity).toFixed(0) : 0}% full</span>
              </td>
              <td>
                {result ? (
                  <>
                    {fmt(sum("sent"))} t
                    <span className="cell-sub">{totalStock > 0 ? ((100 * sum("sent")) / totalStock).toFixed(0) : 0}% of stock</span>
                  </>
                ) : (
                  "—"
                )}
              </td>
              <td>{result ? `${fmt(totalRemaining)} t` : "—"}</td>
              <td>{result ? `${insufficientCount} of ${rows.length} insufficient` : "—"}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="card-note" style={{ marginTop: 8 }}>
        Allocated is what the optimized plan sends from each warehouse; remaining = initial stock − allocated.
        The plan never sends more than a warehouse holds, and stock never exceeds storage capacity.{" "}
        {!result && "Allocated, remaining and status fill in after Optimize Distribution. "}
        {result &&
          insufficientCount > 0 &&
          "Insufficient: the warehouse's whole stock goes out and the districts it supplies are still short (a district supplied by two warehouses counts for both). "}
        {result &&
          totalRemaining < 1 &&
          `All warehouse stock is dispatched: predicted demand (${fmt(result.total_demand)} t) is more than the total stock (${fmt(totalStock)} t). `}
        Stock is the latest FCI reading. The wheat/rice split is illustrative (a fixed share per warehouse); the
        optimizer plans total grain.
      </p>
    </div>
  );
}
