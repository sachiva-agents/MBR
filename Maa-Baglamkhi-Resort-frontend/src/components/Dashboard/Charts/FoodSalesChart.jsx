import TrendChart from "./TrendChart";

export default function FoodSalesChart({rows}) {
  const data = (Array.isArray(rows) ? rows : []).map(row => ({
    name: row.name, amount: Number(row.value || 0),
  }));
  return <TrendChart title="Food sales" data={data} summary={data.reduce((sum,row) => sum + row.amount, 0)}
    note="Last 7 days" color="#0d9488" id="foodSalesFill" />;
}
