"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { formatDate, formatMoney } from "../lib/formatting";
import { parseDashboardSnapshot, type DashboardSnapshot } from "../lib/dashboard-data";
import { useStudio } from "./studio-context";
import { LoadingState } from "./loading-state";

function statusLabel(status: string) {
  return ({
    borrador: "Borrador",
    firmado: "Firmado",
    en_ejecucion: "En curso",
    completado: "Completado",
    cancelado: "Cancelado",
  } as Record<string, string>)[status] ?? status;
}

export function Dashboard() {
  const { activeStudio, userId } = useStudio();
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [payableFormOpen, setPayableFormOpen] = useState(false);
  const [payableSaving, setPayableSaving] = useState(false);
  const [payableDraft, setPayableDraft] = useState({ payee: "", concept: "", amount: "", currency: "COP", dueDate: "" });
  const requestId = useRef(0);
  const canManagePayables = Boolean(activeStudio && ["owner", "admin", "finance"].includes(activeStudio.role));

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
        setError(errorMessage(loadError, "No se pudo cargar el resumen del estudio."));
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
  const receivableLabel = !snapshot?.accountsReceivableByCurrency.length
    ? formatMoney(0, "COP")
    : snapshot.accountsReceivableByCurrency.map((entry) => formatMoney(entry.amountMinor, entry.currency)).join(" · ");
  const payableLabel = !snapshot?.accountsPayableAvailable
    ? "Actualización pendiente"
    : !snapshot.accountsPayableByCurrency.length
    ? formatMoney(0, "COP")
    : snapshot.accountsPayableByCurrency.map((entry) => formatMoney(entry.amountMinor, entry.currency)).join(" · ");
  const summaryValue = (value: number | undefined) => loading ? "…" : error || value === undefined ? "—" : String(value);

  async function addPayable(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeStudio || !userId || !canManagePayables) return;
    const parsedAmount = Number(payableDraft.amount.replace(",", "."));
    const amountMinor = Math.round(parsedAmount * 100);
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
      setError("Indica un valor válido mayor que cero para la cuenta por pagar.");
      return;
    }
    setPayableSaving(true);
    setError(null);
    setNotice(null);
    try {
      const { error: insertError } = await createClient().from("accounts_payable").insert({
        studio_id: activeStudio.id,
        payee: payableDraft.payee.trim(),
        concept: payableDraft.concept.trim(),
        amount_minor: amountMinor,
        currency: payableDraft.currency,
        due_date: payableDraft.dueDate,
        created_by: userId,
      });
      if (insertError) throw insertError;
      setPayableDraft({ payee: "", concept: "", amount: "", currency: "COP", dueDate: "" });
      setPayableFormOpen(false);
      setNotice("Cuenta por pagar agregada.");
      await loadDashboard();
    } catch (saveError) {
      setError(errorMessage(saveError, "No se pudo guardar la cuenta por pagar."));
    } finally {
      setPayableSaving(false);
    }
  }

  async function markPayablePaid(payable: DashboardSnapshot["upcomingPayables"][number]) {
    if (!activeStudio || !canManagePayables) return;
    setError(null);
    setNotice(null);
    try {
      const { data, error: updateError } = await createClient().from("accounts_payable")
        .update({ status: "paid", paid_at: new Date().toISOString() })
        .eq("studio_id", activeStudio.id)
        .eq("id", payable.id)
        .eq("status", "pending")
        .select("id")
        .maybeSingle();
      if (updateError) throw updateError;
      if (!data) throw new Error("No se pudo marcar como pagada. Puede que ya se haya actualizado.");
      setNotice("Cuenta marcada como pagada.");
      await loadDashboard();
    } catch (updateError) {
      setError(errorMessage(updateError, "No se pudo marcar como pagada."));
    }
  }

  return (
    <div className="content dashboard-content">
      <div className="welcome-row">
        <div><p className="eyebrow">PANEL DEL ESTUDIO</p><h1>Hola, {activeStudio?.name ?? "tu estudio"}<span className="period">.</span></h1><p className="subheading">Aquí tienes el estado de tus finanzas, agenda y actividad.</p></div>
        <button className="secondary-button dashboard-refresh" type="button" onClick={() => void loadDashboard()} disabled={loading} aria-label={loading ? "Actualizando dashboard" : "Actualizar dashboard"}><span aria-hidden="true">↻</span>{loading ? "Actualizando…" : "Actualizar"}</button>
      </div>

      <nav className="quick-actions" aria-label="Accesos rápidos">
        <Link href="/contracts"><span aria-hidden="true">▤</span><b>Contratos</b><small>Acuerdos y cobros</small><i aria-hidden="true">↗</i></Link>
        <Link href="/works"><span aria-hidden="true">♫</span><b>Obras</b><small>Catálogo musical</small><i aria-hidden="true">↗</i></Link>
        <Link href="/people"><span aria-hidden="true">◉</span><b>Artistas</b><small>Directorio y equipo</small><i aria-hidden="true">↗</i></Link>
        <Link href="/events"><span aria-hidden="true">▦</span><b>Eventos</b><small>Producción y fechas</small><i aria-hidden="true">↗</i></Link>
        <Link href="/calendar"><span aria-hidden="true">◷</span><b>Calendario</b><small>Agenda mensual</small><i aria-hidden="true">↗</i></Link>
      </nav>

      <section className="summary-card" aria-label="Resumen de cuentas por cobrar y por pagar" aria-busy={loading}>
        <div className="summary-heading"><span>RESUMEN FINANCIERO</span><span className="live-dot"><i /> <span>{loading ? "CARGANDO" : error ? "ERROR" : "DATOS DEL ESTUDIO"}</span></span></div>
        <div className="summary-values">
          <div><small>Cuentas por cobrar</small><strong>{loading ? "…" : error ? "—" : receivableLabel}</strong></div>
          <span className="summary-divider" />
          <div className="amount-due"><small>Cuentas por pagar</small><strong>{loading ? "…" : error ? "—" : payableLabel}</strong></div>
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
      {notice && <p className="form-success" role="status">{notice}</p>}
      {loading && <LoadingState label="Cargando el resumen del estudio…" rows={4} />}
      {!loading && !error && snapshot && <>
        <div className="dashboard-priorities">
          <section className="priority-panel" aria-labelledby="payments-heading">
            <div className="section-heading"><div><h2 id="payments-heading">Cuentas por cobrar</h2><p>Cuotas de contratos pendientes</p></div><Link href="/contracts">Ver contratos <span>↗</span></Link></div>
            {snapshot.upcomingPayments.length > 0
              ? <ul className="payment-priority-list">{snapshot.upcomingPayments.map((payment) => <li key={payment.id}>
                <Link href="/contracts" aria-label={`Ver contrato ${payment.title}`}>
                  <span className={`payment-priority-icon ${payment.status === "overdue" ? "overdue" : ""}`} aria-hidden="true">{payment.status === "overdue" ? "!" : "◷"}</span>
                  <span className="payment-priority-copy"><b>{payment.title}</b><small>{payment.concept} · {payment.status === "overdue" ? "Vencido" : `Vence ${formatDate(payment.dueDate)}`}</small></span>
                  <strong>{formatMoney(payment.amountMinor, payment.currency)}</strong>
                </Link>
              </li>)}</ul>
              : <div className="priority-empty"><b>Sin cuentas por cobrar</b><span>Las cuotas pendientes de tus contratos aparecerán aquí.</span></div>}
          </section>

          <section className="priority-panel payable-priority" aria-labelledby="payables-heading">
            <div className="section-heading"><div><h2 id="payables-heading">Cuentas por pagar</h2><p>Compromisos pendientes del estudio</p></div>
              {canManagePayables && snapshot.accountsPayableAvailable && <button className="text-button" type="button" onClick={() => setPayableFormOpen((open) => !open)}>{payableFormOpen ? "Cancelar" : "＋ Agregar"}</button>}
            </div>
            {payableFormOpen && <form className="payable-form" onSubmit={(event) => void addPayable(event)}>
              <label>Persona o proveedor<input required maxLength={180} value={payableDraft.payee} onChange={(event) => setPayableDraft((current) => ({ ...current, payee: event.target.value }))} /></label>
              <label>Concepto<input required maxLength={240} value={payableDraft.concept} onChange={(event) => setPayableDraft((current) => ({ ...current, concept: event.target.value }))} /></label>
              <div className="payable-form-row">
                <label>Valor<input required type="number" min="0.01" step="0.01" inputMode="decimal" value={payableDraft.amount} onChange={(event) => setPayableDraft((current) => ({ ...current, amount: event.target.value }))} /></label>
                <label>Moneda<select value={payableDraft.currency} onChange={(event) => setPayableDraft((current) => ({ ...current, currency: event.target.value }))}><option value="COP">COP</option><option value="USD">USD</option><option value="EUR">EUR</option><option value="MXN">MXN</option></select></label>
              </div>
              <label>Fecha de vencimiento<input required type="date" value={payableDraft.dueDate} onChange={(event) => setPayableDraft((current) => ({ ...current, dueDate: event.target.value }))} /></label>
              <button className="primary-button" type="submit" disabled={payableSaving}>{payableSaving ? "Guardando…" : "Agregar cuenta"}</button>
            </form>}
            {snapshot.upcomingPayables.length > 0
              ? <ul className="payment-priority-list payable-list">{snapshot.upcomingPayables.map((payable) => <li key={payable.id}>
                <div className="payable-row">
                  <span className={`payment-priority-icon ${payable.status === "overdue" ? "overdue" : ""}`} aria-hidden="true">{payable.status === "overdue" ? "!" : "◷"}</span>
                  <span className="payment-priority-copy"><b>{payable.payee}</b><small>{payable.concept} · {payable.status === "overdue" ? "Vencida" : `Vence ${formatDate(payable.dueDate)}`}</small></span>
                  <strong>{formatMoney(payable.amountMinor, payable.currency)}</strong>
                </div>
                {canManagePayables && <button className="text-button payable-paid" type="button" onClick={() => void markPayablePaid(payable)}>Marcar pagada</button>}
              </li>)}</ul>
              : <div className="priority-empty"><b>{snapshot.accountsPayableAvailable ? "Sin cuentas por pagar" : "Actualización de base de datos pendiente"}</b><span>{snapshot.accountsPayableAvailable ? "Agrega compromisos del estudio para tenerlos en cuenta." : "Las cuentas por pagar estarán disponibles cuando se actualice el esquema de Supabase."}</span></div>}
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

        <section className="overview-section" aria-label="Conteo de registros del estudio">
          <div className="section-heading"><div><h2>Tu estudio en cifras</h2><p>Registros por área</p></div></div>
          <div className="overview-counts" aria-busy={loading}>
            {([
              ["Artistas", counts?.people, "/people"],
              ["Obras", counts?.works, "/works"],
              ["Contratos", counts?.contracts, "/contracts"],
              ["Eventos", counts?.events, "/events"],
              ["Cuentas por pagar", snapshot.accountsPayableAvailable ? counts?.accountsPayable : undefined, "/"],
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
              <div className="contract-main"><div><h3>{contract.title}</h3><p>Valor total <b>{formatMoney(contract.amountMinor, contract.currency)}</b></p></div><Link className="contract-open" href="/contracts" aria-label={`Ver contratos, incluido ${contract.title}`}>↗</Link></div>
              <div className="progress-label"><span>Progreso de cobro</span><b>{progress}%</b></div><div className="progress-track" role="progressbar" aria-label={`Cobrado ${progress} por ciento`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div>
              <div className="contract-foot"><span><small>Cobrado</small><b>{formatMoney(contract.collectedMinor, contract.currency)}</b></span><span><small>Saldo pendiente</small><b>{formatMoney(due, contract.currency)}</b></span><span><small>Próxima cuota</small><b>{contract.nextPaymentDate ? formatDate(contract.nextPaymentDate) : "—"}</b></span></div>
            </article>;
          })}</div>}
      </>}
    </div>
  );
}
