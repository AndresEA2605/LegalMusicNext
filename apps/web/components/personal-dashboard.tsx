"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { formatDate, formatMoney } from "../lib/formatting";
import { parseDriveAudioLink } from "../lib/drive-audio";
import { openCollaboratorContact } from "../lib/collaborator-contact-events";
import { parsePersonalContractDetail, parsePersonalDashboard, parsePersonalPaymentHistory, parsePersonalWorks, type PersonalContractDetail, type PersonalDashboard as PersonalDashboardData, type PersonalPayment, type PersonalWork } from "../lib/personal-dashboard-data";
import { useStudio } from "./studio-context";
import { LoadingState } from "./loading-state";
import { CollaboratorInvitationList } from "./collaborator-invitations";
import { useCatalogAudioPlayer } from "./catalog-audio-player";

type PersonalDashboardView = "overview" | "works" | "contracts" | "payments" | "events";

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
  const [loadingWorkId, setLoadingWorkId] = useState<string | null>(null);
  const [playError, setPlayError] = useState<string | null>(null);
  const { track, playing, playTrack, prepareAudio, toggle } = useCatalogAudioPlayer();
  const studioNames = [...new Set(works.map((work) => work.studioName))].sort((a, b) => a.localeCompare(b, "es"));
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const filteredWorks = works.filter((work) => {
    const matchesStudio = !studioFilter || work.studioName === studioFilter;
    const matchesQuery = !normalizedQuery || `${work.title} ${work.studioName} ${work.roles.join(" ")}`.toLocaleLowerCase().includes(normalizedQuery);
    return matchesStudio && matchesQuery;
  });

  async function playWork(work: PersonalWork) {
    if (track?.workId === work.workId) {
      toggle();
      return;
    }
    prepareAudio();
    setLoadingWorkId(work.workId);
    setPlayError(null);
    try {
      const { data, error: accessError } = await createClient().rpc("get_work_audio_access", {
        target_work_id: work.workId,
        target_file_id: null,
      });
      if (accessError) throw accessError;
      if (typeof data !== "object" || data === null || Array.isArray(data)) {
        throw new Error("No se pudo validar el acceso a este audio.");
      }
      const audio = data as Record<string, unknown>;
      const studioId = typeof audio.studio_id === "string" ? audio.studio_id : work.studioId;
      let src: string;
      let fileName: string;
      if (typeof audio.audio_drive_url === "string" && audio.audio_drive_url) {
        const driveLink = parseDriveAudioLink(audio.audio_drive_url);
        if (!driveLink) throw new Error("El enlace de audio de esta obra no es válido.");
        const params = new URLSearchParams({ studioId, fileId: driveLink.fileId });
        src = `/api/works/${work.workId}/audio?${params}`;
        fileName = "Audio de Google Drive";
      } else if (typeof audio.file_id === "string") {
        const params = new URLSearchParams({ fileId: audio.file_id });
        src = `/api/works/${work.workId}/storage-audio?${params}`;
        fileName = typeof audio.file_name === "string" ? audio.file_name : "Audio de la obra";
      } else {
        throw new Error("El estudio todavía no ha vinculado un audio reproducible a esta obra.");
      }
      playTrack({ workId: work.workId, title: work.title, fileName, src });
    } catch (loadError) {
      setPlayError(errorMessage(loadError, "No se pudo reproducir el audio."));
    } finally {
      setLoadingWorkId(null);
    }
  }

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
      : <div className="personal-list">{filteredWorks.map((work) => <article className="personal-item personal-work-item" key={`${work.studioId}-${work.workId}`}>
        <div><b>{work.title}</b><small>{work.studioName} · {work.roles.length ? work.roles.join(", ") : work.status}</small></div>
        <div className="personal-work-actions">
          <div className="personal-percentages">{[
            ["Composición", work.compositionPercentage],
            ["Letra", work.lyricsPercentage],
            ["Publishing", work.publishingPercentage],
            ["Máster", work.masterPercentage],
          ].filter((entry): entry is [string, number] => entry[1] !== null).map(([label, value]) => <span key={label}>{label} <b>{value}%</b></span>)}</div>
          <button className="secondary-button personal-play-button" type="button" disabled={!work.hasAudio || loadingWorkId === work.workId} aria-label={`${track?.workId === work.workId && playing ? "Pausar" : "Reproducir"} ${work.title}`} onClick={() => void playWork(work)}>
            {loadingWorkId === work.workId ? "Preparando…" : track?.workId === work.workId && playing ? "Pausar" : work.hasAudio ? "Reproducir" : "Sin audio"}
            <span aria-hidden="true">{track?.workId === work.workId && playing ? "Ⅱ" : "▶"}</span>
          </button>
        </div>
      </article>)}</div>}
    {playError && <p className="form-error" role="alert">{playError}</p>}
  </section>;
}

function PersonalContractsList({ snapshot }: Readonly<{ snapshot: PersonalDashboardData }>) {
  const [details, setDetails] = useState<Record<string, PersonalContractDetail>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [documentLoadingId, setDocumentLoadingId] = useState<string | null>(null);
  const [documentUrls, setDocumentUrls] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  async function toggleDetails(contractId: string) {
    if (expandedId === contractId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(contractId);
    setError(null);
    if (details[contractId]) return;
    setLoadingId(contractId);
    try {
      const { data, error: detailError } = await createClient().rpc("get_personal_contract_details", { target_contract_id: contractId });
      if (detailError) throw detailError;
      setDetails((current) => ({ ...current, [contractId]: parsePersonalContractDetail(data) }));
    } catch (loadError) {
      setError(errorMessage(loadError, "No se pudo cargar el contrato."));
    } finally {
      setLoadingId(null);
    }
  }

  async function openDocument(document: PersonalContractDetail["documents"][number]) {
    setDocumentLoadingId(document.id);
    setError(null);
    try {
      const { data, error: urlError } = await createClient().storage.from("legalmusic-private")
        .createSignedUrl(document.storagePath, 60);
      if (urlError) throw urlError;
      setDocumentUrls((current) => ({ ...current, [document.id]: data.signedUrl }));
    } catch (loadError) {
      setError(errorMessage(loadError, "No se pudo preparar el acceso al documento privado."));
    } finally {
      setDocumentLoadingId(null);
    }
  }

  return <section className="personal-section">
    <div className="section-heading"><div><h2>Contratos asociados a tu perfil</h2><p>Acuerdos de uno o varios estudios</p></div><span className="personal-result-count">{snapshot.contracts.length}</span></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {snapshot.contracts.length === 0 ? <p className="personal-muted">Aún no tienes contratos asociados.</p> : <div className="personal-list">{snapshot.contracts.map((contract) => {
      const detail = details[contract.id];
      return <article className="personal-item personal-contract-item" key={`${contract.studioId}-${contract.id}`}>
      <div className="personal-contract-summary"><b>{contract.title}</b><small>{contract.studioName} · {contract.myRole} · {contract.status}</small></div>
      <div className="personal-contract-actions">
        <div className="personal-contract-meta">{contract.amountMinor !== null && contract.currency && <strong>{formatMoney(contract.amountMinor, contract.currency)}</strong>}{contract.startDate && <small>{formatDate(contract.startDate, true)}{contract.endDate ? ` – ${formatDate(contract.endDate, true)}` : ""}</small>}</div>
        <button className="secondary-button" type="button" aria-expanded={expandedId === contract.id} onClick={() => void toggleDetails(contract.id)}>{loadingId === contract.id ? "Cargando…" : expandedId === contract.id ? "Cerrar contrato" : "Ver contrato"}</button>
      </div>
      {expandedId === contract.id && <div className="personal-contract-detail">
        {loadingId === contract.id ? <p className="personal-muted">Cargando detalles del contrato…</p> : detail && <>
          <div className="personal-contract-facts">
            <span><small>Tipo</small><b>{detail.type}</b></span>
            <span><small>Estado</small><b>{detail.status}</b></span>
            {detail.paymentFrequency && <span><small>Frecuencia de pago</small><b>{detail.paymentFrequency}</b></span>}
            {detail.amountMinor !== null && detail.currency && <span><small>Valor</small><b>{formatMoney(detail.amountMinor, detail.currency)}</b></span>}
            {detail.startDate && <span><small>Vigencia</small><b>{formatDate(detail.startDate, true)}{detail.endDate ? ` – ${formatDate(detail.endDate, true)}` : ""}</b></span>}
          </div>
          {detail.works.length > 0 && <p className="personal-contract-description"><b>Obras:</b> {detail.works.join(", ")}</p>}
          {detail.description && <p className="personal-contract-description">{detail.description}</p>}
          {detail.documents.length > 0 && <div className="personal-contract-documents">
            <b>Documentos del contrato</b>
            {detail.documents.map((document) => documentUrls[document.id]
              ? <a className="secondary-button" href={documentUrls[document.id]} target="_blank" rel="noopener noreferrer" key={document.id}>{document.fileName} ↗</a>
              : <button className="secondary-button" type="button" key={document.id} disabled={documentLoadingId === document.id} onClick={() => void openDocument(document)}>{documentLoadingId === document.id ? "Preparando…" : `Abrir ${document.fileName}`}</button>)}
          </div>}
          <button className="text-button personal-contract-message-link" type="button" onClick={() => openCollaboratorContact({
            requestType: "contrato",
            initialMessage: `Hola, quiero proponer un cambio en el contrato "${detail.title}".`,
          })}>Proponer un cambio o consultar al estudio <span aria-hidden="true">↗</span></button>
        </>}
      </div>}
    </article>;
    })}</div>}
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
  const totalsByCurrency = payments.reduce<Record<string, { pending: number; overdue: number; paid: number }>>((totals, payment) => {
    const currencyTotals = totals[payment.currency] ?? { pending: 0, overdue: 0, paid: 0 };
    currencyTotals[payment.status] += payment.amountMinor;
    totals[payment.currency] = currencyTotals;
    return totals;
  }, {});

  function csvSafeCell(value: string) {
    const trimmedStart = value.replace(/^[\uFEFF\s]+/, "");
    const safe = /^[=+\-@\t\r]/.test(trimmedStart) ? `'${value}` : value;
    return `"${safe.replaceAll('"', '""')}"`;
  }

  function exportPayments() {
    const header = ["Estudio", "Contrato", "Concepto", "Valor", "Moneda", "Fecha prevista", "Estado", "Fecha de pago", "Método", "Notas"];
    const values = payments.map((payment) => [
      payment.studioName, payment.contractTitle, payment.concept, formatMoney(payment.amountMinor, payment.currency),
      payment.currency, payment.dueDate, payment.status, payment.paidAt ?? "", payment.paymentMethod ?? "", payment.notes ?? "",
    ]);
    const csv = [header, ...values].map((row) => row.map(csvSafeCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `mis-pagos-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="priority-panel personal-panel personal-section">
    <div className="section-heading"><div><h2>Historial de pagos</h2><p>Pagos pendientes, vencidos y recibidos</p></div>{payments.length > 0 && <button className="secondary-button" type="button" onClick={exportPayments}>Descargar CSV</button>}</div>
    {payments.length === 0 ? <p className="personal-muted">Aún no hay pagos asociados a tus contratos.</p> : <>
      <div className="personal-payment-totals" aria-label="Totales por moneda">
        {Object.entries(totalsByCurrency).map(([currency, totals]) => <article key={currency}>
          <b>{currency}</b>
          <span><small>Pendiente</small><strong>{formatMoney(totals.pending, currency)}</strong></span>
          <span><small>Vencido</small><strong>{formatMoney(totals.overdue, currency)}</strong></span>
          <span><small>Recibido</small><strong>{formatMoney(totals.paid, currency)}</strong></span>
        </article>)}
      </div>
      <ul className="payment-priority-list">{payments.map((payment) => <li key={payment.id}>
      <div className="personal-row">
        <span className={`payment-priority-icon ${payment.status === "overdue" ? "overdue" : ""}`} aria-hidden="true">{payment.status === "paid" ? "✓" : payment.status === "overdue" ? "!" : "◷"}</span>
        <span className="payment-priority-copy"><b>{payment.concept}</b><small>{payment.contractTitle} · {payment.studioName} · {payment.status === "paid" ? `Pagado${payment.paidAt ? ` ${formatDate(payment.paidAt, true)}` : ""}` : payment.status === "overdue" ? `Vencido desde ${formatDate(payment.dueDate, true)}` : `Vence ${formatDate(payment.dueDate, true)}`}</small></span>
        <strong>{formatMoney(payment.amountMinor, payment.currency)}</strong>
      </div>
      {(payment.paymentMethod || payment.notes) && <div className="personal-payment-meta">
        {payment.paymentMethod && <span><small>Método</small>{payment.paymentMethod}</span>}
        {payment.notes && <span><small>Nota</small>{payment.notes}</span>}
      </div>}
      <button className="text-button personal-payment-message" type="button" onClick={() => openCollaboratorContact({
        requestType: "pago",
        initialMessage: `Hola, quisiera consultar el pago "${payment.concept}" del contrato "${payment.contractTitle}".`,
      })}>Consultar este pago con el estudio <span aria-hidden="true">↗</span></button>
    </li>)}</ul>
    </>}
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
  const [personalWorks, setPersonalWorks] = useState<PersonalWork[]>([]);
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
      } else if (view === "works") {
        const { data, error: worksError } = await supabase.rpc("get_personal_works");
        if (worksError) throw worksError;
        const works = parsePersonalWorks(data);
        if (currentRequest === requestId.current) setPersonalWorks(works);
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
        setPersonalWorks([]);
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

    {view === "works" && !loading && !error && <PersonalWorksList works={personalWorks} />}
    {view === "contracts" && !loading && !error && snapshot && <PersonalContractsList snapshot={snapshot} />}
    {view === "payments" && !loading && !error && <PersonalPaymentsList payments={paymentHistory} />}
    {view === "events" && !loading && !error && snapshot && <PersonalEventsList events={snapshot.events} />}
  </div>;
}
