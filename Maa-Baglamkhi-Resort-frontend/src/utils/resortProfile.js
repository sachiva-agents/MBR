import { useEffect, useState } from "react";
import API from "../api";

export const profilePath = "/settings/resort-profile";
export async function loadResortProfile(signal) {
  const { data } = await API.get(profilePath, { signal });
  if (!data?.name || !data?.gstin) throw new Error("Configure Resort Details before printing.");
  return data;
}

export function useResortProfile() {
  const [state, setState] = useState({ resort: null, error: "" });
  useEffect(() => {
    let controller;
    const refresh = () => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      loadResortProfile(signal).then(resort => {
        if (!signal.aborted) setState({ resort, error: "" });
      }).catch(() => {
        if (!signal.aborted) setState({ resort: null, error: "Resort details unavailable. Check the admin settings and reload." });
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
    };
  }, []);
  return state;
}

// Only for interpolating database fields into print-window HTML.
export function printableProfile(profile) {
  return Object.fromEntries(Object.entries(profile).map(([key, value]) => [
    key, String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;"),
  ]));
}
