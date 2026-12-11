import { useEffect, useMemo, useRef, useState } from "react";
import { MapContainer, TileLayer, GeoJSON, Marker, CircleMarker, Pane, Tooltip, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import {
  WAREHOUSE_COORDS,
  MAHARASHTRA_BOUNDS,
  modelDistrictsFor,
  geoJsonDistrictFor,
  loadMaharashtraGeo,
} from "../mapData";
import RouteLayer from "./RouteLayer";

// Validated sequential blue ramp (dataviz skill palette, steps 100-700): lightest
// = near-zero unmet demand, darkest = most severe shortage.
const UNMET_RAMP = ["#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#256abf", "#184f95", "#0d366b"];

function unmetColor(unmetPct) {
  const step = Math.min(UNMET_RAMP.length - 1, Math.floor(unmetPct * UNMET_RAMP.length));
  return UNMET_RAMP[Math.max(0, step)];
}

// Mirrors src/config.py COST_PER_TONNE_PER_KM — only a fallback for older saved runs
// whose routes came without the cost the API now returns.
const COST_PER_TONNE_PER_KM = 2.5;

// Which side of its marker each warehouse's name goes on (default: right). Mumbai's
// right and Nagpur's right are crowded with neighbouring district names.
const WAREHOUSE_LABEL_SIDE = { WH_Mumbai: "left", WH_Nagpur: "top" };
const LABEL_OFFSET = { right: [14, 0], left: [-14, 0], top: [0, -14] };

function warehouseIcon(active = false) {
  return L.divIcon({
    className: "warehouse-marker",
    html: `<div class="warehouse-marker-dot${active ? " warehouse-marker-dot-active" : ""}">W</div>`,
    iconSize: active ? [32, 32] : [26, 26],
    iconAnchor: active ? [16, 16] : [13, 13],
  });
}

// Maharashtra's own extent: the map opens fitted to it (fractional zoom fills the card).
const MAHARASHTRA_VIEW = [
  [15.6, 72.6],
  [22.1, 80.9],
];

/** Flies to the focused district, and back to the whole state when focus is cleared. */
function FlyToDistrict({ target }) {
  const map = useMap();
  const hadTarget = useRef(false);
  useEffect(() => {
    if (target) {
      map.flyTo(target, 8, { duration: 1 });
      hadTarget.current = true;
    } else if (hadTarget.current) {
      map.flyToBounds(MAHARASHTRA_VIEW, { duration: 1 });
      hadTarget.current = false;
    }
  }, [target, map]);
  return null;
}

export default function AllocationMap({ result, districts = [], warehouses = [], focusDistrict = null }) {
  const [geoData, setGeoData] = useState(null);
  const geoJsonRef = useRef(null);

  // Centre of each district polygon, derived straight from the GeoJSON. (Collecting
  // these from onEachFeature meant a setState while react-leaflet was still rendering
  // the GeoJSON layer, which React warns about.)
  const districtCenters = useMemo(() => {
    if (!geoData) return {};
    const centers = {};
    for (const feature of geoData.features) {
      const center = L.geoJSON(feature).getBounds().getCenter();
      centers[feature.properties.district] = [center.lat, center.lng];
    }
    return centers;
  }, [geoData]);

  useEffect(() => {
    loadMaharashtraGeo()
      .then(setGeoData)
      .catch(() => setGeoData(null));
  }, []);

  const populationByDistrict = useMemo(
    () => Object.fromEntries(districts.map((d) => [d.name, d.population])),
    [districts]
  );

  const districtStats = useMemo(() => {
    if (!result) return {};
    const byDistrict = Object.fromEntries(result.district_results.map((d) => [d.district, d]));
    const stats = {};
    if (!geoData) return stats;
    for (const feature of geoData.features) {
      const geoName = feature.properties.district;
      const modelNames = modelDistrictsFor(geoName);
      const rows = modelNames.map((n) => byDistrict[n]).filter(Boolean);
      if (rows.length === 0) continue;
      const demand = rows.reduce((s, r) => s + r.demand, 0);
      const optimized_allocation = rows.reduce((s, r) => s + r.optimized_allocation, 0);
      const optimized_unmet = rows.reduce((s, r) => s + r.optimized_unmet, 0);
      const population = modelNames.reduce((s, n) => s + (populationByDistrict[n] || 0), 0);
      const servingWarehouses = [
        ...new Set(
          result.routes
            .filter((r) => modelNames.includes(r.district))
            .map((r) => r.warehouse.replace("WH_", ""))
        ),
      ];
      stats[geoName] = { demand, optimized_allocation, optimized_unmet, population, servingWarehouses, modelNames };
    }
    return stats;
  }, [result, geoData, populationByDistrict]);

  const routesByWarehouse = useMemo(() => {
    if (!result) return {};
    const grouped = {};
    for (const r of result.routes) {
      (grouped[r.warehouse] ||= []).push(r);
    }
    return grouped;
  }, [result]);

  const focusGeoName = focusDistrict ? geoJsonDistrictFor(focusDistrict) : null;

  // Distances (km) for every warehouse that serves each district, sourced from
  // the districts prop's serving_warehouses list — used to estimate a route's
  // transport cost in its popup without adding a new API call.
  const distanceLookup = useMemo(() => {
    const map = {};
    for (const d of districts) {
      for (const w of d.serving_warehouses || []) {
        map[`${w.warehouse}|${d.name}`] = w.distance_km;
      }
    }
    return map;
  }, [districts]);

  const warehousesServingFocus = useMemo(() => {
    if (!focusDistrict || !result) return new Set();
    return new Set(result.routes.filter((r) => r.district === focusDistrict).map((r) => r.warehouse));
  }, [focusDistrict, result]);

  const stockByWarehouse = useMemo(
    () => Object.fromEntries(warehouses.map((w) => [w.name, w.current_stock_tonnes])),
    [warehouses]
  );

  // A route's district is a model district (e.g. "Mumbai Suburban"), which may not have
  // its own GeoJSON polygon — fall back to the polygon whose model mapping includes it.
  const geoNameForRoute = (district) =>
    districtCenters[district] != null
      ? district
      : Object.keys(districtCenters).find((k) => modelDistrictsFor(k).includes(district));

  // One destination marker per receiving polygon, with the tonnes it receives.
  const destinations = useMemo(() => {
    if (!result) return [];
    const byGeo = {};
    for (const r of result.routes) {
      const geoName = geoNameForRoute(r.district);
      if (!geoName || !districtCenters[geoName]) continue;
      const entry = (byGeo[geoName] ||= { geoName, center: districtCenters[geoName], received: 0, districts: new Set() });
      entry.received += r.quantity;
      entry.districts.add(r.district);
    }
    return Object.values(byGeo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, districtCenters]);

  // Every shipment of the Min-Cost Max-Flow plan, with the end points it is drawn between.
  const routeItems = useMemo(() => {
    if (!result) return [];
    return result.routes
      .map((r) => {
        const from = WAREHOUSE_COORDS[r.warehouse];
        const to = districtCenters[geoNameForRoute(r.district)];
        if (!from || !to) return null;
        const km = r.distance_km ?? distanceLookup[`${r.warehouse}|${r.district}`] ?? null;
        return {
          key: `${r.warehouse}|${r.district}`,
          warehouse: r.warehouse.replace("WH_", ""),
          district: r.district,
          quantity: r.quantity,
          km,
          cost: r.cost ?? (km != null ? r.quantity * km * COST_PER_TONNE_PER_KM : null),
          from,
          to,
        };
      })
      .filter(Boolean);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result, districtCenters, distanceLookup]);

  const style = (feature) => {
    const isFocused = feature.properties.district === focusGeoName;
    const stats = districtStats[feature.properties.district];
    const base = !stats || stats.demand <= 0
      ? { fillColor: "#e7e2d6", fillOpacity: 0.6 }
      : { fillColor: unmetColor(stats.optimized_unmet / stats.demand), fillOpacity: 0.75 };
    if (focusGeoName && !isFocused) {
      base.fillOpacity = Math.min(base.fillOpacity, 0.3);
    }
    return isFocused
      ? { ...base, fillOpacity: 0.85, weight: 3, color: "#b45309" }
      : { ...base, weight: 1, color: "#fff" };
  };

  useEffect(() => {
    geoJsonRef.current?.setStyle(style);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusGeoName, districtStats]);

  const onEachFeature = (feature, layer) => {
    const name = feature.properties.district;
    const stats = districtStats[name];

    const tooltipLabel = stats
      ? `<strong>${name}</strong><br/>Demand: ${Math.round(stats.demand).toLocaleString()} t &middot; ` +
        `Unmet: ${Math.round(stats.optimized_unmet).toLocaleString()} t`
      : `<strong>${name}</strong>`;
    layer.bindTooltip(tooltipLabel, { sticky: true });

    const popupLabel = stats
      ? `<strong>${name}</strong><br/>` +
        `Population: ${stats.population ? stats.population.toLocaleString() : "n/a"}<br/>` +
        `Predicted demand: ${Math.round(stats.demand).toLocaleString()} t<br/>` +
        `Optimized allocation: ${Math.round(stats.optimized_allocation).toLocaleString()} t<br/>` +
        `Unmet demand: ${Math.round(stats.optimized_unmet).toLocaleString()} t<br/>` +
        `Served by: ${stats.servingWarehouses.length ? stats.servingWarehouses.join(", ") : "none this run"}`
      : `<strong>${name}</strong><br/>No data for this run`;
    layer.bindPopup(popupLabel);
  };

  return (
    <div className="map-wrapper">
      <MapContainer
        bounds={MAHARASHTRA_VIEW}
        zoomSnap={0.25}
        zoomDelta={0.5}
        minZoom={6}
        maxZoom={11}
        scrollWheelZoom={false}
        maxBounds={MAHARASHTRA_BOUNDS}
        maxBoundsViscosity={1.0}
        style={{ height: "100%", width: "100%" }}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {/* Always mounted: it must still be there when focus is cleared, to fly back out. */}
        <FlyToDistrict target={(focusGeoName && districtCenters[focusGeoName]) || null} />
        {/* District names sit under the warehouse markers and their labels. */}
        <Pane name="district-labels" style={{ zIndex: 590 }} />
        {geoData && (
          <GeoJSON
            ref={geoJsonRef}
            data={geoData}
            style={style}
            onEachFeature={onEachFeature}
          />
        )}
        {Object.entries(WAREHOUSE_COORDS).map(([wh, coords]) => {
          const whRoutes = routesByWarehouse[wh] || [];
          const dispatched = whRoutes.reduce((s, r) => s + r.quantity, 0);
          const stock = stockByWarehouse[wh];
          return (
            <Marker key={wh} position={coords} icon={warehouseIcon(warehousesServingFocus.has(wh))}>
              <Tooltip
                permanent
                direction={WAREHOUSE_LABEL_SIDE[wh] || "right"}
                offset={LABEL_OFFSET[WAREHOUSE_LABEL_SIDE[wh] || "right"]}
                className="warehouse-label"
              >
                {wh.replace("WH_", "")}
              </Tooltip>
              <Popup>
                <strong>{wh.replace("WH_", "")}</strong> FCI warehouse
                {stock != null && (
                  <>
                    <br />
                    Stock available: {Math.round(stock).toLocaleString()} t
                  </>
                )}
                {result && (
                  <>
                    <br />
                    Dispatched this run: {Math.round(dispatched).toLocaleString()} t
                    <br />
                    Serving {whRoutes.length} district{whRoutes.length === 1 ? "" : "s"}
                    {whRoutes.length > 0 && `: ${whRoutes.map((r) => r.district).join(", ")}`}
                  </>
                )}
              </Popup>
            </Marker>
          );
        })}
        {result && <RouteLayer routes={routeItems} focusDistrict={focusDistrict} />}
        {/* Destination markers go after the routes so line ends never cover them. */}
        {destinations.map((dest) => {
          const isFocused = focusGeoName != null && dest.geoName === focusGeoName;
          const dimmed = focusGeoName != null && !isFocused;
          // A district with its own warehouse is already named by the warehouse label.
          const hasWarehouseLabel = WAREHOUSE_COORDS[`WH_${dest.geoName}`] != null;
          const label = [...dest.districts].join(" + ");
          const sources = result.routes
            .filter((r) => dest.districts.has(r.district))
            .map((r) => `${r.warehouse.replace("WH_", "")} (${Math.round(r.quantity).toLocaleString()} t)`);
          return (
            <CircleMarker
              // Remounted when focus changes, so the label's class (dimmed or not) updates.
              key={`dest-${dest.geoName}-${isFocused}-${dimmed}`}
              center={dest.center}
              radius={isFocused ? 8 : 5}
              pane="markerPane"
              pathOptions={{
                color: "#b45309",
                weight: 2,
                fillColor: "#ffffff",
                fillOpacity: dimmed ? 0.4 : 1,
                opacity: dimmed ? 0.35 : 1,
              }}
            >
              {!hasWarehouseLabel || isFocused ? (
                <Tooltip
                  permanent
                  pane="district-labels"
                  direction="bottom"
                  offset={[0, 3]}
                  className={`district-label${dimmed ? " dimmed" : ""}${isFocused ? " focused" : ""}`}
                >
                  {label}
                </Tooltip>
              ) : null}
              <Popup>
                <strong>{label}</strong> (destination district)
                <br />
                Receives {Math.round(dest.received).toLocaleString()} t from {sources.join(", ")}
              </Popup>
            </CircleMarker>
          );
        })}
      </MapContainer>
    </div>
  );
}
