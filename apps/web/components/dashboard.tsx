"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "../lib/supabase/client";
import { parseDashboardSnapshot, type DashboardSnapshot } from "../lib/dashboard-data";
import { useStudio } from "./studio-context";
import { LoadingState } from "./loading-state";

const money = (minor: number, currency: string) =>
  new Intl.NumberFormat("es-CO", { style: "currency", currency, maximumFractionDigits: 0 }).format(minor / 100);

function formatDate(value: string) {
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.valueOf())
    ? value
    : new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short" }).format(date);
}

function statusLabel(status: string) {
  return ({
    borrador: "Borrador",
    firmado: "Firmado",
    en_ejecucion: "En curso",
    completado: "Completado",
    cancelado: "Cancelado",
  } as Record<string, string>)[status] ?? status;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "No se pudo cargar el resumen del estudio.";
}

export function Dashboard() {
  const { activeStudio } = useStudio();
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const loadDashboard = useCallback(async () => {
    if (!activeStudio) return;
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const { data, error: queryError } = await createClient().rpc("get_studio_dashboard", {
        p_studio_id: activeStudio.id,
      });
      if (queryError) throw queryError;
      const result = parseDashboardSnapshot(data);
      if (currentRequest === requestId.current) setSnapshot(result);
    } catch (loadError) {
      if (currentRequest === requestId.current) {
        setSnapshot(null);
        setError(errorText(loadError));
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [activeStudio?.id]);

  useEffect(() => {
    void loadDashboard();
    return () => { requestId.current += 1; };
  }, [loadDashboard]);

  const counts = snapshot?.counts;
  const onboardingSteps = [
    { label: "Agrega la primera persona", description: "Asocia artistas, clientes y equipo a tu estudio.", href: "/people", done: (counts?.people ?? 0) > 0 },
    { label: "Crea el primer contrato", description: "Define participantes, fechas y plan de cobro.", href: "/contracts", done: (counts?.contracts ?? 0) > 0 },
  ];
  const onboardingDone = onboardingSteps.filter((step) => step.done).length;
  const outstandingLabel = !snapshot?.outstandingByCurrency.length
    ? money(0, "COP")
    : snapshot.outstandingByCurrency.map((entry) => money(entry.amountMinor, entry.currency)).join(" · ");
  const summaryValue = (value: number | undefined) => loading ? "…" : error ? "—" : String(value ?? 0);

  return (
    <div className="content">
      <div className="welcome-row">
        <div><p className="eyebrow">PANEL DEL ESTUDIO</p><h1>Tu estudio<span className="period">.</span></h1><p className="subheading">Resumen actualizado de la información de este estudio.</p></div>
        <button className="secondary-button" type="button" onClick={() => void loadDashboard()} disabled={loading}>Actualizar</button>
      </div>

      <section className="summary-card" aria-label="Resumen de contratos activos y saldo por cobrar" aria-busy={loading}>
        <div className="summary-heading"><span>RESUMEN DE CONTRATOS</span><span className="live-dot"><i /> <span>{loading ? "CARGANDO" : error ? "ERROR" : "DATOS DEL ESTUDIO"}</span></span></div>
        <div className="summary-values">
          <div><small>Contratos activos</small><strong>{summaryValue(snapshot?.activeContracts)}</strong></div>
          <span className="summary-divider" />
          <div className="amount-due"><small>Falta por cobrar</small><strong>{loading ? "…" : error ? "—" : outstandingLabel}</strong></div>
        </div>
      </section>

      {!loading && !error && snapshot && onboardingDone < onboardingSteps.length && <section className="onboarding-card" aria-labelledby="onboarding-title">
        <div className="onboarding-heading">
          <div><p className="eyebrow">PUESTA EN MARCHA · PASO {onboardingDone + 1} DE {onboardingSteps.length}</p><h2 id="onboarding-title">Avanza con tu estudio</h2><p>Completa estos dos pasos y tendrás la base lista para operar.</p></div>
          <span className="onboarding-count">{onboardingDone}/{onboardingSteps.length}</span>
        </div>
        <div className="onboarding-progress" role="progressbar" aria-label="Progreso de configuración inicial" aria-valuemin={0} aria-valuemax={onboardingSteps.length} aria-valuenow={onboardingDone}><span style={{ width: `${(onboardingDone / onboardingSteps.length) * 100}%` }} /></div>
        <ol className="onboarding-steps">{onboardingSteps.map((step, index) => <li className={step.done ? "onboarding-step-done" : index === onboardingDone ? "onboarding-step-current" : ""} key={step.label}>
          <span className="onboarding-step-indicator" aria-hidden="true">{step.done ? "✓" : index + 1}</span>
          <span className="onboarding-step-copy"><b>{step.label}</b><small>{step.description}</small></span>
          {!step.done && <Link className="text-link" href={step.href}>{index === onboardingDone ? "Empezar" : "Ir"} <span aria-hidden="true">↗</span></Link>}
        </li>)}</ol>
        <Link className="onboarding-invite" href="/options">Después puedes invitar colaboradores desde Opciones <span aria-hidden="true">↗</span></Link>
      </section>}

      {error && <section className="dashboard-state" role="alert"><p>{error}</p><button className="secondary-button" type="button" onClick={() => void loadDashboard()}>Reintentar</button></section>}
      {loading && <LoadingState label="Cargando el resumen del estudio…" rows={4} />}
      {!loading && !error && snapshot && <>
        <div className="dashboard-priorities">
          <section className="priority-panel" aria-labelledby="payments-heading">
            <div className="section-heading"><div><h2 id="payments-heading">Cobros por atender</h2><p>Vencidos primero, luego los próximos</p></div><Link href="/contracts">Ver contratos <span>↗</span></Link></div>
            {snapshot.upcomingPayments.length > 0
              ? <ul className="payment-priority-list">{snapshot.upcomingPayments.map((payment) => <li key={payment.id}>
                <Link href="/contracts" aria-label={`Ver contrato ${payment.title}`}>
                  <span className={`payment-priority-icon ${payment.status === "overdue" ? "overdue" : ""}`} aria-hidden="true">{payment.status === "overdue" ? "!" : "◷"}</span>
                  <span className="payment-priority-copy"><b>{payment.title}</b><small>{payment.concept} · {payment.status === "overdue" ? "Vencido" : `Vence ${formatDate(payment.dueDate)}`}</small></span>
                  <strong>{money(payment.amountMinor, payment.currency)}</strong>
                </Link>
              </li>)}</ul>
              : <div className="priority-empty"><b>Sin cobros pendientes</b><span>Cuando haya cuotas por cobrar aparecerán aquí.</span></div>}
          </section>

          <section className="priority-panel agenda-priority" aria-label="Próximo evento">
            <div className="section-heading"><div><h2>Próximo evento</h2><p>Tu siguiente fecha en agenda</p></div><Link href="/events">Ver agenda <span>↗</span></Link></div>
            {snapshot.nextEvent
              ? <Link className="agenda-panel" href="/events">
                <span className="agenda-icon" aria-hidden="true">◷</span>
                <span><small>{formatDate(snapshot.nextEvent.eventDate)}{snapshot.nextEvent.showTime ? ` · ${snapshot.nextEvent.showTime.slice(0, 5)}` : ""}</small>
                  <b>{snapshot.nextEvent.name}</b>{snapshot.nextEvent.venue && <em>{snapshot.nextEvent.venue}</em>}
                </span><span className="agenda-expand" aria-hidden="true">↗</span>
              </Link>
              : <div className="priority-empty"><b>No hay eventos próximos</b><span>Los próximos eventos confirmados aparecerán aquí.</span></div>}
          </section>
        </div>

        <nav className="quick-actions" aria-label="Accesos rápidos"><Link href="/contracts"><span>▤</span>Contratos</Link><Link href="/events"><span>▦</span>Eventos</Link><Link href="/works"><span>♫</span>Obras</Link><Link href="/people"><span>◉</span>Personas</Link></nav>

        <section className="overview-section" aria-label="Conteo de registros del estudio">
          <div className="section-heading"><div><h2>Tu estudio en cifras</h2><p>Registros por área</p></div></div>
          <div className="overview-counts" aria-busy={loading}>
            {([
              ["Personas", counts?.people, "/people"],
              ["Obras", counts?.works, "/works"],
              ["Contratos", counts?.contracts, "/contracts"],
              ["Eventos", counts?.events, "/events"],
              ["Pagos", counts?.payments, "/contracts"],
              ["Riders", counts?.riders, "/events"],
            ] as const).map(([label, count, href]) => <Link className="overview-count" href={href} key={label}>
              <span>{label}</span><strong>{summaryValue(count)}</strong>
            </Link>)}
          </div>
        </section>

        <div className="section-heading" id="contratos"><div><h2>Contratos recientes</h2><p>Actividad y progreso de cobro</p></div><Link href="/contracts">Ver todos <span>↗</span></Link></div>
        {snapshot.contracts.length === 0
          ? <section className="dashboard-state">
            <span className="module-icon" aria-hidden="true">▤</span><h2>Aún no hay contratos</h2>
            <p>Cuando registres el primer contrato, aquí verás su estado y el progreso de cobro.</p>
            <Link className="text-link" href="/contracts">Ver opciones de contratos <span>↗</span></Link>
          </section>
          : <div className="contract-list">{snapshot.contracts.map((contract) => {
            const progress = contract.amountMinor > 0
              ? Math.min(100, Math.round((contract.collectedMinor / contract.amountMinor) * 100))
              : 0;
            const due = Math.max(0, contract.amountMinor - contract.collectedMinor);
            return <article className="contract-card" key={contract.id}>
              <div className="contract-top"><span className="contract-kind">{contract.category}</span><span className="contract-status"><i />{statusLabel(contract.status)}</span></div>
              <div className="contract-main"><div><h3>{contract.title}</h3><p>Valor total <b>{money(contract.amountMinor, contract.currency)}</b></p></div><Link className="contract-open" href="/contracts" aria-label={`Ver contratos, incluido ${contract.title}`}>↗</Link></div>
              <div className="progress-label"><span>Progreso de cobro</span><b>{progress}%</b></div><div className="progress-track" role="progressbar" aria-label={`Cobrado ${progress} por ciento`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div>
              <div className="contract-foot"><span><small>Cobrado</small><b>{money(contract.collectedMinor, contract.currency)}</b></span><span><small>Saldo pendiente</small><b>{money(due, contract.currency)}</b></span><span><small>Próxima cuota</small><b>{contract.nextPaymentDate ? formatDate(contract.nextPaymentDate) : "—"}</b></span></div>
            </article>;
          })}</div>}
      </>}
    </div>
  );
}
