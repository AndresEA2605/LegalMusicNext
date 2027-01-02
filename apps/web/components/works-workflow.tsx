"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { forgetQuery, readQuery, writeQuery } from "../lib/query-cache";
import { formatDate } from "../lib/formatting";
import { downloadCsv } from "../lib/csv-export";
import { parseDriveAudioLink } from "../lib/drive-audio";
import { isRecord, isString, useWorkflowDraft } from "../lib/workflow-draft";
import { consumeCreateIntent } from "../lib/navigation-intent";
import { useDebouncedValue } from "../lib/use-debounced-value";
import { workErrorText } from "../lib/work-error";
import {
  distributeShares,
  fillMissingShares,
  shareFields,
  shareTotals,
  updateShare,
  validateShares,
  type ShareField,
} from "../lib/work-participant-shares";
import { GuidedProgress } from "./guided-progress";
import { RoleChoices, SelectOrCustom } from "./form-choice-fields";
import { LoadingState } from "./loading-state";
import { useStudio } from "./studio-context";
import { WorkAudioPanel } from "./work-audio-panel";
import { WorksExcelImport } from "./works-excel-import";
import { useCatalogAudioPlayer } from "./catalog-audio-player";
import { AccessibleModal, useConfirmDialog } from "./accessible-modal";
import { WorkPlaybackIndicator } from "./work-playback-indicator";
import { FilterPills, InlineNotice, WorkflowToolbar, WizardFooter } from "./workflow-controls";
import { EmptyState, workStatusLabel } from "./status-pill";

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

type PersonOption = { id: string; display_name: string; roles: string[] | null };

type ArtistProfileCard = {
  person_id: string | null;
  name: string;
  avatar_path: string | null;
  primary_color: string | null;
  genres: string[];
};
type WorkPrelaunchProgress = {
  work_id: string;
  has_plan: boolean;
  total_tasks: number;
  completed_tasks: number;
  progress_percent: number;
  required_tasks: number;
  completed_required_tasks: number;
};
type WorkParticipantName = {
  work_id: string;
  person_id: string;
  people: { display_name?: string } | { display_name?: string }[] | null;
};
type WorksListCache = {
  works: Work[];
  artistNames: [string, string[]][];
  linkedWorkIds: string[];
  progress: [string, WorkPrelaunchProgress][];
  signedWorkIds: string[];
  titles: [string, string[]][];
  progressError: boolean;
};

function participantName(people: WorkParticipantName["people"]): string | null {
  const row = Array.isArray(people) ? people[0] : people;
  return row?.display_name ?? null;
}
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
  title: "",
  alternative_title: "",
  status: "borrador",
  allow_downloads: false,
  work_type: "",
  genre: "",
  release_date: "",
  language: "",
  isrc: "",
  iswc: "",
  description: "",
  notes: "",
};
const workSteps = ["Identidad", "Detalles", "Participantes", "Revisión"];
const workStatusOrder = ["lanzada", "en_proceso", "borrador", "archivada"] as const;
const workStatusTitles: Record<string, string> = {
  lanzada: "Lanzadas",
  en_proceso: "En proceso",
  borrador: "Borrador",
  archivada: "Archivadas",
};
const signedContractStatuses = new Set(["firmado", "en_ejecucion", "completado"]);
const workStepDescriptions = [
  "Título principal, tipo de lanzamiento, género y estado actual.",
  "Fecha de lanzamiento, idioma y códigos oficiales (opcionales).",
  "Agrega artistas o colaboradores y distribuye el 100% de cada derecho.",
  "Comprueba todos los datos y confirma antes de guardar la obra.",
];
const workTypes = [
  "Sencillo",
  "EP",
  "Álbum",
  "Mixtape",
  "Álbum en vivo",
  "Remix",
  "Video musical",
  "Instrumental",
  "Demo",
];
const musicGenres = [
  "Reguetón",
  "Trap latino",
  "Rap / Hip-hop",
  "R&B",
  "Pop",
  "Pop latino",
  "Rock",
  "Rock alternativo",
  "Indie",
  "Electrónica",
  "House",
  "Techno",
  "Afrobeat",
  "Dancehall",
  "Salsa",
  "Bachata",
  "Merengue",
  "Cumbia",
  "Vallenato",
  "Regional mexicano",
  "Corridos tumbados",
  "Jazz",
  "Clásica",
  "Folk",
  "Cristiana",
];
const languages = ["Español", "Inglés", "Portugués", "Francés", "Italiano", "Alemán", "Japonés", "Coreano"];
const participantRoles = [
  "Composición",
  "Letra",
  "Interpretación",
  "Producción",
  "Producción ejecutiva",
  "Arreglos",
  "Beatmaking",
  "Músico/a de sesión",
  "Grabación",
  "Mezcla",
  "Masterización",
  "Diseño de sonido",
  "Fotografía",
  "Dirección audiovisual",
  "Dirección de fotografía",
  "Edición de video",
  "Diseño gráfico",
  "Dirección de arte",
  "Ilustración",
  "Estilismo",
  "Maquillaje",
  "Coreografía",
];
type WorkWorkflowDraft = { draft: WorkDraft; participants: ParticipantDraft[]; step: number };

function isParticipantDraft(value: unknown): value is ParticipantDraft {
  return (
    isRecord(value) &&
    [
      "person_id",
      "roles",
      "composition_percentage",
      "lyrics_percentage",
      "publishing_percentage",
      "master_percentage",
    ].every((key) => isString(value[key]))
  );
}

function isWorkWorkflowDraft(value: unknown): value is WorkWorkflowDraft {
  if (
    !isRecord(value) ||
    !isRecord(value.draft) ||
    !Array.isArray(value.participants) ||
    !value.participants.every(isParticipantDraft) ||
    !Number.isInteger(value.step) ||
    Number(value.step) < 0 ||
    Number(value.step) >= workSteps.length
  )
    return false;
  const draft = value.draft;
  return (
    [
      "title",
      "status",
      "alternative_title",
      "work_type",
      "genre",
      "release_date",
      "language",
      "isrc",
      "iswc",
      "description",
      "notes",
    ].every((key) => isString(draft[key])) &&
    (draft.allow_downloads === undefined || typeof draft.allow_downloads === "boolean")
  );
}

function isEmptyWorkDraft(value: WorkWorkflowDraft) {
  return (
    value.step === 0 &&
    !value.draft.title &&
    !value.draft.alternative_title &&
    value.draft.status === "borrador" &&
    !value.draft.allow_downloads &&
    !value.draft.work_type &&
    !value.draft.genre &&
    !value.draft.release_date &&
    !value.draft.language &&
    !value.draft.isrc &&
    !value.draft.iswc &&
    !value.draft.description &&
    !value.draft.notes &&
    value.participants.length === 0
  );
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
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  const canManageWorks = Boolean(activeStudio && ["owner", "admin", "production"].includes(activeStudio.role));
  const canDeleteWorks = Boolean(activeStudio && ["owner", "admin"].includes(activeStudio.role));
  const [works, setWorks] = useState<Work[]>([]);
  const [signedWorkIds, setSignedWorkIds] = useState<Set<string>>(new Set());
  const [contractTitlesByWork, setContractTitlesByWork] = useState<Map<string, string[]>>(new Map());
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [peopleLoaded, setPeopleLoaded] = useState(false);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 250);
  const [statusFilter, setStatusFilter] = useState("");
  const [artistFilter, setArtistFilter] = useState("");
  const [signedFilter, setSignedFilter] = useState<"" | "signed" | "unsigned">("");
  const [isrcFilter, setIsrcFilter] = useState<"" | "with_isrc" | "without_isrc">("");
  const [groupBy, setGroupBy] = useState<"status" | "signed" | "isrc" | "artist" | "none">("artist");
  const [viewMode, setViewMode] = useState<"cards" | "list">("cards");
  const [openSectionId, setOpenSectionId] = useState<string>("");
  const [workArtistNames, setWorkArtistNames] = useState<Map<string, string[]>>(new Map());
  const [artistProfilesByName, setArtistProfilesByName] = useState<Map<string, ArtistProfileCard>>(new Map());
  const [prelaunchAccessibleWorkIds, setPrelaunchAccessibleWorkIds] = useState<Set<string>>(new Set());
  const [prelaunchProgressByWork, setPrelaunchProgressByWork] = useState<Map<string, WorkPrelaunchProgress>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);
  const [editing, setEditing] = useState<Work | null>(null);
  const [draft, setDraft] = useState<WorkDraft>(emptyWork);
  const [step, setStep] = useState(0);
  const stepChangedAt = useRef(0);
  const [participants, setParticipants] = useState<ParticipantDraft[]>([]);
  const [loadingParticipants, setLoadingParticipants] = useState(false);
  const [loadingPlayWorkId, setLoadingPlayWorkId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Work | null>(null);
  const {
    track: playback,
    loading: playbackLoading,
    playing: playbackPlaying,
    playTrack,
    prepareAudio,
    toggle: togglePlayback,
    close: closePlayback,
  } = useCatalogAudioPlayer();
  const playRequestId = useRef(0);
  const loadRequestId = useRef(0);
  const previousStudioIdRef = useRef<string | null>(null);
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

  const loadWorks = useCallback(
    async (force = false) => {
      if (!activeStudio) return;
      const cacheKey = `works:${activeStudio.id}:${activeStudio.role}:${userId ?? ""}`;
      if (!force) {
        const cached = readQuery<WorksListCache>(cacheKey);
        if (cached) {
          setWorks(cached.works);
          setWorkArtistNames(new Map(cached.artistNames));
          setPrelaunchAccessibleWorkIds(new Set(cached.linkedWorkIds));
          setPrelaunchProgressByWork(new Map(cached.progress));
          setSignedWorkIds(new Set(cached.signedWorkIds));
          setContractTitlesByWork(new Map(cached.titles));
          setError(
            cached.progressError
              ? "El catálogo se cargó, pero el progreso de prelanzamiento no está disponible. Actualiza la página o inténtalo de nuevo."
              : null,
          );
          setLoading(false);
          return;
        }
      }
      const requestId = ++loadRequestId.current;
      setLoading(true);
      setError(null);
      try {
        const supabase = createClient();
        const request = supabase
          .from("works")
          .select(
            "id, title, alternative_title, status, allow_downloads, audio_drive_url, work_type, genre, release_date, language, isrc, iswc, description, notes",
          )
          .eq("studio_id", activeStudio.id);

        const contractPromise =
          activeStudio.role !== "collaborator"
            ? supabase
                .from("contract_works")
                .select("work_id, contracts(title, status)")
                .eq("studio_id", activeStudio.id)
            : Promise.resolve({ data: [], error: null });
        const participantsPromise = supabase
          .from("work_participants")
          .select("work_id, person_id, people(display_name)")
          .eq("studio_id", activeStudio.id);
        const ownMembershipPromise =
          activeStudio.role === "collaborator" && userId
            ? supabase
                .from("studio_memberships")
                .select("person_id")
                .eq("studio_id", activeStudio.id)
                .eq("user_id", userId)
                .eq("status", "active")
                .maybeSingle()
            : Promise.resolve({ data: null, error: null });
        const prelaunchProgressPromise = supabase.rpc("get_work_prelaunch_progress", {
          target_studio_id: activeStudio.id,
        });
        const artistProfilesPromise = supabase
          .from("artist_profiles")
          .select("person_id, stage_name, avatar_path, primary_color, genres")
          .eq("studio_id", activeStudio.id)
          .limit(500);

        const [
          { data, error: queryError },
          contractRes,
          { data: participantRows, error: participantsError },
          ownMembership,
          progressResult,
          artistProfilesRes,
        ] = await Promise.all([
          request.order("title", { ascending: true }).limit(500),
          contractPromise,
          participantsPromise,
          ownMembershipPromise,
          prelaunchProgressPromise,
          artistProfilesPromise,
        ]);
        if (queryError) throw queryError;
        if (participantsError) throw participantsError;
        if (ownMembership.error) throw ownMembership.error;
        const participants = (participantRows ?? []) as WorkParticipantName[];
        const linkedWorkIds =
          activeStudio.role === "collaborator" && ownMembership.data?.person_id
            ? new Set(
                participants
                  .filter((participant) => participant.person_id === ownMembership.data?.person_id)
                  .map((participant) => participant.work_id),
              )
            : new Set<string>();
        const nextPrelaunchProgress = new Map<string, WorkPrelaunchProgress>();
        if (!progressResult.error) {
          for (const row of progressResult.data ?? []) {
            const progress = row as WorkPrelaunchProgress;
            nextPrelaunchProgress.set(progress.work_id, progress);
          }
        }
        const nextArtistNames = new Map<string, string[]>();
        for (const participant of participants) {
          const artistName = participantName(participant.people);
          if (artistName)
            nextArtistNames.set(participant.work_id, [...(nextArtistNames.get(participant.work_id) ?? []), artistName]);
        }

        const nextArtistProfiles = new Map<string, ArtistProfileCard>();
        if (!artistProfilesRes.error && Array.isArray(artistProfilesRes.data)) {
          for (const row of artistProfilesRes.data as Array<Record<string, unknown>>) {
            const name = typeof row.stage_name === "string" && row.stage_name.trim() ? row.stage_name.trim() : "";
            const personId = typeof row.person_id === "string" ? row.person_id : null;
            const key = name.toLocaleLowerCase("es");
            if (!key) continue;
            nextArtistProfiles.set(key, {
              person_id: personId,
              name,
              avatar_path: typeof row.avatar_path === "string" ? row.avatar_path : null,
              primary_color: typeof row.primary_color === "string" ? row.primary_color : null,
              genres: Array.isArray(row.genres)
                ? row.genres.filter((g): g is string => typeof g === "string" && g.trim().length > 0)
                : [],
            });
          }
        }
        if (requestId === loadRequestId.current) {
          const nextSigned = new Set<string>();
          const nextTitles = new Map<string, string[]>();
          if (!contractRes.error && Array.isArray(contractRes.data)) {
            for (const link of contractRes.data as Array<{
              work_id: string;
              contracts: { title?: string; status?: string } | Array<{ title?: string; status?: string }> | null;
            }>) {
              const contractList = Array.isArray(link.contracts)
                ? link.contracts
                : link.contracts
                  ? [link.contracts]
                  : [];
              for (const contract of contractList) {
                if (contract.status && signedContractStatuses.has(contract.status)) {
                  nextSigned.add(link.work_id);
                  if (contract.title) {
                    nextTitles.set(link.work_id, [...(nextTitles.get(link.work_id) ?? []), contract.title]);
                  }
                }
              }
            }
          }
          const works = (data ?? []) as Work[];
          setWorks(works);
          setWorkArtistNames(nextArtistNames);
          setPrelaunchAccessibleWorkIds(linkedWorkIds);
          setPrelaunchProgressByWork(nextPrelaunchProgress);
          setSignedWorkIds(nextSigned);
          setContractTitlesByWork(nextTitles);
          writeQuery(
            cacheKey,
            {
              works,
              artistNames: [...nextArtistNames],
              linkedWorkIds: [...linkedWorkIds],
              progress: [...nextPrelaunchProgress],
              signedWorkIds: [...nextSigned],
              titles: [...nextTitles],
              progressError: Boolean(progressResult.error),
            } satisfies WorksListCache,
            30_000,
          );
          if (progressResult.error) {
            setError(
              "El catálogo se cargó, pero el progreso de prelanzamiento no está disponible. Actualiza la página o inténtalo de nuevo.",
            );
          }
        }
      } catch (loadError) {
        if (requestId === loadRequestId.current) {
          setError(errorText(loadError));
          setWorks([]);
          setWorkArtistNames(new Map());
          setArtistProfilesByName(new Map());
          setPrelaunchAccessibleWorkIds(new Set());
          setPrelaunchProgressByWork(new Map());
          setSignedWorkIds(new Set());
          setContractTitlesByWork(new Map());
        }
      } finally {
        if (requestId === loadRequestId.current) setLoading(false);
      }
    },
    [activeStudio, userId],
  );

  useEffect(() => {
    void loadWorks();
    return () => {
      loadRequestId.current += 1;
    };
  }, [loadWorks]);
  useEffect(() => {
    setPeople([]);
    setPeopleLoaded(false);
  }, [activeStudio?.id]);

  useEffect(() => {
    const currentStudioId = activeStudio?.id ?? null;
    if (previousStudioIdRef.current !== null && previousStudioIdRef.current !== currentStudioId) closePlayback();
    previousStudioIdRef.current = currentStudioId;
    setSelected(null);
    setEditorOpen(false);
    setExcelOpen(false);
    setEditing(null);
    setLoadingParticipants(false);
    setLoadingPlayWorkId(null);
  }, [activeStudio?.id, closePlayback]);

  useEffect(
    () => () => {
      playRequestId.current += 1;
    },
    [],
  );

  const loadPeople = useCallback(async () => {
    if (!activeStudio || peopleLoaded) return;
    try {
      const { data, error: peopleError } = await createClient()
        .from("people")
        .select("id, display_name, roles")
        .eq("studio_id", activeStudio.id)
        .order("display_name")
        .limit(500);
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

  const startCreate = useCallback(() => {
    setEditing(null);
    setLoadingParticipants(false);
    setError(null);
    setNotice(null);
    setEditorOpen(true);
  }, []);

  useEffect(() => {
    if (canManageWorks && consumeCreateIntent()) {
      startCreate();
    }
  }, [canManageWorks, startCreate]);

  async function startEdit(work: Work) {
    if (!activeStudio) return;
    setEditing(work);
    setStep(0);
    setDraft({
      title: work.title,
      alternative_title: work.alternative_title ?? "",
      status: work.status,
      allow_downloads: work.allow_downloads,
      work_type: work.work_type ?? "",
      genre: work.genre ?? "",
      release_date: work.release_date ?? "",
      language: work.language ?? "",
      isrc: work.isrc ?? "",
      iswc: work.iswc ?? "",
      description: work.description ?? "",
      notes: work.notes ?? "",
    });
    setParticipants([]);
    setLoadingParticipants(true);
    setError(null);
    setNotice(null);
    setEditorOpen(true);
    try {
      const { data, error: participantError } = await createClient()
        .from("work_participants")
        .select("person_id, roles, composition_percentage, lyrics_percentage, publishing_percentage, master_percentage")
        .eq("studio_id", activeStudio.id)
        .eq("work_id", work.id);
      if (participantError) throw participantError;
      setParticipants(
        fillMissingShares(
          (data ?? []).map((participant) => ({
            person_id: participant.person_id,
            roles: participant.roles.join(", "),
            composition_percentage: participant.composition_percentage?.toString() ?? "",
            lyrics_percentage: participant.lyrics_percentage?.toString() ?? "",
            publishing_percentage: participant.publishing_percentage?.toString() ?? "",
            master_percentage: participant.master_percentage?.toString() ?? "",
          })),
        ),
      );
    } catch (loadError) {
      setError(errorText(loadError));
    } finally {
      setLoadingParticipants(false);
    }
  }

  function advanceStep() {
    const stepError = validateStep(step);
    if (stepError) {
      setError(stepError);
      return;
    }
    setError(null);
    stepChangedAt.current = Date.now();
    setStep((current) => current + 1);
  }

  async function exportWorksCsv() {
    const supabase = createClient();
    const { data: participantRows } = await supabase
      .from("work_participants")
      .select(
        "work_id, composition_percentage, lyrics_percentage, publishing_percentage, master_percentage, people(display_name)",
      )
      .eq("studio_id", activeStudio?.id ?? "");
    const byWork = new Map<string, any[]>();
    for (const row of (participantRows ?? []) as any[]) {
      const list = byWork.get(row.work_id) ?? [];
      list.push(row);
      byWork.set(row.work_id, list);
    }
    const fmt = (rows: any[], field: string) =>
      rows.map((r) => `${r.people?.display_name ?? "?"}: ${r[field] ?? 0}%`).join(" | ");
    downloadCsv(
      `catalogo-obras-${activeStudio?.name ?? "studio"}.csv`,
      [
        "Título",
        "Tipo",
        "Estado",
        "ISRC",
        "ISWC",
        "Lanzamiento",
        "Género",
        "Idioma",
        "Participantes",
        "Splits composición",
        "Splits letra",
        "Splits editorial",
        "Splits master",
      ],
      works.map((w) => {
        const rows = byWork.get(w.id) ?? [];
        return [
          w.title,
          w.work_type ?? "",
          w.status,
          w.isrc ?? "",
          w.iswc ?? "",
          w.release_date ?? "",
          w.genre ?? "",
          w.language ?? "",
          rows.map((r) => r.people?.display_name ?? "?").join(" | "),
          fmt(rows, "composition_percentage"),
          fmt(rows, "lyrics_percentage"),
          fmt(rows, "publishing_percentage"),
          fmt(rows, "master_percentage"),
        ];
      }),
    );
  }

  async function saveWork(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === workSteps.length - 1 && Date.now() - stepChangedAt.current < 700) return;
    if (loadingParticipants || busy) return;
    if (step < workSteps.length - 1) {
      advanceStep();
      return;
    }
    const invalidStep = [0, 1, 2].find((index) => validateStep(index) !== null);
    if (invalidStep !== undefined) {
      stepChangedAt.current = Date.now();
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
        ? await supabase
            .from("works")
            .update(payload)
            .eq("id", editing.id)
            .eq("studio_id", activeStudio.id)
            .select("id")
            .single()
        : await supabase
            .from("works")
            .insert({ ...payload, studio_id: activeStudio.id, created_by: userId })
            .select("id")
            .single();
      if (result.error) throw result.error;

      const workId = result.data.id;
      const nextEditing = { ...payload, id: workId, audio_drive_url: editing?.audio_drive_url ?? null } as Work;
      const validParticipants = participants.filter((participant) => participant.person_id);
      if (validParticipants.length) {
        const rows = validParticipants.map((participant) => ({
          studio_id: activeStudio.id,
          work_id: workId,
          person_id: participant.person_id,
          roles: participant.roles
            .split(",")
            .map((role) => role.trim())
            .filter(Boolean),
          composition_percentage: percentValue(participant.composition_percentage),
          lyrics_percentage: percentValue(participant.lyrics_percentage),
          publishing_percentage: percentValue(participant.publishing_percentage),
          master_percentage: percentValue(participant.master_percentage),
        }));
        const { error: participantSaveError } = await supabase
          .from("work_participants")
          .upsert(rows, { onConflict: "studio_id,work_id,person_id" });
        if (participantSaveError) {
          setEditing(nextEditing);
          throw new Error(
            `La obra se guardó, pero no se pudieron guardar sus participantes: ${participantSaveError.message}`,
          );
        }
      }

      const cleanup = supabase
        .from("work_participants")
        .delete()
        .eq("studio_id", activeStudio.id)
        .eq("work_id", workId);
      const { error: removeError } =
        validParticipants.length > 0
          ? await cleanup.not(
              "person_id",
              "in",
              `(${validParticipants.map((participant) => participant.person_id).join(",")})`,
            )
          : await cleanup;
      if (removeError) {
        setEditing(nextEditing);
        throw new Error(
          `La obra se guardó, pero no se pudo actualizar la lista de participantes: ${removeError.message}`,
        );
      }

      setEditorOpen(false);
      setSelected((current) => (current?.id === workId ? nextEditing : current));
      const artistNames = validParticipants.flatMap((participant) => {
        const person = people.find((item) => item.id === participant.person_id);
        return person ? [person.display_name] : [];
      });
      setWorks((current) =>
        [...current.filter((item) => item.id !== workId), nextEditing].sort((left, right) =>
          left.title.localeCompare(right.title, "es"),
        ),
      );
      setWorkArtistNames((current) => new Map(current).set(workId, artistNames));
      if (!editing) {
        clearDraft();
        setDraft(emptyWork);
        setParticipants([]);
        setStep(0);
      }
      setNotice(editing ? "Obra actualizada." : "Obra creada.");
      forgetQuery(`works:${activeStudio.id}:${activeStudio.role}:${userId ?? ""}`);
    } catch (saveError) {
      setError(errorText(saveError));
    } finally {
      setBusy(false);
    }
  }

  async function deleteWork(work: Work) {
    if (!activeStudio) return;
    const confirmed = await requestConfirm({
      title: "Eliminar obra",
      description: `¿Eliminar «${work.title}»? Esta acción no se puede deshacer.`,
      confirmLabel: "Eliminar obra",
      tone: "danger",
    });
    if (!confirmed) return;
    setError(null);
    setNotice(null);
    try {
      const { error: deleteError } = await createClient()
        .from("works")
        .delete()
        .eq("id", work.id)
        .eq("studio_id", activeStudio.id);
      if (deleteError) throw deleteError;
      setSelected(null);
      forgetQuery(`works:${activeStudio.id}:${activeStudio.role}:${userId ?? ""}`);
      setWorks((current) => current.filter((item) => item.id !== work.id));
      setWorkArtistNames((current) => {
        const next = new Map(current);
        next.delete(work.id);
        return next;
      });
      setPrelaunchProgressByWork((current) => {
        const next = new Map(current);
        next.delete(work.id);
        return next;
      });
      setPrelaunchAccessibleWorkIds((current) => {
        const next = new Set(current);
        next.delete(work.id);
        return next;
      });
      setSignedWorkIds((current) => {
        const next = new Set(current);
        next.delete(work.id);
        return next;
      });
      setContractTitlesByWork((current) => {
        const next = new Map(current);
        next.delete(work.id);
        return next;
      });
      setNotice("Obra eliminada.");
    } catch (deleteError) {
      setError(errorText(deleteError));
    }
  }

  function setDraftValue<K extends keyof WorkDraft>(key: K, value: WorkDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function suggestedRoles(personId: string): string {
    const roles = people.find((person) => person.id === personId)?.roles;
    if (!roles) return "";
    const known = new Set(participantRoles.map((role) => role.toLocaleLowerCase("es")));
    return roles.filter((role) => known.has(role.toLocaleLowerCase("es"))).join(", ");
  }

  function addParticipant() {
    const available = people.find((person) => !participants.some((participant) => participant.person_id === person.id));
    if (!available) return;
    setError(null);
    setParticipants((current) =>
      distributeShares([
        ...current,
        {
          person_id: available.id,
          roles: suggestedRoles(available.id),
          composition_percentage: "",
          lyrics_percentage: "",
          publishing_percentage: "",
          master_percentage: "",
        },
      ]),
    );
  }

  function updateParticipant(index: number, patch: Partial<ParticipantDraft>) {
    setParticipants((current) =>
      current.map((participant, position) => (position === index ? { ...participant, ...patch } : participant)),
    );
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
    stepChangedAt.current = Date.now();
    setStep(index);
  }

  async function playWork(work: Work) {
    if (playback?.workId === work.id) {
      togglePlayback();
      return;
    }

    if (!activeStudio) return;
    prepareAudio();
    const requestId = ++playRequestId.current;
    setLoadingPlayWorkId(work.id);
    setError(null);
    try {
      const driveLink = work.audio_drive_url ? parseDriveAudioLink(work.audio_drive_url) : null;
      if (driveLink) {
        const query = new URLSearchParams({ studioId: activeStudio.id, fileId: driveLink.fileId });
        playTrack({
          workId: work.id,
          title: work.title,
          fileName: "Audio de Google Drive",
          src: `/api/works/${work.id}/audio?${query}`,
        });
        return;
      }

      const supabase = createClient();
      const { data: audioLinks, error: linksError } = await supabase
        .from("file_works")
        .select("files!inner(id, file_name, media_type, created_at)")
        .eq("studio_id", activeStudio.id)
        .eq("work_id", work.id)
        .like("files.media_type", "audio/%")
        .order("created_at", { referencedTable: "files", ascending: false })
        .limit(1);
      if (linksError) throw linksError;
      const fileRelation = audioLinks?.[0]?.files;
      const file = Array.isArray(fileRelation) ? fileRelation[0] : fileRelation;
      if (!file) throw new Error("Esta obra todav\u00eda no tiene un audio para reproducir.");

      const query = new URLSearchParams({ fileId: file.id });
      const src = `/api/works/${work.id}/storage-audio?${query}`;
      if (requestId === playRequestId.current)
        playTrack({ workId: work.id, title: work.title, fileName: file.file_name, src });
    } catch (playError) {
      if (requestId === playRequestId.current)
        setError(playError instanceof Error ? playError.message : "No se pudo cargar el audio.");
    } finally {
      if (requestId === playRequestId.current)
        setLoadingPlayWorkId((current) => (current === work.id ? null : current));
    }
  }

  const catalogStats = useMemo(() => {
    let signed = 0;
    let withIsrc = 0;
    const byStatus: Record<string, number> = { borrador: 0, en_proceso: 0, lanzada: 0, archivada: 0 };
    for (const work of works) {
      if (signedWorkIds.has(work.id)) signed += 1;
      if (work.isrc?.trim()) withIsrc += 1;
      byStatus[work.status] = (byStatus[work.status] ?? 0) + 1;
    }
    return {
      total: works.length,
      signed,
      unsigned: works.length - signed,
      withIsrc,
      withoutIsrc: works.length - withIsrc,
      byStatus,
    };
  }, [works, signedWorkIds]);

  const filteredWorks = useMemo(
    () =>
      works.filter((work) => {
        if (statusFilter && work.status !== statusFilter) return false;
        if (artistFilter && !(workArtistNames.get(work.id) ?? []).includes(artistFilter)) return false;
        const isSigned = signedWorkIds.has(work.id);
        if (signedFilter === "signed" && !isSigned) return false;
        if (signedFilter === "unsigned" && isSigned) return false;
        const hasIsrc = Boolean(work.isrc?.trim());
        if (isrcFilter === "with_isrc" && !hasIsrc) return false;
        if (isrcFilter === "without_isrc" && hasIsrc) return false;
        const query = debouncedSearch
          .trim()
          .toLocaleLowerCase("es")
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "");
        if (query) {
          const titleMatches = work.title
            .toLocaleLowerCase("es")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .includes(query);
          const artistMatches = (workArtistNames.get(work.id) ?? []).some((name) =>
            name
              .toLocaleLowerCase("es")
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .includes(query),
          );
          if (!titleMatches && !artistMatches) return false;
        }
        return true;
      }),
    [works, statusFilter, artistFilter, signedFilter, isrcFilter, signedWorkIds, debouncedSearch, workArtistNames],
  );

  const artistOptions = useMemo(
    () => [...new Set([...workArtistNames.values()].flat())].sort((left, right) => left.localeCompare(right, "es")),
    [workArtistNames],
  );

  const workSections = useMemo(() => {
    if (artistFilter) {
      return filteredWorks.length ? [{ id: "selected-artist", label: artistFilter, items: filteredWorks }] : [];
    }
    if (groupBy === "none") {
      return [{ id: "all", label: "Todas las obras", items: filteredWorks }];
    }
    if (groupBy === "signed") {
      const signedItems = filteredWorks.filter((work) => signedWorkIds.has(work.id));
      const unsignedItems = filteredWorks.filter((work) => !signedWorkIds.has(work.id));
      return [
        { id: "signed", label: "Ya firmadas (con contrato activo/firmado)", items: signedItems },
        { id: "unsigned", label: "Sin contrato firmado", items: unsignedItems },
      ].filter((section) => section.items.length > 0);
    }
    if (groupBy === "isrc") {
      const withIsrcItems = filteredWorks.filter((work) => Boolean(work.isrc?.trim()));
      const withoutIsrcItems = filteredWorks.filter((work) => !work.isrc?.trim());
      return [
        { id: "with_isrc", label: "Con código ISRC", items: withIsrcItems },
        { id: "without_isrc", label: "Sin código ISRC", items: withoutIsrcItems },
      ].filter((section) => section.items.length > 0);
    }
    if (groupBy === "artist") {
      const artistNames = [...new Set(filteredWorks.flatMap((work) => workArtistNames.get(work.id) ?? []))].sort(
        (left, right) => left.localeCompare(right, "es"),
      );
      const sections = artistNames.map((artistName, index) => ({
        id: `artist-${index}`,
        label: artistName,
        items: filteredWorks.filter((work) => workArtistNames.get(work.id)?.includes(artistName)),
      }));
      const withoutArtists = filteredWorks.filter((work) => !workArtistNames.has(work.id));
      if (withoutArtists.length)
        sections.push({ id: "artist-unassigned", label: "Sin artista vinculado", items: withoutArtists });
      return sections;
    }
    return workStatusOrder
      .map((statusKey) => ({
        id: statusKey,
        label: workStatusTitles[statusKey] ?? statusKey,
        items: filteredWorks.filter((work) => work.status === statusKey),
      }))
      .filter((section) => section.items.length > 0);
  }, [artistFilter, filteredWorks, groupBy, signedWorkIds, workArtistNames]);

  const hasActiveFilters = Boolean(search || statusFilter || artistFilter || signedFilter || isrcFilter);

  function renderWorkCard(work: Work) {
    const isSigned = signedWorkIds.has(work.id);
    const signedContracts = contractTitlesByWork.get(work.id) ?? [];
    const hasIsrc = Boolean(work.isrc?.trim());
    const prelaunchProgress = prelaunchProgressByWork.get(work.id);
    const canSeePrelaunch =
      Boolean(activeStudio && activeStudio.role !== "collaborator") || prelaunchAccessibleWorkIds.has(work.id);
    const artists = workArtistNames.get(work.id) ?? [];
    const typeLabel =
      work.work_type && work.work_type.toLocaleLowerCase("es") !== "obra musical" ? work.work_type : null;
    const subtitleParts = [
      work.alternative_title,
      work.genre,
      typeLabel,
      groupBy !== "artist" && artists.length ? artists.join(", ") : null,
    ].filter((part): part is string => Boolean(part && part.trim()));
    const statusText = workStatusLabel(work.status);
    const isCurrentPlaying = playback?.workId === work.id && playbackPlaying;
    const isLoadingPlay = loadingPlayWorkId === work.id || (playbackLoading && playback?.workId === work.id);
    const showPrelaunchBar = Boolean(
      canSeePrelaunch && prelaunchProgress && prelaunchProgress.has_plan && prelaunchProgress.total_tasks > 0,
    );
    const missing = [
      !artists.length ? "artista" : null,
      !hasIsrc ? "ISRC" : null,
      !isSigned ? "contrato" : null,
      !work.audio_drive_url ? "audio" : null,
    ].filter((item): item is string => Boolean(item));
    const audioLabel =
      signedContracts.length > 0
        ? signedContracts[0]
        : work.iswc
          ? `ISWC ${work.iswc}`
          : work.audio_drive_url
            ? "Audio"
            : "Sin audio";

    if (viewMode === "list") {
      return (
        <article className={`work-list-item ${selected?.id === work.id ? "work-card-open" : ""}`} key={work.id}>
          <div className="work-list-row">
            <button
              type="button"
              className={`work-list-play ${isCurrentPlaying ? "is-playing" : ""}`}
              aria-label={isCurrentPlaying ? `Pausar ${work.title}` : `Reproducir ${work.title}`}
              title={isCurrentPlaying ? "Pausar" : "Reproducir tema"}
              disabled={isLoadingPlay}
              onClick={() => void playWork(work)}
            >
              {isLoadingPlay ? "..." : isCurrentPlaying ? "||" : "▶"}
            </button>
            <button
              type="button"
              className="work-list-trigger"
              onClick={() => setSelected(selected?.id === work.id ? null : work)}
              aria-expanded={selected?.id === work.id}
            >
              <span className="work-list-main">
                <strong>{work.title}</strong>
                <small>
                  {[artists.length ? artists.join(", ") : "Sin artista", work.genre || typeLabel]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
              <span className={`status-pill status-${work.status}`}>{statusText}</span>
              <span className="work-list-tags">
                {isSigned && <span className="work-meta-badge is-signed">Firmada</span>}
                {hasIsrc && <span className="work-meta-badge is-has-isrc">ISRC</span>}
                {missing.length > 0 && (
                  <span className="work-meta-badge is-muted">
                    Falta: {missing.slice(0, 2).join(", ")}
                    {missing.length > 2 ? "…" : ""}
                  </span>
                )}
              </span>
              <span className="work-list-audio">
                {activeStudio && (
                  <WorkPlaybackIndicator
                    studioId={activeStudio.id}
                    workId={work.id}
                    audioDriveUrl={work.audio_drive_url}
                  />
                )}
                <span>{work.release_date ? formatDate(work.release_date, true) : "Sin fecha"}</span>
              </span>
              <span className="work-card-chevron" aria-hidden="true">
                {selected?.id === work.id ? "▴" : "▾"}
              </span>
            </button>
          </div>
        </article>
      );
    }

    return (
      <article className={`work-card ${selected?.id === work.id ? "work-card-open" : ""}`} key={work.id}>
        <div className="work-card-top">
          <button
            type="button"
            className="work-card-trigger"
            onClick={() => setSelected(selected?.id === work.id ? null : work)}
            aria-expanded={selected?.id === work.id}
            aria-label={`${selected?.id === work.id ? "Ocultar detalles de" : "Ver detalles de"} ${work.title}`}
          >
            <span className="work-card-cover" aria-hidden="true">
              <span>♫</span>
              <small>{work.release_date ? new Date(`${work.release_date}T00:00:00`).getFullYear() : "LM"}</small>
            </span>
            <span className="work-card-info">
              <span className="work-card-topline">
                <strong>{work.title}</strong>
                <span className={`status-pill status-${work.status}`}>{statusText}</span>
              </span>
              {subtitleParts.length > 0 && <span className="work-card-subtitle">{subtitleParts.join(" · ")}</span>}
              <span className="work-card-badges">
                {isSigned && <span className="work-meta-badge is-signed">Firmada</span>}
                {hasIsrc ? (
                  <span className="work-meta-badge is-has-isrc">{`ISRC · ${work.isrc}`}</span>
                ) : (
                  <span className="work-meta-inline">Sin ISRC</span>
                )}
              </span>
              {showPrelaunchBar && prelaunchProgress && (
                <span
                  className="work-prelaunch-progress"
                  role="img"
                  title={`${prelaunchProgress.completed_tasks} de ${prelaunchProgress.total_tasks} tareas completadas`}
                  aria-label={`Prelanzamiento: ${prelaunchProgress.progress_percent}% completado`}
                >
                  <span className="work-prelaunch-progress-bar" aria-hidden="true">
                    <i style={{ width: `${prelaunchProgress.progress_percent}%` }} />
                  </span>
                  <b>{prelaunchProgress.progress_percent}%</b>
                </span>
              )}
              <span className="work-card-footer">
                <span>{work.release_date ? formatDate(work.release_date, true) : "Sin fecha"}</span>
                <span className="work-card-code">
                  {activeStudio && (
                    <WorkPlaybackIndicator
                      studioId={activeStudio.id}
                      workId={work.id}
                      audioDriveUrl={work.audio_drive_url}
                    />
                  )}
                  <span>{audioLabel}</span>
                </span>
              </span>
            </span>
            <span className="work-card-chevron" aria-hidden="true">
              {selected?.id === work.id ? "▴" : "▾"}
            </span>
          </button>
          <button
            type="button"
            className={`work-card-play ${isCurrentPlaying ? "is-playing" : ""}`}
            aria-label={isCurrentPlaying ? `Pausar ${work.title}` : `Reproducir ${work.title}`}
            title={isCurrentPlaying ? "Pausar" : "Reproducir tema"}
            disabled={isLoadingPlay}
            onClick={() => void playWork(work)}
          >
            {isLoadingPlay ? "..." : isCurrentPlaying ? "||" : "▶"}
          </button>
        </div>
      </article>
    );
  }

  return (
    <div className="content module-content works-page">
      <div className="welcome-row">
        <div>
          <p className="eyebrow">CATÁLOGO MUSICAL</p>
          <h1>
            Obras<span className="period">.</span>
          </h1>
          <p className="subheading">Repertorio, splits y estado de lanzamiento en un solo lugar.</p>
        </div>
        <div className="works-heading-actions">
          {canManageWorks && (
            <button
              className="secondary-button"
              type="button"
              onClick={() => {
                setError(null);
                setNotice(null);
                setExcelOpen(true);
              }}
            >
              ⇧ Importar Excel
            </button>
          )}
          <div className="quick-action-group">
            <button
              className="secondary-button"
              type="button"
              onClick={() => void exportWorksCsv()}
              disabled={works.length === 0}
            >
              Exportar catálogo CSV
            </button>
            {canManageWorks && (
              <button className="primary-button" type="button" onClick={startCreate}>
                {editing || isEmptyWorkDraft(workflowDraft) ? "Agregar obra" : "Continuar borrador"}{" "}
                <span aria-hidden="true">{editing || isEmptyWorkDraft(workflowDraft) ? "＋" : "›"}</span>
              </button>
            )}
          </div>
        </div>
      </div>
      <section className="workflow-panel works-panel" aria-label="Catálogo de obras">
        <div className="works-panel-heading">
          <div>
            <p className="eyebrow">BIBLIOTECA</p>
            <h2>Catálogo</h2>
            <p>Filtra por artista, proceso o firma.</p>
          </div>
          <span className="works-total">
            <b>{filteredWorks.length}</b>
            <span>{filteredWorks.length === 1 ? "obra" : "obras"}</span>
          </span>
        </div>
        <WorkflowToolbar
          className="works-toolbar"
          search={search}
          onSearchChange={setSearch}
          searchLabel="Buscar obras por titulo o artista"
          searchPlaceholder="Buscar por titulo o artista..."
          filters={[
            {
              label: "Proceso",
              value: statusFilter,
              onChange: setStatusFilter,
              options: [
                { value: "", label: `Todos (${catalogStats.total})` },
                { value: "lanzada", label: `Lanzada (${catalogStats.byStatus.lanzada ?? 0})` },
                { value: "en_proceso", label: `En proceso (${catalogStats.byStatus.en_proceso ?? 0})` },
                { value: "borrador", label: `Borrador (${catalogStats.byStatus.borrador ?? 0})` },
                { value: "archivada", label: `Archivada (${catalogStats.byStatus.archivada ?? 0})` },
              ],
            },
            {
              label: "Artista",
              value: artistFilter,
              onChange: setArtistFilter,
              ariaLabel: "Filtrar obras por artista",
              options: [
                { value: "", label: "Todos" },
                ...artistOptions.map((artist) => ({ value: artist, label: artist })),
              ],
            },
            {
              label: "Separar por",
              value: groupBy,
              onChange: (value) => setGroupBy(value as "status" | "signed" | "isrc" | "artist" | "none"),
              options: [
                { value: "status", label: "Etapa de proceso" },
                { value: "artist", label: "Artista" },
                { value: "signed", label: "Firmadas vs. Sin firmar" },
                { value: "isrc", label: "Con ISRC vs. Sin ISRC" },
                { value: "none", label: "Lista continua" },
              ],
            },
          ]}
          clearFilters={
            hasActiveFilters
              ? () => {
                  setSearch("");
                  setStatusFilter("");
                  setArtistFilter("");
                  setSignedFilter("");
                  setIsrcFilter("");
                }
              : undefined
          }
          clearLabel="Limpiar"
          view={{
            value: viewMode,
            onChange: (value) => setViewMode(value as "cards" | "list"),
            ariaLabel: "Modo de visualización",
            options: [
              { value: "cards", icon: "⊞", label: "Vista en tarjetas" },
              { value: "list", icon: "☰", label: "Vista en lista" },
            ],
          }}
          count={
            loading
              ? "Actualizando…"
              : `${filteredWorks.length} ${filteredWorks.length === 1 ? "resultado" : "resultados"}`
          }
        />
        {!loading && works.length > 0 && (
          <div className="works-quick-summary" aria-label="Filtros rápidos">
            <FilterPills
              caption="Firma"
              ariaLabel="Estado de firma"
              value={signedFilter}
              onChange={(value) => setSignedFilter((current) => (current === value ? "" : value))}
              options={[
                { value: "", label: "Todas" },
                { value: "signed", label: `Firmadas (${catalogStats.signed})` },
                { value: "unsigned", label: `Sin firmar (${catalogStats.unsigned})` },
              ]}
            />
            <FilterPills
              caption="ISRC"
              ariaLabel="Código ISRC"
              value={isrcFilter}
              onChange={(value) => setIsrcFilter((current) => (current === value ? "" : value))}
              options={[
                { value: "", label: "Todos" },
                { value: "with_isrc", label: `Con ISRC (${catalogStats.withIsrc})` },
                { value: "without_isrc", label: `Sin ISRC (${catalogStats.withoutIsrc})` },
              ]}
            />
          </div>
        )}
        {!editorOpen && <InlineNotice>{error}</InlineNotice>}
        <InlineNotice tone="success">{notice}</InlineNotice>
        {loading ? (
          <LoadingState label="Cargando tu catálogo…" rows={4} />
        ) : filteredWorks.length === 0 ? (
          <EmptyState
            className="works-empty-state"
            iconClassName="works-empty-art"
            icon="♫"
            eyebrow={hasActiveFilters ? "SIN RESULTADOS" : "EMPIEZA TU CATÁLOGO"}
            title={hasActiveFilters ? "No encontramos obras con esos filtros" : "Tu música merece un buen catálogo"}
            description={
              hasActiveFilters
                ? "Prueba otro nombre o limpia alguno de los filtros."
                : "Registra canciones, créditos y porcentajes, o sube un Excel con tu catálogo."
            }
            action={
              hasActiveFilters ? (
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("");
                    setArtistFilter("");
                    setSignedFilter("");
                    setIsrcFilter("");
                  }}
                >
                  Ver todas las obras
                </button>
              ) : canManageWorks ? (
                <div className="works-empty-actions">
                  <button className="secondary-button" type="button" onClick={() => setExcelOpen(true)}>
                    ⇧ Importar Excel
                  </button>
                  <button className="primary-button" type="button" onClick={startCreate}>
                    {editing || isEmptyWorkDraft(workflowDraft) ? "Agregar primera obra" : "Continuar borrador"}
                    <span aria-hidden="true">＋</span>
                  </button>
                </div>
              ) : null
            }
          />
        ) : (
          (() => {
            const sectionsToShow =
              groupBy === "artist" && !artistFilter && !openSectionId
                ? []
                : groupBy === "artist" && !artistFilter && openSectionId
                  ? workSections.filter((section) => section.id === openSectionId)
                  : workSections;
            const showArtistPicker = groupBy === "artist" && !artistFilter && !openSectionId;
            return (
              <div className="works-sections-stack" aria-live="polite">
                {showArtistPicker && (
                  <div className="works-artist-picker">
                    <div className="works-artist-picker-head">
                      <p className="eyebrow">ARTISTAS</p>
                      <h3>Elige un artista</h3>
                    </div>
                    <div className="works-artist-alpha-groups">
                      {(() => {
                        const groups = new Map<string, typeof workSections>();
                        for (const section of [...workSections].sort((a, b) => a.label.localeCompare(b.label, "es"))) {
                          const letter =
                            section.label
                              .trim()
                              .charAt(0)
                              .toUpperCase()
                              .normalize("NFD")
                              .replace(/[^A-Z0-9]/g, "") || "#";
                          const key = /[A-Z0-9]/.test(letter) ? letter : "#";
                          groups.set(key, [...(groups.get(key) ?? []), section]);
                        }
                        return [...groups.entries()].map(([letter, sections]) => (
                          <section key={letter} className="works-artist-alpha-group" aria-label={`Artistas ${letter}`}>
                            <div className="works-artist-alpha-head">
                              <span>{letter}</span>
                              <small>{sections.length}</small>
                            </div>
                            <div className="works-artist-picker-grid">
                              {sections.map((section) => {
                                const profile = artistProfilesByName.get(section.label.toLocaleLowerCase("es"));
                                const color = profile?.primary_color || "#2ea190";
                                const genre =
                                  profile?.genres?.[0] ||
                                  [
                                    ...new Set(
                                      section.items.map((w) => w.genre).filter((g): g is string => Boolean(g)),
                                    ),
                                  ][0] ||
                                  "";
                                const initial = section.label.trim().charAt(0).toUpperCase() || "A";
                                const avatarSrc =
                                  profile?.avatar_path && /^https?:\/\//.test(profile.avatar_path)
                                    ? profile.avatar_path
                                    : null;
                                return (
                                  <button
                                    key={section.id}
                                    type="button"
                                    className="works-artist-pick"
                                    onClick={() => setOpenSectionId(section.id)}
                                    style={{ borderColor: `color-mix(in srgb, ${color} 28%, var(--line))` }}
                                  >
                                    <span
                                      className="works-artist-pick-avatar"
                                      style={{
                                        background: `color-mix(in srgb, ${color} 18%, var(--raised))`,
                                        color,
                                        borderColor: `color-mix(in srgb, ${color} 30%, var(--line))`,
                                      }}
                                    >
                                      {avatarSrc ? <img src={avatarSrc} alt="" /> : <span>{initial}</span>}
                                    </span>
                                    <span className="works-artist-pick-copy">
                                      <span className="works-artist-pick-name">{section.label}</span>
                                      <span className="works-artist-pick-genre">{genre || "Artista"}</span>
                                      <span className="works-artist-pick-count">
                                        {section.items.length} {section.items.length === 1 ? "obra" : "obras"}
                                      </span>
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </section>
                        ));
                      })()}
                    </div>
                  </div>
                )}

                {groupBy === "artist" && !artistFilter && openSectionId && (
                  <div className="works-artist-picker-bar">
                    <button type="button" className="secondary-button" onClick={() => setOpenSectionId("")}>
                      ← Ver todos los artistas
                    </button>
                  </div>
                )}

                {sectionsToShow.map((section) => (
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
                    <div className={viewMode === "list" ? "works-list" : "works-grid"}>
                      {section.items.map((work) => renderWorkCard(work))}
                    </div>
                  </section>
                ))}
              </div>
            );
          })()
        )}
      </section>

      <AccessibleModal
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        dialogClassName="workflow-editor workflow-editor-wide works-editor work-detail-modal"
        labelledBy="work-detail-title"
      >
        {selected &&
          (() => {
            const work = selected;
            const isSigned = signedWorkIds.has(work.id);
            const signedContracts = contractTitlesByWork.get(work.id) ?? [];
            const hasIsrc = Boolean(work.isrc?.trim());
            const artists = workArtistNames.get(work.id) ?? [];
            const isCurrentPlaying = playback?.workId === work.id && playbackPlaying;
            const isLoadingPlay = loadingPlayWorkId === work.id || (playbackLoading && playback?.workId === work.id);
            const prelaunchProgress = prelaunchProgressByWork.get(work.id);
            const missingItems = [
              !artists.length ? "artista" : null,
              !hasIsrc ? "ISRC" : null,
              !signedContracts.length ? "contrato firmado" : null,
              !work.audio_drive_url ? "audio" : null,
            ].filter(Boolean);
            return (
              <>
                <div className="editor-heading">
                  <div>
                    <p className="eyebrow">OBRA</p>
                    <h2 id="work-detail-title">{work.title}</h2>
                    <p className="subheading">
                      {[artists.join(", ") || "Sin artista", work.genre, work.work_type].filter(Boolean).join(" · ")}
                    </p>
                  </div>
                  <button className="close-button" type="button" aria-label="Cerrar" onClick={() => setSelected(null)}>
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                      <path d="m6 6 12 12M18 6 6 18" />
                    </svg>
                  </button>
                </div>

                <div className="work-detail-hero">
                  <div className="work-detail-badges">
                    <span className={`status-pill status-${work.status}`}>{workStatusLabel(work.status)}</span>
                    {isSigned && <span className="work-meta-badge is-signed">Firmada</span>}
                    {hasIsrc && <span className="work-meta-badge is-has-isrc">ISRC {work.isrc}</span>}
                    {prelaunchProgress && prelaunchProgress.has_plan && prelaunchProgress.total_tasks > 0 && (
                      <span className="work-meta-badge is-muted">
                        Prelanzamiento {prelaunchProgress.progress_percent}%
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`secondary-button work-detail-play-btn ${isCurrentPlaying ? "is-playing" : ""}`}
                    disabled={isLoadingPlay}
                    onClick={() => void playWork(work)}
                  >
                    <span aria-hidden="true">{isLoadingPlay ? "…" : isCurrentPlaying ? "Ⅱ" : "▶"}</span>
                    <span>
                      {isLoadingPlay
                        ? "Cargando audio…"
                        : isCurrentPlaying
                          ? "Pausar vista previa"
                          : "Escuchar vista previa"}
                    </span>
                  </button>
                </div>

                <div className="work-detail-grid">
                  <div className="work-detail-item">
                    <span>Artista(s)</span>
                    <b>{artists.join(", ") || "Sin artista"}</b>
                  </div>
                  <div className="work-detail-item">
                    <span>Género / tipo</span>
                    <b>{[work.genre, work.work_type].filter(Boolean).join(" · ") || "Sin definir"}</b>
                  </div>
                  <div className="work-detail-item">
                    <span>Fecha</span>
                    <b>{work.release_date ? formatDate(work.release_date, true) : "Sin fecha"}</b>
                  </div>
                  <div className="work-detail-item">
                    <span>Idioma</span>
                    <b>{work.language || "Sin definir"}</b>
                  </div>
                  <div className="work-detail-item">
                    <span>ISRC / ISWC</span>
                    <b>
                      {[work.isrc ? `ISRC ${work.isrc}` : null, work.iswc ? `ISWC ${work.iswc}` : null]
                        .filter(Boolean)
                        .join(" · ") || "Sin códigos"}
                    </b>
                  </div>
                  <div className="work-detail-item">
                    <span>Contratos</span>
                    <b>{signedContracts.length > 0 ? signedContracts.join(", ") : "Sin contrato firmado"}</b>
                  </div>
                </div>

                {missingItems.length ? (
                  <p className="work-detail-missing">
                    <b>Siguiente paso:</b> falta {missingItems.join(", ")}.
                  </p>
                ) : (
                  <p className="work-detail-ready">Lista para operación: tiene artista, ISRC, contrato y audio.</p>
                )}

                {(work.alternative_title || work.description || work.notes) && (
                  <div className="work-detail-notes">
                    {work.alternative_title && (
                      <p>
                        <span>Título alternativo</span>
                        {work.alternative_title}
                      </p>
                    )}
                    {work.description && (
                      <p>
                        <span>Descripción</span>
                        {work.description}
                      </p>
                    )}
                    {work.notes && (
                      <p>
                        <span>Notas</span>
                        {work.notes}
                      </p>
                    )}
                  </div>
                )}

                <WorkAudioPanel
                  studioId={activeStudio?.id ?? ""}
                  workId={work.id}
                  canManage={canManageWorks}
                  allowDownloads={false}
                  userId={userId}
                  audioDriveUrl={work.audio_drive_url}
                  onDriveUrlChange={(audioDriveUrl) => {
                    setWorks((current) =>
                      current.map((item) => (item.id === work.id ? { ...item, audio_drive_url: audioDriveUrl } : item)),
                    );
                    setSelected((current) =>
                      current?.id === work.id ? { ...current, audio_drive_url: audioDriveUrl } : current,
                    );
                  }}
                />

                <div className="record-actions work-detail-actions">
                  {((activeStudio && activeStudio.role !== "collaborator") ||
                    prelaunchAccessibleWorkIds.has(work.id)) && (
                    <Link className="primary-button prelaunch-open-button" href={`/prelaunch/${work.id}`}>
                      Prelanzamiento <span aria-hidden="true">↗</span>
                    </Link>
                  )}
                  {canManageWorks && (
                    <button type="button" className="secondary-button" onClick={() => void startEdit(work)}>
                      Editar
                    </button>
                  )}
                  {canDeleteWorks && (
                    <button type="button" className="danger-button" onClick={() => void deleteWork(work)}>
                      Eliminar
                    </button>
                  )}
                </div>
              </>
            );
          })()}
      </AccessibleModal>

      <AccessibleModal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        closeDisabled={busy}
        dialogClassName="workflow-editor workflow-editor-wide works-editor"
        labelledBy="work-editor-title"
      >
        <div className="editor-heading">
          <div>
            <p className="eyebrow">{editing ? "EDITAR OBRA" : "NUEVA OBRA"}</p>
            <h2 id="work-editor-title">{editing ? `Editar: ${workSteps[step]}` : "Agregar obra"}</h2>
          </div>
          <button
            className="close-button"
            type="button"
            aria-label="Cerrar"
            disabled={busy}
            onClick={() => setEditorOpen(false)}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <GuidedProgress
          steps={workSteps}
          currentStep={step}
          onSelectStep={editSection}
          allowFutureSteps={Boolean(editing)}
          descriptions={workStepDescriptions}
        />
        <form className="editor-form" onSubmit={(event) => void saveWork(event)}>
          {step === 0 && (
            <div className="wizard-content">
              {!editing && (
                <>
                  <h3>¿Qué obra vas a registrar?</h3>
                  <p>Empieza por el título y la información principal para identificarla en tu catálogo.</p>
                </>
              )}
              {editing && <h3>Información principal</h3>}
              <div className="editor-grid">
                <label className="field-wide">
                  Título *
                  <input
                    required
                    maxLength={240}
                    value={draft.title}
                    onChange={(event) => setDraftValue("title", event.target.value)}
                    placeholder="Ej. Noche de estudio"
                  />
                </label>
                <label>
                  Título alternativo <small>Opcional (versión, remix o subtítulo)</small>
                  <input
                    maxLength={240}
                    value={draft.alternative_title ?? ""}
                    onChange={(event) => setDraftValue("alternative_title", event.target.value)}
                  />
                </label>
                <label>
                  Estado
                  <select value={draft.status} onChange={(event) => setDraftValue("status", event.target.value)}>
                    <option value="borrador">Borrador</option>
                    <option value="en_proceso">En proceso</option>
                    <option value="lanzada">Lanzada</option>
                    <option value="archivada">Archivada</option>
                  </select>
                </label>
                <SelectOrCustom
                  label="Tipo de obra"
                  value={draft.work_type ?? ""}
                  options={workTypes}
                  onChange={(value) => setDraftValue("work_type", value)}
                />
                <SelectOrCustom
                  label="Género"
                  value={draft.genre ?? ""}
                  options={musicGenres}
                  onChange={(value) => setDraftValue("genre", value)}
                />
              </div>
            </div>
          )}
          {step === 1 && (
            <div className="wizard-content">
              {!editing && (
                <>
                  <h3>¿Qué detalles adicionales tienes?</h3>
                  <p>Todos los campos de este paso son opcionales y puedes completarlos más adelante.</p>
                </>
              )}
              {editing && <h3>Lanzamiento y códigos</h3>}
              <div className="editor-grid">
                <label>
                  Fecha de lanzamiento
                  <input
                    type="date"
                    value={draft.release_date ?? ""}
                    onChange={(event) => setDraftValue("release_date", event.target.value)}
                  />
                </label>
                <SelectOrCustom
                  label="Idioma"
                  value={draft.language ?? ""}
                  options={languages}
                  onChange={(value) => setDraftValue("language", value)}
                />
                <label>
                  ISRC <small>Código de grabación (12 caracteres, ej. USRC17607839)</small>
                  <input
                    maxLength={12}
                    value={draft.isrc ?? ""}
                    onChange={(event) => setDraftValue("isrc", event.target.value.toUpperCase())}
                    placeholder="Opcional"
                  />
                </label>
                <label>
                  ISWC <small>Código de obra musical (ej. T-034.524.680-1)</small>
                  <input
                    maxLength={20}
                    value={draft.iswc ?? ""}
                    onChange={(event) => setDraftValue("iswc", event.target.value.toUpperCase())}
                    placeholder="Opcional"
                  />
                </label>
                <label className="field-wide">
                  Descripción
                  <textarea
                    rows={2}
                    maxLength={4000}
                    value={draft.description ?? ""}
                    onChange={(event) => setDraftValue("description", event.target.value)}
                    placeholder="Resumen creativo o detalles de lanzamiento…"
                  />
                </label>
                <label className="field-wide">
                  Notas internas <small>Visibles solo para el equipo del estudio</small>
                  <textarea
                    rows={2}
                    maxLength={4000}
                    value={draft.notes ?? ""}
                    onChange={(event) => setDraftValue("notes", event.target.value)}
                  />
                </label>
              </div>
            </div>
          )}
          {step === 2 && (
            <section className="participants-editor">
              {!editing && (
                <div className="wizard-content">
                  <h3>¿Quién participa en esta obra?</h3>
                  <p>
                    Agrega al equipo involucrado. Si agregas participantes, cada derecho debe sumar exactamente 100 %.
                  </p>
                </div>
              )}
              <div className="wizard-helper-box">
                <b>Guía rápida de porcentajes (splits)</b>
                <span>
                  <b>Composición:</b> música y melodía · <b>Letra:</b> texto · <b>Publishing:</b> administración
                  editorial · <b>Máster:</b> grabación sonora.
                </span>
              </div>
              <div className="participants-heading">
                <div>
                  <h3>{editing ? "Créditos y porcentajes" : "Participantes y reparto"}</h3>
                  <p>
                    Al agregar o quitar personas, puedes ajustar los porcentajes manualmente o equilibrarlos en partes
                    iguales.
                  </p>
                </div>
                <div className="participants-heading-actions">
                  {participants.length > 1 && (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        setError(null);
                        setParticipants((current) => distributeShares(current));
                      }}
                    >
                      Equilibrar 100%
                    </button>
                  )}
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={people.length === 0 || participants.length >= people.length}
                    onClick={addParticipant}
                  >
                    ＋ Agregar participante
                  </button>
                </div>
              </div>
              {loadingParticipants ? (
                <p className="inline-hint">Cargando participantes…</p>
              ) : people.length === 0 ? (
                <p className="inline-hint">
                  Primero agrega personas al directorio. <Link href="/people">Ir a Artistas ↗</Link>
                </p>
              ) : participants.length === 0 ? (
                <p className="inline-hint">
                  Todavía no hay participantes vinculados. Puedes continuar sin participantes o agregar uno ahora.
                </p>
              ) : (
                <div className="participant-list">
                  {participants.map((participant, index) => (
                    <div className="participant-card" key={`${participant.person_id}-${index}`}>
                      <div className="participant-top">
                        <label>
                          Persona
                          <select
                            required
                            value={participant.person_id}
                            onChange={(event) =>
                              updateParticipant(index, {
                                person_id: event.target.value,
                                roles: suggestedRoles(event.target.value) || participant.roles,
                              })
                            }
                          >
                            {people
                              .filter(
                                (person) =>
                                  person.id === participant.person_id ||
                                  !participants.some(
                                    (other, otherIndex) => otherIndex !== index && other.person_id === person.id,
                                  ),
                              )
                              .map((person) => (
                                <option key={person.id} value={person.id}>
                                  {person.display_name}
                                </option>
                              ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          className="remove-participant"
                          aria-label="Quitar participante"
                          onClick={() => removeParticipant(index)}
                        >
                          ×
                        </button>
                      </div>
                      <RoleChoices
                        label="Roles en esta obra"
                        options={participantRoles}
                        value={participant.roles
                          .split(",")
                          .map((role) => role.trim())
                          .filter(Boolean)}
                        onChange={(roles) => updateParticipant(index, { roles: roles.join(", ") })}
                      />
                      <div className="share-grid">
                        {(
                          [
                            ["composition_percentage", "Composición"],
                            ["lyrics_percentage", "Letra"],
                            ["publishing_percentage", "Publishing"],
                            ["master_percentage", "Máster"],
                          ] as const
                        ).map(([key, label]) => (
                          <label key={key}>
                            {label} %
                            <input
                              type="number"
                              min="0"
                              max="100"
                              step="0.01"
                              value={participant[key]}
                              onChange={(event) => updateParticipantShare(index, key, event.target.value)}
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                  <div className="share-totals" role="status" aria-label="Totales de participación">
                    {shareFields.map(([field, label]) => {
                      const total = participantShareTotals[field];
                      const diff = Math.round((100 - total) * 100) / 100;
                      const statusText =
                        diff === 0
                          ? "✓ 100%"
                          : diff > 0
                            ? `${total.toFixed(2)}% (falta ${diff.toFixed(2)}%)`
                            : `${total.toFixed(2)}% (sobra ${Math.abs(diff).toFixed(2)}%)`;
                      return (
                        <span className={diff === 0 ? "share-total-valid" : "share-total-invalid"} key={field}>
                          {label}: <b>{statusText}</b>
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}
          {step === 3 && (
            <div className="wizard-content">
              <h3>{editing ? "Revisa los cambios" : "Revisa antes de guardar"}</h3>
              <p>{editing ? "Confirma para actualizar la obra." : "La obra no se creará hasta que confirmes."}</p>
              <div className="wizard-review">
                <section>
                  <div>
                    <h4>Identidad</h4>
                    <button type="button" className="text-button" onClick={() => editSection(0)}>
                      Editar
                    </button>
                  </div>
                  <p>
                    <b>{draft.title}</b>
                    {draft.alternative_title ? ` · ${draft.alternative_title}` : ""}
                  </p>
                  <p>
                    {draft.work_type || "Tipo sin definir"} · {draft.genre || "Género sin definir"} · {draft.status}
                  </p>
                </section>
                <section>
                  <div>
                    <h4>Detalles</h4>
                    <button type="button" className="text-button" onClick={() => editSection(1)}>
                      Editar
                    </button>
                  </div>
                  <p>
                    {draft.isrc ? `ISRC ${draft.isrc}` : "Sin ISRC"} · {draft.iswc ? `ISWC ${draft.iswc}` : "Sin ISWC"}
                  </p>
                  <p>
                    {draft.release_date || "Sin fecha de lanzamiento"} · {draft.language || "Idioma sin definir"}
                  </p>
                  {draft.description && <p>{draft.description}</p>}
                  {draft.notes && <p>{draft.notes}</p>}
                </section>
                <section>
                  <div>
                    <h4>Participantes y reparto</h4>
                    <button type="button" className="text-button" onClick={() => editSection(2)}>
                      Editar
                    </button>
                  </div>
                  {participants.length ? (
                    <>
                      {participants.map((participant) => (
                        <p key={participant.person_id}>
                          <b>
                            {people.find((person) => person.id === participant.person_id)?.display_name ?? "Persona"}
                          </b>{" "}
                          · {participant.roles || "Sin roles definidos"}
                          <br />
                          Composición {participant.composition_percentage}% · Letra {participant.lyrics_percentage}% ·
                          Publishing {participant.publishing_percentage}% · Máster {participant.master_percentage}%
                        </p>
                      ))}
                      <p>
                        <b>Totales:</b>{" "}
                        {shareFields
                          .map(([field, label]) => `${label} ${participantShareTotals[field].toFixed(2)}%`)
                          .join(" · ")}
                      </p>
                    </>
                  ) : (
                    <p>Sin participantes vinculados</p>
                  )}
                </section>
              </div>
            </div>
          )}
          <InlineNotice>{error}</InlineNotice>
          <WizardFooter
            step={step}
            totalSteps={workSteps.length}
            busy={busy}
            onBack={() => {
              setError(null);
              setStep((current) => current - 1);
            }}
            onSaveDraft={() => setEditorOpen(false)}
            saveDraftLabel={editing ? "Cancelar" : "Guardar borrador y salir"}
            onNext={advanceStep}
            submitLabel={editing ? "Guardar cambios" : "Sí, agregar obra"}
          />
          {!editing && <InlineNotice tone="hint">{draftWarning}</InlineNotice>}
        </form>
      </AccessibleModal>

      {confirmDialog}

      {activeStudio && userId && canManageWorks && (
        <WorksExcelImport
          studioId={activeStudio.id}
          userId={userId}
          open={excelOpen}
          onClose={() => setExcelOpen(false)}
          onPeopleAdded={() => setPeopleLoaded(false)}
          onImported={async (count) => {
            setExcelOpen(false);
            setError(null);
            setNotice(
              `Se ${count === 1 ? "importó 1 obra" : `importaron ${count} obras`} desde Excel. Ya puedes reproducir sus enlaces de Drive.`,
            );
            await loadWorks(true);
          }}
        />
      )}
    </div>
  );
}
