import { useEffect, useState } from "react";
import API from "../../api";

export function useWaiters(enabled) {
  const [rows,setRows] = useState([]);
  const [error,setError] = useState("");
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    API.get("/token/waiters").then(({data})=>{
      if (active) setRows(data);
    }).catch(()=>{if(active) setError("Waiter list unavailable. Refresh to retry.")});
    return ()=>{active=false};
  },[enabled]);
  return {rows,error};
}

export function WaiterSelect({roster,value,onChange,disabled,label="Assign waiter"}) {
  return <label className="my-2 block text-xs font-semibold text-slate-700">
    {label}
    <select className="mt-1 w-full min-w-0 rounded-lg border border-slate-300 bg-white p-2 text-sm"
      value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}>
      {value==="legacy" && <option disabled value="legacy">Current assignment</option>}
      <option value="">Unassigned</option>
      {roster.rows.map(w=><option key={w.id} value={w.id}>{w.name} (#{w.id})</option>)}
    </select>
    {roster.error && <span role="alert" className="text-red-700">{roster.error}</span>}
  </label>;
}

export function Handoff({snapshot,actor,roster,refresh}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const unassigned = !snapshot.waiterId && /^(unassigned)?$/i.test(snapshot.waiterName || "");
  async function save(waiterId) {
    setBusy(true);
    setError("");
    try {
      await API.post("/token/"+snapshot.tokenId+"/assign",{waiterId:waiterId || null});
    } catch (e) {
      setError(e.response?.data?.message || "Could not assign the table");
    } finally {
      await refresh();
      setBusy(false);
    }
  }
  return <>
    {actor.isWaiter && unassigned && <button type="button" className="mt-2 rounded-lg bg-blue-700 p-2 text-sm font-semibold text-white" disabled={busy} onClick={()=>save(null)}>Accept table</button>}
    {(actor.isAdmin || actor.isManager) && <WaiterSelect roster={roster} disabled={busy}
      value={unassigned ? "" : roster.rows.some(w=>Number(w.id)===Number(snapshot.waiterId)) ? snapshot.waiterId : "legacy"}
      label={unassigned ? "Assign waiter" : "Reassign waiter"} onChange={save}/>}
    {error && <span role="alert" className="text-xs text-red-700">{error}</span>}
  </>;
}
