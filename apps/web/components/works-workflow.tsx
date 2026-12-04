"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { formatDate } from "../lib/formatting";
import { parseDriveAudioLink } from "../lib/drive-audio";
import { isRecord, isString, useWorkflowDraft } from "../lib/workflow-draft";
import { workErrorText } from "../lib/work-error";
import { distributeShares, fillMissingShares, shareFields, shareTotals, updateShare, validateShares, type ShareField } from "../lib/work-participant-shares";
import { GuidedProgress } from "./guided-progress";
import { RoleChoices, SelectOrCustom } from "./form-choice-fields";
import { LoadingState } from "./loading-state";
import { useStudio } from "./studio-context";
import { WorkAudioPanel } from "./work-audio-panel";
import { useCatalogAudioPlayer } from "./catalog-audio-player";

type Work = {
  id: string;
  title: string;
  alternative_title: string | null;
  status: string;
  allow_downloads: boolean;
  audio_drive_url: string | null;
  work_type: string | null;
  genre: string | null;
  release_date: string | null;
  language: string | null;
  isrc: string | null;
  iswc: string | null;
  description: string | null;
  notes: string | null;
};

type PersonOption = { id: string; display_name: string };
type ParticipantDraft = {
  person_id: string;
  roles: string;
  composition_percentage: string;
  lyrics_percentage: string;
  publishing_percentage: string;
  master_percentage: string;
};
type WorkDraft = Omit<Work, "id" | "audio_drive_url">;

const emptyWork: WorkDraft = {
  title: "", alternative_title: "", status: "borrador", allow_downloads: false, work_type: "",
  genre: "", release_date: "", language: "", isrc: "", iswc: "",
  description: "", notes: "",
};
const pageSize = 20;
const workSteps = ["Identidad", "Detalles", "Participantes", "Revisión"];
const workStepDescriptions = [
  "Título principal, tipo de lanzamiento, género y estado actual.",
  "Fecha de lanzamiento, idioma y códigos oficiales (opcionales).",
  "Agrega artistas o colaboradores y distribuye el 100% de cada derecho.",
  "Comprueba todos los datos y confirma antes de guardar la obra.",
];
const workTypes = ["Sencillo", "EP", "Álbum", "Mixtape", "Álbum en vivo", "Remix", "Video musical", "Instrumental", "Demo"];
const musicGenres = [
  "Reguetón", "Trap latino", "Rap / Hip-hop", "R&B", "Pop", "Pop latino", "Rock",
  "Rock alternativo", "Indie", "Electrónica", "House", "Techno", "Afrobeat",
  "Dancehall", "Salsa", "Bachata", "Merengue", "Cumbia", "Vallenato",
  "Regional mexicano", "Corridos tumbados", "Jazz", "Clásica", "Folk", "Cristiana",
];
const languages = ["Español", "Inglés", "Portugués", "Francés", "Italiano", "Alemán", "Japonés", "Coreano"];
const participantRoles = [
  "Composición", "Letra", "Interpretación", "Producción", "Producción ejecutiva",
  "Arreglos", "Beatmaking", "Músico/a de sesión", "Grabación", "Mezcla", "Masterización",
  "Diseño de sonido", "Fotografía", "Dirección audiovisual", "Dirección de fotografía",
  "Edición de video", "Diseño gráfico", "Dirección de arte", "Ilustración", "Estilismo",
  "Maquillaje", "Coreografía",
];
type WorkWorkflowDraft = { draft: WorkDraft; participants: ParticipantDraft[]; step: number };

function isParticipantDraft(value: unknown): value is ParticipantDraft {
  return isRecord(value)
    && ["person_id", "roles", "composition_percentage", "lyrics_percentage", "publishing_percentage", "master_percentage"]
      .every((key) => isString(value[key]));
}

function isWorkWorkflowDraft(value: unknown): value is WorkWorkflowDraft {
  if (!isRecord(value) || !isRecord(value.draft) || !Array.isArray(value.participants)
    || !value.participants.every(isParticipantDraft) || !Number.isInteger(value.step)
    || Number(value.step) < 0 || Number(value.step) >= workSteps.length) return false;
  const draft = value.draft;
  return ["title", "status", "alternative_title", "work_type", "genre", "release_date", "language", "isrc", "iswc", "description", "notes"]
    .every((key) => isString(draft[key]))
    && (draft.allow_downloads === undefined || typeof draft.allow_downloads === "boolean");
}

function isEmptyWorkDraft(value: WorkWorkflowDraft) {
  return value.step === 0
    && !value.draft.title
    && !value.draft.alternative_title
    && value.draft.status === "borrador"
    && !value.draft.allow_downloads
    && !value.draft.work_type
    && !value.draft.genre
    && !value.draft.release_date
    && !value.draft.language
    && !value.draft.isrc
    && !value.draft.iswc
    && !value.draft.description
    && !value.draft.notes
    && value.participants.length === 0;
}

function errorText(error: unknown) {
  return workErrorText(error);
}

function percentValue(value: string) {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function WorksWorkflow() {
  const { activeStudio, userId } = useStudio();
  const canManageWorks = Boolean(activeStudio && ["owner", "admin", "production"].includes(activeStudio.role));
  const [works, setWorks] = useState<Work[]>([]);
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [peopleLoaded, setPeopleLoaded] = useState(false);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Work | null>(null);
  const [draft, setDraft] = useState<WorkDraft>(emptyWork);
  const [step, setStep] = useState(0);
  const [participants, setParticipants] = useState<ParticipantDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Work | null>(null);
  const { track: playback, loading: playbackLoading, playing: playbackPlaying, playTrack, toggle: togglePlayback, close: closePlayback } = useCatalogAudioPlayer();
  const playRequestId = useRef(0);
  const loadRequestId = useRef(0);
  const workflowDraft = { draft, participants, step };
  const participantShareTotals = shareTotals(participants);
  const { warning: draftWarning, clear: clearDraft } = useWorkflowDraft({
    key: activeStudio && userId && !editing ? `legalmusic-wizard-v1:works:${userId}:${activeStudio.id}` : null,
    value: workflowDraft,
    restore: (saved) => {
      setDraft(saved.draft);
      setParticipants(saved.participants);
      setStep(saved.step);
    },
    reset: () => {
      setDraft(emptyWork);
      setParticipants([]);
      setStep(0);
    },
    isValid: isWorkWorkflowDraft,
    isEmpty: isEmptyWorkDraft,
  });

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(0);
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [search]);

  const loadWorks = useCallback(async () => {
    if (!activeStudio) return;
    const requestId = ++loadRequestId.current;
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      let request = supabase.from("works")
        .select("id, title, alternative_title, status, allow_downloads, audio_drive_url, work_type, genre, release_date, language, isrc, iswc, description, notes", { count: "exact" })
        .eq("studio_id", activeStudio.id);
      if (debouncedSearch) request = request.ilike("title", `%${debouncedSearch}%`);
      if (statusFilter) request = request.eq("status", statusFilter);
      const { data, error: queryError, count } = await request
        .order("title", { ascending: true })
        .range(page * pageSize, (page + 1) * pageSize - 1);
      if (queryError) throw queryError;
      if (requestId === loadRequestId.current) {
        setWorks((data ?? []) as Work[]);
        setTotal(count ?? 0);
      }
    } catch (loadError) {
      if (requestId === loadRequestId.current) {
        setError(errorText(loadError));
        setWorks([]);
        setTotal(0);
      }
    } finally {
      if (requestId === loadRequestId.current) setLoading(false);
    }
  }, [activeStudio, page, debouncedSearch, statusFilter]);

  useEffect(() => {
    void loadWorks();
    return () => { loadRequestId.current += 1; };
  }, [loadWorks]);
  useEffect(() => {
    setPeople([]);
    setPeopleLoaded(false);
  }, [activeStudio?.id]);

  useEffect(() => {
    setSelected(null);
    if (playback) closePlayback();
  }, [activeStudio?.id, closePlayback]);

  useEffect(() => () => { playRequestId.current += 1; }, []);

  const loadPeople = useCallback(async () => {
    if (!activeStudio || peopleLoaded) return;
    try {
      const { data, error: peopleError } = await createClient().from("people")
        .select("id, display_name").eq("studio_id", activeStudio.id).order("display_name").limit(500);
      if (peopleError) throw peopleError;
      setPeople((data ?? []) as PersonOption[]);
      setPeopleLoaded(true);
    } catch (loadError) {
      setError(errorText(loadError));
    }
  }, [activeStudio?.id, peopleLoaded]);

  useEffect(() => {
    if (editorOpen) void loadPeople();
  }, [editorOpen, loadPeople]);

  function startCreate() {
    setEditing(null);
    setError(null);
    setNotice(null);
    setEditorOpen(true);
  }

  async function startEdit(work: Work) {
    if (!activeStudio) return;
    setEditing(work);
    setStep(0);
    setDraft({
      title: work.title, alternative_title: work.alternative_title ?? "",
      status: work.status, allow_downloads: work.allow_downloads, work_type: work.work_type ?? "", genre: work.genre ?? "",
      release_date: work.release_date ?? "", language: work.language ?? "",
      isrc: work.isrc ?? "", iswc: work.iswc ?? "",
      description: work.description ?? "", notes: work.notes ?? "",
    });
    setParticipants([]);
    setError(null);
    setNotice(null);
    setEditorOpen(true);
    try {
      const { data, error: participantError } = await createClient().from("work_participants")
        .select("person_id, roles, composition_percentage, lyrics_percentage, publishing_percentage, master_percentage")
        .eq("studio_id", activeStudio.id).eq("work_id", work.id);
      if (participantError) throw participantError;
      setParticipants(fillMissingShares((data ?? []).map((participant) => ({
        person_id: participant.person_id,
        roles: participant.roles.join(", "),
        composition_percentage: participant.composition_percentage?.toString() ?? "",
        lyrics_percentage: participant.lyrics_percentage?.toString() ?? "",
        publishing_percentage: participant.publishing_percentage?.toString() ?? "",
        master_percentage: participant.master_percentage?.toString() ?? "",
      }))));
    } catch (loadError) {
      setError(errorText(loadError));
    }
  }

  async function saveWork(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step < workSteps.length - 1) {
      const stepError = validateStep(step);
      if (stepError) {
        setError(stepError);
        return;
      }
      setError(null);
      setStep((current) => current + 1);
      return;
    }
    const invalidStep = [0, 1, 2].find((index) => validateStep(index) !== null);
    if (invalidStep !== undefined) {
      setStep(invalidStep);
      setError(validateStep(invalidStep));
      return;
    }
    if (!activeStudio || !userId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const payload = {
      title: draft.title.trim(),
      alternative_title: draft.alternative_title?.trim() || null,
      status: draft.status,
      allow_downloads: draft.allow_downloads,
      work_type: draft.work_type?.trim() || null,
      genre: draft.genre?.trim() || null,
      release_date: draft.release_date || null,
      language: draft.language?.trim() || null,
      isrc: draft.isrc?.trim() || null,
      iswc: draft.iswc?.trim() || null,
      description: draft.description?.trim() || null,
      notes: draft.notes?.trim() || null,
    };
    try {
      const supabase = createClient();
      const result = editing
        ? await supabase.from("works").update(payload).eq("id", editing.id).eq("studio_id", activeStudio.id).select("id").single()
        : await supabase.from("works").insert({ ...payload, studio_id: activeStudio.id, created_by: userId }).select("id").single();
      if (result.error) throw result.error;

      const workId = result.data.id;
      const nextEditing = { ...payload, id: workId } as Work;
      const validParticipants = participants.filter((participant) => participant.person_id);
      if (validParticipants.length) {
        const rows = validParticipants.map((participant) => ({
          studio_id: activeStudio.id,
          work_id: workId,
          person_id: participant.person_id,
          roles: participant.roles.split(",").map((role) => role.trim()).filter(Boolean),
          composition_percentage: percentValue(participant.composition_percentage),
          lyrics_percentage: percentValue(participant.lyrics_percentage),
          publishing_percentage: percentValue(participant.publishing_percentage),
          master_percentage: percentValue(participant.master_percentage),
        }));
        const { error: participantSaveError } = await supabase.from("work_participants")
          .upsert(rows, { onConflict: "studio_id,work_id,person_id" });
        if (participantSaveError) {
          setEditing(nextEditing);
          throw new Error(`La obra se guardó, pero no se pudieron guardar sus participantes: ${participantSaveError.message}`);
        }
      }

      const cleanup = supabase.from("work_participants").delete()
        .eq("studio_id", activeStudio.id).eq("work_id", workId);
      const { error: removeError } = validParticipants.length > 0
        ? await cleanup.not("person_id", "in", `(${validParticipants.map((participant) => participant.person_id).join(",")})`)
        : await cleanup;
      if (removeError) {
        setEditing(nextEditing);
        throw new Error(`La obra se guardó, pero no se pudo actualizar la lista de participantes: ${removeError.message}`);
      }

      setEditorOpen(false);
      if (!editing) {
        clearDraft();
        setDraft(emptyWork);
        setParticipants([]);
        setStep(0);
      }
      setNotice(editing ? "Obra actualizada." : "Obra creada.");
      setPage(0);
      await loadWorks();
    } catch (saveError) {
      setError(errorText(saveError));
    } finally {
      setBusy(false);
    }
  }

  async function deleteWork(work: Work) {
    if (!activeStudio || !window.confirm(`¿Eliminar «${work.title}»? Esta acción no se puede deshacer.`)) return;
    setError(null);
    setNotice(null);
    try {
      const { error: deleteError } = await createClient().from("works")
        .delete().eq("id", work.id).eq("studio_id", activeStudio.id);
      if (deleteError) throw deleteError;
      setSelected(null);
      setNotice("Obra eliminada.");
      await loadWorks();
    } catch (deleteError) {
      setError(errorText(deleteError));
    }
  }

  function setDraftValue<K extends keyof WorkDraft>(key: K, value: WorkDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function addParticipant() {
    const available = people.find((person) => !participants.some((participant) => participant.person_id === person.id));
    if (!available) return;
    setError(null);
    setParticipants((current) => distributeShares([...current, {
      person_id: available.id, roles: "",
      composition_percentage: "", lyrics_percentage: "",
      publishing_percentage: "", master_percentage: "",
    }]));
  }

  function updateParticipant(index: number, patch: Partial<ParticipantDraft>) {
    setParticipants((current) => current.map((participant, position) => position === index ? { ...participant, ...patch } : participant));
  }

  function removeParticipant(index: number) {
    setError(null);
    setParticipants((current) => distributeShares(current.filter((_, position) => position !== index)));
  }

  function updateParticipantShare(index: number, field: ShareField, value: string) {
    setError(null);
    setParticipants((current) => updateShare(current, index, field, value));
  }

  function validateStep(currentStep: number) {
    if (currentStep === 0 && !draft.title.trim()) return "Escribe el título de la obra.";
    if (currentStep === 2) return validateShares(participants);
    return null;
  }

  function editSection(index: number) {
    setError(null);
    setStep(index);
  }

  async function playWork(work: Work) {
    if (playback?.workId === work.id) {
      togglePlayback();
      return;
    }

    if (!activeStudio) return;
    const requestId = ++playRequestId.current;
    setError(null);
    try {
      const driveLink = work.audio_drive_url ? parseDriveAudioLink(work.audio_drive_url) : null;
      if (driveLink) {
        const query = new URLSearchParams({ studioId: activeStudio.id, fileId: driveLink.fileId });
        playTrack({ workId: work.id, title: work.title, fileName: "Audio de Google Drive", src: `/api/works/${work.id}/audio?${query}` });
        return;
      }

      const supabase = createClient();
      const { data: links, error: linksError } = await supabase.from("file_works")
        .select("file_id").eq("studio_id", activeStudio.id).eq("work_id", work.id);
      if (linksError) throw linksError;
      const fileIds = (links ?? []).map((link) => link.file_id);
      if (!fileIds.length) throw new Error("Esta obra todavía no tiene un audio para reproducir.");

      const { data: files, error: filesError } = await supabase.from("files")
        .select("storage_path, file_name, media_type")
        .eq("studio_id", activeStudio.id)
        .in("id", fileIds)
        .like("media_type", "audio/%")
        .order("created_at", { ascending: false })
        .limit(1);
      if (filesError) throw filesError;
      const file = files?.[0];
      if (!file) throw new Error("Esta obra todavía no tiene un audio para reproducir.");

      const { data: signedUrls, error: signedUrlError } = await supabase.storage
        .from("legalmusic-private")
        .createSignedUrls([file.storage_path], 3600);
      if (signedUrlError) throw signedUrlError;
      const src = signedUrls?.[0]?.signedUrl;
      if (!src) throw new Error("No se pudo preparar el audio para reproducir.");
      if (requestId === playRequestId.current) playTrack({ workId: work.id, title: work.title, fileName: file.file_name, src });
    } catch (playError) {
      if (requestId === playRequestId.current) setError(playError instanceof Error ? playError.message : "No se pudo cargar el audio.");
    }
  }

  return <div className="content module-content works-page">
    <div className="welcome-row">
    <div><p className="eyebrow">CATÁLOGO MUSICAL</p><h1>Obras<span className="period">.</span></h1><p className="subheading">Tu repertorio, sus créditos y derechos en un solo lugar.</p></div>
      <button className="primary-button" type="button" onClick={startCreate}>{editing || isEmptyWorkDraft(workflowDraft) ? "Agregar obra" : "Continuar borrador"} <span aria-hidden="true">{editing || isEmptyWorkDraft(workflowDraft) ? "＋" : "›"}</span></button>
    </div>
    <section className="workflow-panel works-panel" aria-label="Catálogo de obras">
      <div className="works-panel-heading">
        <div><p className="eyebrow">BIBLIOTECA</p><h2>Tu catálogo</h2><p>Encuentra y administra tus lanzamientos y composiciones.</p></div>
        <span className="works-total"><b>{total}</b><span>{total === 1 ? "obra" : "obras"}</span></span>
      </div>
      <div className="workflow-toolbar works-toolbar">
        <label className="workflow-search"><span aria-hidden="true">⌕</span><input aria-label="Buscar obras" placeholder="Buscar por título…" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label className="filter-label"><span>Estado</span>
          <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(0); }}>
            <option value="">Todos</option><option value="borrador">Borrador</option><option value="en_proceso">En proceso</option><option value="lanzada">Lanzada</option><option value="archivada">Archivada</option>
          </select>
        </label>
        {(search || statusFilter) && <button type="button" className="works-clear-filters" onClick={() => { setSearch(""); setStatusFilter(""); setPage(0); }}>Limpiar filtros</button>}
        <span className="result-count" aria-live="polite">{loading ? "Actualizando…" : `${total} ${total === 1 ? "resultado" : "resultados"}`}</span>
      </div>
      {error && !editorOpen && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {loading ? <LoadingState label="Cargando tu catálogo…" rows={4} />
        : works.length === 0 ? <div className="works-empty-state"><span className="works-empty-art" aria-hidden="true">♫</span><p className="eyebrow">{search || statusFilter ? "SIN RESULTADOS" : "EMPIEZA TU CATÁLOGO"}</p><h2>{search || statusFilter ? "No encontramos esa obra" : "Tu música merece un buen catálogo"}</h2><p>{search || statusFilter ? "Prueba con otro título o quita los filtros para ver todas tus obras." : "Registra canciones, créditos y porcentajes para tener toda la información organizada."}</p>{search || statusFilter ? <button className="secondary-button" type="button" onClick={() => { setSearch(""); setStatusFilter(""); }}>Ver todas las obras</button> : <button className="primary-button" type="button" onClick={startCreate}>{editing || isEmptyWorkDraft(workflowDraft) ? "Agregar primera obra" : "Continuar borrador"}<span aria-hidden="true">＋</span></button>}</div>
        : <div className="works-grid" aria-live="polite">{works.map((work) => <article className={`work-card ${selected?.id === work.id ? "work-card-open" : ""}`} key={work.id}>
          <button type="button" className="work-card-trigger" onClick={() => setSelected(selected?.id === work.id ? null : work)} aria-expanded={selected?.id === work.id} aria-label={`${selected?.id === work.id ? "Ocultar detalles de" : "Ver detalles de"} ${work.title}`}>
            <span className="work-card-cover" aria-hidden="true"><span>♫</span><small>{work.release_date ? new Date(`${work.release_date}T00:00:00`).getFullYear() : "LM"}</small></span>
            <span className="work-card-info">
              <span className="work-card-topline"><span className="work-card-type">{work.work_type || "Obra musical"}</span><span className={`status-pill status-${work.status}`}>{work.status === "en_proceso" ? "En proceso" : work.status === "lanzada" ? "Lanzada" : work.status === "archivada" ? "Archivada" : "Borrador"}</span></span>
              <strong>{work.title}</strong>
              {work.alternative_title && <small className="work-card-alternative">{work.alternative_title}</small>}
              <span className="work-card-genre">{work.genre || "Género sin definir"}</span>
              <span className="work-card-footer"><span>{work.release_date ? `Lanzamiento · ${formatDate(work.release_date, true)}` : "Sin fecha de lanzamiento"}</span><span className="work-card-code">{work.isrc ? `ISRC · ${work.isrc}` : work.iswc ? `ISWC · ${work.iswc}` : "Sin código"}</span></span>
            </span>
            <span className="work-card-chevron" aria-hidden="true">{selected?.id === work.id ? "⌃" : "↗"}</span>
          </button>
          <button
            type="button"
            className={`work-card-play ${playback?.workId === work.id && playbackPlaying ? "is-playing" : ""}`}
            aria-label={playback?.workId === work.id && playbackPlaying ? `Pausar ${work.title}` : `Reproducir ${work.title}`}
            title={playback?.workId === work.id && playbackPlaying ? "Pausar" : "Reproducir tema"}
            disabled={playbackLoading && playback?.workId === work.id}
            onClick={() => void playWork(work)}
          >{playbackLoading && playback?.workId === work.id ? "…" : playback?.workId === work.id && playbackPlaying ? "Ⅱ" : "▶"}</button>
          {selected?.id === work.id && <div className="record-detail">
            {work.alternative_title && <p><b>Título alternativo:</b> {work.alternative_title}</p>}
            {work.release_date && <p><b>Lanzamiento:</b> {work.release_date}</p>}
            {work.language && <p><b>Idioma:</b> {work.language}</p>}
            {work.description && <p><b>Descripción:</b> {work.description}</p>}
            <WorkAudioPanel
              studioId={activeStudio?.id ?? ""}
              workId={work.id}
              canManage={canManageWorks}
              allowDownloads={false}
              userId={userId}
              audioDriveUrl={work.audio_drive_url}
              onDriveUrlChange={(audioDriveUrl) => {
                setWorks((current) => current.map((item) => item.id === work.id ? { ...item, audio_drive_url: audioDriveUrl } : item));
                setSelected((current) => current?.id === work.id ? { ...current, audio_drive_url: audioDriveUrl } : current);
              }}
            />
            <div className="record-actions"><button type="button" className="secondary-button" onClick={() => void startEdit(work)}>Editar obra y participantes</button><button type="button" className="danger-button" onClick={() => void deleteWork(work)}>Eliminar</button></div>
          </div>}
        </article>)}</div>}
      {total > pageSize && <nav className="pagination" aria-label="Paginación de obras"><button className="secondary-button" type="button" disabled={page === 0} onClick={() => setPage((current) => current - 1)}>Anterior</button><span>Página {page + 1} de {Math.ceil(total / pageSize)}</span><button className="secondary-button" type="button" disabled={(page + 1) * pageSize >= total} onClick={() => setPage((current) => current + 1)}>Siguiente</button></nav>}
    </section>

    {editorOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setEditorOpen(false); }}>
      <section className="workflow-editor workflow-editor-wide" role="dialog" aria-modal="true" aria-labelledby="work-editor-title">
        <div className="editor-heading"><div><p className="eyebrow">{editing ? "EDITAR OBRA" : "NUEVA OBRA"}</p><h2 id="work-editor-title">{editing ? `Editar: ${workSteps[step]}` : "Agregar obra"}</h2></div><button className="close-button" type="button" aria-label="Cerrar" onClick={() => setEditorOpen(false)}>×</button></div>
        <GuidedProgress steps={workSteps} currentStep={step} onSelectStep={editSection} allowFutureSteps={Boolean(editing)} descriptions={workStepDescriptions} />
        <form className="editor-form" onSubmit={(event) => void saveWork(event)}>
          {step === 0 && <div className="wizard-content">
            {!editing && <><h3>¿Qué obra vas a registrar?</h3><p>Empieza por el título y la información principal para identificarla en tu catálogo.</p></>}
            {editing && <h3>Información principal</h3>}
            <div className="editor-grid">
              <label className="field-wide">Título *<input required maxLength={240} value={draft.title} onChange={(event) => setDraftValue("title", event.target.value)} placeholder="Ej. Noche de estudio" autoFocus /></label>
              <label>Título alternativo <small>Opcional (versión, remix o subtítulo)</small><input maxLength={240} value={draft.alternative_title ?? ""} onChange={(event) => setDraftValue("alternative_title", event.target.value)} /></label>
              <label>Estado<select value={draft.status} onChange={(event) => setDraftValue("status", event.target.value)}><option value="borrador">Borrador</option><option value="en_proceso">En proceso</option><option value="lanzada">Lanzada</option><option value="archivada">Archivada</option></select></label>
              <SelectOrCustom label="Tipo de obra" value={draft.work_type ?? ""} options={workTypes} onChange={(value) => setDraftValue("work_type", value)} />
              <SelectOrCustom label="Género" value={draft.genre ?? ""} options={musicGenres} onChange={(value) => setDraftValue("genre", value)} />
            </div>
          </div>}
          {step === 1 && <div className="wizard-content">
            {!editing && <><h3>¿Qué detalles adicionales tienes?</h3><p>Todos los campos de este paso son opcionales y puedes completarlos más adelante.</p></>}
            {editing && <h3>Lanzamiento y códigos</h3>}
            <div className="editor-grid">
              <label>Fecha de lanzamiento<input type="date" value={draft.release_date ?? ""} onChange={(event) => setDraftValue("release_date", event.target.value)} /></label>
              <SelectOrCustom label="Idioma" value={draft.language ?? ""} options={languages} onChange={(value) => setDraftValue("language", value)} />
              <label>ISRC <small>Código de grabación (12 caracteres, ej. USRC17607839)</small><input maxLength={12} value={draft.isrc ?? ""} onChange={(event) => setDraftValue("isrc", event.target.value.toUpperCase())} placeholder="Opcional" /></label>
              <label>ISWC <small>Código de obra musical (ej. T-034.524.680-1)</small><input maxLength={20} value={draft.iswc ?? ""} onChange={(event) => setDraftValue("iswc", event.target.value.toUpperCase())} placeholder="Opcional" /></label>
              <label className="field-wide">Descripción<textarea rows={2} maxLength={4000} value={draft.description ?? ""} onChange={(event) => setDraftValue("description", event.target.value)} placeholder="Resumen creativo o detalles de lanzamiento…" /></label>
              <label className="field-wide">Notas internas <small>Visibles solo para el equipo del estudio</small><textarea rows={2} maxLength={4000} value={draft.notes ?? ""} onChange={(event) => setDraftValue("notes", event.target.value)} /></label>
            </div>
          </div>}
          {step === 2 && <section className="participants-editor">
            {!editing && <div className="wizard-content"><h3>¿Quién participa en esta obra?</h3><p>Agrega al equipo involucrado. Si agregas participantes, cada derecho debe sumar exactamente 100 %.</p></div>}
            <div className="wizard-helper-box">
              <b>Guía rápida de porcentajes (splits)</b>
              <span><b>Composición:</b> música y melodía · <b>Letra:</b> texto · <b>Publishing:</b> administración editorial · <b>Máster:</b> grabación sonora.</span>
            </div>
            <div className="participants-heading">
              <div><h3>{editing ? "Créditos y porcentajes" : "Participantes y reparto"}</h3><p>Al agregar o quitar personas, puedes ajustar los porcentajes manualmente o equilibrarlos en partes iguales.</p></div>
              <div className="participants-heading-actions">
                {participants.length > 1 && <button type="button" className="secondary-button" onClick={() => { setError(null); setParticipants((current) => distributeShares(current)); }}>Equilibrar 100%</button>}
                <button type="button" className="secondary-button" disabled={people.length === 0 || participants.length >= people.length} onClick={addParticipant}>＋ Agregar participante</button>
              </div>
            </div>
            {people.length === 0 ? <p className="inline-hint">Primero agrega personas al directorio. <Link href="/people">Ir a Artistas ↗</Link></p>
              : participants.length === 0 ? <p className="inline-hint">Todavía no hay participantes vinculados. Puedes continuar sin participantes o agregar uno ahora.</p>
              : <div className="participant-list">{participants.map((participant, index) => <div className="participant-card" key={`${participant.person_id}-${index}`}>
                <div className="participant-top"><label>Persona<select required value={participant.person_id} onChange={(event) => updateParticipant(index, { person_id: event.target.value })}>{people.filter((person) => person.id === participant.person_id || !participants.some((other, otherIndex) => otherIndex !== index && other.person_id === person.id)).map((person) => <option key={person.id} value={person.id}>{person.display_name}</option>)}</select></label><button type="button" className="remove-participant" aria-label="Quitar participante" onClick={() => removeParticipant(index)}>×</button></div>
                <RoleChoices label="Roles en esta obra" options={participantRoles} value={participant.roles.split(",").map((role) => role.trim()).filter(Boolean)} onChange={(roles) => updateParticipant(index, { roles: roles.join(", ") })} />
                <div className="share-grid">{([
                  ["composition_percentage", "Composición"], ["lyrics_percentage", "Letra"],
                  ["publishing_percentage", "Publishing"], ["master_percentage", "Máster"],
                ] as const).map(([key, label]) => <label key={key}>{label} %<input type="number" min="0" max="100" step="0.01" value={participant[key]} onChange={(event) => updateParticipantShare(index, key, event.target.value)} /></label>)}</div>
              </div>)}
                <div className="share-totals" role="status" aria-label="Totales de participación">
                  {shareFields.map(([field, label]) => {
                    const total = participantShareTotals[field];
                    const diff = Math.round((100 - total) * 100) / 100;
                    const statusText = diff === 0 ? "✓ 100%" : diff > 0 ? `${total.toFixed(2)}% (falta ${diff.toFixed(2)}%)` : `${total.toFixed(2)}% (sobra ${Math.abs(diff).toFixed(2)}%)`;
                    return <span className={diff === 0 ? "share-total-valid" : "share-total-invalid"} key={field}>{label}: <b>{statusText}</b></span>;
                  })}
                </div>
              </div>}
          </section>}
          {step === 3 && <div className="wizard-content">
            <h3>{editing ? "Revisa los cambios" : "Revisa antes de guardar"}</h3><p>{editing ? "Confirma para actualizar la obra." : "La obra no se creará hasta que confirmes."}</p>
            <div className="wizard-review">
              <section><div><h4>Identidad</h4><button type="button" className="text-button" onClick={() => editSection(0)}>Editar</button></div><p><b>{draft.title}</b>{draft.alternative_title ? ` · ${draft.alternative_title}` : ""}</p><p>{draft.work_type || "Tipo sin definir"} · {draft.genre || "Género sin definir"} · {draft.status}</p></section>
              <section><div><h4>Detalles</h4><button type="button" className="text-button" onClick={() => editSection(1)}>Editar</button></div><p>{draft.isrc ? `ISRC ${draft.isrc}` : "Sin ISRC"} · {draft.iswc ? `ISWC ${draft.iswc}` : "Sin ISWC"}</p><p>{draft.release_date || "Sin fecha de lanzamiento"} · {draft.language || "Idioma sin definir"}</p>{draft.description && <p>{draft.description}</p>}{draft.notes && <p>{draft.notes}</p>}</section>
              <section><div><h4>Participantes y reparto</h4><button type="button" className="text-button" onClick={() => editSection(2)}>Editar</button></div>{participants.length ? <>{participants.map((participant) => <p key={participant.person_id}><b>{people.find((person) => person.id === participant.person_id)?.display_name ?? "Persona"}</b> · {participant.roles || "Sin roles definidos"}<br />Composición {participant.composition_percentage}% · Letra {participant.lyrics_percentage}% · Publishing {participant.publishing_percentage}% · Máster {participant.master_percentage}%</p>)}<p><b>Totales:</b> {shareFields.map(([field, label]) => `${label} ${participantShareTotals[field].toFixed(2)}%`).join(" · ")}</p></> : <p>Sin participantes vinculados</p>}</section>
            </div>
          </div>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="editor-footer wizard-footer">
            {step > 0 && <button className="secondary-button" type="button" disabled={busy} onClick={() => { setError(null); setStep((current) => current - 1); }}>Atrás</button>}
            <button className="secondary-button" type="button" disabled={busy} onClick={() => setEditorOpen(false)}>{editing ? "Cancelar" : "Guardar borrador y salir"}</button>
            {step === workSteps.length - 1
              ? <button className="primary-button" type="submit" disabled={busy}>{busy ? "Guardando…" : editing ? "Guardar cambios" : "Sí, agregar obra"} <span aria-hidden="true">›</span></button>
              : <button className="primary-button" type="submit" disabled={busy}>Continuar <span aria-hidden="true">›</span></button>}
          </div>
          {draftWarning && !editing && <p className="access-message" role="status">{draftWarning}</p>}
        </form>
      </section>
    </div>}
  </div>;
}
