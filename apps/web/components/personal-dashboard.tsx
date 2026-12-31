"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { formatDate, formatMoney } from "../lib/formatting";
import { parseDriveAudioLink } from "../lib/drive-audio";
import { createContractPdf } from "../lib/contract-pdf";
import { downloadCalendarEvent, icsCalendarProvider } from "../lib/integrations/calendar";
import { whatsappProvider } from "../lib/integrations/messaging";
import { openCollaboratorContact } from "../lib/collaborator-contact-events";
import {
  parsePersonalContractDetail,
  parsePersonalDashboard,
  parsePersonalEvents,
  parsePersonalPaymentHistory,
  parsePersonalWorks,
  type PersonalContractDetail,
  type PersonalDashboard as PersonalDashboardData,
  type PersonalEvent,
  type PersonalPayment,
  type PersonalWork,
} from "../lib/personal-dashboard-data";
import { useStudio } from "./studio-context";
import { LoadingState } from "./loading-state";
import { CollaboratorInvitationList } from "./collaborator-invitations";
import { useCatalogAudioPlayer } from "./catalog-audio-player";
import { WorkPlaybackIndicator } from "./work-playback-indicator";
import { AccessibleModal } from "./accessible-modal";

type PersonalDashboardView = "overview" | "works" | "contracts" | "payments" | "events";

const pageCopy: Record<PersonalDashboardView, { eyebrow: string; title: string; description: string }> = {
  overview: { eyebrow: "TU ESPACIO PERSONAL", title: "Inicio", description: "Un resumen de tu actividad en los estudios que te han invitado." },
  works: { eyebrow: "TU CATÁLOGO", title: "Mis obras", description: "Obras, roles y porcentajes vinculados a tu perfil." },
  contracts: { eyebrow: "TUS ACUERDOS", title: "Mis contratos", description: "Contratos en los que apareces como contraparte o participante." },
  payments: { eyebrow: "TU ACTIVIDAD FINANCIERA", title: "Mis pagos", description: "Consulta pagos pendientes, vencidos y recibidos." },
  events: { eyebrow: "TU AGENDA", title: "Mis eventos", description: "Próximas fechas y eventos vinculados a tu perfil." },
};

const workStatusOrder = ["lanzada", "en_proceso", "borrador", "archivada"] as const;
const workStatusLabels: Record<string, string> = {
  lanzada: "Lanzada",
  en_proceso: "En proceso",
  borrador: "Borrador",
  archivada: "Archivada",
  registered: "Registrada",
};
const workStatusGroupTitles: Record<string, string> = {
  lanzada: "Lanzadas",
  en_proceso: "En proceso",
  borrador: "En borrador",
  archivada: "Archivadas",
  registered: "Registradas",
};
const contractStatusLabels: Record<string, string> = {
  borrador: "Borrador",
  firmado: "Firmado",
  en_ejecucion: "En ejecución",
  completado: "Completado",
  cancelado: "Cancelado",
};

function friendlyWorkStatus(status: string) {
  return workStatusLabels[status] ?? status.replaceAll("_", " ");
}

function friendlyContractStatus(status: string) {
  return contractStatusLabels[status] ?? status.replaceAll("_", " ");
}

function studioMonogram(studioName: string) {
  const letters = studioName
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  return letters || "LM";
}

type WorkPrelaunchProgress = {
  work_id: string;
  has_plan: boolean;
  total_tasks: number;
  completed_tasks: number;
  progress_percent: number;
};

type WorkGroupBy = "status" | "studio" | "audio" | "none";

function PersonalWorksList({ works }: Readonly<{ works: PersonalWork[] }>) {
  const [query, setQuery] = useState("");
  const [studioFilter, setStudioFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [audioFilter, setAudioFilter] = useState<"" | "with_audio" | "without_audio">("");
  const [splitsFilter, setSplitsFilter] = useState<"" | "with_splits" | "without_splits">("");
  const [groupBy, setGroupBy] = useState<WorkGroupBy>("status");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [prelaunchByWork, setPrelaunchByWork] = useState<Map<string, WorkPrelaunchProgress>>(new Map());
  const [loadingWorkId, setLoadingWorkId] = useState<string | null>(null);
  const [playError, setPlayError] = useState<string | null>(null);
  const { track, playing, loading: playbackLoading, playTrack, prepareAudio, toggle } = useCatalogAudioPlayer();

  const studioIdsKey = useMemo(
    () => [...new Set(works.map((work) => work.studioId))].sort().join(","),
    [works],
  );

  useEffect(() => {
    const studioIds = studioIdsKey ? studioIdsKey.split(",") : [];
    if (studioIds.length === 0) {
      setPrelaunchByWork(new Map());
      return;
    }
    let cancelled = false;
    void (async () => {
      const supabase = createClient();
      const nextMap = new Map<string, WorkPrelaunchProgress>();
      await Promise.all(studioIds.map(async (studioId) => {
        try {
          const { data } = await supabase.rpc("get_work_prelaunch_progress", { target_studio_id: studioId });
          if (!Array.isArray(data)) return;
          for (const row of data) {
            if (typeof row === "object" && row !== null && typeof (row as Record<string, unknown>).work_id === "string") {
              const item = row as WorkPrelaunchProgress;
              if (item.has_plan) {
                nextMap.set(`${studioId}:${item.work_id}`, item);
              }
            }
          }
        } catch {
          // Ignore optional prelaunch progress errors so the catalog stays visible.
        }
      }));
      if (!cancelled) setPrelaunchByWork(nextMap);
    })();
    return () => {
      cancelled = true;
    };
  }, [studioIdsKey]);

  const studioNames = useMemo(
    () => [...new Set(works.map((work) => work.studioName))].sort((a, b) => a.localeCompare(b, "es")),
    [works],
  );

  const hasSplits = (work: PersonalWork) =>
    work.compositionPercentage !== null
    || work.lyricsPercentage !== null
    || work.publishingPercentage !== null
    || work.masterPercentage !== null;

  const catalogStats = useMemo(() => {
    const byStatus: Record<string, number> = {};
    let withAudio = 0;
    let withSplits = 0;
    for (const work of works) {
      byStatus[work.status] = (byStatus[work.status] ?? 0) + 1;
      if (work.hasAudio) withAudio += 1;
      if (hasSplits(work)) withSplits += 1;
    }
    return {
      total: works.length,
      byStatus,
      withAudio,
      withoutAudio: works.length - withAudio,
      withSplits,
      withoutSplits: works.length - withSplits,
    };
  }, [works]);

  const statusOptions = useMemo(() => {
    const known = new Set<string>(workStatusOrder);
    const extras = Object.keys(catalogStats.byStatus).filter((status) => !known.has(status));
    return [...workStatusOrder, ...extras].filter((status) => (catalogStats.byStatus[status] ?? 0) > 0);
  }, [catalogStats.byStatus]);

  const normalizedQuery = query
    .trim()
    .toLocaleLowerCase("es")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

  const filteredWorks = useMemo(() => works.filter((work) => {
    if (studioFilter && work.studioName !== studioFilter) return false;
    if (statusFilter && work.status !== statusFilter) return false;
    if (audioFilter === "with_audio" && !work.hasAudio) return false;
    if (audioFilter === "without_audio" && work.hasAudio) return false;
    const assignedSplits = hasSplits(work);
    if (splitsFilter === "with_splits" && !assignedSplits) return false;
    if (splitsFilter === "without_splits" && assignedSplits) return false;
    if (!normalizedQuery) return true;
    const haystack = `${work.title} ${work.studioName} ${work.roles.join(" ")} ${friendlyWorkStatus(work.status)}`
      .toLocaleLowerCase("es")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    return haystack.includes(normalizedQuery);
  }), [audioFilter, normalizedQuery, splitsFilter, statusFilter, studioFilter, works]);

  const workSections = useMemo(() => {
    if (groupBy === "none") {
      return filteredWorks.length ? [{ id: "all", label: "Todas tus obras", items: filteredWorks }] : [];
    }
    if (groupBy === "studio") {
      const names = [...new Set(filteredWorks.map((work) => work.studioName))].sort((a, b) => a.localeCompare(b, "es"));
      return names.map((studioName, index) => ({
        id: `studio-${index}`,
        label: studioName,
        items: filteredWorks.filter((work) => work.studioName === studioName),
      }));
    }
    if (groupBy === "audio") {
      return [
        { id: "with_audio", label: "Con audio disponible", items: filteredWorks.filter((work) => work.hasAudio) },
        { id: "without_audio", label: "Sin audio vinculado", items: filteredWorks.filter((work) => !work.hasAudio) },
      ].filter((section) => section.items.length > 0);
    }
    const order = [...new Set([...workStatusOrder, ...filteredWorks.map((work) => work.status)])];
    return order
      .map((statusKey) => ({
        id: statusKey,
        label: workStatusGroupTitles[statusKey] ?? friendlyWorkStatus(statusKey),
        items: filteredWorks.filter((work) => work.status === statusKey),
      }))
      .filter((section) => section.items.length > 0);
  }, [filteredWorks, groupBy]);

  const hasActiveFilters = Boolean(query || studioFilter || statusFilter || audioFilter || splitsFilter);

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

  function renderWorkCard(work: PersonalWork) {
    const key = `${work.studioId}:${work.workId}`;
    const isOpen = selectedKey === key;
    const isPlayingThis = track?.workId === work.workId && playing;
    const isLoadingThis = loadingWorkId === work.workId || (playbackLoading && track?.workId === work.workId);
    const prelaunch = prelaunchByWork.get(key);
    const splits = [
      ["Comp.", "Composición", work.compositionPercentage],
      ["Letra", "Letra", work.lyricsPercentage],
      ["Pub.", "Publishing", work.publishingPercentage],
      ["Máster", "Máster", work.masterPercentage],
    ] as const;
    const assignedSplits = splits.filter(([, , value]) => value !== null);

    return (
      <article className={`work-card personal-work-card ${isOpen ? "work-card-open" : ""}`} key={key}>
        <div className="work-card-top">
          <button
            type="button"
            className="work-card-trigger"
            aria-expanded={isOpen}
            aria-label={`${isOpen ? "Ocultar detalles de" : "Ver detalles de"} ${work.title}`}
            onClick={() => setSelectedKey(isOpen ? null : key)}
          >
            <span className="work-card-cover" aria-hidden="true">
              <span>♫</span>
              <small>{studioMonogram(work.studioName)}</small>
            </span>
            <span className="work-card-info">
              <span className="work-card-topline">
                <span className="work-card-type">{work.studioName}</span>
                <span className={`status-pill status-${work.status}`}>{friendlyWorkStatus(work.status)}</span>
              </span>
              <strong>{work.title}</strong>
              <span className="work-card-genre">
                {work.roles.length ? work.roles.join(" · ") : "Participante vinculado"}
              </span>
              <span className="work-card-badges personal-work-badges">
                {assignedSplits.length > 0 ? assignedSplits.map(([shortLabel, , value]) => (
                  <span key={shortLabel} className="work-meta-badge is-has-isrc">
                    {shortLabel} {value}%
                  </span>
                )) : (
                  <span className="work-meta-badge">Porcentajes por definir</span>
                )}
              </span>
              {prelaunch && (
                <span
                  className="work-prelaunch-progress"
                  role="img"
                  title={`${prelaunch.completed_tasks} de ${prelaunch.total_tasks} tareas completadas`}
                  aria-label={`Prelanzamiento: ${prelaunch.progress_percent}% completado`}
                >
                  <span className="work-prelaunch-progress-bar" aria-hidden="true">
                    <i style={{ width: `${prelaunch.progress_percent}%` }} />
                  </span>
                  <b>{prelaunch.progress_percent}%</b>
                </span>
              )}
              <span className="work-card-footer">
                <span>{work.hasAudio ? "♪ Audio disponible" : "Sin audio vinculado"}</span>
                <span className="work-card-code">
                  {prelaunch ? "Con plan de lanzamiento" : assignedSplits.length > 0 ? "Splits asignados" : "Ver ficha"}
                </span>
              </span>
            </span>
            <span className="work-card-chevron" aria-hidden="true">{isOpen ? "⌃" : "↗"}</span>
          </button>
          <button
            type="button"
            className={`work-card-play ${isPlayingThis ? "is-playing" : ""} ${!work.hasAudio ? "is-unavailable" : ""}`}
            aria-label={isPlayingThis ? `Pausar ${work.title}` : work.hasAudio ? `Reproducir ${work.title}` : `${work.title} sin audio`}
            title={isPlayingThis ? "Pausar" : work.hasAudio ? "Reproducir tema" : "Sin audio vinculado"}
            disabled={!work.hasAudio || isLoadingThis}
            onClick={() => void playWork(work)}
          >
            {isLoadingThis ? "…" : isPlayingThis ? "Ⅱ" : "▶"}
          </button>
          <WorkPlaybackIndicator studioId={work.studioId} workId={work.workId} audioDriveUrl={work.audioDriveUrl} />
        </div>

        {isOpen && (
          <div className="record-detail">
            <div className="personal-work-detail-meta">
              <span><b>Estudio:</b> {work.studioName}</span>
              <span><b>Estado:</b> {friendlyWorkStatus(work.status)}</span>
              <span><b>Tus roles:</b> {work.roles.length ? work.roles.join(", ") : "Sin roles especificados"}</span>
            </div>
            <div className="personal-work-splits-grid" aria-label="Tus porcentajes en esta obra">
              {splits.map(([, label, value]) => (
                <div className={`personal-work-split-box ${value === null ? "is-empty" : ""}`} key={label}>
                  <small>{label}</small>
                  <strong>{value === null ? "Sin asignar" : `${value}%`}</strong>
                </div>
              ))}
            </div>
            <div className="record-actions">
              {prelaunch && (
                <Link className="primary-button prelaunch-open-button" href={`/prelaunch/${work.workId}`}>
                  Modo de prelanzamiento <span aria-hidden="true">→</span>
                </Link>
              )}
              <button
                type="button"
                className={work.hasAudio && !prelaunch ? "primary-button" : "secondary-button"}
                disabled={!work.hasAudio || isLoadingThis}
                onClick={() => void playWork(work)}
              >
                {isLoadingThis ? "Preparando…" : isPlayingThis ? "Pausar audio Ⅱ" : work.hasAudio ? "Reproducir audio ▶" : "Sin audio vinculado"}
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => openCollaboratorContact({
                  studioId: work.studioId,
                  requestType: "obra",
                  initialMessage: `Hola, tengo una consulta sobre los créditos, porcentajes o audio de la obra "${work.title}".`,
                })}
              >
                Consultar al estudio <span aria-hidden="true">↗</span>
              </button>
            </div>
          </div>
        )}
      </article>
    );
  }

  return <section className="workflow-panel works-panel personal-works-panel" aria-label="Catálogo de obras">
    <div className="works-panel-heading">
      <div>
        <p className="eyebrow">BIBLIOTECA</p>
        <h2>Tu repertorio</h2>
        <p>Explora tus canciones por etapa, estudio, porcentajes y reproducción de audio.</p>
      </div>
      <span className="works-total">
        <b>{filteredWorks.length}</b>
        <span>{filteredWorks.length === 1 ? "obra" : "obras"}</span>
      </span>
    </div>

    <div className="workflow-toolbar works-toolbar">
      <label className="workflow-search">
        <span aria-hidden="true">⌕</span>
        <input
          aria-label="Buscar mis obras"
          placeholder="Buscar por título, estudio o rol…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <label className="filter-label">
        <span>Proceso</span>
        <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
          <option value="">Todos ({catalogStats.total})</option>
          {statusOptions.map((status) => (
            <option key={status} value={status}>
              {friendlyWorkStatus(status)} ({catalogStats.byStatus[status] ?? 0})
            </option>
          ))}
        </select>
      </label>
      {studioNames.length > 1 && (
        <label className="filter-label">
          <span>Estudio</span>
          <select aria-label="Filtrar por estudio" value={studioFilter} onChange={(event) => setStudioFilter(event.target.value)}>
            <option value="">Todos ({studioNames.length})</option>
            {studioNames.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
      )}
      <label className="filter-label">
        <span>Separar por</span>
        <select value={groupBy} onChange={(event) => setGroupBy(event.target.value as WorkGroupBy)}>
          <option value="status">Etapa de proceso</option>
          <option value="studio">Estudio</option>
          <option value="audio">Audio disponible</option>
          <option value="none">Lista continua</option>
        </select>
      </label>
      {hasActiveFilters && (
        <button
          type="button"
          className="works-clear-filters"
          onClick={() => {
            setQuery("");
            setStudioFilter("");
            setStatusFilter("");
            setAudioFilter("");
            setSplitsFilter("");
          }}
        >
          Limpiar filtros
        </button>
      )}
      <span className="result-count" aria-live="polite">
        {filteredWorks.length} {filteredWorks.length === 1 ? "resultado" : "resultados"}
      </span>
    </div>

    {works.length > 0 && (
      <div className="works-quick-summary" aria-label="Filtros rápidos de tu catálogo">
        <div className="works-segment-group" role="group" aria-label="Audio disponible">
          <span className="works-filter-caption">Audio:</span>
          <button type="button" className={`works-filter-pill ${audioFilter === "" ? "is-active" : ""}`} onClick={() => setAudioFilter("")}>Todas</button>
          <button type="button" className={`works-filter-pill ${audioFilter === "with_audio" ? "is-active" : ""}`} onClick={() => setAudioFilter((current) => current === "with_audio" ? "" : "with_audio")}>♪ Con audio ({catalogStats.withAudio})</button>
          <button type="button" className={`works-filter-pill ${audioFilter === "without_audio" ? "is-active" : ""}`} onClick={() => setAudioFilter((current) => current === "without_audio" ? "" : "without_audio")}>Sin audio ({catalogStats.withoutAudio})</button>
        </div>
        <div className="works-segment-group" role="group" aria-label="Porcentajes asignados">
          <span className="works-filter-caption">Splits:</span>
          <button type="button" className={`works-filter-pill ${splitsFilter === "" ? "is-active" : ""}`} onClick={() => setSplitsFilter("")}>Todos</button>
          <button type="button" className={`works-filter-pill ${splitsFilter === "with_splits" ? "is-active" : ""}`} onClick={() => setSplitsFilter((current) => current === "with_splits" ? "" : "with_splits")}>Con splits ({catalogStats.withSplits})</button>
          <button type="button" className={`works-filter-pill ${splitsFilter === "without_splits" ? "is-active" : ""}`} onClick={() => setSplitsFilter((current) => current === "without_splits" ? "" : "without_splits")}>Por asignar ({catalogStats.withoutSplits})</button>
        </div>
      </div>
    )}

    {playError && <p className="form-error" role="alert" style={{ margin: "14px 28px 0" }}>{playError}</p>}

    {filteredWorks.length === 0 ? (
      <div className="works-empty-state">
        <span className="works-empty-art" aria-hidden="true">♫</span>
        <p className="eyebrow">{hasActiveFilters ? "SIN RESULTADOS" : "TU CATÁLOGO"}</p>
        <h2>{hasActiveFilters ? "No encontramos obras con esos filtros" : "Aún no tienes obras vinculadas"}</h2>
        <p>{hasActiveFilters ? "Prueba otra búsqueda o limpia alguno de los filtros." : "Cuando un estudio te vincule como participante o productor en una canción, aparecerá aquí con tus roles, porcentajes y audio."}</p>
        {hasActiveFilters ? (
          <button
            type="button"
            className="secondary-button"
            onClick={() => {
              setQuery("");
              setStudioFilter("");
              setStatusFilter("");
              setAudioFilter("");
              setSplitsFilter("");
            }}
          >
            Ver todas las obras
          </button>
        ) : (
          <button
            type="button"
            className="secondary-button"
            onClick={() => openCollaboratorContact({
              requestType: "obra",
              initialMessage: "Hola, quisiera verificar las obras vinculadas a mi perfil artístico.",
            })}
          >
            Consultar con el estudio <span aria-hidden="true">↗</span>
          </button>
        )}
      </div>
    ) : (
      <div className="works-sections-stack" aria-live="polite">
        {workSections.map((section) => (
          <section className="works-group-section" key={section.id} aria-label={section.label}>
            {groupBy !== "none" && (
              <header className="works-group-header">
                <div className="works-group-title">
                  <i className={`works-group-dot dot-${section.id}`} aria-hidden="true" />
                  <h3>{section.label}</h3>
                </div>
                <span className="works-group-count">
                  {section.items.length} {section.items.length === 1 ? "obra" : "obras"}
                </span>
              </header>
            )}
            <div className="works-grid">
              {section.items.map((work) => renderWorkCard(work))}
            </div>
          </section>
        ))}
      </div>
    )}
  </section>;
}

function copyTextValue(text: string, onDone: () => void) {
  if (!navigator.clipboard) return;
  void navigator.clipboard.writeText(text).then(onDone).catch(() => undefined);
}

function eventStatusLabel(status: string) {
  if (status === "completed") return "Realizado";
  if (status === "cancelled") return "Cancelado";
  if (status === "draft") return "Borrador";
  return "Programado";
}

function paymentStatusLabel(status: "pending" | "overdue" | "paid") {
  if (status === "paid") return "Pagado";
  if (status === "overdue") return "Vencido";
  return "Pendiente";
}

type PaymentActionTarget = {
  studioId: string;
  studioName: string;
  contractTitle: string;
  concept: string;
  amountMinor: number;
  currency: string;
  dueDate: string;
  studioContactEmail: string | null;
  studioContactPhone: string | null;
};

function PaymentActionModal({
  target,
  userId,
  onClose,
}: Readonly<{
  target: PaymentActionTarget | null;
  userId: string | null;
  onClose: () => void;
}>) {
  const [actionMode, setActionMode] = useState<"report_paid" | "request_link">("report_paid");
  const [method, setMethod] = useState("Transferencia bancaria");
  const [reference, setReference] = useState("");
  const [paymentDate, setPaymentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentNotice, setSentNotice] = useState<string | null>(null);
  const [copiedContact, setCopiedContact] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setActionMode("report_paid");
    setMethod("Transferencia bancaria");
    setReference("");
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setNotes("");
    setError(null);
    setSentNotice(null);
  }, [target]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target || !userId) return;
    setSending(true);
    setError(null);
    setSentNotice(null);
    const amountLabel = formatMoney(target.amountMinor, target.currency);
    const message = actionMode === "report_paid"
      ? [
        `Reporte de pago — Contrato: "${target.contractTitle}"`,
        `Concepto: ${target.concept} (${amountLabel} · vence ${formatDate(target.dueDate, true)})`,
        `Método: ${method}`,
        `Fecha del pago: ${paymentDate}`,
        reference.trim() ? `Referencia o soporte: ${reference.trim()}` : null,
        notes.trim() ? `Nota adicional: ${notes.trim()}` : null,
      ].filter(Boolean).join("\n")
      : [
        `Solicitud de enlace / datos para pagar — Contrato: "${target.contractTitle}"`,
        `Concepto: ${target.concept} (${amountLabel} · vence ${formatDate(target.dueDate, true)})`,
        notes.trim() ? `Mensaje: ${notes.trim()}` : "Hola, por favor indíquenme los datos bancarios o enlace para realizar este pago.",
      ].filter(Boolean).join("\n");

    try {
      const { error: insertError } = await createClient().from("collaborator_requests").insert({
        studio_id: target.studioId,
        user_id: userId,
        request_type: "pago",
        message: message.slice(0, 2000),
      });
      if (insertError) throw insertError;
      setSentNotice(actionMode === "report_paid"
        ? "Reporte enviado al estudio para validación. Puedes seguir el hilo desde Mi perfil."
        : "Solicitud enviada al estudio. Te responderán con los datos o enlace de pago en Mi perfil.");
    } catch (submitError) {
      setError(errorMessage(submitError, "No se pudo enviar el reporte al estudio."));
    } finally {
      setSending(false);
    }
  }

  return (
    <AccessibleModal
      open={Boolean(target)}
      onClose={onClose}
      closeDisabled={sending}
      dialogClassName="workflow-editor personal-payment-modal"
      labelledBy="payment-action-title"
    >
      {target && (
        <>
          <div className="editor-heading">
            <div>
              <p className="eyebrow">ACCIÓN SOBRE PAGO · {target.studioName}</p>
              <h2 id="payment-action-title">{target.concept}</h2>
            </div>
            <button className="close-button" type="button" aria-label="Cerrar" disabled={sending} onClick={onClose}>×</button>
          </div>

          <div className="personal-payment-modal-summary">
            <div><small>Contrato</small><b>{target.contractTitle}</b></div>
            <div><small>Valor</small><strong>{formatMoney(target.amountMinor, target.currency)}</strong></div>
            <div><small>Vencimiento</small><b>{formatDate(target.dueDate, true)}</b></div>
          </div>

          {(target.studioContactPhone || target.studioContactEmail) && (
            <div className="personal-studio-contact-box">
              <b>Contacto directo de {target.studioName} para pagos</b>
              <div className="personal-contact-pills">
                {target.studioContactPhone && (
                  <>
                    <a className="secondary-button" href={`tel:${target.studioContactPhone}`}>📞 {target.studioContactPhone}</a>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => copyTextValue(target.studioContactPhone ?? "", () => {
                        setCopiedContact("phone");
                        window.setTimeout(() => setCopiedContact(null), 1800);
                      })}
                    >
                      {copiedContact === "phone" ? "✓ Copiado" : "Copiar número"}
                    </button>
                  </>
                )}
                {target.studioContactEmail && (
                  <a className="secondary-button" href={`mailto:${target.studioContactEmail}`}>✉ {target.studioContactEmail}</a>
                )}
              </div>
            </div>
          )}

          <div className="personal-action-mode-tabs" role="tablist" aria-label="Tipo de gestión de pago">
            <button
              type="button"
              role="tab"
              aria-selected={actionMode === "report_paid"}
              className={actionMode === "report_paid" ? "is-active" : ""}
              onClick={() => { setActionMode("report_paid"); setSentNotice(null); setError(null); }}
            >
              Reportar pago realizado
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={actionMode === "request_link"}
              className={actionMode === "request_link" ? "is-active" : ""}
              onClick={() => { setActionMode("request_link"); setSentNotice(null); setError(null); }}
            >
              Pedir enlace o cuenta para pagar
            </button>
          </div>

          {error && <p className="form-error" role="alert">{error}</p>}
          {sentNotice && (
            <div className="form-success" role="status">
              {sentNotice}{" "}
              <Link href="/my-profile#requests" onClick={onClose}>Abrir mis solicitudes ↗</Link>
            </div>
          )}

          <form className="editor-form" onSubmit={(event) => void submit(event)}>
            {actionMode === "report_paid" ? (
              <div className="editor-grid">
                <label>Método usado
                  <select value={method} onChange={(event) => setMethod(event.target.value)} disabled={sending}>
                    <option value="Transferencia bancaria">Transferencia bancaria</option>
                    <option value="Nequi / Daviplata">Nequi / Daviplata</option>
                    <option value="PSE / Enlace de pago">PSE / Enlace de pago</option>
                    <option value="Tarjeta">Tarjeta</option>
                    <option value="Efectivo">Efectivo</option>
                    <option value="Otro">Otro</option>
                  </select>
                </label>
                <label>Fecha del pago
                  <input type="date" required value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} disabled={sending} />
                </label>
                <label className="field-wide">Referencia, comprobante o enlace <small>Recomendado para validación rápida</small>
                  <input
                    required
                    minLength={3}
                    maxLength={400}
                    value={reference}
                    onChange={(event) => setReference(event.target.value)}
                    placeholder="Ej. Comprobante #984512 o enlace al soporte en Drive"
                    disabled={sending}
                  />
                </label>
                <label className="field-wide">Notas adicionales <small>Opcional</small>
                  <textarea rows={2} maxLength={800} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Detalles del banco, titular o aclaración…" disabled={sending} />
                </label>
              </div>
            ) : (
              <div className="editor-grid">
                <label className="field-wide">Mensaje al estudio <small>Opcional — personaliza tu solicitud</small>
                  <textarea rows={3} maxLength={800} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Ej. Hola, quiero pagar esta cuota hoy; ¿me comparten los datos bancarios o enlace de cobro?" disabled={sending} />
                </label>
              </div>
            )}

            <div className="editor-footer">
              <button type="button" className="secondary-button" disabled={sending} onClick={onClose}>Cerrar</button>
              <button type="submit" className="primary-button" disabled={sending}>
                {sending ? "Enviando…" : actionMode === "report_paid" ? "Enviar reporte de pago" : "Solicitar datos de pago"}
              </button>
            </div>
          </form>
        </>
      )}
    </AccessibleModal>
  );
}

function PersonalContractsList({
  snapshot,
  userId,
}: Readonly<{
  snapshot: PersonalDashboardData;
  userId: string | null;
}>) {
  const [details, setDetails] = useState<Record<string, PersonalContractDetail>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [documentLoadingId, setDocumentLoadingId] = useState<string | null>(null);
  const [documentUrls, setDocumentUrls] = useState<Record<string, string>>({});
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [studioFilter, setStudioFilter] = useState("");
  const [paymentAction, setPaymentAction] = useState<PaymentActionTarget | null>(null);
  const [error, setError] = useState<string | null>(null);

  const studioNames = useMemo(
    () => [...new Set(snapshot.contracts.map((contract) => contract.studioName))].sort((a, b) => a.localeCompare(b, "es")),
    [snapshot.contracts],
  );
  const normalizedQuery = query.trim().toLocaleLowerCase("es");
  const filteredContracts = useMemo(() => snapshot.contracts.filter((contract) => {
    if (statusFilter && contract.status !== statusFilter) return false;
    if (studioFilter && contract.studioName !== studioFilter) return false;
    if (!normalizedQuery) return true;
    return `${contract.title} ${contract.studioName} ${contract.myRole} ${contract.type}`
      .toLocaleLowerCase("es")
      .includes(normalizedQuery);
  }), [normalizedQuery, snapshot.contracts, statusFilter, studioFilter]);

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

  function downloadPdfSummary(detail: PersonalContractDetail) {
    if (detail.amountMinor === null || !detail.currency) return;
    const { blob, fileName } = createContractPdf({
      title: detail.title,
      contractType: detail.type,
      personName: detail.studioName,
      amountMinor: detail.amountMinor,
      currency: detail.currency,
      startDate: detail.startDate,
      endDate: detail.endDate,
      status: friendlyContractStatus(detail.status),
      description: detail.description,
      paymentFrequency: detail.paymentFrequency,
      payments: detail.payments.map((payment) => ({
        concept: payment.concept,
        amountMinor: payment.amountMinor,
        currency: payment.currency,
        dueDate: payment.dueDate,
        status: paymentStatusLabel(payment.status),
      })),
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return <section className="personal-section">
    <div className="section-heading"><div><h2>Contratos asociados a tu perfil</h2><p>Consulta vigencia, cuotas, documentos y reporta pagos o cambios directo al estudio</p></div><span className="personal-result-count">{filteredContracts.length}</span></div>
    {snapshot.contracts.length > 0 && (
      <div className="personal-page-toolbar personal-contracts-toolbar">
        <label className="personal-search">
          <span aria-hidden="true">⌕</span>
          <input aria-label="Buscar mis contratos" placeholder="Buscar contrato, estudio o rol…" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <label className="personal-studio-filter">
          <span>Estado</span>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="">Todos</option>
            {Object.entries(contractStatusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        {studioNames.length > 1 && (
          <label className="personal-studio-filter">
            <span>Estudio</span>
            <select value={studioFilter} onChange={(event) => setStudioFilter(event.target.value)}>
              <option value="">Todos</option>
              {studioNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        )}
      </div>
    )}
    {error && <p className="form-error" role="alert">{error}</p>}
    {filteredContracts.length === 0 ? <p className="personal-muted">{snapshot.contracts.length ? "Ningún contrato coincide con los filtros." : "Aún no tienes contratos asociados."}</p> : <div className="personal-list">{filteredContracts.map((contract) => {
      const detail = details[contract.id];
      const nextUnpaid = detail?.payments.find((payment) => payment.status === "overdue" || payment.status === "pending");
      const paidTotal = detail?.payments.filter((payment) => payment.status === "paid").reduce((sum, payment) => sum + payment.amountMinor, 0) ?? 0;
      const pendingTotal = detail?.payments.filter((payment) => payment.status !== "paid").reduce((sum, payment) => sum + payment.amountMinor, 0) ?? 0;

      return <article className="personal-item personal-contract-item" key={`${contract.studioId}-${contract.id}`}>
        <div className="personal-contract-summary">
          <div className="personal-status-inline">
            <b>{contract.title}</b>
            <span className={`status-pill status-${contract.status}`}>{friendlyContractStatus(contract.status)}</span>
          </div>
          <small>{contract.studioName} · {contract.myRole}</small>
        </div>
        <div className="personal-contract-actions">
          <div className="personal-contract-meta">
            {contract.amountMinor !== null && contract.currency && <strong>{formatMoney(contract.amountMinor, contract.currency)}</strong>}
            {contract.startDate && <small>{formatDate(contract.startDate, true)}{contract.endDate ? ` – ${formatDate(contract.endDate, true)}` : ""}</small>}
          </div>
          <button className="secondary-button" type="button" aria-expanded={expandedId === contract.id} onClick={() => void toggleDetails(contract.id)}>
            {loadingId === contract.id ? "Cargando…" : expandedId === contract.id ? "Cerrar" : "Ver y gestionar"}
          </button>
        </div>
        {expandedId === contract.id && <div className="personal-contract-detail">
          {loadingId === contract.id ? <p className="personal-muted">Cargando detalles del contrato…</p> : detail && <>
            <div className="personal-contract-facts">
              <span><small>Tipo</small><b>{detail.type}</b></span>
              <span><small>Estado</small><b>{friendlyContractStatus(detail.status)}</b></span>
              {detail.paymentFrequency && <span><small>Frecuencia de pago</small><b>{detail.paymentFrequency}</b></span>}
              {detail.amountMinor !== null && detail.currency && <span><small>Valor total</small><b>{formatMoney(detail.amountMinor, detail.currency)}</b></span>}
              {detail.payments.length > 0 && detail.currency && (
                <>
                  <span><small>Pagado</small><b>{formatMoney(paidTotal, detail.currency)}</b></span>
                  <span><small>Por atender</small><b>{formatMoney(pendingTotal, detail.currency)}</b></span>
                </>
              )}
              {detail.startDate && <span><small>Vigencia</small><b>{formatDate(detail.startDate, true)}{detail.endDate ? ` – ${formatDate(detail.endDate, true)}` : ""}</b></span>}
            </div>
            {detail.works.length > 0 && <p className="personal-contract-description"><b>Obras vinculadas:</b> {detail.works.join(", ")}</p>}
            {detail.description && <p className="personal-contract-description">{detail.description}</p>}

            {detail.payments.length > 0 && (
              <div className="personal-contract-schedule">
                <div className="personal-contract-schedule-head">
                  <b>Calendario de cuotas ({detail.payments.length})</b>
                  {nextUnpaid && detail.studioId && (
                    <button
                      type="button"
                      className="primary-button"
                      onClick={() => setPaymentAction({
                        studioId: detail.studioId ?? contract.studioId,
                        studioName: detail.studioName,
                        contractTitle: detail.title,
                        concept: nextUnpaid.concept,
                        amountMinor: nextUnpaid.amountMinor,
                        currency: nextUnpaid.currency,
                        dueDate: nextUnpaid.dueDate,
                        studioContactEmail: detail.studioContact.email,
                        studioContactPhone: detail.studioContact.phone,
                      })}
                    >
                      Reportar o pagar cuota
                    </button>
                  )}
                </div>
                <div className="personal-contract-installments">
                  {detail.payments.map((payment) => (
                    <div className={`personal-installment-row is-${payment.status}`} key={payment.id}>
                      <div>
                        <b>{payment.concept}</b>
                        <small>
                          {payment.status === "paid"
                            ? `Pagado${payment.paidAt ? ` el ${formatDate(payment.paidAt, true)}` : ""}${payment.paymentMethod ? ` · ${payment.paymentMethod}` : ""}`
                            : payment.status === "overdue"
                              ? `Vencida desde ${formatDate(payment.dueDate, true)}`
                              : `Vence ${formatDate(payment.dueDate, true)}`}
                        </small>
                      </div>
                      <strong>{formatMoney(payment.amountMinor, payment.currency)}</strong>
                      <span className={`status-pill status-${payment.status === "paid" ? "completado" : payment.status === "overdue" ? "cancelado" : "borrador"}`}>
                        {paymentStatusLabel(payment.status)}
                      </span>
                      {payment.status !== "paid" && detail.studioId && (
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => setPaymentAction({
                            studioId: detail.studioId ?? contract.studioId,
                            studioName: detail.studioName,
                            contractTitle: detail.title,
                            concept: payment.concept,
                            amountMinor: payment.amountMinor,
                            currency: payment.currency,
                            dueDate: payment.dueDate,
                            studioContactEmail: detail.studioContact.email,
                            studioContactPhone: detail.studioContact.phone,
                          })}
                        >
                          Gestionar pago
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detail.documents.length > 0 && <div className="personal-contract-documents">
              <b>Documentos del contrato</b>
              {detail.documents.map((document) => documentUrls[document.id]
                ? <a className="secondary-button" href={documentUrls[document.id]} target="_blank" rel="noopener noreferrer" key={document.id}>{document.fileName} ↗</a>
                : <button className="secondary-button" type="button" key={document.id} disabled={documentLoadingId === document.id} onClick={() => void openDocument(document)}>{documentLoadingId === document.id ? "Preparando…" : `Abrir ${document.fileName}`}</button>)}
            </div>}

            <div className="personal-contract-footer-actions">
              {detail.isCounterparty && detail.amountMinor !== null && detail.currency && (
                <button type="button" className="secondary-button" onClick={() => downloadPdfSummary(detail)}>
                  Descargar resumen PDF
                </button>
              )}
              {detail.studioContact.phone && (
                <a className="secondary-button" href={`tel:${detail.studioContact.phone}`}>📞 Llamar al estudio</a>
              )}
              {detail.status === "borrador" && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => openCollaboratorContact({
                    studioId: contract.studioId,
                    requestType: "contrato",
                    initialMessage: `Hola, revisé el borrador del contrato "${detail.title}" y confirmo que estoy de acuerdo para pasar a firma.`,
                  })}
                >
                  Confirmar borrador ↗
                </button>
              )}
              <button
                className="secondary-button"
                type="button"
                onClick={() => openCollaboratorContact({
                  studioId: contract.studioId,
                  requestType: "contrato",
                  initialMessage: `Hola, quiero proponer un ajuste o consultar sobre el contrato "${detail.title}".`,
                })}
              >
                Consultar o pedir cambio ↗
              </button>
            </div>
          </>}
        </div>}
      </article>;
    })}</div>}
    <PaymentActionModal target={paymentAction} userId={userId} onClose={() => setPaymentAction(null)} />
  </section>;
}

function whatsappHrefFor(phone: string | null, message: string): string | null {
  if (!phone) return null;
  try {
    return whatsappProvider.createMessageUrl({ phone, displayName: "Contacto" }, message);
  } catch {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 8) return null;
    return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
  }
}

function PersonalEventsList({ events }: Readonly<{ events: PersonalEvent[] }>) {
  const today = new Date().toISOString().slice(0, 10);
  const [scope, setScope] = useState<"upcoming" | "past" | "all">("upcoming");
  const [studioFilter, setStudioFilter] = useState("");
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(() => {
    const firstUpcoming = events.find((event) => event.eventDate >= today);
    return firstUpcoming ? `${firstUpcoming.studioId}:${firstUpcoming.id}` : events[0] ? `${events[0].studioId}:${events[0].id}` : null;
  });
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const studioNames = useMemo(
    () => [...new Set(events.map((event) => event.studioName))].sort((a, b) => a.localeCompare(b, "es")),
    [events],
  );
  const normalizedQuery = query.trim().toLocaleLowerCase("es");

  const filteredEvents = useMemo(() => events.filter((event) => {
    if (scope === "upcoming" && event.eventDate < today) return false;
    if (scope === "past" && event.eventDate >= today) return false;
    if (studioFilter && event.studioName !== studioFilter) return false;
    if (!normalizedQuery) return true;
    const haystack = [
      event.name,
      event.studioName,
      event.venue,
      event.contact?.displayName,
      event.contact?.phone,
      event.notes,
      ...event.works.map((work) => work.title),
    ].filter(Boolean).join(" ").toLocaleLowerCase("es");
    return haystack.includes(normalizedQuery);
  }), [events, normalizedQuery, scope, studioFilter, today]);

  const upcomingCount = events.filter((event) => event.eventDate >= today).length;
  const pastCount = events.length - upcomingCount;

  function triggerCopy(key: string, value: string) {
    copyTextValue(value, () => {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    });
  }

  return <section className="personal-section">
    <div className="section-heading">
      <div>
        <h2>Logística y fechas vinculadas</h2>
        <p>Direcciones, horarios de prueba de sonido/show, contactos directos y rider técnico</p>
      </div>
      <span className="personal-result-count">{filteredEvents.length} {filteredEvents.length === 1 ? "evento" : "eventos"}</span>
    </div>

    {events.length > 0 && (
      <div className="personal-events-controls">
        <div className="events-filter-list" role="group" aria-label="Filtrar eventos por fecha">
          <button type="button" className={`events-filter ${scope === "upcoming" ? "is-active" : ""}`} onClick={() => setScope("upcoming")}>
            Próximos <span>{upcomingCount}</span>
          </button>
          <button type="button" className={`events-filter ${scope === "past" ? "is-active" : ""}`} onClick={() => setScope("past")}>
            Pasados <span>{pastCount}</span>
          </button>
          <button type="button" className={`events-filter ${scope === "all" ? "is-active" : ""}`} onClick={() => setScope("all")}>
            Todos <span>{events.length}</span>
          </button>
        </div>

        <div className="personal-page-toolbar">
          <label className="personal-search">
            <span aria-hidden="true">⌕</span>
            <input aria-label="Buscar en mis eventos" placeholder="Buscar evento, dirección, contacto o canción…" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          {studioNames.length > 1 && (
            <label className="personal-studio-filter">
              <span>Estudio</span>
              <select value={studioFilter} onChange={(event) => setStudioFilter(event.target.value)}>
                <option value="">Todos</option>
                {studioNames.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
          )}
        </div>
      </div>
    )}

    {filteredEvents.length === 0 ? (
      <p className="personal-muted">
        {events.length === 0 ? "Aún no tienes eventos asociados a tu perfil." : "No hay eventos en esta vista con los filtros actuales."}
      </p>
    ) : (
      <div className="personal-events-grid">
        {filteredEvents.map((event) => {
          const key = `${event.studioId}:${event.id}`;
          const isOpen = expandedId === key;
          const dateObj = new Date(`${event.eventDate}T12:00:00`);
          const dayNum = Number.isNaN(dateObj.getTime()) ? "--" : String(dateObj.getDate()).padStart(2, "0");
          const monthShort = Number.isNaN(dateObj.getTime()) ? "" : dateObj.toLocaleDateString("es-CO", { month: "short" }).replace(".", "");
          const weekdayShort = Number.isNaN(dateObj.getTime()) ? "" : dateObj.toLocaleDateString("es-CO", { weekday: "short" }).replace(".", "");
          const mapsUrl = event.venue ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.venue)}` : null;
          const contactPhone = event.contact?.whatsapp || event.contact?.phone || event.studioContact.phone;
          const waHref = whatsappHrefFor(contactPhone, `Hola, te escribo por el evento "${event.name}" del ${formatDate(event.eventDate, true)}.`);
          const hasRiderDetails = Boolean(
            event.rider && (
              event.rider.pa || event.rider.monitoring || event.rider.backline
              || event.rider.production || event.rider.stageNotes || event.rider.microphones.length > 0
            ),
          );

          return (
            <article className={`personal-event-card ${event.eventDate < today ? "is-past" : ""} ${isOpen ? "is-open" : ""}`} key={key}>
              <div className="personal-event-summary">
                <div className="event-date-block" aria-hidden="true">
                  <b>{dayNum}</b>
                  <span>{monthShort}</span>
                  <small>{weekdayShort}</small>
                </div>
                <div className="personal-event-head-copy">
                  <div className="personal-status-inline">
                    <span className="work-card-type">{event.studioName}</span>
                    <span className={`status-pill status-${event.status === "completed" ? "completado" : event.status === "cancelled" ? "cancelado" : event.status === "draft" ? "borrador" : "en_proceso"}`}>
                      {eventStatusLabel(event.status)}
                    </span>
                  </div>
                  <h3>{event.name}</h3>
                  <div className="personal-event-quick-facts">
                    <span>◷ {formatDate(event.eventDate, true)}{event.showTime ? ` · Show ${event.showTime.slice(0, 5)}` : ""}{event.soundcheckTime ? ` · Prueba ${event.soundcheckTime.slice(0, 5)}` : ""}</span>
                    <span>⌖ {event.venue || "Dirección por confirmar con el estudio"}</span>
                    {(event.contact || event.studioContact.phone) && (
                      <span>☎ {event.contact ? `${event.contact.displayName}${event.contact.phone ? ` (${event.contact.phone})` : ""}` : `Estudio (${event.studioContact.phone})`}</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="secondary-button"
                  aria-expanded={isOpen}
                  onClick={() => setExpandedId(isOpen ? null : key)}
                >
                  {isOpen ? "Ocultar detalles" : "Cómo llegar y contactos"}
                </button>
              </div>

              {isOpen && (
                <div className="personal-event-details">
                  <div className="personal-event-detail-columns">
                    <section className="personal-event-box">
                      <h4>Ubicación y horarios</h4>
                      <p><b>Dirección / Venue:</b> {event.venue || "Por confirmar"}</p>
                      <p><b>Fecha:</b> {formatDate(event.eventDate, true)}</p>
                      <p><b>Prueba de sonido:</b> {event.soundcheckTime ? event.soundcheckTime.slice(0, 5) : "Por confirmar"}</p>
                      <p><b>Hora del show:</b> {event.showTime ? event.showTime.slice(0, 5) : "Por confirmar"}</p>
                      {event.capacity !== null && <p><b>Aforo estimado:</b> {event.capacity.toLocaleString("es-CO")} personas</p>}
                      {event.venue && (
                        <div className="personal-contact-pills">
                          {mapsUrl && <a className="primary-button" href={mapsUrl} target="_blank" rel="noopener noreferrer">Cómo llegar (Mapa ↗)</a>}
                          <button type="button" className="secondary-button" onClick={() => triggerCopy(`venue-${key}`, event.venue ?? "")}>
                            {copiedKey === `venue-${key}` ? "✓ Dirección copiada" : "Copiar dirección"}
                          </button>
                        </div>
                      )}
                    </section>

                    <section className="personal-event-box">
                      <h4>Contactos para llegar y coordinar</h4>
                      {event.contact ? (
                        <>
                          <p><b>Responsable del evento:</b> {event.contact.displayName}{event.contact.companyName ? ` · ${event.contact.companyName}` : ""}</p>
                          <p><b>Teléfono:</b> {event.contact.phone || "Sin teléfono registrado"}</p>
                          {event.contact.email && <p><b>Correo:</b> {event.contact.email}</p>}
                        </>
                      ) : (
                        <p className="personal-muted">Este evento no tiene un coordinador externo asignado; usa el contacto del estudio.</p>
                      )}
                      {(event.studioContact.phone || event.studioContact.email) && (
                        <p><b>Contacto {event.studioName}:</b> {[event.studioContact.phone, event.studioContact.email].filter(Boolean).join(" · ")}</p>
                      )}
                      <div className="personal-contact-pills">
                        {(event.contact?.phone || event.studioContact.phone) && (
                          <a className="secondary-button" href={`tel:${event.contact?.phone || event.studioContact.phone}`}>
                            📞 Llamar ({event.contact?.phone || event.studioContact.phone})
                          </a>
                        )}
                        {(event.contact?.phone || event.studioContact.phone) && (
                          <button
                            type="button"
                            className="secondary-button"
                            onClick={() => triggerCopy(`phone-${key}`, event.contact?.phone || event.studioContact.phone || "")}
                          >
                            {copiedKey === `phone-${key}` ? "✓ Número copiado" : "Copiar teléfono"}
                          </button>
                        )}
                        {waHref && (
                          <a className="secondary-button" href={waHref} target="_blank" rel="noopener noreferrer">
                            WhatsApp ↗
                          </a>
                        )}
                        {(event.contact?.email || event.studioContact.email) && (
                          <a className="secondary-button" href={`mailto:${event.contact?.email || event.studioContact.email}`}>
                            ✉ Enviar correo
                          </a>
                        )}
                      </div>
                    </section>
                  </div>

                  {event.works.length > 0 && (
                    <div className="personal-event-subbox">
                      <b>Repertorio vinculado ({event.works.length})</b>
                      <div className="personal-contact-pills">
                        {event.works.map((work) => <span className="work-meta-badge is-has-isrc" key={work.id}>♫ {work.title}</span>)}
                      </div>
                    </div>
                  )}

                  {event.notes && (
                    <div className="personal-event-subbox">
                      <b>Notas e instrucciones logísticas</b>
                      <p>{event.notes}</p>
                    </div>
                  )}

                  {hasRiderDetails && event.rider && (
                    <details className="personal-event-rider">
                      <summary>Rider técnico del evento</summary>
                      <div className="personal-event-rider-body">
                        {event.rider.pa && <p><b>PA / Sonido:</b> {event.rider.pa}</p>}
                        {event.rider.monitoring && <p><b>Monitoreo:</b> {event.rider.monitoring}</p>}
                        {event.rider.backline && <p><b>Backline:</b> {event.rider.backline}</p>}
                        {event.rider.production && <p><b>Producción y horarios:</b> {event.rider.production}</p>}
                        {event.rider.stageNotes && <p><b>Escenario:</b> {event.rider.stageNotes}</p>}
                        {event.rider.microphones.length > 0 && (
                          <div>
                            <b>Micrófonos ({event.rider.microphones.length}):</b>
                            <ul>
                              {event.rider.microphones.map((mic, index) => (
                                <li key={`${mic.name}-${index}`}>
                                  {mic.quantity} × {mic.name}{mic.intendedUse ? ` — ${mic.intendedUse}` : ""}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    </details>
                  )}

                  <div className="personal-contract-footer-actions">
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => downloadCalendarEvent(icsCalendarProvider, {
                        id: event.id,
                        title: `${event.name} (${event.studioName})`,
                        date: event.eventDate,
                        time: event.showTime,
                        venue: event.venue,
                        description: [
                          event.soundcheckTime ? `Prueba de sonido: ${event.soundcheckTime.slice(0, 5)}` : null,
                          event.contact ? `Contacto: ${event.contact.displayName}${event.contact.phone ? ` (${event.contact.phone})` : ""}` : null,
                          event.notes,
                        ].filter(Boolean).join("\n"),
                      })}
                    >
                      Descargar invitación (.ics)
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => openCollaboratorContact({
                        studioId: event.studioId,
                        requestType: "evento",
                        initialMessage: `Hola, tengo una consulta logística sobre el evento "${event.name}" (${formatDate(event.eventDate, true)}).`,
                      })}
                    >
                      Consultar evento al estudio ↗
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    )}
  </section>;
}

function PersonalPaymentsList({
  payments,
  userId,
}: Readonly<{
  payments: PersonalPayment[];
  userId: string | null;
}>) {
  const [statusFilter, setStatusFilter] = useState<"" | "pending" | "overdue" | "paid">("");
  const [studioFilter, setStudioFilter] = useState("");
  const [query, setQuery] = useState("");
  const [paymentAction, setPaymentAction] = useState<PaymentActionTarget | null>(null);

  const studioNames = useMemo(
    () => [...new Set(payments.map((payment) => payment.studioName))].sort((a, b) => a.localeCompare(b, "es")),
    [payments],
  );
  const normalizedQuery = query.trim().toLocaleLowerCase("es");

  const filteredPayments = useMemo(() => payments.filter((payment) => {
    if (statusFilter && payment.status !== statusFilter) return false;
    if (studioFilter && payment.studioName !== studioFilter) return false;
    if (!normalizedQuery) return true;
    return `${payment.concept} ${payment.contractTitle} ${payment.studioName} ${payment.paymentMethod ?? ""}`
      .toLocaleLowerCase("es")
      .includes(normalizedQuery);
  }), [normalizedQuery, payments, statusFilter, studioFilter]);

  const totalsByCurrency = filteredPayments.reduce<Record<string, { pending: number; overdue: number; paid: number }>>((totals, payment) => {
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
    const values = filteredPayments.map((payment) => [
      payment.studioName, payment.contractTitle, payment.concept, formatMoney(payment.amountMinor, payment.currency),
      payment.currency, payment.dueDate, paymentStatusLabel(payment.status), payment.paidAt ?? "", payment.paymentMethod ?? "", payment.notes ?? "",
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
    <div className="section-heading"><div><h2>Historial de pagos</h2><p>Reporta pagos realizados, pide enlaces de pago o consulta cuotas con el estudio</p></div>{filteredPayments.length > 0 && <button className="secondary-button" type="button" onClick={exportPayments}>Descargar CSV</button>}</div>
    {payments.length > 0 && (
      <div className="personal-page-toolbar personal-contracts-toolbar">
        <label className="personal-search">
          <span aria-hidden="true">⌕</span>
          <input aria-label="Buscar en mis pagos" placeholder="Buscar concepto, contrato o estudio…" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <label className="personal-studio-filter">
          <span>Estado</span>
          <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as "" | "pending" | "overdue" | "paid")}>
            <option value="">Todos ({payments.length})</option>
            <option value="overdue">Vencidos ({payments.filter((p) => p.status === "overdue").length})</option>
            <option value="pending">Pendientes ({payments.filter((p) => p.status === "pending").length})</option>
            <option value="paid">Pagados ({payments.filter((p) => p.status === "paid").length})</option>
          </select>
        </label>
        {studioNames.length > 1 && (
          <label className="personal-studio-filter">
            <span>Estudio</span>
            <select value={studioFilter} onChange={(event) => setStudioFilter(event.target.value)}>
              <option value="">Todos</option>
              {studioNames.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        )}
      </div>
    )}
    {filteredPayments.length === 0 ? <p className="personal-muted">{payments.length ? "Ningún pago coincide con los filtros." : "Aún no hay pagos asociados a tus contratos."}</p> : <>
      <div className="personal-payment-totals" aria-label="Totales por moneda">
        {Object.entries(totalsByCurrency).map(([currency, totals]) => <article key={currency}>
          <b>{currency}</b>
          <span><small>Pendiente</small><strong>{formatMoney(totals.pending, currency)}</strong></span>
          <span><small>Vencido</small><strong>{formatMoney(totals.overdue, currency)}</strong></span>
          <span><small>Recibido / pagado</small><strong>{formatMoney(totals.paid, currency)}</strong></span>
        </article>)}
      </div>
      <ul className="payment-priority-list">{filteredPayments.map((payment) => <li key={payment.id}>
      <div className="personal-row">
        <span className={`payment-priority-icon ${payment.status === "overdue" ? "overdue" : ""}`} aria-hidden="true">{payment.status === "paid" ? "✓" : payment.status === "overdue" ? "!" : "◷"}</span>
        <span className="payment-priority-copy"><b>{payment.concept}</b><small>{payment.contractTitle} · {payment.studioName} · {payment.status === "paid" ? `Pagado${payment.paidAt ? ` ${formatDate(payment.paidAt, true)}` : ""}` : payment.status === "overdue" ? `Vencido desde ${formatDate(payment.dueDate, true)}` : `Vence ${formatDate(payment.dueDate, true)}`}</small></span>
        <strong>{formatMoney(payment.amountMinor, payment.currency)}</strong>
      </div>
      {(payment.paymentMethod || payment.notes) && <div className="personal-payment-meta">
        {payment.paymentMethod && <span><small>Método</small>{payment.paymentMethod}</span>}
        {payment.notes && <span><small>Nota</small>{payment.notes}</span>}
      </div>}
      <div className="personal-payment-actions-row">
        {payment.status !== "paid" && payment.studioId && (
          <button
            className="primary-button personal-payment-cta"
            type="button"
            onClick={() => setPaymentAction({
              studioId: payment.studioId ?? "",
              studioName: payment.studioName,
              contractTitle: payment.contractTitle,
              concept: payment.concept,
              amountMinor: payment.amountMinor,
              currency: payment.currency,
              dueDate: payment.dueDate,
              studioContactEmail: payment.studioContactEmail,
              studioContactPhone: payment.studioContactPhone,
            })}
          >
            Reportar pago / pagar
          </button>
        )}
        <button className="secondary-button" type="button" onClick={() => openCollaboratorContact({
          studioId: payment.studioId ?? undefined,
          requestType: "pago",
          initialMessage: `Hola, quisiera consultar el pago "${payment.concept}" del contrato "${payment.contractTitle}".`,
        })}>Consultar este pago <span aria-hidden="true">↗</span></button>
      </div>
    </li>)}</ul>
    </>}
    <PaymentActionModal target={paymentAction} userId={userId} onClose={() => setPaymentAction(null)} />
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
  const { userId, username, refresh, invitations, error: workspaceError } = useStudio();
  const [snapshot, setSnapshot] = useState<PersonalDashboardData | null>(null);
  const [paymentHistory, setPaymentHistory] = useState<PersonalPayment[]>([]);
  const [personalWorks, setPersonalWorks] = useState<PersonalWork[]>([]);
  const [personalEvents, setPersonalEvents] = useState<PersonalEvent[]>([]);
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
      } else if (view === "events") {
        const { data, error: eventsError } = await supabase.rpc("get_personal_events");
        if (eventsError) throw eventsError;
        const events = parsePersonalEvents(data);
        if (currentRequest === requestId.current) setPersonalEvents(events);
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
        setPersonalEvents([]);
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
    {view === "contracts" && !loading && !error && snapshot && <PersonalContractsList snapshot={snapshot} userId={userId} />}
    {view === "payments" && !loading && !error && <PersonalPaymentsList payments={paymentHistory} userId={userId} />}
    {view === "events" && !loading && !error && <PersonalEventsList events={personalEvents} />}
  </div>;
}
