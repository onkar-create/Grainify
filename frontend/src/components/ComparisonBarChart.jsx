import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";

export const BEFORE_COLOR = "#94a3b8";
export const AFTER_COLOR = "#2563eb";

/**
 * One before/after pair as two bars. Compact: the card above it carries the legend
 * (grey = before, blue = after) and the exact figures are in the results table, so
 * the chart only has to show the size of the change.
 */
export default function ComparisonBarChart({ baselineValue, optimizedValue, valueFormatter, height = 180 }) {
  const data = [
    { name: "Before", value: baselineValue, fill: BEFORE_COLOR },
    { name: "After", value: optimizedValue, fill: AFTER_COLOR },
  ];

  return (
    <ResponsiveContainer width="100%" height={height}>
      <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e7e2d6" vertical={false} />
        <XAxis dataKey="name" tick={{ fontSize: 12 }} interval={0} />
        <YAxis tick={{ fontSize: 11 }} tickFormatter={valueFormatter} width={76} />
        <Tooltip formatter={(v) => valueFormatter(v)} />
        <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={56} />
      </BarChart>
    </ResponsiveContainer>
  );
}
