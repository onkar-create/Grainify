import { Fragment, useMemo, useState } from "react";
import { Marker, Pane, Polyline, Popup, Tooltip, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";

const ROUTE_COLOR = "#b45309";
const ROUTE_COLOR_STRONG = "#7c2d12";

// Route shape, in screen pixels at the current zoom (recomputed on zoom so arrows and
// curves keep their on-screen size).
const ARC_ANGLE = (22 * Math.PI) / 180; // gentle bend for ordinary routes
const SHORT_ROUTE_PX = 48; // shorter than this would hide under the warehouse marker...
const LOOP_ANGLE = (105 * Math.PI) / 180; // ...so it is drawn as a small loop instead (over 90° so
// the two ends leave in opposite directions and the loop opens wide instead of a spike)
// A loop bulges about 0.65 x its reach from the marker. The selected district's loop is
// larger so it clears the enlarged (32 px) warehouse marker drawn for that district.
const LOOP_REACH_PX = 56;
const LOOP_REACH_FOCUS_PX = 76;
// Routes of other districts while one is selected: lighter, but still readable.
const FADED_OPACITY = 0.45;
const SAMPLES = 32;

const rotate = ([x, y], a) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];

/**
 * A cubic Bézier from warehouse to district. Every route bends to the same side of its
 * direction of travel, so routes leaving one warehouse fan out instead of crossing,
 * and a route never runs straight through the markers it passes. Very short routes
 * (a warehouse supplying its own district) become a loop beside the marker.
 */
function routeGeometry(map, from, to, zoom, emphasised = false) {
  const a = map.project(from, zoom);
  const b = map.project(to, zoom);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const u = len > 4 ? [dx / len, dy / len] : [0, -1];
  const isLoop = len < SHORT_ROUTE_PX;
  const reach = isLoop ? (emphasised ? LOOP_REACH_FOCUS_PX : LOOP_REACH_PX) : len / 3;
  let angle = isLoop ? LOOP_ANGLE : ARC_ANGLE;
  // A loop bulges towards (u.y, -u.x). Keep it on the left of the warehouse, away from
  // the warehouse's name label, by mirroring it when it would bulge right.
  if (isLoop && u[1] > 0) angle = -angle;
  const d1 = rotate(u, -angle);
  const d2 = rotate(u, angle);
  const p0 = [a.x, a.y];
  const p1 = [a.x + reach * d1[0], a.y + reach * d1[1]];
  const p2 = [b.x - reach * d2[0], b.y - reach * d2[1]];
  const p3 = [b.x, b.y];

  const at = (t) => {
    const m = 1 - t;
    const w = [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t];
    return [0, 1].map((i) => w[0] * p0[i] + w[1] * p1[i] + w[2] * p2[i] + w[3] * p3[i]);
  };
  const tangent = (t) => {
    const m = 1 - t;
    return [0, 1].map(
      (i) => 3 * m * m * (p1[i] - p0[i]) + 6 * m * t * (p2[i] - p1[i]) + 3 * t * t * (p3[i] - p2[i])
    );
  };

  const latlngs = [];
  for (let i = 0; i <= SAMPLES; i++) latlngs.push(map.unproject(at(i / SAMPLES), zoom));
  const [tx, ty] = tangent(0.5);
  return {
    latlngs,
    arrowAt: map.unproject(at(0.5), zoom),
    // Screen y points down, so this is the clockwise angle CSS rotate() expects.
    arrowAngle: Math.round((Math.atan2(ty, tx) * 180) / Math.PI),
  };
}

const arrowIcons = new Map();
function arrowIcon(angle, strong, faded) {
  const key = `${angle}|${strong}|${faded}`;
  if (!arrowIcons.has(key)) {
    const size = strong ? 15 : 12;
    arrowIcons.set(
      key,
      L.divIcon({
        className: "route-arrow",
        html:
          `<svg width="${size}" height="${size}" viewBox="0 0 10 10" ` +
          `style="transform: rotate(${angle}deg); opacity: ${faded ? FADED_OPACITY : 1}">` +
          `<path d="M1.2 1.2 L9 5 L1.2 8.8 L3.2 5 Z" fill="${strong ? ROUTE_COLOR_STRONG : ROUTE_COLOR}" ` +
          `stroke="#fff" stroke-width="1" stroke-linejoin="round"/></svg>`,
        iconSize: [size, size],
        iconAnchor: [size / 2, size / 2],
      })
    );
  }
  return arrowIcons.get(key);
}

const fmt = (v) => Math.round(v).toLocaleString();

/**
 * The optimized plan's shipments as thin curved lines with direction arrows. Hover a
 * route for a summary; click it for source, destination, quantity, cost and distance.
 *
 * `routes` items: { key, warehouse, district, quantity, km, cost, from, to }.
 */
export default function RouteLayer({ routes, focusDistrict = null }) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  const [hovered, setHovered] = useState(null);
  const [selected, setSelected] = useState(null);
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });

  const shapes = useMemo(
    () => routes.map((r) => ({ ...r, ...routeGeometry(map, r.from, r.to, zoom, r.district === focusDistrict) })),
    [routes, map, zoom, focusDistrict]
  );

  const styled = shapes
    .map((r) => {
      const strong = r.key === hovered || r.key === selected || (focusDistrict != null && r.district === focusDistrict);
      const faded = !strong && focusDistrict != null;
      return { ...r, strong, faded };
    })
    // Emphasised routes last, so they draw on top.
    .sort((a, b) => a.strong - b.strong);

  return (
    <>
      <Pane name="routes" style={{ zIndex: 450 }}>
        {styled.map((r) => (
          <Fragment key={r.key}>
            {/* White casing keeps a thin line readable over dark district shading. */}
            <Polyline
              positions={r.latlngs}
              interactive={false}
              pathOptions={{ color: "#ffffff", weight: r.strong ? 6 : 4, opacity: r.faded ? FADED_OPACITY * 0.8 : 0.8 }}
            />
            <Polyline
              positions={r.latlngs}
              interactive={false}
              pathOptions={{
                color: r.strong ? ROUTE_COLOR_STRONG : ROUTE_COLOR,
                weight: r.strong ? 3 : 1.8,
                opacity: r.faded ? FADED_OPACITY : 1,
              }}
            />
          </Fragment>
        ))}
      </Pane>
      <Pane name="route-arrows" style={{ zIndex: 460 }}>
        {styled.map((r) => (
          <Marker
            key={r.key}
            position={r.arrowAt}
            interactive={false}
            keyboard={false}
            icon={arrowIcon(r.arrowAngle, r.strong, r.faded)}
          />
        ))}
      </Pane>
      {/* Invisible wide lines on top: an easy hover/click target for a thin route. */}
      <Pane name="route-hits" style={{ zIndex: 470 }}>
        {styled.map((r) => (
          <Polyline
            key={r.key}
            positions={r.latlngs}
            pathOptions={{ color: "#000000", weight: 14, opacity: 0 }}
            eventHandlers={{
              mouseover: () => setHovered(r.key),
              mouseout: () => setHovered((k) => (k === r.key ? null : k)),
              popupopen: () => setSelected(r.key),
              popupclose: () => setSelected((k) => (k === r.key ? null : k)),
            }}
          >
            {/* Overlays would otherwise inherit this low pane and open under the markers. */}
            {r.key !== selected && (
              <Tooltip sticky pane="tooltipPane">
                {r.warehouse} &rarr; {r.district} · {fmt(r.quantity)} t
              </Tooltip>
            )}
            <Popup pane="popupPane">
              <div className="route-popup">
                <div className="route-popup-title">
                  {r.warehouse} &rarr; {r.district}
                </div>
                <table>
                  <tbody>
                    <tr>
                      <th>Source warehouse</th>
                      <td>{r.warehouse} (FCI)</td>
                    </tr>
                    <tr>
                      <th>Destination district</th>
                      <td>{r.district}</td>
                    </tr>
                    <tr>
                      <th>Grain quantity</th>
                      <td>{fmt(r.quantity)} t</td>
                    </tr>
                    <tr>
                      <th>Transportation cost</th>
                      <td>{r.cost != null ? `₹${fmt(r.cost)}` : "Not available"}</td>
                    </tr>
                    <tr>
                      <th>Distance</th>
                      <td>{r.km != null ? `${r.km} km` : "Not available"}</td>
                    </tr>
                  </tbody>
                </table>
                <div className="route-popup-note">
                  {r.cost != null && r.quantity > 0 &&
                    `₹${(r.cost / r.quantity).toLocaleString(undefined, { maximumFractionDigits: 2 })} per tonne · `}
                  {r.district === r.warehouse ? "local delivery" : "shipment"} in the optimized plan
                </div>
              </div>
            </Popup>
          </Polyline>
        ))}
      </Pane>
    </>
  );
}
