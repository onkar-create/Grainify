import { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, GeoJSON } from "react-leaflet";
import StatusBadge from "./StatusBadge";
import { MAHARASHTRA_BOUNDS, modelDistrictsFor, geoJsonDistrictFor, loadMaharashtraGeo } from "../mapData";
import { RISK_LEVELS, riskLevel, shortagePct, countByRisk } from "../risk";

const fmt = (v) => Math.round(v).toLocaleString();

/**
 * Maharashtra's districts coloured by food grain shortage risk after the optimized
 * plan. Clicking a district shows its demand, available stock and shortage.
 */
export default function RiskMap({ result, focusDistrict = null, onSelectDistrict }) {
  const [geoData, setGeoData] = useState(null);
  const [geoError, setGeoError] = useState(false);
  const [clickedGeo, setClickedGeo] = useState(null);
  const geoJsonRef = useRef(null);

  // Choosing a district in the region dropdown replaces whatever was clicked.
  const [prevFocus, setPrevFocus] = useState(focusDistrict);
  if (prevFocus !== focusDistrict) {
    setPrevFocus(focusDistrict);
    setClickedGeo(null);
  }

  useEffect(() => {
    let ignore = false;
    loadMaharashtraGeo()
      .then((g) => !ignore && setGeoData(g))
      .catch(() => !ignore && setGeoError(true));
    return () => {
      ignore = true;
    };
  }, []);

  // Figures per map polygon. A polygon can stand for more than one model district
  // (the Mumbai polygon is Mumbai + Mumbai Suburban), so its rows are added up.
  const stats = useMemo(() => {
    if (!geoData) return {};
    const byDistrict = Object.fromEntries(result.district_results.map((d) => [d.district, d]));
    const servedBy = {};
    for (const r of result.routes) (servedBy[r.district] ||= new Set()).add(r.warehouse.replace("WH_", ""));
    const out = {};
    for (const feature of geoData.features) {
      const geoName = feature.properties.district;
      const rows = modelDistrictsFor(geoName).map((n) => byDistrict[n]).filter(Boolean);
      if (rows.length === 0) continue;
      const sum = (key) => rows.reduce((s, r) => s + r[key], 0);
      const demand = sum("demand");
      const shortage = sum("optimized_unmet");
      out[geoName] = {
        geoName,
        modelNames: rows.map((r) => r.district),
        demand,
        available: sum("optimized_allocation"),
        shortage,
        baselineShortage: sum("baseline_unmet"),
        level: riskLevel(shortage, demand),
        warehouses: [...new Set(rows.flatMap((r) => [...(servedBy[r.district] || [])]))],
      };
    }
    return out;
  }, [geoData, result]);

  const counts = countByRisk(result.district_results);
  // Demand no plan can cover (stock below demand), as a share of demand: the average
  // district's shortage even after the best possible distribution.
  const statewideGapPct =
    result.total_demand > 0 ? (100 * Math.max(0, result.total_demand - result.total_supply)) / result.total_demand : 0;
  const highLine = RISK_LEVELS.find((l) => l.key === "medium").maxPct;
  const classesUsed = RISK_LEVELS.filter((l) => counts[l.key] > 0);
  const focusGeoName = focusDistrict ? geoJsonDistrictFor(focusDistrict) : null;
  const activeGeo = clickedGeo ?? focusGeoName;
  const active = activeGeo ? stats[activeGeo] : null;

  const style = (feature) => {
    const s = stats[feature.properties.district];
    const isActive = feature.properties.district === activeGeo;
    return {
      fillColor: s ? s.level.color : "#e7e2d6",
      fillOpacity: s ? 0.6 : 0.4,
      weight: isActive ? 3 : 1,
      color: isActive ? "#23261f" : "#ffffff",
    };
  };

  // react-leaflet's GeoJSON doesn't restyle itself when props change.
  useEffect(() => {
    const layer = geoJsonRef.current;
    if (!layer) return;
    layer.setStyle(style);
    layer.eachLayer((l) => {
      if (l.feature?.properties.district === activeGeo) l.bringToFront();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGeo, stats]);

  const onEachFeature = (feature, layer) => {
    const name = feature.properties.district;
    const s = stats[name];
    layer.bindTooltip(
      s
        ? `<strong>${name}</strong><br/>${s.level.icon} ${s.level.label} · ${shortagePct(s.shortage, s.demand).toFixed(0)}% short`
        : `<strong>${name}</strong><br/>No data`,
      { sticky: true }
    );
    layer.on("click", () => setClickedGeo(name));
  };

  return (
    <div className="risk-layout">
      <div className="map-wrapper">
        <MapContainer
          center={[19.4, 76.5]}
          zoom={6}
          minZoom={6}
          maxZoom={10}
          scrollWheelZoom={false}
          maxBounds={MAHARASHTRA_BOUNDS}
          maxBoundsViscosity={1.0}
          style={{ height: "100%", width: "100%" }}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          {geoData && (
            <GeoJSON key={result.id} ref={geoJsonRef} data={geoData} style={style} onEachFeature={onEachFeature} />
          )}
        </MapContainer>
      </div>

      <aside className="risk-panel">
        {geoError && <p className="card-note">Couldn&apos;t load the district boundaries.</p>}
        {active ? (
          <>
            <h4 style={{ margin: "0 0 4px" }}>{active.geoName}</h4>
            {active.modelNames.join() !== active.geoName && (
              <p className="card-note" style={{ margin: "0 0 6px" }}>
                Shows {active.modelNames.join(" + ")} figures
              </p>
            )}
            <StatusBadge level={active.level}>
              {active.level.risk} · {active.level.label}
            </StatusBadge>
            <dl className="risk-facts">
              <dt>Predicted demand</dt>
              <dd>{fmt(active.demand)} t</dd>
              <dt>Available stock (allocated)</dt>
              <dd>{fmt(active.available)} t</dd>
              <dt>Shortage</dt>
              <dd>
                {fmt(active.shortage)} t ({shortagePct(active.shortage, active.demand).toFixed(1)}% of demand)
              </dd>
              <dt>Shortage with current method</dt>
              <dd>{fmt(active.baselineShortage)} t</dd>
              <dt>Supplied from</dt>
              <dd>{active.warehouses.length ? active.warehouses.join(", ") : "no warehouse in this plan"}</dd>
            </dl>
            {onSelectDistrict &&
              active.modelNames
                .filter((n) => n !== focusDistrict)
                .map((n) => (
                  <button key={n} className="btn btn-ghost" style={{ marginTop: 8 }} onClick={() => onSelectDistrict(n)}>
                    Show {n} across the dashboard
                  </button>
                ))}
          </>
        ) : (
          <p className="card-note" style={{ marginTop: 0 }}>
            Click a district on the map to see its demand, available stock and shortage.
          </p>
        )}

        <div className="risk-legend">
          {RISK_LEVELS.map((l) => (
            <div key={l.key}>
              <StatusBadge level={l}>{l.risk}</StatusBadge>
              <span className="cell-sub">
                {l.label.toLowerCase()} ({l.range}) · {counts[l.key]} district{counts[l.key] === 1 ? "" : "s"}
              </span>
            </div>
          ))}
          {statewideGapPct > highLine ? (
            <p className="card-note" style={{ marginBottom: 0 }}>
              Warehouse stock covers {(100 - statewideGapPct).toFixed(0)}% of predicted demand, so{" "}
              {statewideGapPct.toFixed(1)}% of the state&apos;s demand cannot be met by any plan. That is above the{" "}
              {highLine}% high-risk line, which is why{" "}
              {counts.high === result.district_results.length ? "every district is" : `${counts.high} of ${result.district_results.length} districts are`}{" "}
              red. The thresholds are fixed, not adjusted to the data.
            </p>
          ) : (
            classesUsed.length === 1 && (
              <p className="card-note" style={{ marginBottom: 0 }}>
                Every district is at {classesUsed[0].risk.toLowerCase()} in this scenario.
              </p>
            )
          )}
        </div>
      </aside>
    </div>
  );
}
