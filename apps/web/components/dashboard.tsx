"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { can, roleLabels, type StudioRole } from "@legalmusic/domain/access";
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

const monthNames = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

type CashflowBucket = {
  key: string;
  label: string;
  fullLabel: string;
  receivableMinor: number;
  receivableCount: number;
  payableMinor: number;
  payableCount: number;
};

function formatCompactMoney(amountMinor: number, currency: string) {
  if (amountMinor <= 0) return "0";
  try {
    return new Intl.NumberFormat("es-CO", {
      style: "currency",
      currency,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(amountMinor / 100);
  } catch {
    return formatMoney(amountMinor, currency);
  }
}

function buildCashflowBars(snapshot: DashboardSnapshot | null): {
  buckets: CashflowBucket[];
  currency: string;
  defaultIndex: number;
  hasData: boolean;
} {
  const now = new Date();
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const monthBuckets: CashflowBucket[] = Array.from({ length: 6 }, (_, offset) => {
    const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    return {
      key,
      label: monthNames[d.getMonth()],
      fullLabel: `${monthNames[d.getMonth()]} ${d.getFullYear()}`,
      receivableMinor: 0,
      receivableCount: 0,
      payableMinor: 0,
      payableCount: 0,
    };
  });

  if (!snapshot) return { buckets: monthBuckets, currency: "COP", defaultIndex: 0, hasData: false };

  const primaryCurrency =
    snapshot.accountsReceivableByCurrency[0]?.currency
    ?? snapshot.upcomingPayments[0]?.currency
    ?? snapshot.upcomingPayables[0]?.currency
    ?? snapshot.contracts[0]?.currency
    ?? "COP";

  const overdueBucket: CashflowBucket = {
    key: "overdue",
    label: "Venc.",
    fullLabel: "Meses anteriores (vencido)",
    receivableMinor: 0,
    receivableCount: 0,
    payableMinor: 0,
    payableCount: 0,
  };

  for (const payment of snapshot.upcomingPayments) {
    if (payment.currency !== primaryCurrency) continue;
    const monthKey = payment.dueDate.slice(0, 7);
    if (monthKey < currentMonthKey) {
      overdueBucket.receivableMinor += payment.amountMinor;
      overdueBucket.receivableCount += 1;
    } else {
      const target = monthBuckets.find((item) => item.key === monthKey);
      if (target) {
        target.receivableMinor += payment.amountMinor;
        target.receivableCount += 1;
      }
    }
  }

  for (const payable of snapshot.upcomingPayables) {
    if (payable.currency !== primaryCurrency) continue;
    const monthKey = payable.dueDate.slice(0, 7);
    if (monthKey < currentMonthKey) {
      overdueBucket.payableMinor += payable.amountMinor;
      overdueBucket.payableCount += 1;
    } else {
      const target = monthBuckets.find((item) => item.key === monthKey);
      if (target) {
        target.payableMinor += payable.amountMinor;
        target.payableCount += 1;
      }
    }
  }

  const buckets = overdueBucket.receivableMinor > 0 || overdueBucket.payableMinor > 0
    ? [overdueBucket, ...monthBuckets.slice(0, 5)]
    : monthBuckets;

  const hasData = buckets.some((item) => item.receivableMinor > 0 || item.payableMinor > 0);
  let defaultIndex = 0;
  let maxMovement = -1;
  buckets.forEach((item, index) => {
    const movement = item.receivableMinor + item.payableMinor;
    if (movement > maxMovement) {
      maxMovement = movement;
      defaultIndex = index;
    }
  });

  return { buckets, currency: primaryCurrency, defaultIndex, hasData };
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
  const [activityTab, setActivityTab] = useState<"receivable" | "payable">("receivable");
  const [selectedBarKey, setSelectedBarKey] = useState<string | null>(null);
  const requestId = useRef(0);
  const canManagePayables = Boolean(activeStudio && ["owner", "admin", "finance"].includes(activeStudio.role));
  const roleKey = activeStudio?.role ?? "viewer";
  const currentRole: StudioRole = roleKey in roleLabels ? (roleKey as StudioRole) : "viewer";
  const roleSubtitle: Record<StudioRole, string> = {
    owner: "Control total del estudio: artistas, catálogo, finanzas, eventos y equipo.",
    admin: "Administra la operación del estudio y su equipo.",
    production: "Artistas, catálogo, contratos y eventos del estudio.",
    finance: "Cobros, pagos y compromisos del estudio.",
    technical: "Agenda, eventos y riders técnicos.",
    viewer: "Consulta el estado del estudio y sus módulos.",
  };
  const canEditCatalog = can(currentRole, "edit_catalog");
  const canManageEvents = can(currentRole, "manage_events");
  const canManageTeam = can(currentRole, "manage_team");
  const primaryAction = canEditCatalog
    ? { href: "/contracts", label: "＋ Nuevo contrato" }
    : can(currentRole, "manage_finances")
    ? { href: "/contracts", label: "Revisar cobros" }
    : canManageEvents
    ? { href: "/events", label: "Ver agenda" }
    : { href: "/contracts", label: "Ver contratos" };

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
    { label: "1. Agrega tu primer artista o contacto", description: "Centraliza artistas, clientes, músicos y proveedores.", href: "/people", done: (counts?.people ?? 0) > 0 },
    { label: "2. Registra una obra musical", description: "Guarda créditos, códigos ISRC/ISWC y porcentajes (100%).", href: "/works", done: (counts?.works ?? 0) > 0 },
    { label: "3. Crea tu primer contrato", description: "Define acuerdos, fechas y cuotas automáticas.", href: "/contracts", done: (counts?.contracts ?? 0) > 0 },
  ];
  const onboardingDone = onboardingSteps.filter((step) => step.done).length;
  const receivableLabel = !snapshot?.accountsReceivableByCurrency.length
    ? formatMoney(0, "COP")
    : snapshot.accountsReceivableByCurrency.map((entry) => formatMoney(entry.amountMinor, entry.currency)).join(" · ");
  const payableLabel = !snapshot?.accountsPayableAvailable
    ? "Pendiente"
    : !snapshot.accountsPayableByCurrency.length
    ? formatMoney(0, "COP")
    : snapshot.accountsPayableByCurrency.map((entry) => formatMoney(entry.amountMinor, entry.currency)).join(" · ");
  const summaryValue = (value: number | undefined) => loading ? "…" : error || value === undefined ? "—" : String(value);

  const cashflow = useMemo(() => buildCashflowBars(snapshot), [snapshot]);
  const activeBucket = cashflow.buckets.find((item) => item.key === selectedBarKey)
    ?? cashflow.buckets[cashflow.defaultIndex]
    ?? cashflow.buckets[0];
  const maxBarMinor = useMemo(
    () => Math.max(1, ...cashflow.buckets.flatMap((item) => [item.receivableMinor, item.payableMinor])),
    [cashflow.buckets],
  );

  // Gauge metrics for Center Card (Cobrado vs Pendiente en contratos de la moneda principal)
  const gaugeStats = useMemo(() => {
    if (!snapshot) return { totalMinor: 0, collectedMinor: 0, pendingMinor: 0, percent: 0, currency: "COP" };
    const currency = cashflow.currency;
    const sameCurrency = snapshot.contracts.filter((item) => item.currency === currency);
    const totalMinor = sameCurrency.reduce((sum, item) => sum + item.amountMinor, 0);
    const collectedMinor = sameCurrency.reduce((sum, item) => sum + item.collectedMinor, 0);
    const pendingMinor = Math.max(0, totalMinor - collectedMinor);
    const percent = totalMinor > 0 ? Math.min(100, Math.round((collectedMinor / totalMinor) * 100)) : 0;
    return { totalMinor, collectedMinor, pendingMinor, percent, currency };
  }, [snapshot, cashflow.currency]);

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

  const arcCircumference = 251.33; // pi * 80 for semi-circle radius 80
  const collectedArc = Math.round((gaugeStats.percent / 100) * arcCircumference);

  return (
    <div className="content dash-board">
      <div className="welcome-row dash-header">
        <div>
          <p className="eyebrow">PANEL PRINCIPAL</p>
          <h1>{activeStudio?.name ?? "Tu estudio"}<span className="period">.</span></h1>
          <p className="subheading dash-subheading"><span className={`dash-role-pill role-${currentRole}`}>{roleLabels[currentRole]}</span>{roleSubtitle[currentRole]}</p>
        </div>
        <div className="dash-header-actions">
          <button
            className="secondary-button dashboard-refresh"
            type="button"
            onClick={() => void loadDashboard()}
            disabled={loading}
            aria-label={loading ? "Actualizando dashboard" : "Actualizar dashboard"}
          >
            <span aria-hidden="true">↻</span>{loading ? "Actualizando…" : "Actualizar"}
          </button>
          <Link className="primary-button bento-cta-link" href={primaryAction.href}>{primaryAction.label}</Link>
        </div>
      </div>

      {error && (
        <section className="dashboard-state" role="alert">
          <p>{error}</p>
          <button className="secondary-button" type="button" onClick={() => void loadDashboard()}>Reintentar</button>
        </section>
      )}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {loading && <LoadingState label="Cargando el resumen del estudio…" rows={4} />}

      {!loading && !error && snapshot && (
        <div className="dash-stack">
          <nav className="dash-quick-actions" aria-label="Accesos rápidos">
            {canEditCatalog && <Link className="dash-quick-action" href="/people"><span className="dash-quick-icon" aria-hidden="true">◉</span><span><b>Directorio</b><small>Artistas y contactos</small></span></Link>}
            {canEditCatalog && <Link className="dash-quick-action" href="/works"><span className="dash-quick-icon" aria-hidden="true">♫</span><span><b>Obras</b><small>Catálogo y porcentajes</small></span></Link>}
            <Link className="dash-quick-action" href="/contracts"><span className="dash-quick-icon" aria-hidden="true">▤</span><span><b>Contratos</b><small>Cobros y documentos</small></span></Link>
            {canManageEvents && <Link className="dash-quick-action" href="/events"><span className="dash-quick-icon" aria-hidden="true">▦</span><span><b>Eventos</b><small>Agenda y riders</small></span></Link>}
            {canManageTeam && <Link className="dash-quick-action" href="/options#team"><span className="dash-quick-icon" aria-hidden="true">◎</span><span><b>Equipo</b><small>Roles y permisos</small></span></Link>}
          </nav>

          {onboardingDone < onboardingSteps.length && (
            <section className="onboarding-card" aria-labelledby="onboarding-title">
              <div className="onboarding-heading">
                <div>
                  <p className="eyebrow">PUESTA EN MARCHA · PASO {onboardingDone + 1} DE {onboardingSteps.length}</p>
                  <h2 id="onboarding-title">Avanza con tu estudio</h2>
                  <p>Completa estos pasos iniciales para tener tu estudio listo para operar.</p>
                </div>
                <span className="onboarding-count">{onboardingDone}/{onboardingSteps.length}</span>
              </div>
              <div className="onboarding-progress" role="progressbar" aria-label="Progreso inicial" aria-valuemin={0} aria-valuemax={onboardingSteps.length} aria-valuenow={onboardingDone}>
                <span style={{ width: `${(onboardingDone / onboardingSteps.length) * 100}%` }} />
              </div>
              <ol className="onboarding-steps">
                {onboardingSteps.map((step, index) => (
                  <li className={step.done ? "onboarding-step-done" : index === onboardingDone ? "onboarding-step-current" : ""} key={step.label}>
                    <span className="onboarding-step-indicator" aria-hidden="true">{step.done ? "✓" : index + 1}</span>
                    <span className="onboarding-step-copy"><b>{step.label}</b><small>{step.description}</small></span>
                    {!step.done && <Link className="text-link" href={step.href}>{index === onboardingDone ? "Empezar" : "Ir"} <span aria-hidden="true">↗</span></Link>}
                  </li>
                ))}
              </ol>
              <Link className="onboarding-invite" href="/options">Después puedes invitar colaboradores desde Opciones <span aria-hidden="true">↗</span></Link>
            </section>
          )}

          {/* FILA 1: 3 tarjetas equilibradas (Resumen de áreas | Gauge Cobrado vs Pendiente | Movimientos) */}
          <section className="dash-top-grid" aria-label="Resumen superior">
            {/* Card 1: Summary rows */}
            <article className="dash-card dash-summary-card">
              <div className="dash-card-head">
                <h2>Resumen del estudio</h2>
                <Link href="/profile" aria-label="Perfil del estudio">↗</Link>
              </div>
              <div className="dash-summary-rows">
                <Link href="/people" className="dash-summary-pill">
                  <span className="dash-pill-dot" aria-hidden="true" />
                  <b>Artistas y contactos</b>
                  <strong>{summaryValue(counts?.people)}</strong>
                </Link>
                <Link href="/works" className="dash-summary-pill">
                  <span className="dash-pill-dot" aria-hidden="true" />
                  <b>Obras musicales</b>
                  <strong>{summaryValue(counts?.works)}</strong>
                </Link>
                <Link href="/contracts" className="dash-summary-pill">
                  <span className="dash-pill-dot" aria-hidden="true" />
                  <b>Contratos</b>
                  <strong>{summaryValue(counts?.contracts)}</strong>
                </Link>
                <Link href="/events" className="dash-summary-pill">
                  <span className="dash-pill-dot" aria-hidden="true" />
                  <b>Eventos y riders ({summaryValue(counts?.riders)})</b>
                  <strong>{summaryValue(counts?.events)}</strong>
                </Link>
              </div>
              <div className="dash-summary-foot">
                <span className={`dash-role-pill role-${currentRole}`}>{roleLabels[currentRole]}</span>
                <span className="dash-summary-foot-copy">
                  {canManageTeam
                    ? <>Gestiona tu equipo y permisos desde <Link href="/options#team">Opciones</Link>.</>
                    : <>Tu acceso está limitado a las tareas de tu rol.</>}
                </span>
              </div>
            </article>

            {/* Card 2: Semi-circle gauge (Cobrado vs Pendiente) */}
            <article className="dash-card dash-gauge-card">
              <div className="dash-card-head">
                <h2>Recaudo de contratos</h2>
                <Link href="/contracts" aria-label="Ver contratos">↗</Link>
              </div>
              <p className="dash-gauge-caption">Total contratado ({gaugeStats.currency})</p>
              <strong className="dash-gauge-total">{formatMoney(gaugeStats.totalMinor, gaugeStats.currency)}</strong>

              <div className="dash-gauge-wrap">
                <svg viewBox="0 0 200 112" className="dash-gauge-svg" role="img" aria-label={`Cobrado ${gaugeStats.percent}%`}>
                  <path
                    d="M 20 100 A 80 80 0 0 1 180 100"
                    fill="none"
                    stroke="var(--track)"
                    strokeWidth="18"
                    strokeLinecap="round"
                  />
                  {gaugeStats.percent > 0 && (
                    <path
                      d="M 20 100 A 80 80 0 0 1 180 100"
                      fill="none"
                      stroke="var(--lime)"
                      strokeWidth="18"
                      strokeLinecap="round"
                      strokeDasharray={`${collectedArc} ${arcCircumference}`}
                    />
                  )}
                </svg>
                <div className="dash-gauge-center">
                  <b>{gaugeStats.percent}%</b>
                  <small>cobrado</small>
                </div>
              </div>

              <div className="dash-gauge-foot">
                <span>Cobrado: <b>{formatMoney(gaugeStats.collectedMinor, gaugeStats.currency)}</b></span>
                <span>Pendiente: <b>{formatMoney(gaugeStats.pendingMinor, gaugeStats.currency)}</b></span>
              </div>
            </article>

            {/* Card 3: Compact Movimientos Table (Por cobrar / Por pagar + Agregar cuenta) */}
            <article className="dash-card dash-mov-card">
              <div className="dash-card-head">
                <h2>Movimientos</h2>
                <div className="dash-mov-actions">
                  {canManagePayables && snapshot.accountsPayableAvailable && (
                    <button
                      type="button"
                      className="dash-mini-btn"
                      onClick={() => {
                        setActivityTab("payable");
                        setPayableFormOpen((open) => !open);
                      }}
                      title="Registrar cuenta por pagar"
                    >
                      {payableFormOpen ? "×" : "＋ Pagar"}
                    </button>
                  )}
                </div>
              </div>

              <div className="bento-segmented" role="tablist" aria-label="Filtrar movimientos">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activityTab === "receivable"}
                  className={activityTab === "receivable" ? "active" : ""}
                  onClick={() => setActivityTab("receivable")}
                >
                  Por cobrar ({snapshot.upcomingPayments.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activityTab === "payable"}
                  className={activityTab === "payable" ? "active" : ""}
                  onClick={() => setActivityTab("payable")}
                >
                  Por pagar ({snapshot.upcomingPayables.length})
                </button>
              </div>

              {activityTab === "payable" && payableFormOpen && canManagePayables && snapshot.accountsPayableAvailable && (
                <form className="payable-form bento-payable-form" onSubmit={(event) => void addPayable(event)}>
                  <label>Persona o proveedor<input required maxLength={180} value={payableDraft.payee} onChange={(event) => setPayableDraft((current) => ({ ...current, payee: event.target.value }))} /></label>
                  <label>Concepto<input required maxLength={240} value={payableDraft.concept} onChange={(event) => setPayableDraft((current) => ({ ...current, concept: event.target.value }))} /></label>
                  <div className="payable-form-row">
                    <label>Valor<input required type="number" min="0.01" step="0.01" inputMode="decimal" value={payableDraft.amount} onChange={(event) => setPayableDraft((current) => ({ ...current, amount: event.target.value }))} /></label>
                    <label>Moneda<select value={payableDraft.currency} onChange={(event) => setPayableDraft((current) => ({ ...current, currency: event.target.value }))}><option value="COP">COP</option><option value="USD">USD</option><option value="EUR">EUR</option><option value="MXN">MXN</option></select></label>
                  </div>
                  <label>Vencimiento<input required type="date" value={payableDraft.dueDate} onChange={(event) => setPayableDraft((current) => ({ ...current, dueDate: event.target.value }))} /></label>
                  <button className="primary-button" type="submit" disabled={payableSaving}>{payableSaving ? "Guardando…" : "Agregar cuenta"}</button>
                </form>
              )}

              {activityTab === "receivable" ? (
                snapshot.upcomingPayments.length > 0 ? (
                  <ul className="dash-mov-list">
                    {snapshot.upcomingPayments.slice(0, 4).map((payment) => (
                      <li key={payment.id}>
                        <Link href="/contracts" className="dash-mov-row">
                          <span className={`dash-mov-badge ${payment.status === "overdue" ? "overdue" : ""}`}>{payment.status === "overdue" ? "!" : "◷"}</span>
                          <div className="dash-mov-copy">
                            <b>{payment.title}</b>
                            <small>{payment.concept} · {payment.status === "overdue" ? "Vencido" : formatDate(payment.dueDate, true)}</small>
                          </div>
                          <strong>{formatMoney(payment.amountMinor, payment.currency)}</strong>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="bento-rail-empty">
                    <b>Sin cuotas por cobrar</b>
                    <span>Las cuotas pendientes de contratos aparecerán aquí.</span>
                  </div>
                )
              ) : (
                snapshot.upcomingPayables.length > 0 ? (
                  <ul className="dash-mov-list">
                    {snapshot.upcomingPayables.slice(0, 4).map((payable) => (
                      <li key={payable.id} className="dash-payable-item">
                        <div className="dash-mov-row">
                          <span className={`dash-mov-badge ${payable.status === "overdue" ? "overdue" : "warn"}`}>{payable.status === "overdue" ? "!" : "▤"}</span>
                          <div className="dash-mov-copy">
                            <b>{payable.payee}</b>
                            <small>{payable.concept} · {payable.status === "overdue" ? "Vencida" : formatDate(payable.dueDate, true)}</small>
                          </div>
                          <strong>{formatMoney(payable.amountMinor, payable.currency)}</strong>
                        </div>
                        {canManagePayables && (
                          <button type="button" className="text-button dash-paid-link" onClick={() => void markPayablePaid(payable)}>
                            ✓ Marcar pagada
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="bento-rail-empty">
                    <b>Sin cuentas por pagar</b>
                    <span>Registra compromisos usando «＋ Pagar».</span>
                  </div>
                )
              )}
            </article>
          </section>

          {/* FILA 2: Tira horizontal de 4 KPIs concisos */}
          <section className="dash-kpi-strip" aria-label="Indicadores clave">
            <Link href="/contracts" className="dash-kpi-tile">
              <div className="dash-kpi-top">
                <span>Cuentas por cobrar</span>
                <small>{snapshot.upcomingPayments.length} cuotas</small>
              </div>
              <strong className="dash-kpi-accent">{receivableLabel}</strong>
              <span className="dash-kpi-pill good">Ingresos pendientes</span>
            </Link>

            <button
              type="button"
              className="dash-kpi-tile"
              onClick={() => {
                setActivityTab("payable");
                if (canManagePayables && snapshot.accountsPayableAvailable) setPayableFormOpen(true);
              }}
            >
              <div className="dash-kpi-top">
                <span>Cuentas por pagar</span>
                <small>{snapshot.upcomingPayables.length} cuentas</small>
              </div>
              <strong>{payableLabel}</strong>
              <span className={`dash-kpi-pill ${snapshot.upcomingPayables.some((p) => p.status === "overdue") ? "warn" : "neutral"}`}>
                {canManagePayables && snapshot.accountsPayableAvailable ? "＋ Agregar o revisar" : "Compromisos"}
              </span>
            </button>

            <Link href="/contracts" className="dash-kpi-tile">
              <div className="dash-kpi-top">
                <span>Contratos activos</span>
                <small>{counts?.contracts ?? 0} registrados</small>
              </div>
              <strong>{snapshot.activeContracts}</strong>
              <span className="dash-kpi-pill neutral">En ejecución o firmados</span>
            </Link>

            <Link href={snapshot.nextEvent ? "/events" : "/calendar"} className="dash-kpi-tile">
              <div className="dash-kpi-top">
                <span>Próximo evento</span>
                <small>{snapshot.nextEvent ? formatDate(snapshot.nextEvent.eventDate, true) : "Agenda"}</small>
              </div>
              <strong className="dash-kpi-event-title">
                {snapshot.nextEvent ? snapshot.nextEvent.name : "Sin eventos"}
              </strong>
              <span className="dash-kpi-pill neutral">
                {snapshot.nextEvent
                  ? `${snapshot.nextEvent.showTime ? `${snapshot.nextEvent.showTime.slice(0, 5)} · ` : ""}${snapshot.nextEvent.venue ?? "Lugar por confirmar"}`
                  : "Programar fecha ↗"}
              </span>
            </Link>
          </section>

          {/* FILA 3: 2 tarjetas anchas abajo (Cobros vs Pagos por mes | Contratos recientes) */}
          <section className="dash-bottom-grid" aria-label="Análisis y contratos recientes">
            <article className="dash-card dash-chart-card" aria-label="Cobros vs Pagos por mes">
              <div className="bento-overview-top">
                <div>
                  <h2>Cobros vs. Pagos ({cashflow.currency})</h2>
                  <small>Vencimientos próximos por mes</small>
                </div>
                <div className="bento-chart-legend" aria-label="Leyenda del gráfico">
                  <span><i className="legend-receivable" aria-hidden="true" />Por cobrar</span>
                  <span><i className="legend-payable" aria-hidden="true" />Por pagar</span>
                </div>
              </div>

              {cashflow.hasData ? (
                <div className="bento-bars-wrap">
                  <div className="bento-bars-grid" role="group" aria-label="Comparación mensual por cobrar y por pagar">
                    {cashflow.buckets.map((bucket) => {
                      const isSelected = activeBucket?.key === bucket.key;
                      const recHeight = bucket.receivableMinor > 0
                        ? Math.max(10, Math.round((bucket.receivableMinor / maxBarMinor) * 100))
                        : 0;
                      const payHeight = bucket.payableMinor > 0
                        ? Math.max(10, Math.round((bucket.payableMinor / maxBarMinor) * 100))
                        : 0;
                      const totalLabel = bucket.receivableMinor > 0 || bucket.payableMinor > 0
                        ? formatCompactMoney(bucket.receivableMinor + bucket.payableMinor, cashflow.currency)
                        : "—";
                      return (
                        <button
                          key={bucket.key}
                          type="button"
                          className={`bento-bar-col ${isSelected ? "active" : ""}`}
                          onClick={() => setSelectedBarKey(bucket.key)}
                          aria-pressed={isSelected}
                          aria-label={`${bucket.fullLabel}: por cobrar ${formatMoney(bucket.receivableMinor, cashflow.currency)}, por pagar ${formatMoney(bucket.payableMinor, cashflow.currency)}`}
                        >
                          <span className="bento-bar-total">{totalLabel}</span>
                          <span className="bento-bar-pair">
                            <span className="bento-bar receivable" style={{ height: `${recHeight}%` }} />
                            <span className="bento-bar payable" style={{ height: `${payHeight}%` }} />
                          </span>
                          <span className="bento-bar-label">{bucket.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {activeBucket && (
                    <div className="bento-bar-detail" role="status" aria-live="polite">
                      <b>{activeBucket.fullLabel}</b>
                      <div className="bento-bar-detail-metrics">
                        <span>Por cobrar: <strong className="metric-in">{formatMoney(activeBucket.receivableMinor, cashflow.currency)}</strong> ({activeBucket.receivableCount})</span>
                        <span>Por pagar: <strong className="metric-out">{formatMoney(activeBucket.payableMinor, cashflow.currency)}</strong> ({activeBucket.payableCount})</span>
                        <span>Neto: <strong>{formatMoney(activeBucket.receivableMinor - activeBucket.payableMinor, cashflow.currency)}</strong></span>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="bento-chart-empty">
                  <b>Sin vencimientos programados en los próximos meses</b>
                  <span>Cuando registres cuotas o cuentas por pagar con fecha, aquí verás cuánto entra y cuánto sale cada mes.</span>
                </div>
              )}
            </article>

            <article className="dash-card dash-contracts-card" aria-label="Contratos recientes">
              <div className="dash-card-head">
                <div>
                  <h2>Contratos recientes</h2>
                  <p className="dash-card-sub">Progreso de cobro y próximos vencimientos</p>
                </div>
                <Link href="/contracts">Ver todos ↗</Link>
              </div>

              {snapshot.contracts.length === 0 ? (
                <div className="bento-chart-empty">
                  <b>Aún no hay contratos</b>
                  <span>Crea tu primer contrato para seguir su cobro y vencimientos aquí.</span>
                </div>
              ) : (
                <div className="dash-contract-list">
                  {snapshot.contracts.slice(0, 4).map((contract) => {
                    const progress = contract.amountMinor > 0
                      ? Math.min(100, Math.round((contract.collectedMinor / contract.amountMinor) * 100))
                      : 0;
                    const due = Math.max(0, contract.amountMinor - contract.collectedMinor);
                    return (
                      <Link href="/contracts" className="dash-contract-row" key={contract.id}>
                        <div className="dash-contract-main">
                          <div className="dash-contract-title">
                            <b>{contract.title}</b>
                            <small>{contract.category} · Total {formatMoney(contract.amountMinor, contract.currency)}</small>
                          </div>
                          <span className={`status-pill status-${contract.status}`}>{statusLabel(contract.status)}</span>
                        </div>
                        <div className="dash-contract-progress">
                          <div className="bento-goal-track"><span style={{ width: `${progress}%` }} /></div>
                          <span>{progress}%</span>
                        </div>
                        <div className="dash-contract-foot">
                          <small>Cobrado: {formatMoney(contract.collectedMinor, contract.currency)} · Saldo: {formatMoney(due, contract.currency)}</small>
                          <small className="dash-contract-due">
                            {contract.nextPaymentDate ? `Próxima cuota: ${formatDate(contract.nextPaymentDate, true)}` : due === 0 ? "Al día" : "Sin fecha"}
                          </small>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </article>
          </section>
        </div>
      )}
    </div>
  );
}
