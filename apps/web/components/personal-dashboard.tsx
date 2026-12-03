"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { parsePersonalDashboard, type PersonalDashboard as PersonalDashboardData } from "../lib/personal-dashboard-data";
import { useStudio } from "./studio-context";
import { LoadingState } from "./loading-state";

const money = (minor: number, currency: string) =>
  new Intl.NumberFormat("es-CO", { style: "currency", currency, maximumFractionDigits: 0 }).format(minor / 100);

function dateLabel(value: string) {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.valueOf())
    ? value
    : new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", year: "numeric" }).format(date);
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "No se pudo cargar tu resumen personal.";
}

export function PersonalDashboard() {
  const { username, refresh, error: workspaceError } = useStudio();
  const [snapshot, setSnapshot] = useState<PersonalDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const loadDashboard = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const { data, error: queryError } = await createClient().rpc("get_personal_dashboard");
      if (queryError) throw queryError;
      const result = parsePersonalDashboard(data);
      if (currentRequest === requestId.current) setSnapshot(result);
    } catch (loadError) {
      if (currentRequest === requestId.current) {
        setSnapshot(null);
        setError(errorText(loadError));
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (await refresh(true, true)) await loadDashboard();
  }, [loadDashboard, refresh]);

  useEffect(() => {
    void loadDashboard();
    return () => { requestId.current += 1; };
  }, [loadDashboard]);

  const summary = [
    ["Estudios", snapshot?.studios.length ?? 0],
    ["Obras", snapshot?.works.length ?? 0],
    ["Contratos", snapshot?.contracts.length ?? 0],
    ["Eventos", snapshot?.events.length ?? 0],
  ] as const;

  return <div className="content personal-content">
    <div className="welcome-row">
      <div><p className="eyebrow">TU ESPACIO PERSONAL</p><h1>Mi trabajo<span className="period">.</span></h1><p className="subheading">Tu participación en los estudios que te han invitado{username ? ` · @${username}` : ""}.</p></div>
      <button className="secondary-button" type="button" onClick={() => void refreshWorkspace()} disabled={loading}>Actualizar / revisar invitaciones</button>
    </div>

    {workspaceError && <section className="dashboard-state" role="alert"><p>{workspaceError}</p><button className="secondary-button" type="button" onClick={() => void refreshWorkspace()}>Revisar de nuevo</button></section>}
    {loading && <LoadingState label="Cargando tu información personal…" rows={4} />}
    {error && <section className="dashboard-state" role="alert"><p>{error}</p><button className="secondary-button" type="button" onClick={() => void loadDashboard()}>Reintentar</button></section>}
    {!loading && !error && snapshot && <>
      <section className="personal-summary" aria-label="Resumen personal">
        {summary.map(([label, count]) => <div className="overview-count" key={label}><span>{label}</span><strong>{count}</strong></div>)}
      </section>

      {snapshot.studios.length === 0 && <section className="personal-empty">
        <span className="module-icon" aria-hidden="true">◉</span>
        <h2>Tu espacio está listo</h2>
        <p>Cuando un estudio te invite con <b>{username ? `@${username}` : "tu nombre de usuario"}</b> y asocie tu perfil, tus obras, contratos y eventos aparecerán aquí.</p>
      </section>}

      {snapshot.payments.length > 0 && <section className="priority-panel personal-panel">
        <div className="section-heading"><div><h2>Pagos por atender</h2><p>Solo los pagos vinculados directamente a tus contratos</p></div></div>
        <ul className="payment-priority-list">{snapshot.payments.map((payment, index) => <li key={`${payment.studioName}-${payment.contractTitle}-${payment.dueDate}-${index}`}>
          <div className="personal-row">
            <span className={`payment-priority-icon ${payment.status === "overdue" ? "overdue" : ""}`} aria-hidden="true">{payment.status === "overdue" ? "!" : "◷"}</span>
            <span className="payment-priority-copy"><b>{payment.concept}</b><small>{payment.contractTitle} · {payment.studioName} · {payment.status === "overdue" ? "Vencido" : `Vence ${dateLabel(payment.dueDate)}`}</small></span>
            <strong>{money(payment.amountMinor, payment.currency)}</strong>
          </div>
        </li>)}</ul>
      </section>}

      <section className="personal-section">
        <div className="section-heading"><div><h2>Mis obras</h2><p>Roles y porcentajes asociados a tus participaciones</p></div></div>
        {snapshot.works.length === 0 ? <p className="personal-muted">Aún no tienes obras asociadas.</p> : <div className="personal-list">{snapshot.works.map((work, index) => <article className="personal-item" key={`${work.studioId}-${work.title}-${index}`}>
          <div><b>{work.title}</b><small>{work.studioName} · {work.roles.length ? work.roles.join(", ") : work.status}</small></div>
          <div className="personal-percentages">{[
            ["Composición", work.compositionPercentage],
            ["Letra", work.lyricsPercentage],
            ["Publishing", work.publishingPercentage],
            ["Máster", work.masterPercentage],
          ].filter((entry): entry is [string, number] => entry[1] !== null).map(([label, value]) => <span key={label}>{label} <b>{value}%</b></span>)}</div>
        </article>)}</div>}
      </section>

      <section className="personal-section">
        <div className="section-heading"><div><h2>Mis contratos</h2><p>Acuerdos en los que apareces como contraparte o participante</p></div></div>
        {snapshot.contracts.length === 0 ? <p className="personal-muted">Aún no tienes contratos asociados.</p> : <div className="personal-list">{snapshot.contracts.map((contract, index) => <article className="personal-item" key={`${contract.studioId}-${contract.id}-${index}`}>
          <div><b>{contract.title}</b><small>{contract.studioName} · {contract.myRole} · {contract.status}</small></div>
          <div className="personal-contract-meta">{contract.amountMinor !== null && contract.currency && <strong>{money(contract.amountMinor, contract.currency)}</strong>}{contract.startDate && <small>{dateLabel(contract.startDate)}{contract.endDate ? ` – ${dateLabel(contract.endDate)}` : ""}</small>}</div>
        </article>)}</div>}
      </section>

      <section className="personal-section">
        <div className="section-heading"><div><h2>Mis eventos</h2><p>Fechas de eventos vinculados a tu perfil</p></div></div>
        {snapshot.events.length === 0 ? <p className="personal-muted">Aún no tienes eventos asociados.</p> : <div className="personal-list">{snapshot.events.map((event, index) => <article className="personal-item" key={`${event.studioName}-${event.name}-${event.eventDate}-${index}`}>
          <div><b>{event.name}</b><small>{event.studioName}{event.venue ? ` · ${event.venue}` : ""}</small></div>
          <div className="personal-contract-meta"><strong>{dateLabel(event.eventDate)}</strong>{event.showTime && <small>{event.showTime.slice(0, 5)}</small>}</div>
        </article>)}</div>}
      </section>
    </>}
  </div>;
}
