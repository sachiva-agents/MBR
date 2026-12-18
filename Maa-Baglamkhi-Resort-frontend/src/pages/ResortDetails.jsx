import { useEffect, useState } from "react";
import API from "../api";
import { profilePath } from "../utils/resortProfile";

const fields = [
  ["name", "Resort name", 191],
  ["address", "Street address", 255],
  ["district", "District and PIN code", 255],
  ["phone", "Phone numbers", 30, "tel"],
  ["email", "Email address", 191, "email"],
  ["website", "Website", 255],
  ["gstin", "GSTIN", 15],
];

export default function ResortDetails() {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    API.get(profilePath, {signal: controller.signal}).then(({ data }) => {
      setSaved(data);
      setDraft(data);
    }).catch(() => {
      if (!controller.signal.aborted) setError("Could not load resort details. Reload to try again.");
    });
    return () => controller.abort();
  }, []);

  const stateCode = draft?.gstin?.slice(0, 2) || "";
  const save = async event => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const { data } = await API.put(profilePath, { ...draft, stateCode });
      setSaved(data);
      setDraft(data);
      window.dispatchEvent(new CustomEvent("resort-name-saved", { detail: data.name }));
      setNotice("Resort details saved. Invoices will use these details when opened.");
    } catch (err) {
      setError(err.response?.data?.message || "Unable to save. Your edits are still here.");
    } finally {
      setBusy(false);
    }
  };

  if (!draft) return <p role="status" className="p-6">{error || "Loading resort details..."}</p>;
  const dirty = fields.some(([key]) => draft[key] !== saved[key]);
  const input = "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-slate-900 focus:border-blue-600";
  return (
    <main className="mx-auto max-w-6xl space-y-5 py-3 text-slate-900">
      <div>
        <h1 className="text-2xl font-bold">Resort Details</h1>
        <p className="mt-1 text-slate-600">Manage the business details shown on invoices and receipts.</p>
      </div>
      <div className="grid items-start gap-5 xl:grid-cols-[3fr_2fr]">
        <form onSubmit={save} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
          <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
            {fields.map(([key, label, max, type]) => (
              <label key={key} className={"font-semibold " + (["name","address"].includes(key) ? "sm:col-span-2" : "")}>
                {label}
                <input className={input} name={key} maxLength={max} type={type || "text"} required
                  value={draft[key] ?? ""} onChange={event => {
                    const value = event.target.value;
                    setDraft({ ...draft, [key]: key === "gstin" ? value.toUpperCase() : value });
                    setNotice("");
                    setError("");
                  }} />
              </label>
            ))}
            <label className="font-semibold">State code
              <input readOnly value={stateCode} className={input + " read-only:bg-slate-50"} />
              <span className="text-xs font-normal text-slate-500">From the first two digits of the GSTIN</span>
            </label>
          </fieldset>
          {error && <p role="alert" className="text-rose-700">{error}</p>}
          {notice && <p role="status" className="text-emerald-700">{notice}</p>}
          <div className="flex flex-wrap justify-end gap-3 border-t border-slate-200 pt-4">
            <button type="button" disabled={busy || !dirty} className="rounded-lg border px-4 py-2.5 disabled:opacity-50"
              onClick={() => { setDraft(saved); setError(""); setNotice(""); }}>Discard changes</button>
            <button type="submit" disabled={busy || !dirty} className="rounded-lg bg-blue-700 px-5 py-2.5 font-semibold text-white disabled:opacity-50">
              {busy ? "Saving..." : "Save changes"}
            </button>
          </div>
        </form>
        <aside className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="font-semibold text-slate-600">Invoice preview</h2>
          <div className="mt-4 space-y-2 break-words border-y border-dashed border-slate-300 py-6 text-center text-sm">
            <strong className="text-lg">{draft.name}</strong>
            <p>{draft.address} | {draft.district}</p>
            <p>{draft.phone}</p><p>{draft.email}</p><p>{draft.website}</p>
            <p className="font-semibold">GSTIN: {draft.gstin} | State: {stateCode}</p>
          </div>
        </aside>
      </div>
    </main>
  );
}
