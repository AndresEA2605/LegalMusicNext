"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { WorkPlaybackIndicator } from "./work-playback-indicator";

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
      <div className="personal-contract-summary"><div className="personal-status-inline"><b>{contract.title}</b><span className={`status-pill status-${contract.status}`}>{friendlyContractStatus(contract.status)}</span></div><small>{contract.studioName} · {contract.myRole}</small></div>
      <div className="personal-contract-actions">
        <div className="personal-contract-meta">{contract.amountMinor !== null && contract.currency && <strong>{formatMoney(contract.amountMinor, contract.currency)}</strong>}{contract.startDate && <small>{formatDate(contract.startDate, true)}{contract.endDate ? ` – ${formatDate(contract.endDate, true)}` : ""}</small>}</div>
        <button className="secondary-button" type="button" aria-expanded={expandedId === contract.id} onClick={() => void toggleDetails(contract.id)}>{loadingId === contract.id ? "Cargando…" : expandedId === contract.id ? "Cerrar contrato" : "Ver contrato"}</button>
      </div>
      {expandedId === contract.id && <div className="personal-contract-detail">
        {loadingId === contract.id ? <p className="personal-muted">Cargando detalles del contrato…</p> : detail && <>
          <div className="personal-contract-facts">
            <span><small>Tipo</small><b>{detail.type}</b></span>
            <span><small>Estado</small><b>{friendlyContractStatus(detail.status)}</b></span>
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
