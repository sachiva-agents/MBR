const colors = { Occupied:"#2563eb", Available:"#059669", Cleaning:"#d97706", Maintenance:"#e11d48" };

export default function RoomOccupancyChart({rows}) {
  const data = Array.isArray(rows) ? rows : [];
  const total = data.reduce((sum, item) => sum + Number(item.value), 0);
  if (!total) return <p className="mt-4 text-sm text-slate-500">No room data available</p>;
  const occupied = Number(data.find(item => item.name === "Occupied")?.value || 0);
  let end = 0;
  const stops = data.map(({name,value}) => {
    const start = end;
    end += Number(value) * 100 / total;
    return (colors[name] || "#94a3b8") + " " + start + "% " + end + "%";
  });
  return <div className="desk-occupancy">
    <div className="grid aspect-square w-full max-w-36 place-items-center justify-self-center rounded-full p-3"
      style={{background:"conic-gradient("+stops.join(",")+")"}}>
      <div className="flex h-full w-full flex-col items-center justify-center rounded-full bg-white text-center">
        <strong className="text-2xl text-slate-900">{Math.round(occupied * 100 / total)}%</strong>
        <span className="text-xs text-slate-600">Occupied</span>
      </div>
    </div>
    <dl className="divide-y divide-slate-100">
      {data.map(({name,value}) => (
        <div key={name} className="flex items-center justify-between gap-2 py-2 text-sm">
          <dt className="flex items-center gap-2 text-slate-700">
            <span className="h-2 w-2 rounded-full" style={{background:colors[name] || "#94a3b8"}}/>{name}
          </dt>
          <dd className="font-semibold tabular-nums">{value}</dd>
        </div>
      ))}
      <div className="flex justify-between py-2 text-sm font-bold"><dt>Total rooms</dt><dd>{total}</dd></div>
    </dl>
  </div>;
}
