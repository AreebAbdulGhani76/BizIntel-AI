"use client";
import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Panel } from "@/components/kit";
import { AGENT_LABELS, formatNumber, type ChartSpec } from "@/lib/api";
import { cn } from "@/lib/utils";

// Validated categorical order (light surface), assigned by series position, never cycled.
const SERIES_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600"];
const AXIS = { stroke: "#a1a1aa", fontSize: 12, tickLine: false, axisLine: false } as const;
const GRID = "#efeff1";

function prettify(key: string) {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function ChartCard({ chart, className, height = 260 }: { chart: ChartSpec; className?: string; height?: number }) {
  const series = chart.series.slice(0, SERIES_COLORS.length);
  const multi = series.length > 1;
  const manyBars = chart.type === "bar" && chart.data.length > 6;
  const common = { data: chart.data, margin: { top: 8, right: 8, left: 0, bottom: 0 } };
  const tooltip = (
    <Tooltip
      formatter={(v, name) => [formatNumber(v as number), prettify(String(name))]}
      contentStyle={{ borderRadius: 8, border: "1px solid #e7e7ea", boxShadow: "0 4px 12px rgb(24 24 27 / 0.06)", fontSize: 13, padding: "8px 10px" }}
      labelStyle={{ color: "#18181b", fontWeight: 600, marginBottom: 2 }}
      cursor={chart.type === "bar" ? { fill: "#f4f4f5" } : { stroke: "#d4d4d8" }}
    />
  );
  const legend = multi && <Legend iconType={chart.type === "line" ? "plainline" : "circle"} iconSize={10}
    wrapperStyle={{ fontSize: 13, color: "#3f3f46", paddingTop: 8 }} formatter={(v) => prettify(String(v))} />;

  return (
    <Panel className={cn("flex flex-col", className)}>
      <div className="flex items-start justify-between gap-3 px-5 pt-4">
        <div>
          <h3 className="text-sm font-semibold text-ink">{chart.title}</h3>
          <p className="mt-0.5 text-[13px] text-ink-3">Computed by {AGENT_LABELS[chart.agent] ?? chart.agent}</p>
        </div>
      </div>
      <div className="px-3 pt-3 pb-4" style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          {chart.type === "line" ? (
            <LineChart {...common}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey={chart.xKey} {...AXIS} minTickGap={20} tickMargin={8} />
              <YAxis {...AXIS} tickFormatter={formatNumber} width={56} />
              {tooltip}
              {legend}
              {series.map((s, i) => (
                <Line key={s.key} dataKey={s.key} name={s.label} stroke={SERIES_COLORS[i]} strokeWidth={2}
                  dot={false} activeDot={{ r: 4, strokeWidth: 2, stroke: "#fff" }} connectNulls />
              ))}
            </LineChart>
          ) : (
            <BarChart {...common} barCategoryGap="24%">
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey={chart.xKey} {...AXIS} interval={0} tickMargin={8} angle={manyBars ? -25 : 0}
                textAnchor={manyBars ? "end" : "middle"} height={manyBars ? 60 : 30} />
              <YAxis {...AXIS} tickFormatter={formatNumber} width={56} />
              {tooltip}
              {legend}
              {series.map((s, i) => (
                <Bar key={s.key} dataKey={s.key} name={s.label} fill={SERIES_COLORS[i]} radius={[4, 4, 0, 0]} maxBarSize={40} />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}
