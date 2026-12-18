import TrendChart from "./TrendChart";

export default function MonthlyRevenueChart({rows}) {
  const data = (Array.isArray(rows) ? rows : []).map(row => ({
    name: row.name, amount: Number(row.Online || 0) + Number(row.Offline || 0),
  }));
  const current = data.at(-1)?.amount || 0;
  const previous = data.at(-2)?.amount || 0;
  const change = previous ? ((current - previous) * 100 / previous).toFixed(1) : null;
  return <TrendChart title="Monthly revenue" data={data} summary={current}
    note={change == null ? "This month" : (change > 0 ? "+" : "") + change + "% vs last month"}
    color="#2563eb" id="monthlyRevenueFill" />;
}
