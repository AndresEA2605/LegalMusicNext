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

type PersonalDashboardView = "overview" | "works" | "contracts" | "payments" | "events";
type PersonalWork = PersonalDashboardData["works"][number];

const pageCopy: Record<PersonalDashboardView, { eyebrow: string; title: string; description: string }> = {
  overview: { eyebrow: "TU ESPACIO PERSONAL", title: "Inicio", description: "Un resumen de tu actividad en los estudios que te han invitado." },
  works: { eyebrow: "TU CATÁLOGO", title: "Mis obras", description: "Obras, roles y porcentajes vinculados a tu perfil." },
  contracts: { eyebrow: "TUS ACUERDOS", title: "Mis contratos", description: "Contratos en los que apareces como contraparte o participante." },
  payments: { eyebrow: "TU ACTIVIDAD FINANCIERA", title: "Mis pagos", description: "Consulta pagos pendientes, vencidos y recibidos." },
  events: { eyebrow: "TU AGENDA", title: "Mis eventos", description: "Próximas fechas y eventos vinculados a tu perfil." },
};

function PersonalWorksList({ works }: Readonly<{ works: PersonalWork[] }>) {
  const [query, setQuery] = useState("");
  const [studioFilter, setStudioFilter] = useState("");
  const studioNames = [...new Set(works.map((work) => work.studioName))].sort((a, b) => a.localeCompare(b, "es"));
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredWorks = works.filter((work) => {
    const matchesStudio = !studioFilter || work.studioName === studioFilter;
    const matchesQuery = !normalizedQuery || `${work.title} ${work.studioName} ${work.roles.join(" ")}`.toLocaleLowerCase().includes(normalizedQuery);
    return matchesStudio && matchesQuery;
  });

  return <section className="personal-section">
    <div className="personal-page-toolbar">
      <label className="personal-search"><span aria-hidden="true">⌕</span><input aria-label="Buscar mis obras" placeholder="Buscar obra, estudio o rol…" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      {studioNames.length > 1 && <label className="personal-studio-filter"><span>Estudio</span><select aria-label="Filtrar por estudio" value={studioFilter} onChange={(event) => setStudioFilter(event.target.value)}>
        <option value="">Todos los estudios</option>
        {studioNames.map((name) => <option key={name} value={name}>{name}</option>)}
      </select></label>}
      <span className="personal-result-count">{filteredWorks.length} {filteredWorks.length === 1 ? "obra" : "obras"}</span>
    </div>
    {filteredWorks.length === 0
      ? <p className="personal-muted">{works.length ? "No encontramos obras con esos filtros." : "Aún no tienes obras asociadas a tu perfil."}</p>
      : <div className="personal-list">{filteredWorks.map((work, index) => <article className="personal-item" key={`${work.studioId}-${work.title}-${index}`}>
        <div><b>{work.title}</b><small>{work.studioName} · {work.roles.length ? work.roles.join(", ") : work.status}</small></div>
        <div className="personal-percentages">{[
          ["Composición", work.compositionPercentage],
          ["Letra", work.lyricsPercentage],
          ["Publishing", work.publishingPercentage],
          ["Máster", work.masterPercentage],
        ].filter((entry): entry is [string, number] => entry[1] !== null).map(([label, value]) => <span key={label}>{label} <b>{value}%</b></span>)}</div>
      </article>)}</div>}
  </section>;
}

function PersonalContractsList({ snapshot }: Readonly<{ snapshot: PersonalDashboardData }>) {
  return <section className="personal-section">
    <div className="section-heading"><div><h2>Contratos asociados a tu perfil</h2><p>Acuerdos de uno o varios estudios</p></div><span className="personal-result-count">{snapshot.contracts.length}</span></div>
    {snapshot.contracts.length === 0 ? <p className="personal-muted">Aún no tienes contratos asociados.</p> : <div className="personal-list">{snapshot.contracts.map((contract) => <article className="personal-item" key={`${contract.studioId}-${contract.id}`}>
      <div><b>{contract.title}</b><small>{contract.studioName} · {contract.myRole} · {contract.status}</small></div>
      <div className="personal-contract-meta">{contract.amountMinor !== null && contract.currency && <strong>{formatMoney(contract.amountMinor, contract.currency)}</strong>}{contract.startDate && <small>{formatDate(contract.startDate, true)}{contract.endDate ? ` – ${formatDate(contract.endDate, true)}` : ""}</small>}</div>
    </article>)}</div>}
  </section>;
}

function PersonalEventsList({ events }: Readonly<{ events: PersonalDashboardData["events"] }>) {
  return <section className="personal-section">
    <div className="section-heading"><div><h2>Fechas vinculadas a tu perfil</h2><p>Eventos de tus estudios asociados</p></div><span className="personal-result-count">{events.length}</span></div>
    {events.length === 0 ? <p className="personal-muted">Aún no tienes eventos asociados.</p> : <div className="personal-list">{events.map((event, index) => <article className="personal-item" key={`${event.studioName}-${event.name}-${event.eventDate}-${index}`}>
      <div><b>{event.name}</b><small>{event.studioName}{event.venue ? ` · ${event.venue}` : ""}</small></div>
      <div className="personal-contract-meta"><strong>{formatDate(event.eventDate, true)}</strong>{event.showTime && <small>{event.showTime.slice(0, 5)}</small>}</div>
    </article>)}</div>}
  </section>;
}

function PersonalPaymentsList({ payments }: Readonly<{ payments: PersonalPayment[] }>) {
  function exportPayments() {
    const header = ["Estudio", "Contrato", "Concepto", "Valor", "Moneda", "Fecha prevista", "Estado", "Fecha de pago"];
    const values = payments.map((payment) => [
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

  return <section className="priority-panel personal-panel personal-section">
    <div className="section-heading"><div><h2>Historial de pagos</h2><p>Pagos pendientes, vencidos y recibidos</p></div>{payments.length > 0 && <button className="secondary-button" type="button" onClick={exportPayments}>Descargar CSV</button>}</div>
    {payments.length === 0 ? <p className="personal-muted">Aún no hay pagos asociados a tus contratos.</p> : <ul className="payment-priority-list">{payments.map((payment, index) => <li key={`${payment.studioName}-${payment.contractTitle}-${payment.dueDate}-${index}`}>
      <div className="personal-row">
        <span className={`payment-priority-icon ${payment.status === "overdue" ? "overdue" : ""}`} aria-hidden="true">{payment.status === "paid" ? "✓" : payment.status === "overdue" ? "!" : "◷"}</span>
        <span className="payment-priority-copy"><b>{payment.concept}</b><small>{payment.contractTitle} · {payment.studioName} · {payment.status === "paid" ? `Pagado${payment.paidAt ? ` ${formatDate(payment.paidAt, true)}` : ""}` : payment.status === "overdue" ? "Vencido" : `Vence ${formatDate(payment.dueDate, true)}`}</small></span>
        <strong>{formatMoney(payment.amountMinor, payment.currency)}</strong>
      </div>
    </li>)}</ul>}
  </section>;
}

function PersonalQuickLink({ href, icon, label, count, description }: Readonly<{ href: string; icon: string; label: string; count: number; description: string }>) {
  return <Link className="personal-quick-link" href={href}>
    <span className="personal-quick-icon" aria-hidden="true">{icon}</span>
    <span className="personal-quick-copy"><b>{label}</b><small>{description}</small></span>
    <strong>{count}</strong>
    <small className="personal-quick-open">Abrir sección <span aria-hidden="true">↗</span></small>
  </Link>;
}

export function PersonalDashboard({ view = "overview" }: Readonly<{ view?: PersonalDashboardView }>) {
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
      if (view === "payments") {
        const { data, error: paymentError } = await supabase.rpc("get_personal_payment_history");
        if (paymentError) throw paymentError;
        const payments = parsePersonalPaymentHistory(data);
        if (currentRequest === requestId.current) setPaymentHistory(payments);
      } else {
        const { data, error: queryError } = await supabase.rpc("get_personal_dashboard");
        if (queryError) throw queryError;
        const result = parsePersonalDashboard(data);
        if (currentRequest === requestId.current) setSnapshot(result);
      }
    } catch (loadError) {
      if (currentRequest === requestId.current) {
        setSnapshot(null);
        setPaymentHistory([]);
        setError(errorMessage(loadError, "No se pudo cargar tu resumen personal."));
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, [view]);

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
    ["Pagos por atender", snapshot?.payments.length ?? 0],
    ["Eventos", snapshot?.events.length ?? 0],
  ] as const;

  const copy = pageCopy[view];

  return <div className="content personal-content">
    <div className="welcome-row">
      <div><p className="eyebrow">{copy.eyebrow}</p><h1>{copy.title}<span className="period">.</span></h1><p className="subheading">{copy.description}{view === "overview" && username ? ` · @${username}` : ""}</p></div>
      <div className="personal-dashboard-actions"><Link className="secondary-button" href="/my-profile">Mi perfil</Link><button className="secondary-button" type="button" onClick={() => void loadDashboard()} disabled={loading}>Actualizar</button></div>
    </div>

    {workspaceError && <section className="dashboard-state" role="alert"><p>{workspaceError}</p><button className="secondary-button" type="button" onClick={() => void refreshWorkspace()}>Revisar de nuevo</button></section>}
    {loading && <LoadingState label="Cargando tu información personal…" rows={4} />}
    {error && !loading && <section className="dashboard-state" role="alert"><p>{error}</p><button className="secondary-button" type="button" onClick={() => void loadDashboard()}>Reintentar</button></section>}

    {view === "overview" && !loading && !error && snapshot && <>
      {invitations.length > 0 && <section className="personal-section">
        <div className="section-heading"><div><p className="eyebrow">INVITACIONES A ESTUDIOS</p><h2>Revisa quién te invita</h2><p>Al aceptar, aparecerán aquí las obras y acuerdos asociados a tu perfil.</p></div></div>
        <CollaboratorInvitationList onAccepted={() => void loadDashboard()} />
      </section>}

      {snapshot.studios.length === 0 && invitations.length === 0 && <section className="personal-empty">
        <span className="module-icon" aria-hidden="true">◉</span>
        <h2>Tu espacio está listo</h2>
        <p>Cuando un estudio te invite con <b>{username ? `@${username}` : "tu nombre de usuario"}</b> y asocie tu perfil, tus obras, contratos y eventos aparecerán aquí.</p>
        <Link className="secondary-button" href="/my-profile">Completar mi perfil <span aria-hidden="true">↗</span></Link>
      </section>}

      {(snapshot.studios.length > 0 || invitations.length > 0) && <>
      <section className="personal-summary" aria-label="Resumen personal">
        {summary.map(([label, count]) => <div className="overview-count" key={label}><span>{label}</span><strong>{count}</strong></div>)}
      </section>

      <section className="personal-quick-grid" aria-label="Secciones de tu espacio">
        <PersonalQuickLink href="/my-works" icon="♫" label="Mis obras" count={snapshot.works.length} description="Roles y porcentajes" />
        <PersonalQuickLink href="/my-contracts" icon="▤" label="Mis contratos" count={snapshot.contracts.length} description="Acuerdos vinculados" />
        <PersonalQuickLink href="/my-payments" icon="◷" label="Mis pagos" count={snapshot.payments.length} description="Pendientes y vencidos" />
        <PersonalQuickLink href="/my-events" icon="▦" label="Mis eventos" count={snapshot.events.length} description="Fechas y agenda" />
      </section>

      <div className="personal-overview-columns">
        <section className="personal-section">
          <div className="section-heading"><div><h2>Lo próximo</h2><p>Pagos y eventos más cercanos</p></div></div>
          <div className="personal-upcoming-list">
            {snapshot.payments[0] && <Link className="personal-upcoming-item" href="/my-payments">
              <span className={`payment-priority-icon ${snapshot.payments[0].status === "overdue" ? "overdue" : ""}`} aria-hidden="true">{snapshot.payments[0].status === "overdue" ? "!" : "◷"}</span>
              <span><b>{snapshot.payments[0].concept}</b><small>{snapshot.payments[0].contractTitle} · {snapshot.payments[0].studioName}</small></span>
              <strong>{snapshot.payments[0].status === "overdue" ? "Vencido" : formatDate(snapshot.payments[0].dueDate, true)}</strong>
            </Link>}
            {snapshot.events[0] && <Link className="personal-upcoming-item" href="/my-events">
              <span className="personal-upcoming-icon" aria-hidden="true">▦</span>
              <span><b>{snapshot.events[0].name}</b><small>{snapshot.events[0].studioName}{snapshot.events[0].venue ? ` · ${snapshot.events[0].venue}` : ""}</small></span>
              <strong>{formatDate(snapshot.events[0].eventDate, true)}</strong>
            </Link>}
            {snapshot.payments.length === 0 && snapshot.events.length === 0 && <p className="personal-muted">No tienes pagos o eventos próximos por ahora.</p>}
          </div>
        </section>

        <section className="personal-section">
          <div className="section-heading"><div><h2>Mis estudios</h2><p>Espacios donde tu perfil está vinculado</p></div></div>
          <div className="personal-list">{snapshot.studios.map((studio) => <article className="personal-item" key={studio.studioId}>
            <div><b>{studio.studioName}</b><small>Perfil asociado: {studio.personName}</small></div>
            <span className="artist-connection-state">Colaborador</span>
          </article>)}</div>
        </section>
      </div>
      </>}
    </>}

    {view === "works" && !loading && !error && snapshot && <PersonalWorksList works={snapshot.works} />}
    {view === "contracts" && !loading && !error && snapshot && <PersonalContractsList snapshot={snapshot} />}
    {view === "payments" && !loading && !error && <PersonalPaymentsList payments={paymentHistory} />}
    {view === "events" && !loading && !error && snapshot && <PersonalEventsList events={snapshot.events} />}
  </div>;
}
