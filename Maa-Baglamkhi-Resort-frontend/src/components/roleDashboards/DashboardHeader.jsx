import { useState } from "react";
import { FiRefreshCw } from "react-icons/fi";

export default function DashboardHeader({ badge, title, description, loading, error, onRefresh }) {
  const [refreshing, setRefreshing] = useState(false);
  async function refresh() {
    setRefreshing(true);
    try {
      await onRefresh(true);
    } finally {
      setRefreshing(false);
    }
  }
  return (
    <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1 basis-64">
          <p className="text-xs font-semibold uppercase tracking-widest text-blue-700">{badge}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">{title}</h1>
          <p className="mt-2 text-sm text-slate-600">{description}</p>
        </div>
        <button type="button" onClick={refresh} disabled={loading || refreshing}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
          <FiRefreshCw aria-hidden className={loading || refreshing ? "animate-spin" : ""} />
          {loading || refreshing ? "Refreshing" : "Refresh"}
        </button>
      </div>
      {error && <p role="alert" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{error}</p>}
    </header>
  );
}
