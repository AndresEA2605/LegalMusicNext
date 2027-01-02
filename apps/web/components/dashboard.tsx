"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { can, roleLabels, type StudioRole } from "@legalmusic/domain/access";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { formatDate, formatMoney } from "../lib/formatting";
import { downloadCsv } from "../lib/csv-export";
import { parseDashboardSnapshot, type DashboardSnapshot } from "../lib/dashboard-data";
import { readQuery, writeQuery } from "../lib/query-cache";
import { useStudio } from "./studio-context";
import { LoadingState } from "./loading-state";

function statusLabel(status: string) {
  return (
    (
      {
        borrador: "Borrador",
        firmado: "Firmado",
        en_ejecucion: "En curso",
        completado: "Completado",
        cancelado: "Cancelado",
      } as Record<string, string>
    )[status] ?? status
  );
}

function categoryLabel(category: string) {
  const key = category.trim().toLowerCase();
  return (
    (
      {
        production: "Producción",
        produccion: "Producción",
        distribution: "Distribución",
        distribucion: "Distribución",
        publishing: "Publishing",
        management: "Management",
        booking: "Booking",
        licensing: "Licencia",
        licencia: "Licencia",
        sync: "Sincronización",
        recording: "Grabación",
        "360": "360",
      } as Record<string, string>
    )[key] ?? (category ? category.charAt(0).toUpperCase() + category.slice(1) : "Contrato")
  );
}

const monthNames = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

function formatSpotlightDate(dateValue: string): { day: string; month: string } {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateValue.trim());
  if (match) {
    const monthIndex = Number(match[2]) - 1;
    return {
      day: match[3],
      month: (monthNames[monthIndex] ?? "MES").toUpperCase(),
    };
  }
  return { day: "—", month: "FECHA" };
}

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
    snapshot.accountsReceivableByCurrency[0]?.currency ??
    snapshot.monthlyReceivables[0]?.currency ??
    snapshot.upcomingPayments[0]?.currency ??
    snapshot.upcomingPayables[0]?.currency ??
    snapshot.contracts[0]?.currency ??
    "COP";

  const overdueBucket: CashflowBucket = {
    key: "overdue",
    label: "Ant.",
    fullLabel: "Meses anteriores",
    receivableMinor: 0,
    receivableCount: 0,
    payableMinor: 0,
    payableCount: 0,
  };

  const hasMonthlySeries = snapshot.monthlyReceivables.length > 0 || snapshot.monthlyPayables.length > 0;

  if (hasMonthlySeries) {
    for (const item of snapshot.monthlyReceivables) {
      if (item.currency !== primaryCurrency) continue;
      const monthKey = `${item.year}-${String(item.month).padStart(2, "0")}`;
      if (monthKey < currentMonthKey) {
        overdueBucket.receivableMinor += item.amountMinor;
        overdueBucket.receivableCount += item.itemCount;
      } else {
        const target = monthBuckets.find((entry) => entry.key === monthKey);
        if (target) {
          target.receivableMinor += item.amountMinor;
          target.receivableCount += item.itemCount;
        }
      }
    }

    for (const item of snapshot.monthlyPayables) {
      if (item.currency !== primaryCurrency) continue;
      const monthKey = `${item.year}-${String(item.month).padStart(2, "0")}`;
      if (monthKey < currentMonthKey) {
        overdueBucket.payableMinor += item.amountMinor;
        overdueBucket.payableCount += item.itemCount;
      } else {
        const target = monthBuckets.find((entry) => entry.key === monthKey);
        if (target) {
          target.payableMinor += item.amountMinor;
          target.payableCount += item.itemCount;
        }
      }
    }
  } else {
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
  }

  const buckets =
    overdueBucket.receivableMinor > 0 || overdueBucket.payableMinor > 0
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
  const { activeStudio, userId, startSpaceSetup } = useStudio();
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const snapshotRef = useRef<DashboardSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [payableFormOpen, setPayableFormOpen] = useState(false);
  const [payableSaving, setPayableSaving] = useState(false);
  const [payableDraft, setPayableDraft] = useState({
    payee: "",
    concept: "",
    amount: "",
    currency: "COP",
    dueDate: "",
  });
  const [activityTab, setActivityTab] = useState<"receivable" | "payable">("receivable");
  const [selectedBarKey, setSelectedBarKey] = useState<string | null>(null);
  const requestId = useRef(0);
  const movementsRef = useRef<HTMLDivElement | null>(null);
  const canManagePayables = Boolean(activeStudio && ["owner", "admin", "finance"].includes(activeStudio.role));
  const roleKey = activeStudio?.role ?? "viewer";
  const currentRole: StudioRole = roleKey in roleLabels ? (roleKey as StudioRole) : "viewer";
  const canEditCatalog = can(currentRole, "edit_catalog");
  const canManageEvents = can(currentRole, "manage_events");
  const canManageTeam = can(currentRole, "manage_team");
  const primaryAction = canEditCatalog
    ? { href: "/contracts", label: "+ Nuevo contrato" }
    : can(currentRole, "manage_finances")
      ? { href: "/contracts", label: "Revisar cobros" }
      : canManageEvents
        ? { href: "/events", label: "Ver agenda" }
        : { href: "/contracts", label: "Ver contratos" };

  const loadDashboard = useCallback(
    async (force = false) => {
      if (!activeStudio) {
        setSnapshot(null);
        setError(null);
        setLoading(false);
        return;
      }
      const cacheKey = `dashboard:${activeStudio.id}`;
      if (!force) {
        const cached = readQuery<DashboardSnapshot>(cacheKey);
        if (cached) {
          snapshotRef.current = cached;
          setSnapshot(cached);
          setLoading(false);
          setError(null);
          return;
        }
      }
      const currentRequest = ++requestId.current;
      setLoading((prev) => prev || !snapshotRef.current);
      setError(null);
      try {
        const supabase = createClient();
        const todayIso = new Date().toISOString().slice(0, 10);
        if (can(currentRole, "manage_finances")) {
          const syncKey = `lm-overdue:${activeStudio.id}:${todayIso}`;
          let alreadySynced = false;
          try {
            alreadySynced = sessionStorage.getItem(syncKey) === "1";
          } catch {
            alreadySynced = false;
          }
          if (!alreadySynced) {
            // accounts_payable no admite el estado 'overdue' en su constraint; su vencimiento se calcula por fecha en get_studio_dashboard.
            void supabase
              .from("payments")
              .update({ status: "overdue" })
              .eq("studio_id", activeStudio.id)
              .eq("status", "pending")
              .lt("due_date", todayIso)
              .then(({ error: syncError }) => {
                if (!syncError) {
                  try {
                    sessionStorage.setItem(syncKey, "1");
                  } catch {
                    /* el navegador puede bloquear sessionStorage */
                  }
                }
              });
          }
        }
        const { data, error: queryError } = await supabase.rpc("get_studio_dashboard", {
          p_studio_id: activeStudio.id,
        });
        if (queryError) throw queryError;
        const result = parseDashboardSnapshot(data);
        if (currentRequest === requestId.current) {
          snapshotRef.current = result;
          setSnapshot(result);
          writeQuery(cacheKey, result, 30_000);
        }
      } catch (loadError) {
        if (currentRequest === requestId.current) {
          if (!snapshotRef.current) setSnapshot(null);
          setError(errorMessage(loadError, "No se pudo cargar el resumen del estudio."));
        }
      } finally {
        if (currentRequest === requestId.current) setLoading(false);
      }
    },
    [activeStudio?.id, currentRole],
  );

  useEffect(() => {
    void loadDashboard();
    return () => {
      requestId.current += 1;
    };
  }, [loadDashboard]);

  const counts = snapshot?.counts;
  const alerts = snapshot?.alerts ?? {
    unsignedContracts: 0,
    incompleteSplits: 0,
    overduePayments: 0,
    missingDocuments: 0,
  };
  const alertItems = [
    alerts.overduePayments > 0
      ? {
          key: "overdue",
          count: alerts.overduePayments,
          label: alerts.overduePayments === 1 ? "cuota vencida" : "cuotas vencidas",
          href: "/contracts",
          severity: "danger" as const,
        }
      : null,
    alerts.unsignedContracts > 0
      ? {
          key: "unsigned",
          count: alerts.unsignedContracts,
          label: alerts.unsignedContracts === 1 ? "contrato sin firmar" : "contratos sin firmar",
          href: "/contracts",
          severity: "warning" as const,
        }
      : null,
    alerts.missingDocuments > 0
      ? {
          key: "missing_docs",
          count: alerts.missingDocuments,
          label: alerts.missingDocuments === 1 ? "contrato sin documento" : "contratos sin documento",
          href: "/contracts",
          severity: "warning" as const,
        }
      : null,
    alerts.incompleteSplits > 0
      ? {
          key: "splits",
          count: alerts.incompleteSplits,
          label: alerts.incompleteSplits === 1 ? "obra con splits ≠ 100%" : "obras con splits ≠ 100%",
          href: "/works",
          severity: "warning" as const,
        }
      : null,
  ].filter((item): item is NonNullable<typeof item> => item !== null);
  const onboardingSteps = [
    {
      label: "1. Agrega tu primer artista o contacto",
      description: "Centraliza artistas, clientes, músicos y proveedores.",
      href: "/people",
      done: (counts?.people ?? 0) > 0,
    },
    {
      label: "2. Registra una obra musical",
      description: "Guarda créditos, códigos ISRC/ISWC y porcentajes (100%).",
      href: "/works",
      done: (counts?.works ?? 0) > 0,
    },
    {
      label: "3. Crea tu primer contrato",
      description: "Define acuerdos, fechas y cuotas automáticas.",
      href: "/contracts",
      done: (counts?.contracts ?? 0) > 0,
    },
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
  const summaryValue = (value: number | undefined) =>
    loading ? "…" : error || value === undefined ? "—" : String(value);

  const cashflow = useMemo(() => buildCashflowBars(snapshot), [snapshot]);
  const activeBucket =
    cashflow.buckets.find((item) => item.key === selectedBarKey) ??
    cashflow.buckets[cashflow.defaultIndex] ??
    cashflow.buckets[0];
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
      await loadDashboard(true);
    } catch (saveError) {
      setError(errorMessage(saveError, "No se pudo guardar la cuenta por pagar."));
    } finally {
      setPayableSaving(false);
    }
  }

  function exportReceivablesCsv() {
    if (!snapshot) return;
    downloadCsv(
      `por-cobrar-${activeStudio?.name ?? "studio"}.csv`,
      ["Contrato", "Concepto", "Vence", "Valor", "Moneda", "Estado"],
      snapshot.upcomingPayments.map((p) => [
        p.title,
        p.concept,
        p.dueDate,
        (p.amountMinor / 100).toFixed(2),
        p.currency,
        p.status === "overdue" ? "Vencida" : "Pendiente",
      ]),
    );
  }

  function exportPayablesCsv() {
    if (!snapshot) return;
    downloadCsv(
      `por-pagar-${activeStudio?.name ?? "studio"}.csv`,
      ["Beneficiario", "Concepto", "Vence", "Valor", "Moneda", "Estado"],
      snapshot.upcomingPayables.map((p) => [
        p.payee,
        p.concept,
        p.dueDate,
        (p.amountMinor / 100).toFixed(2),
        p.currency,
        p.status === "overdue" ? "Vencida" : "Pendiente",
      ]),
    );
  }

  async function markPayablePaid(payable: DashboardSnapshot["upcomingPayables"][number]) {
    if (!activeStudio || !canManagePayables) return;
    setError(null);
    setNotice(null);
    try {
      const { data, error: updateError } = await createClient()
        .from("accounts_payable")
        .update({ status: "paid", paid_at: new Date().toISOString() })
        .eq("studio_id", activeStudio.id)
        .eq("id", payable.id)
        .eq("status", "pending")
        .select("id")
        .maybeSingle();
      if (updateError) throw updateError;
      if (!data) throw new Error("No se pudo marcar como pagada. Puede que ya se haya actualizado.");
      setNotice("Cuenta marcada como pagada.");
      await loadDashboard(true);
    } catch (updateError) {
      setError(errorMessage(updateError, "No se pudo marcar como pagada."));
    }
  }

  if (!activeStudio) {
    return (
      <div className="content dash-board">
        <section className="studio-empty-dashboard" aria-labelledby="studio-empty-title">
          <p className="eyebrow">TU ESPACIO · DASHBOARD</p>
          <div className="studio-empty-icon" aria-hidden="true">
            ♫
          </div>
          <h1 id="studio-empty-title">
            Tu estudio aún no está creado<span className="period">.</span>
          </h1>
          <p className="subheading">
            Ya tienes sesión iniciada. Acomoda tu espacio en tres pasos para empezar a registrar obras, contratos, pagos
            y eventos.
          </p>
          <button className="primary-button" type="button" onClick={startSpaceSetup}>
            Acomodar mi espacio <span aria-hidden="true">→</span>
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="content dash-board">
      <header className="dash-header-shell">
        <div className="welcome-row dash-header">
          <div>
            <p className="eyebrow">PANEL PRINCIPAL</p>
            <h1>
              {activeStudio?.name ?? "Tu estudio"}
              <span className="period">.</span>
            </h1>
            <p className="subheading">Resumen financiero, vencimientos y actividad del estudio.</p>
          </div>
          <div className="dash-header-actions">
            <button
              className="secondary-button dashboard-refresh"
              type="button"
              onClick={() => void loadDashboard(true)}
              disabled={loading}
              aria-label={loading ? "Actualizando dashboard" : "Actualizar dashboard"}
            >
              <span aria-hidden="true">↻</span>
              {loading ? "Actualizando…" : "Actualizar"}
            </button>
            <Link className="primary-button bento-cta-link" href={primaryAction.href}>
              {primaryAction.label}
            </Link>
          </div>
        </div>

        {!loading && !error && snapshot && (
          <nav className="dash-quick-pills" aria-label="Acciones rápidas">
            {canEditCatalog && (
              <Link className="dash-quick-pill" href="/works?new=1">
                <span aria-hidden="true">♪</span>
                <span>Nueva obra</span>
              </Link>
            )}
            {canEditCatalog && (
              <Link className="dash-quick-pill" href="/contracts?new=1">
                <span aria-hidden="true">▤</span>
                <span>Nuevo contrato</span>
              </Link>
            )}
            {canEditCatalog && (
              <Link className="dash-quick-pill" href="/people?new=1">
                <span aria-hidden="true">◉</span>
                <span>Nueva persona</span>
              </Link>
            )}
            {canManageEvents && (
              <Link className="dash-quick-pill" href="/events?new=1">
                <span aria-hidden="true">▣</span>
                <span>Nuevo evento</span>
              </Link>
            )}
            {canManagePayables && snapshot.accountsPayableAvailable ? (
              <button
                className="dash-quick-pill"
                type="button"
                onClick={() => {
                  setActivityTab("payable");
                  setPayableFormOpen(true);
                  movementsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                }}
              >
                <span aria-hidden="true">+</span>
                <span>Registrar gasto</span>
              </button>
            ) : (
              <Link className="dash-quick-pill" href="/calendar">
                <span aria-hidden="true">◷</span>
                <span>Calendario</span>
              </Link>
            )}
          </nav>
        )}
      </header>

      {error && (
        <section className="dashboard-state" role="alert">
          <p>{error}</p>
          <button className="secondary-button" type="button" onClick={() => void loadDashboard(true)}>
            Reintentar
          </button>
        </section>
      )}
      {notice && (
        <p className="form-success" role="status">
          {notice}
        </p>
      )}
      {loading && <LoadingState label="Cargando el resumen del estudio…" rows={4} />}

      {!loading && !error && snapshot && (
        <div className="dash-stack">
          {onboardingDone < onboardingSteps.length && (
            <section className="onboarding-card" aria-labelledby="onboarding-title">
              <div className="onboarding-heading">
                <div>
                  <p className="eyebrow">
                    PUESTA EN MARCHA · PASO {onboardingDone + 1} DE {onboardingSteps.length}
                  </p>
                  <h2 id="onboarding-title">Avanza con tu estudio</h2>
                  <p>Completa estos pasos iniciales para tener tu estudio listo para operar.</p>
                </div>
                <span className="onboarding-count">
                  {onboardingDone}/{onboardingSteps.length}
                </span>
              </div>
              <div
                className="onboarding-progress"
                role="progressbar"
                aria-label="Progreso inicial"
                aria-valuemin={0}
                aria-valuemax={onboardingSteps.length}
                aria-valuenow={onboardingDone}
              >
                <span style={{ width: `${(onboardingDone / onboardingSteps.length) * 100}%` }} />
              </div>
              <ol className="onboarding-steps">
                {onboardingSteps.map((step, index) => (
                  <li
                    className={
                      step.done ? "onboarding-step-done" : index === onboardingDone ? "onboarding-step-current" : ""
                    }
                    key={step.label}
                  >
                    <span className="onboarding-step-indicator" aria-hidden="true">
                      {step.done ? "✓" : index + 1}
                    </span>
                    <span className="onboarding-step-copy">
                      <b>{step.label}</b>
                      <small>{step.description}</small>
                    </span>
                    {!step.done && (
                      <Link className="text-link" href={step.href}>
                        {index === onboardingDone ? "Empezar" : "Ir"} <span aria-hidden="true">↗</span>
                      </Link>
                    )}
                  </li>
                ))}
              </ol>
              <Link className="onboarding-invite" href="/options">
                Después puedes invitar colaboradores desde Opciones <span aria-hidden="true">↗</span>
              </Link>
            </section>
          )}

          {/* TIER 1: Foco financiero unificado (Hero) + Columna de prioridad y agenda */}
          <section className="dash-hero-grid" aria-label="Resumen ejecutivo y prioridades">
            <article className="dash-card dash-hero-anchor" aria-label="Salud financiera y flujo de caja">
              <div className="dash-hero-headline">
                <Link href="/contracts" className="dash-hero-primary-stat">
                  <div className="dash-hero-primary-meta">
                    <span className="dash-hero-label">
                      Por cobrar ·{" "}
                      {snapshot.upcomingPayments.length === 1
                        ? "1 cuota pendiente"
                        : `${snapshot.upcomingPayments.length} cuotas pendientes`}
                    </span>
                    <span className={`dash-kpi-pill ${alerts.overduePayments > 0 ? "warn" : "good"}`}>
                      {alerts.overduePayments > 0 ? `${alerts.overduePayments} vencida(s)` : "Al día"}
                    </span>
                  </div>
                  <strong className="dash-hero-amount">{receivableLabel}</strong>
                  <small className="dash-hero-hint">Abre contratos para gestionar cobros y recordatorios</small>
                </Link>

                <div className="dash-hero-secondary-stats">
                  <button
                    type="button"
                    className="dash-hero-substat"
                    onClick={() => {
                      setActivityTab("payable");
                      if (canManagePayables && snapshot.accountsPayableAvailable) setPayableFormOpen(true);
                      movementsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                    }}
                  >
                    <span>Por pagar</span>
                    <strong>{payableLabel}</strong>
                    <small>{snapshot.upcomingPayables.length} cuenta(s) pendiente(s)</small>
                  </button>

                  <Link href="/contracts" className="dash-hero-substat">
                    <span>Contratos</span>
                    <strong>{snapshot.activeContracts} activos</strong>
                    <small>
                      {counts?.contracts ?? 0} en total · {summaryValue(counts?.works)} obras
                    </small>
                  </Link>
                </div>
              </div>

              <div className="dash-recaudo-strip">
                <div className="dash-recaudo-top">
                  <span>Recaudo de contratos recientes</span>
                  <strong>{gaugeStats.percent}%</strong>
                </div>
                <div className="bento-goal-track">
                  <span style={{ width: `${gaugeStats.percent}%` }} />
                </div>
                <div className="dash-recaudo-meta">
                  <span>
                    Total: <b>{formatMoney(gaugeStats.totalMinor, gaugeStats.currency)}</b>
                  </span>
                  <span>
                    Cobrado: <b className="metric-in">{formatMoney(gaugeStats.collectedMinor, gaugeStats.currency)}</b>
                  </span>
                  <span>
                    Saldo: <b>{formatMoney(gaugeStats.pendingMinor, gaugeStats.currency)}</b>
                  </span>
                </div>
              </div>

              <div className="dash-hero-chart-block">
                <div className="dash-card-head">
                  <div>
                    <h2>Flujo de caja ({cashflow.currency})</h2>
                    <p className="dash-card-sub">Vencimientos mensuales</p>
                  </div>
                  <div className="bento-chart-legend" aria-label="Leyenda del gráfico">
                    <span>
                      <i className="legend-receivable" aria-hidden="true" />
                      Por cobrar
                    </span>
                    <span>
                      <i className="legend-payable" aria-hidden="true" />
                      Por pagar
                    </span>
                  </div>
                </div>

                {cashflow.hasData ? (
                  <div className="bento-bars-wrap">
                    <div
                      className="bento-bars-grid"
                      role="group"
                      aria-label="Comparación mensual por cobrar y por pagar"
                    >
                      {cashflow.buckets.map((bucket) => {
                        const isSelected = activeBucket?.key === bucket.key;
                        const recHeight =
                          bucket.receivableMinor > 0
                            ? Math.max(10, Math.round((bucket.receivableMinor / maxBarMinor) * 100))
                            : 0;
                        const payHeight =
                          bucket.payableMinor > 0
                            ? Math.max(10, Math.round((bucket.payableMinor / maxBarMinor) * 100))
                            : 0;
                        const totalLabel =
                          bucket.receivableMinor > 0 || bucket.payableMinor > 0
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
                              {recHeight > 0 && (
                                <span className="bento-bar receivable" style={{ height: `${recHeight}%` }} />
                              )}
                              {payHeight > 0 && (
                                <span className="bento-bar payable" style={{ height: `${payHeight}%` }} />
                              )}
                              {recHeight === 0 && payHeight === 0 && (
                                <span className="bento-bar empty" aria-hidden="true" />
                              )}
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
                          <span>
                            Por cobrar:{" "}
                            <strong className="metric-in">
                              {formatMoney(activeBucket.receivableMinor, cashflow.currency)}
                            </strong>{" "}
                            ({activeBucket.receivableCount})
                          </span>
                          <span>
                            Por pagar:{" "}
                            <strong className="metric-out">
                              {formatMoney(activeBucket.payableMinor, cashflow.currency)}
                            </strong>{" "}
                            ({activeBucket.payableCount})
                          </span>
                          <span>
                            Neto:{" "}
                            <strong>
                              {formatMoney(activeBucket.receivableMinor - activeBucket.payableMinor, cashflow.currency)}
                            </strong>
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="bento-chart-empty">
                    <b>Sin vencimientos programados</b>
                    <span>Cuando registres cuotas o cuentas por pagar con fecha, verás el flujo mensual aquí.</span>
                  </div>
                )}
              </div>
            </article>

            <aside className="dash-triage-rail" aria-label="Prioridades, próximo evento y resumen">
              <section
                className={`dash-card dash-triage-card ${alertItems.length > 0 ? "has-alerts" : "is-calm"}`}
                aria-label="Atención requerida"
              >
                <div className="dash-card-head">
                  <div className="dash-triage-title">
                    <span className={`dash-alerts-dot ${alertItems.length === 0 ? "calm" : ""}`} aria-hidden="true" />
                    <div>
                      <h2>
                        {alertItems.length > 0
                          ? "Qué atender ahora"
                          : snapshot.upcomingPayments.some((p) => p.status === "pending")
                            ? "Próximos cobros"
                            : "Estado del estudio"}
                      </h2>
                      <p className="dash-card-sub">
                        {alertItems.length > 0
                          ? "Acciones concretas para evitar retrasos"
                          : snapshot.upcomingPayments.some((p) => p.status === "pending")
                            ? "Cuotas pendientes para dar seguimiento"
                            : "Sin vencimientos ni bloqueos activos"}
                      </p>
                    </div>
                  </div>
                  {(alertItems.length > 0 || snapshot.upcomingPayments.some((p) => p.status === "pending")) && (
                    <Link href="/contracts" className="dash-card-link">
                      Ir a contratos
                    </Link>
                  )}
                </div>

                {alertItems.length > 0 || snapshot.upcomingPayments.some((p) => p.status === "pending") ? (
                  <ul className="dash-triage-list">
                    {snapshot.upcomingPayments
                      .filter((p) => p.status === "overdue")
                      .slice(0, 3)
                      .map((payment) => (
                        <li key={`overdue-${payment.id}`}>
                          <Link href="/contracts" className="dash-triage-row danger">
                            <span className="dash-triage-count">!</span>
                            <span className="dash-triage-label">
                              <span className="dash-triage-name">{payment.title}</span>
                              <span className="dash-triage-meta">
                                {payment.concept} · Venció {formatDate(payment.dueDate)} ·{" "}
                                {formatMoney(payment.amountMinor, payment.currency)}
                              </span>
                            </span>
                            <span className="dash-triage-arrow" aria-hidden="true">
                              Cobrar
                            </span>
                          </Link>
                        </li>
                      ))}
                    {snapshot.upcomingPayables
                      .filter((p) => p.status === "overdue")
                      .slice(0, 2)
                      .map((payable) => (
                        <li key={`payable-overdue-${payable.id}`}>
                          <button
                            type="button"
                            className="dash-triage-row warn"
                            onClick={() => {
                              setActivityTab("payable");
                              movementsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                            }}
                          >
                            <span className="dash-triage-count">!</span>
                            <span className="dash-triage-label">
                              <span className="dash-triage-name">Pagar: {payable.payee}</span>
                              <span className="dash-triage-meta">
                                {payable.concept} · Venció {formatDate(payable.dueDate)} ·{" "}
                                {formatMoney(payable.amountMinor, payable.currency)}
                              </span>
                            </span>
                            <span className="dash-triage-arrow" aria-hidden="true">
                              Ver
                            </span>
                          </button>
                        </li>
                      ))}
                    {snapshot.upcomingPayments.filter((p) => p.status === "overdue").length === 0 &&
                      snapshot.upcomingPayables.filter((p) => p.status === "overdue").length === 0 &&
                      snapshot.upcomingPayments
                        .filter((p) => p.status === "pending")
                        .slice(0, 3)
                        .map((payment) => (
                          <li key={`next-${payment.id}`}>
                            <Link href="/contracts" className="dash-triage-row">
                              <span className="dash-triage-count">·</span>
                              <span className="dash-triage-label">
                                <span className="dash-triage-name">{payment.title}</span>
                                <span className="dash-triage-meta">
                                  {payment.concept} · Vence {formatDate(payment.dueDate)} ·{" "}
                                  {formatMoney(payment.amountMinor, payment.currency)}
                                </span>
                              </span>
                              <span className="dash-triage-arrow" aria-hidden="true">
                                Gestionar
                              </span>
                            </Link>
                          </li>
                        ))}
                    {snapshot.upcomingPayments.filter((p) => p.status === "overdue").length === 0 &&
                      snapshot.upcomingPayables.filter((p) => p.status === "overdue").length === 0 &&
                      snapshot.upcomingPayments.filter((p) => p.status === "pending").length === 0 &&
                      alertItems.map((item) => (
                        <li key={item.key}>
                          <Link href={item.href} className={`dash-triage-row ${item.severity}`}>
                            <span className="dash-triage-count">{item.count}</span>
                            <span className="dash-triage-label">{item.label}</span>
                            <span className="dash-triage-arrow" aria-hidden="true">
                              Revisar
                            </span>
                          </Link>
                        </li>
                      ))}
                  </ul>
                ) : (
                  <div className="dash-triage-calm">
                    <b>Todo en orden por ahora</b>
                    <span>
                      No hay cuotas vencidas ni pendientes urgentes. Revisa el calendario o registra el siguiente
                      movimiento.
                    </span>
                  </div>
                )}
              </section>

              <section className="dash-card" aria-label="Agenda y compromisos">
                <div className="dash-card-head">
                  <div>
                    <h2>Agenda y compromisos</h2>
                    <p className="dash-card-sub">Lo próximo que requiere seguimiento</p>
                  </div>
                  <Link href="/calendar" className="dash-card-link">
                    Calendario
                  </Link>
                </div>

                <div className="dash-follow-stack">
                  <div className="dash-follow-card">
                    <div className="dash-follow-head">
                      <span className="eyebrow">Próximo evento</span>
                      <Link href={snapshot.nextEvent ? "/events" : "/calendar"} className="dash-card-link">
                        {snapshot.nextEvent ? "Gestionar" : "Abrir"}
                      </Link>
                    </div>
                    {snapshot.nextEvent ? (
                      (() => {
                        const datePart = formatSpotlightDate(snapshot.nextEvent.eventDate);
                        return (
                          <div className="dash-spotlight-body">
                            <div className="dash-spotlight-date" aria-hidden="true">
                              <strong>{datePart.day}</strong>
                              <span>{datePart.month}</span>
                            </div>
                            <div className="dash-spotlight-copy">
                              <b>{snapshot.nextEvent.name}</b>
                              <small>
                                {formatDate(snapshot.nextEvent.eventDate, true)}
                                {snapshot.nextEvent.showTime ? ` · ${snapshot.nextEvent.showTime.slice(0, 5)}` : ""}
                              </small>
                              <small className="dash-spotlight-venue">
                                {snapshot.nextEvent.venue ?? "Lugar por confirmar"}
                              </small>
                            </div>
                          </div>
                        );
                      })()
                    ) : (
                      <div className="dash-triage-calm">
                        <b>Sin eventos próximos</b>
                        <span>Programa ensayos, shows o entregas.</span>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="dash-follow-head">
                      <span className="eyebrow">Por pagar pronto</span>
                      <button
                        type="button"
                        className="dash-card-link"
                        onClick={() => {
                          setActivityTab("payable");
                          movementsRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
                        }}
                      >
                        Ver movimientos
                      </button>
                    </div>
                    {snapshot.upcomingPayables.length > 0 ? (
                      <ul className="dash-mov-list">
                        {snapshot.upcomingPayables.slice(0, 2).map((payable) => (
                          <li key={`follow-pay-${payable.id}`}>
                            <div className="dash-mov-row">
                              <span className={`dash-mov-badge ${payable.status === "overdue" ? "overdue" : "warn"}`}>
                                {payable.status === "overdue" ? "!" : "·"}
                              </span>
                              <div className="dash-mov-copy">
                                <b>{payable.payee}</b>
                                <small>
                                  {payable.status === "overdue"
                                    ? `Vencio ${formatDate(payable.dueDate)}`
                                    : `Vence ${formatDate(payable.dueDate)}`}{" "}
                                  · {payable.concept}
                                </small>
                              </div>
                              <strong className="dash-mov-amount">
                                {formatMoney(payable.amountMinor, payable.currency)}
                              </strong>
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="dash-triage-calm">
                        <b>Sin cuentas por pagar pendientes</b>
                        <span>
                          {snapshot.accountsPayableAvailable
                            ? "Registra un compromiso cuando tengas uno."
                            : "Módulo no disponible."}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="dash-mini-foot">
                  <span>
                    {canManageTeam ? (
                      <>
                        Equipo y permisos en <Link href="/options#team">Opciones</Link>
                      </>
                    ) : (
                      <>Rol actual: {roleLabels[currentRole]}</>
                    )}
                  </span>
                  <Link href="/profile" className="dash-card-link">
                    Perfil
                  </Link>
                </div>
              </section>
            </aside>
          </section>

          <section className="dash-card dash-ops-unified" aria-label="Operación diaria">
            <div className="dash-card-head">
              <div>
                <h2>Operación</h2>
                <p className="dash-card-sub">Movimientos y contratos recientes en un solo bloque</p>
              </div>
            </div>
            <div className="dash-ops-unified-grid">
              <div className="dash-ops-pane dash-ops-pane-mov" ref={movementsRef}>
                <div className="dash-pane-head">
                  <div>
                    <h3>Movimientos</h3>
                    <p>Próximos vencimientos</p>
                  </div>
                  <div className="dash-mov-actions">
                    {activityTab === "payable" && canManagePayables && snapshot.accountsPayableAvailable ? (
                      <button
                        type="button"
                        className="dash-mini-btn"
                        onClick={() => setPayableFormOpen((open) => !open)}
                        title="Registrar cuenta por pagar"
                      >
                        {payableFormOpen ? "Cancelar" : "+ Nueva cuenta"}
                      </button>
                    ) : (
                      <Link href="/contracts" className="dash-card-link">
                        Ver cuotas
                      </Link>
                    )}
                  </div>
                </div>

                <div className="bento-segmented" role="tablist" aria-label="Filtrar movimientos">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activityTab === "receivable"}
                    className={activityTab === "receivable" ? "active" : ""}
                    onClick={() => {
                      setActivityTab("receivable");
                      setPayableFormOpen(false);
                    }}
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

                {activityTab === "payable" &&
                  payableFormOpen &&
                  canManagePayables &&
                  snapshot.accountsPayableAvailable && (
                    <form className="payable-form bento-payable-form" onSubmit={(event) => void addPayable(event)}>
                      <label>
                        Persona o proveedor
                        <input
                          required
                          maxLength={180}
                          value={payableDraft.payee}
                          onChange={(event) =>
                            setPayableDraft((current) => ({ ...current, payee: event.target.value }))
                          }
                        />
                      </label>
                      <label>
                        Concepto
                        <input
                          required
                          maxLength={240}
                          value={payableDraft.concept}
                          onChange={(event) =>
                            setPayableDraft((current) => ({ ...current, concept: event.target.value }))
                          }
                        />
                      </label>
                      <div className="payable-form-row">
                        <label>
                          Valor
                          <input
                            required
                            type="number"
                            min="0.01"
                            step="0.01"
                            inputMode="decimal"
                            value={payableDraft.amount}
                            onChange={(event) =>
                              setPayableDraft((current) => ({ ...current, amount: event.target.value }))
                            }
                          />
                        </label>
                        <label>
                          Moneda
                          <select
                            value={payableDraft.currency}
                            onChange={(event) =>
                              setPayableDraft((current) => ({ ...current, currency: event.target.value }))
                            }
                          >
                            <option value="COP">COP</option>
                            <option value="USD">USD</option>
                            <option value="EUR">EUR</option>
                            <option value="MXN">MXN</option>
                          </select>
                        </label>
                      </div>
                      <label>
                        Vencimiento
                        <input
                          required
                          type="date"
                          value={payableDraft.dueDate}
                          onChange={(event) =>
                            setPayableDraft((current) => ({ ...current, dueDate: event.target.value }))
                          }
                        />
                      </label>
                      <button className="primary-button" type="submit" disabled={payableSaving}>
                        {payableSaving ? "Guardando…" : "Agregar cuenta"}
                      </button>
                    </form>
                  )}

                {activityTab === "receivable" ? (
                  snapshot.upcomingPayments.length > 0 ? (
                    <>
                      <div className="quick-action-group activity-export-row">
                        <button type="button" className="text-button" onClick={exportReceivablesCsv}>
                          Exportar CSV
                        </button>
                      </div>
                      <ul className="dash-mov-list">
                        {snapshot.upcomingPayments.slice(0, 5).map((payment) => (
                          <li key={payment.id}>
                            <Link href="/contracts" className="dash-mov-row">
                              <span className={`dash-mov-badge ${payment.status === "overdue" ? "overdue" : ""}`}>
                                {payment.status === "overdue" ? "!" : "·"}
                              </span>
                              <div className="dash-mov-copy">
                                <b>{payment.title}</b>
                                <small>
                                  {payment.concept} ·{" "}
                                  {payment.status === "overdue"
                                    ? `Vencio ${formatDate(payment.dueDate)}`
                                    : `Vence ${formatDate(payment.dueDate, true)}`}
                                </small>
                              </div>
                              <div className="dash-mov-amount-wrap">
                                <strong>{formatMoney(payment.amountMinor, payment.currency)}</strong>
                                <span className="dash-card-link dash-mov-manage">Gestionar</span>
                              </div>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    <div className="bento-rail-empty">
                      <b>Sin cuotas por cobrar</b>
                      <span>Las cuotas pendientes de contratos aparecerán aquí.</span>
                    </div>
                  )
                ) : snapshot.upcomingPayables.length > 0 ? (
                  <>
                    <div className="quick-action-group activity-export-row">
                      <button type="button" className="text-button" onClick={exportPayablesCsv}>
                        Exportar CSV
                      </button>
                    </div>
                    <ul className="dash-mov-list">
                      {snapshot.upcomingPayables.slice(0, 5).map((payable) => (
                        <li key={payable.id} className="dash-payable-item">
                          <div className="dash-mov-row">
                            <span className={`dash-mov-badge ${payable.status === "overdue" ? "overdue" : "warn"}`}>
                              {payable.status === "overdue" ? "!" : "▤"}
                            </span>
                            <div className="dash-mov-copy">
                              <b>{payable.payee}</b>
                              <small>
                                {payable.concept} ·{" "}
                                {payable.status === "overdue" ? "Vencida" : formatDate(payable.dueDate, true)}
                              </small>
                            </div>
                            <strong>{formatMoney(payable.amountMinor, payable.currency)}</strong>
                          </div>
                          {canManagePayables && (
                            <button
                              type="button"
                              className="text-button dash-paid-link"
                              onClick={() => void markPayablePaid(payable)}
                            >
                              ✓ Marcar pagada
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <div className="bento-rail-empty">
                    <b>Sin cuentas por pagar</b>
                    <span>Registra compromisos usando «ï¼‹ Nueva cuenta».</span>
                  </div>
                )}

                <div className="dash-mov-foot">
                  <Link href="/calendar" className="dash-card-link">
                    Ver calendario completo ↗
                  </Link>
                  {canManagePayables && snapshot.accountsPayableAvailable && activityTab === "receivable" && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        setActivityTab("payable");
                        setPayableFormOpen(true);
                      }}
                    >
                      {" "}
                      + Registrar gasto
                    </button>
                  )}
                </div>
              </div>

              <div className="dash-ops-pane dash-ops-pane-contracts" aria-label="Contratos recientes">
                <div className="dash-pane-head">
                  <div>
                    <h3>Contratos recientes</h3>
                    <p>Cobro y próximo vencimiento</p>
                  </div>
                  <Link href="/contracts" className="dash-card-link">
                    Ver todos
                  </Link>
                </div>

                {snapshot.contracts.length === 0 ? (
                  <div className="bento-chart-empty">
                    <b>Aún no hay contratos</b>
                    <span>Crea tu primer contrato para seguir cobros aquí.</span>
                  </div>
                ) : (
                  <div className="dash-contract-list">
                    {snapshot.contracts.slice(0, 4).map((contract) => {
                      const progress =
                        contract.amountMinor > 0
                          ? Math.min(100, Math.round((contract.collectedMinor / contract.amountMinor) * 100))
                          : 0;
                      const due = Math.max(0, contract.amountMinor - contract.collectedMinor);
                      return (
                        <Link href="/contracts" className="dash-contract-row" key={contract.id}>
                          <div className="dash-contract-main">
                            <div className="dash-contract-title">
                              <b>{contract.title}</b>
                              <small>
                                {categoryLabel(contract.category)} ·{" "}
                                {formatMoney(contract.amountMinor, contract.currency)}
                              </small>
                            </div>
                            <span className={`status-pill status-${contract.status}`}>
                              {statusLabel(contract.status)}
                            </span>
                          </div>
                          <div className="dash-contract-progress">
                            <div className="bento-goal-track">
                              <span style={{ width: `${progress}%` }} />
                            </div>
                            <span>{progress}%</span>
                          </div>
                          <div className="dash-contract-foot">
                            <small>
                              <strong className="dash-contract-due-strong">
                                Saldo {formatMoney(due, contract.currency)}
                              </strong>{" "}
                              · Cobrado {formatMoney(contract.collectedMinor, contract.currency)}
                            </small>
                            <small className="dash-contract-due">
                              {contract.nextPaymentDate
                                ? `Próx. cuota ${formatDate(contract.nextPaymentDate, true)}`
                                : due === 0
                                  ? "Al día"
                                  : "Sin fecha"}
                            </small>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
