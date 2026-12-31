"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Unhandled route error:", error);
  }, [error]);

  return (
    <div className="content module-content">
      <div className="welcome-row">
        <div>
          <p className="eyebrow">INTERRUPCIÓN INESPERADA</p>
          <h1>Algo salió mal<span className="period">.</span></h1>
          <p className="subheading">Ocurrió un error al cargar esta vista. Tus datos siguen seguros.</p>
        </div>
      </div>
      <section className="dashboard-state" role="alert">
        <p>No pudimos completar esta acción. Puedes reintentar o volver al inicio.</p>
        <div className="record-actions">
          <button className="primary-button" type="button" onClick={() => reset()}>Reintentar</button>
          <Link className="secondary-button" href="/">Ir al inicio</Link>
        </div>
      </section>
    </div>
  );
}
