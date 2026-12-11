import { LineChart, Line, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid } from "recharts";

// Validated blue/amber pair (CVD- and contrast-safe on white); the forecast is also
// dashed, so it never relies on color alone.
const ACTUAL_COLOR = "#2563eb";
const FORECAST_COLOR = "#b45309";

const fmtTonnes = (v) => `${Math.round(v).toLocaleString()} t`;
const fmtAxis = (v) => (v >= 1000 ? `${Math.round(v / 1000).toLocaleString()}k` : `${Math.round(v)}`);

function fmtMonth(isoDate) {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleString("en-IN", {
    month: "short",
    year: "2-digit",
    timeZone: "UTC",
  });
}

function nextMonth(isoDate) {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Actual monthly demand (history) as a solid line, with the scenario forecast for the
 * next month joined on as a dashed segment ending in a labelled point.
 */
export default function DemandTrendChart({ history, forecast }) {
  if (!history || history.length === 0) return null;

  const rows = history.map((p) => ({ label: fmtMonth(p.date), actual: p.demand }));
  if (forecast != null) {
    rows[rows.length - 1].forecast = rows[rows.length - 1].actual; // join the two lines
    rows.push({ label: fmtMonth(nextMonth(history[history.length - 1].date)), forecast, isForecast: true });
  }
  const lastIndex = rows.length - 1;

  const forecastDot = ({ cx, cy, index }) =>
    index === lastIndex && forecast != null ? (
      <circle key={index} cx={cx} cy={cy} r={5} fill={FORECAST_COLOR} stroke="#fff" strokeWidth={2} />
    ) : (
      <g key={index} />
    );

  const forecastLabel = ({ x, y, index }) =>
    index === lastIndex && forecast != null ? (
      <text key={index} x={x} y={y - 12} textAnchor="end" fontSize={12} fontWeight={700} fill="#23261f">
        {fmtTonnes(forecast)}
      </text>
    ) : (
      <g key={index} />
    );

  return (
    <ResponsiveContainer width="100%" height={300}>
      <LineChart data={rows} margin={{ top: 24, right: 24, left: 8, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e7e2d6" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11 }} interval="preserveStartEnd" minTickGap={16} />
        <YAxis tick={{ fontSize: 11 }} tickFormatter={fmtAxis} width={48} domain={["auto", "auto"]} />
        <Tooltip itemSorter={null} formatter={(v, name) => [fmtTonnes(v), name]} />
        <Legend verticalAlign="top" itemSorter={null} wrapperStyle={{ fontSize: 12, paddingBottom: 8 }} />
        <Line
          type="monotone"
          dataKey="actual"
          name="Actual demand"
          stroke={ACTUAL_COLOR}
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4 }}
          legendType="plainline"
          connectNulls={false}
        />
        {forecast != null && (
          <Line
            type="linear"
            dataKey="forecast"
            name="Forecast (selected scenario)"
            stroke={FORECAST_COLOR}
            strokeWidth={2}
            strokeDasharray="6 4"
            dot={forecastDot}
            label={forecastLabel}
            activeDot={{ r: 5 }}
            legendType="plainline"
            connectNulls={false}
          />
        )}
      </LineChart>
    </ResponsiveContainer>
  );
}
