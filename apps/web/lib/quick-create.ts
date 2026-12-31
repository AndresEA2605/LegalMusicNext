"use client";

import { useEffect, useState } from "react";

export const quickCreateTargets = [
  { kind: "contracts", href: "/contracts?quick=1", icon: "▤", label: "Contrato rápido", hint: "Obra + persona + cobro automático" },
  { kind: "works", href: "/works?quick=1", icon: "♫", label: "Obra rápida", hint: "Título y reparto al 100 % listo" },
  { kind: "people", href: "/people?quick=1", icon: "◉", label: "Persona rápida", hint: "Nombre y roles en un paso" },
  { kind: "events", href: "/events?quick=1", icon: "▦", label: "Evento rápido", hint: "Nombre y fecha, hoy por defecto" },
] as const;

/**
 * Consumes `?quick=1` once per navigation so any workflow can open its fast path
 * from the global quick-create launcher without duplicating query parsing.
 */
export function useQuickCreateRequest(active: boolean): boolean {
  const [requested, setRequested] = useState(false);

  useEffect(() => {
    if (!active) return;
    let shouldOpen = false;
    try {
      const url = new URL(window.location.href);
      shouldOpen = url.searchParams.get("quick") === "1";
      if (shouldOpen) {
        url.searchParams.delete("quick");
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      }
    } catch {
      shouldOpen = false;
    }
    setRequested(shouldOpen);
  }, [active]);

  return requested;
}
