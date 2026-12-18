import { AreaChart, Area, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from "recharts";

const currency = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2, minimumFractionDigits: 0 });

export default function TrendChart({title, data, summary, note, color, id}) {
  return <>
    <h2 className="desk-heading">{title}</h2>
    {data.length ? <>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2">
        <strong className="text-xl tabular-nums text-slate-900">{currency.format(summary)}</strong>
        <span className="text-xs text-slate-600">{note}</span>
      </div>
      <div className="mt-3 h-40 min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{top:10,left:14,right:14,bottom:0}}>
            <defs>
              <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.25}/>
                <stop offset="100%" stopColor={color} stopOpacity={0.02}/>
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="#e2e8f0" strokeDasharray="4 4"/>
            <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{fontSize:11,fill:"#475569"}} tickMargin={10} interval="preserveStartEnd"/>
            <Tooltip formatter={value => [currency.format(value),title]} />
            <Area dataKey="amount" type="monotone" stroke={color} strokeWidth={2.5}
              dot={{r:3,fill:color,stroke:"white"}} fill={"url(#"+id+")"} isAnimationActive={false}/>
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </> : <p className="mt-4 text-sm text-slate-500">No data available</p>}
  </>;
}
