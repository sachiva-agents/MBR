import { useState } from "react";
import { FiRefreshCw } from "react-icons/fi";

export default function DashboardHeader({ badge, title, description, loading, error, onRefresh, controls }) {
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
    <header className="role-hero rounded-3xl bg-gradient-to-r from-blue-950 via-blue-800 to-blue-500 p-4 text-white shadow-lg sm:px-6 sm:py-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1 basis-64">
          <p className="inline-flex rounded-full bg-white/10 px-3 py-1 text-[11px] font-bold uppercase tracking-widest text-blue-100">{badge}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-white sm:text-3xl">{title}</h1>
          <p className="mt-1 text-sm text-blue-50">{description}</p>
        </div>
        <div className="relative flex flex-wrap items-center gap-2">{controls}
        <button type="button" onClick={refresh} disabled={loading || refreshing}
          className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-blue-900 hover:bg-blue-50 disabled:opacity-60">
          <FiRefreshCw aria-hidden className={loading || refreshing ? "animate-spin" : ""} />
          {loading || refreshing ? "Refreshing" : "Refresh"}
        </button>
        </div>
      </div>
      {error && <p role="alert" className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-950">{error}</p>}
    </header>
  );
}
