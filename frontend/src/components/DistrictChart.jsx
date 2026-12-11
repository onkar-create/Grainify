import { BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid } from "recharts";

const SERIES = {
  demand: { name: "Predicted demand", fill: "#e2e8f0" },
  baseline: { name: "Baseline allocation", fill: "#94a3b8" },
  optimized: { name: "Optimized allocation", fill: "#2563eb" },
  // Demand Forecast view: validated blue/amber pair (CVD- and contrast-safe).
  actual: { name: "Last recorded month", fill: "#2563eb" },
  forecast: { name: "Forecast (scenario)", fill: "#b45309" },
};

const fmtTonnes = (v) => `${Math.round(v).toLocaleString()} t`;

export default function DistrictChart({ data, seriesKeys = ["demand", "baseline", "optimized"], height = 460 }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} barGap={2} margin={{ top: 8, right: 8, left: 8, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e7e2d6" vertical={false} />
        <XAxis dataKey="district" tick={{ fontSize: 10 }} angle={-60} textAnchor="end" interval={0} height={90} />
        <YAxis tick={{ fontSize: 11 }} width={60} />
        <Tooltip itemSorter={null} formatter={(v) => fmtTonnes(v)} />
        {seriesKeys.length > 1 && (
          <Legend verticalAlign="top" itemSorter={null} wrapperStyle={{ fontSize: 12, paddingBottom: 8 }} />
        )}
        {seriesKeys.map((key) => (
          <Bar key={key} dataKey={key} name={SERIES[key].name} fill={SERIES[key].fill} radius={[4, 4, 0, 0]} />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}
