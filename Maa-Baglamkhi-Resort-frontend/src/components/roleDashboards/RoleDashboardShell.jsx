import DashboardHeader from "./DashboardHeader";
import { Link } from "react-router-dom";
import { FaArrowRight } from "react-icons/fa";

const iconBgMap = {
  cyan: "bg-gradient-to-br from-cyan-500 to-sky-500",
  emerald: "bg-gradient-to-br from-emerald-500 to-teal-500",
  amber: "bg-gradient-to-br from-amber-500 to-orange-500",
  rose: "bg-gradient-to-br from-rose-500 to-pink-500",
  violet: "bg-gradient-to-br from-violet-500 to-fuchsia-500",
  slate: "bg-gradient-to-br from-slate-800 to-slate-600",
};

const statusBadgeColor = (status) => {
  const s = String(status || "").toLowerCase();
  if (s.includes("partial")) return "bg-cyan-100 text-cyan-800";
  if (s.includes("unpaid")) return "bg-amber-100 text-amber-800";
  if (s.includes("confirmed") || s.includes("checked") || s.includes("completed") || s.includes("paid"))
    return "bg-emerald-100 text-emerald-700 border border-emerald-200";
  if (s.includes("pending") || s.includes("processing"))
    return "bg-amber-100 text-amber-700 border border-amber-200";
  if (s.includes("cancel") || s.includes("failed") || s.includes("overdue"))
    return "bg-rose-100 text-rose-700 border border-rose-200";
  if (s.includes("checkout") || s.includes("check-out") || s.includes("partial"))
    return "bg-cyan-100 text-cyan-700 border border-cyan-200";
  if (s.includes("high") || s.includes("urgent"))
    return "bg-red-100 text-red-700 border border-red-200";
  if (s.includes("medium"))
    return "bg-blue-100 text-blue-700 border border-blue-200";
  if (s.includes("low"))
    return "bg-slate-100 text-slate-600 border border-slate-200";
  return "bg-slate-100 text-slate-600 border border-slate-200";
};

const fallback = "--";

function TileIcon({item}) {
  const Icon = item.icon;
  return Icon ? <span className={`role-icon ${iconBgMap[item.tone] || iconBgMap.cyan}`}><Icon size={17} /></span> : null;
}

function displayValue(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(T|$)/.test(value)) return value;
  const date = new Date(value.length === 10 ? value + "T00:00:00" : value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("en-GB", {
    day:"2-digit", month:"short", year:"numeric",
    ...(value.length > 10 ? {hour:"2-digit", minute:"2-digit"} : {}),
  });
}

function DataTable({table}) {
  if (!table) return null;
  return <section className="dashboard-card role-table">
    <div className="flex flex-wrap items-center justify-between gap-2 p-4">
      <div>
        {table.eyebrow && <p className="role-caption">{table.eyebrow}</p>}
        <h2 className="desk-heading">{table.title}</h2>
      </div>
      <span className="text-xs text-slate-600">{table.meta || table.rows.length + (table.rows.length === 1 ? " record" : " records")}</span>
    </div>
    {table.rows.length ? <table className="w-full text-left text-sm">
      <thead><tr>{table.columns.map(column => <th key={column.key} scope="col">{column.label}</th>)}</tr></thead>
      <tbody>{table.rows.map((row,i) => <tr key={row.id ?? i}>
        {table.columns.map(column => {
          const value = (column.render ? column.render(row,i) : row[column.key]) ?? fallback;
          return <td key={column.key} data-label={column.label}>
            {column.key === "status" ? <span className={`inline-block capitalize rounded-full px-2 py-1 text-xs font-semibold ${statusBadgeColor(value)}`}>{value}</span> : displayValue(value)}
          </td>;
        })}
      </tr>)}</tbody>
    </table> : <p className="border-t border-slate-100 p-5 text-center text-sm text-slate-500">{table.emptyText || "No records available"}</p>}
  </section>;
}

export default function RoleDashboardShell({stats = [], quickActions = [], insights = [], table, children, ...header}) {
  return <div className="role-dashboard">
    <DashboardHeader {...header} />
    {stats.length > 0 && <section className="role-stats" aria-label="Overview">
      {stats.map(card => <div className="dashboard-card role-stat" key={card.label}>
        <div className="flex items-center justify-between gap-2">
          <p className="role-caption">{card.label}</p>
          <TileIcon item={card} />
        </div>
        <strong className="text-xl tabular-nums text-slate-900">{card.value ?? fallback}</strong>
        {card.note && <p className="role-note">{card.note}</p>}
      </div>)}
    </section>}
    {children}
    {(quickActions.length > 0 || insights.length > 0) && <div className="role-panels">
      {quickActions.length > 0 && <section className="dashboard-card p-4">
        <h2 className="desk-heading mb-3">Quick actions</h2>
        <div className="role-actions">
          {quickActions.map(action => <Link key={action.label} to={action.route}
            className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 transition hover:border-blue-300 hover:bg-blue-50">
            <TileIcon item={action} />
            <div className="flex-1">
              <h3 className="text-sm font-semibold text-slate-900">{action.label}</h3>
              <p className="role-note">{action.helper}</p>
            </div>
            <FaArrowRight size={12} className="shrink-0 text-slate-400" />
          </Link>)}
        </div>
      </section>}
      {insights.length > 0 && <section className="dashboard-card p-4">
        <h2 className="desk-heading mb-2">Operational highlights</h2>
        <dl className="divide-y divide-slate-100">
          {insights.map(item => <div className="role-insight" key={item.label}>
            <dt><span className="text-sm font-semibold text-slate-800">{item.label}</span>
              {item.note && <p className="role-note">{item.note}</p>}</dt>
            <dd className="font-bold text-blue-800 tabular-nums">{item.value ?? fallback}</dd>
          </div>)}
        </dl>
      </section>}
    </div>}
    <DataTable table={table} />
  </div>;
}
