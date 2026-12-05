"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { formatDate, formatMoney } from "../lib/formatting";
import { parsePersonalDashboard, parsePersonalPaymentHistory, type PersonalDashboard as PersonalDashboardData, type PersonalPayment } from "../lib/personal-dashboard-data";
import { useStudio } from "./studio-context";
import { LoadingState } from "./loading-state";
import { CollaboratorInvitationList } from "./collaborator-invitations";

export function PersonalDashboard() {
  const { username, refresh, studios, invitations, error: workspaceError } = useStudio();
  const [snapshot, setSnapshot] = useState<PersonalDashboardData | null>(null);
  const [paymentHistory, setPaymentHistory] = useState<PersonalPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const loadDashboard = useCallback(async () => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      const [{ data, error: queryError }, { data: paymentData, error: paymentError }] = await Promise.all([
        supabase.rpc("get_personal_dashboard"),
        supabase.rpc("get_personal_payment_history"),
      ]);
      if (queryError) throw queryError;
      if (paymentError) throw paymentError;
      const result = parsePersonalDashboard(data);
      const payments = parsePersonalPaymentHistory(paymentData);
      if (currentRequest === requestId.current) setSnapshot(result);
      if (currentRequest === requestId.current) setPaymentHistory(payments);
    } catch (loadError) {
      if (currentRequest === requestId.current) {
        setSnapshot(null);
        setPaymentHistory([]);
        setError(errorMessage(loadError, "No se pudo cargar tu resumen personal."));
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
    ["Pagos", paymentHistory.length],
  ] as const;

  function exportPayments() {
    const header = ["Estudio", "Contrato", "Concepto", "Valor", "Moneda", "Fecha prevista", "Estado", "Fecha de pago"];
    const values = paymentHistory.map((payment) => [
      payment.studioName, payment.contractTitle, payment.concept, formatMoney(payment.amountMinor, payment.currency),
      payment.currency, payment.dueDate, payment.status, payment.paidAt ?? "",
    ]);
    const csv = [header, ...values].map((row) => row.map((field) => `"${field.replaceAll('"', '""')}"`).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `mis-pagos-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <div className="content personal-content">
    <div className="welcome-row">
      <div><p className="eyebrow">TU ESPACIO PERSONAL</p><h1>Mi trabajo<span className="period">.</span></h1><p className="subheading">Tu participación en los estudios que te han invitado{username ? ` · @${username}` : ""}.</p></div>
      <div className="personal-dashboard-actions"><Link className="secondary-button" href="/my-profile">Mi perfil</Link><button className="secondary-button" type="button" onClick={() => void refreshWorkspace()} disabled={loading}>Actualizar</button></div>
    </div>

    {workspaceError && <section className="dashboard-state" role="alert"><p>{workspaceError}</p><button className="secondary-button" type="button" onClick={() => void refreshWorkspace()}>Revisar de nuevo</button></section>}
    {loading && <LoadingState label="Cargando tu información personal…" rows={4} />}
    {error && <section className="dashboard-state" role="alert"><p>{error}</p><button className="secondary-button" type="button" onClick={() => void loadDashboard()}>Reintentar</button></section>}
    {!loading && studios.length === 0 && invitations.length > 0 && <section className="personal-section collaborator-invitations-first">
      <div className="section-heading"><div><p className="eyebrow">INVITACIONES A ESTUDIOS</p><h2>{invitations.length ? "Revisa quién te invita" : "Aún no tienes invitaciones"}</h2><p>Al aceptar, el estudio y las obras asociadas aparecerán en tu espacio personal.</p></div></div>
      <CollaboratorInvitationList onAccepted={() => void loadDashboard()} />
    </section>}
    {!loading && !error && snapshot && <>
      <section className="personal-summary" aria-label="Resumen personal">
        {summary.map(([label, count]) => <div className="overview-count" key={label}><span>{label}</span><strong>{count}</strong></div>)}
      </section>

      {snapshot.studios.length > 0 && <section className="personal-section">
        <div className="section-heading"><div><h2>Mis estudios</h2><p>Estudios donde tu perfil está vinculado como colaborador</p></div></div>
        <div className="personal-list">{snapshot.studios.map((studio) => <article className="personal-item" key={studio.studioId}>
          <div><b>{studio.studioName}</b><small>Perfil asociado: {studio.personName}</small></div>
          <span className="artist-connection-state">Colaborador</span>
        </article>)}</div>
      </section>}

      {snapshot.studios.length === 0 && invitations.length === 0 && <section className="personal-empty">
        <span className="module-icon" aria-hidden="true">◉</span>
        <h2>Tu espacio está listo</h2>
        <p>Cuando un estudio te invite con <b>{username ? `@${username}` : "tu nombre de usuario"}</b> y asocie tu perfil, tus obras, contratos y eventos aparecerán aquí.</p>
      </section>}

      {paymentHistory.length > 0 && <section className="priority-panel personal-panel">
        <div className="section-heading"><div><h2>Mis pagos</h2><p>Pagos pendientes, vencidos y recibidos</p></div><button className="secondary-button" type="button" onClick={exportPayments}>Descargar CSV</button></div>
        <ul className="payment-priority-list">{paymentHistory.map((payment, index) => <li key={`${payment.studioName}-${payment.contractTitle}-${payment.dueDate}-${index}`}>
          <div className="personal-row">
            <span className={`payment-priority-icon ${payment.status === "overdue" ? "overdue" : ""}`} aria-hidden="true">{payment.status === "paid" ? "✓" : payment.status === "overdue" ? "!" : "◷"}</span>
            <span className="payment-priority-copy"><b>{payment.concept}</b><small>{payment.contractTitle} · {payment.studioName} · {payment.status === "paid" ? `Pagado${payment.paidAt ? ` ${formatDate(payment.paidAt, true)}` : ""}` : payment.status === "overdue" ? "Vencido" : `Vence ${formatDate(payment.dueDate, true)}`}</small></span>
            <strong>{formatMoney(payment.amountMinor, payment.currency)}</strong>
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
          <div className="personal-contract-meta">{contract.amountMinor !== null && contract.currency && <strong>{formatMoney(contract.amountMinor, contract.currency)}</strong>}{contract.startDate && <small>{formatDate(contract.startDate, true)}{contract.endDate ? ` – ${formatDate(contract.endDate, true)}` : ""}</small>}</div>
        </article>)}</div>}
      </section>

      <section className="personal-section">
        <div className="section-heading"><div><h2>Mis eventos</h2><p>Fechas de eventos vinculados a tu perfil</p></div></div>
        {snapshot.events.length === 0 ? <p className="personal-muted">Aún no tienes eventos asociados.</p> : <div className="personal-list">{snapshot.events.map((event, index) => <article className="personal-item" key={`${event.studioName}-${event.name}-${event.eventDate}-${index}`}>
          <div><b>{event.name}</b><small>{event.studioName}{event.venue ? ` · ${event.venue}` : ""}</small></div>
          <div className="personal-contract-meta"><strong>{formatDate(event.eventDate, true)}</strong>{event.showTime && <small>{event.showTime.slice(0, 5)}</small>}</div>
        </article>)}</div>}
      </section>
    </>}
  </div>;
}
