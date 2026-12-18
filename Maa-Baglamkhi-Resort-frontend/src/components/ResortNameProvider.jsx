import { createContext, useContext, useEffect, useState } from "react";
import API from "../api";

const ResortName = createContext("");

export function useResortName() {
  return useContext(ResortName);
}

export function ResortNameProvider({ children }) {
  const [name, setName] = useState("");
  useEffect(() => {
    let controller;
    const refresh = () => {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;
      API.get("/settings/branding", { signal }).then(({ data }) => {
        if (!signal.aborted && data?.name) setName(data.name);
      }).catch(() => {
        // Preserve the last successful name during temporary outages.
      });
    };
    const saved = event => {
      controller?.abort();
      setName(event.detail);
    };
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("resort-name-saved", saved);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
      window.removeEventListener("resort-name-saved", saved);
    };
  }, []);
  useEffect(() => {
    document.title = name || "Resort Management";
  }, [name]);
  return <ResortName.Provider value={name}>{children}</ResortName.Provider>;
}
