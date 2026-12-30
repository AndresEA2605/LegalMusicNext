"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "../lib/supabase/client";

type PlanStatus = "draft" | "planning" | "launching" | "closed";
type PlanForm = { status: PlanStatus; objective: string; releaseDate: string; summary: string };
type PlanRecord = Omit<PlanForm, "releaseDate"> & { id: string; studio_id: string; work_id: string; release_date: string | null; updated_at: string };
type TaskStatus = "pending" | "in_progress" | "complete" | "blocked" | "not_applicable";
type PrelaunchTask = {
  id: string; task_key: string; phase: number; sort_order: number; title: string;
  is_required: boolean; is_financial: boolean; is_file_spec: boolean;
  status: TaskStatus; responsible: string; due_date: string | null; notes: string;
  budget_estimate: number | null; actual_cost: number | null; budget_currency: string; support_reference: string;
};
type MetadataKey =
  | "distributor" | "distribution_plan" | "commission_details" | "release_title" | "release_version"
  | "primary_artists" | "featured_artists" | "composers_legal_names" | "splits_percentages"
  | "producer_credits" | "mix_master_credits" | "musician_credits" | "genre" | "subgenre"
  | "lyrics_language" | "is_explicit" | "isrc" | "upc" | "label" | "phonogram_copyright"
  | "composition_copyright" | "territories" | "presave_date" | "spotify_profile" | "apple_profile"
  | "amazon_profile" | "youtube_profile" | "editorial_pitch" | "lyrics_sync_notes";
type DistributionMetadata = { [key in Exclude<MetadataKey, "is_explicit" | "presave_date">]: string } & { is_explicit: boolean; presave_date: string };
type MetadataRecord = Omit<DistributionMetadata, "presave_date"> & { presave_date: string | null; id: string; studio_id: string; work_id: string; updated_at: string };
type DailyMetricRow = {
  id: string; metric_date: string; channel: string; spend: string; currency: string;
  followers: string; streams: string; listeners: string; presaves: string; clicks: string;
  attributed_revenue: string; notes: string; support_reference: string; isNew?: boolean; dirty?: boolean;
};
type PostLaunchReport = {
  id: string; studio_id: string; work_id: string; updated_at: string;
  target_followers: string; target_streams: string; target_listeners: string;
  target_presaves: string; target_clicks: string; target_spend: string;
  budget_currency: string; revenue_split_agreement: string; tax_invoice_notes: string;
  payout_calendar: string; next_release_budget: string; next_release_currency: string;
  lessons_learned: string;
};
type IncomeSource = "streaming" | "collecting_society" | "sync" | "shows" | "merch" | "youtube" | "other";
type IncomeEntry = {
  id: string; source: IncomeSource; period_start: string; period_end: string; received_at: string;
  amount: string; currency: string; status: "expected" | "pending" | "received"; notes: string; isNew?: boolean; dirty?: boolean;
};
type ReleaseReview = { id: string; status: "pending" | "approved"; approved_by: string | null; approved_at: string | null; notes: string; updated_at: string };
const incomeSourceLabels: Record<IncomeSource, string> = {
  streaming: "Streaming", collecting_society: "Sociedad de gestión", sync: "Sync", shows: "Shows",
  merch: "Merch", youtube: "YouTube", other: "Otros",
};
const approvalMetadataRequired: Array<{ key: MetadataKey; label: string }> = [
  { key: "distributor", label: "Distribuidora" },
  { key: "release_title", label: "Título del lanzamiento" },
  { key: "primary_artists", label: "Artista principal" },
  { key: "composers_legal_names", label: "Autores con nombre legal" },
  { key: "splits_percentages", label: "Porcentajes de splits" },
  { key: "producer_credits", label: "Créditos de producción" },
  { key: "mix_master_credits", label: "Créditos de mezcla y master" },
  { key: "genre", label: "Género" },
  { key: "subgenre", label: "Subgénero" },
  { key: "lyrics_language", label: "Idioma de la letra" },
  { key: "isrc", label: "ISRC" },
  { key: "upc", label: "UPC" },
  { key: "label", label: "Sello" },
  { key: "phonogram_copyright", label: "Línea ℗" },
  { key: "composition_copyright", label: "Línea ©" },
  { key: "territories", label: "Territorios" },
];
const prelaunchSteps = [
  { id: 1, label: "Plan", detail: "Objetivo y fecha" },
  { id: 2, label: "Producto", detail: "Legal y audio" },
  { id: 3, label: "Distribución", detail: "Ficha técnica" },
  { id: 4, label: "Contenido", detail: "Material visual" },
  { id: 5, label: "Prelanzamiento", detail: "Entrega y calendario" },
  { id: 6, label: "Promoción", detail: "Pauta y playlists" },
  { id: 7, label: "Estreno", detail: "Publicación y métricas" },
  { id: 8, label: "Resultados", detail: "Ingresos y aprendizajes" },
  { id: 9, label: "Control", detail: "Responsables y soportes" },
  { id: 10, label: "Revisión final", detail: "Aprobación de salida" },
];
const metadataFields: Array<{ key: Exclude<MetadataKey, "is_explicit">; label: string; multiline?: boolean; placeholder?: string }> = [
  { key: "distributor", label: "Distribuidora" },
  { key: "distribution_plan", label: "Plan y cuenta de distribución" },
  { key: "commission_details", label: "Comisiones, impuestos y datos de pago", multiline: true },
  { key: "release_title", label: "Título del lanzamiento" },
  { key: "release_version", label: "Versión (Remix, Live, Acoustic…)" },
  { key: "primary_artists", label: "Artistas principales", multiline: true, placeholder: "Usa el mismo nombre en todas las plataformas" },
  { key: "featured_artists", label: "Artistas invitados / featuring", multiline: true },
  { key: "composers_legal_names", label: "Autores y compositores (nombre legal)", multiline: true },
  { key: "splits_percentages", label: "Porcentajes de autoría y splits", multiline: true, placeholder: "Nombre legal — rol — porcentaje" },
  { key: "producer_credits", label: "Producción y producción ejecutiva", multiline: true },
  { key: "mix_master_credits", label: "Mezcla y master", multiline: true },
  { key: "musician_credits", label: "Músicos e intérpretes", multiline: true },
  { key: "genre", label: "Género" },
  { key: "subgenre", label: "Subgénero" },
  { key: "lyrics_language", label: "Idioma de la letra" },
  { key: "isrc", label: "ISRC de la canción" },
  { key: "upc", label: "UPC del lanzamiento" },
  { key: "label", label: "Sello / label" },
  { key: "phonogram_copyright", label: "Línea ℗ — grabación" },
  { key: "composition_copyright", label: "Línea © — composición" },
  { key: "territories", label: "Territorios", multiline: true, placeholder: "Mundial o lista de países" },
  { key: "presave_date", label: "Fecha de preventa / pre-save" },
  { key: "spotify_profile", label: "Perfil de Spotify", placeholder: "URL del perfil existente" },
  { key: "apple_profile", label: "Perfil de Apple Music", placeholder: "URL del perfil existente" },
  { key: "amazon_profile", label: "Perfil de Amazon Music", placeholder: "URL del perfil existente" },
  { key: "youtube_profile", label: "Perfil de YouTube Music", placeholder: "URL del perfil existente" },
  { key: "editorial_pitch", label: "Pitch editorial", multiline: true },
  { key: "lyrics_sync_notes", label: "Estado de letra sincronizada", multiline: true },
];
function metadataSnapshot(record: MetadataRecord): DistributionMetadata {
  return Object.fromEntries([
    ...metadataFields.map(({ key }) => [key, record[key] ?? ""] as const),
    ["is_explicit", record.is_explicit],
  ]) as DistributionMetadata;
}
function dailyMetricForm(row: Record<string, unknown>): DailyMetricRow {
  return {
    id: String(row.id), metric_date: String(row.metric_date), channel: String(row.channel),
    spend: String(row.spend ?? 0), currency: String(row.currency ?? "COP"),
    followers: String(row.followers ?? 0), streams: String(row.streams ?? 0), listeners: String(row.listeners ?? 0),
    presaves: String(row.presaves ?? 0), clicks: String(row.clicks ?? 0),
    attributed_revenue: String(row.attributed_revenue ?? 0), notes: String(row.notes ?? ""), support_reference: String(row.support_reference ?? ""),
  };
}
function reportForm(row: Record<string, unknown>): PostLaunchReport {
  return {
    id: String(row.id), studio_id: String(row.studio_id), work_id: String(row.work_id), updated_at: String(row.updated_at),
    target_followers: row.target_followers == null ? "" : String(row.target_followers),
    target_streams: row.target_streams == null ? "" : String(row.target_streams),
    target_listeners: row.target_listeners == null ? "" : String(row.target_listeners),
    target_presaves: row.target_presaves == null ? "" : String(row.target_presaves),
    target_clicks: row.target_clicks == null ? "" : String(row.target_clicks),
    target_spend: row.target_spend == null ? "" : String(row.target_spend),
    budget_currency: String(row.budget_currency ?? "COP"),
    revenue_split_agreement: String(row.revenue_split_agreement ?? ""),
    tax_invoice_notes: String(row.tax_invoice_notes ?? ""), payout_calendar: String(row.payout_calendar ?? ""),
    next_release_budget: row.next_release_budget == null ? "" : String(row.next_release_budget),
    next_release_currency: String(row.next_release_currency ?? "COP"),
    lessons_learned: String(row.lessons_learned ?? ""),
  };
}
function incomeForm(row: Record<string, unknown>): IncomeEntry {
  return {
    id: String(row.id), source: row.source as IncomeSource,
    period_start: String(row.period_start ?? ""), period_end: String(row.period_end ?? ""),
    received_at: String(row.received_at ?? ""), amount: String(row.amount ?? 0), currency: String(row.currency ?? "COP"),
    status: row.status as IncomeEntry["status"], notes: String(row.notes ?? ""),
  };
}
function costPer(spend: string, count: string, currency: string) {
  const spendValue = Number(spend);
  const countValue = Number(count);
  return Number.isFinite(spendValue) && countValue > 0 ? `${currency} ${(spendValue / countValue).toFixed(2)}` : "—";
}

const statusLabels: Record<PlanStatus, string> = {
  draft: "Borrador",
  planning: "En preparación",
  launching: "En lanzamiento",
  closed: "Cerrado",
};

const editableRoles = new Set(["owner", "admin", "production"]);

function errorText(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("work_prelaunch_plans") || message.includes("work_prelaunch_tasks") || message.includes("work_prelaunch_distribution_metadata") || message.includes("work_prelaunch_daily_metrics") || message.includes("work_prelaunch_postlaunch_reports") || message.includes("work_prelaunch_income_entries") || message.includes("work_prelaunch_release_reviews") || message.includes("PGRST205") || message.includes("42P01")) {
    return "Faltan aplicar las migraciones de prelanzamiento de Supabase (20261204140000 en adelante).";
  }
  return "No se pudo cargar el espacio de prelanzamiento. Inténtalo de nuevo.";
}

function formFromPlan(plan: PlanRecord): PlanForm {
  return {
    status: plan.status,
    objective: plan.objective ?? "",
    releaseDate: plan.release_date ?? "",
    summary: plan.summary ?? "",
  };
}

export function PrelaunchWorkspace({ workId }: Readonly<{ workId: string }>) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [workTitle, setWorkTitle] = useState("");
  const [studioName, setStudioName] = useState("");
  const [userId, setUserId] = useState<string | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [plan, setPlan] = useState<PlanRecord | null>(null);
  const [tasks, setTasks] = useState<PrelaunchTask[]>([]);
  const [distributionMetadata, setDistributionMetadata] = useState<MetadataRecord | null>(null);
  const [metadataDirty, setMetadataDirty] = useState(false);
  const [metadataSaving, setMetadataSaving] = useState(false);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [dailyMetrics, setDailyMetrics] = useState<DailyMetricRow[]>([]);
  const [dailyMetricsError, setDailyMetricsError] = useState<string | null>(null);
  const [savingMetricId, setSavingMetricId] = useState<string | null>(null);
  const [postLaunchReport, setPostLaunchReport] = useState<PostLaunchReport | null>(null);
  const [reportDirty, setReportDirty] = useState(false);
  const [reportSaving, setReportSaving] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [incomeEntries, setIncomeEntries] = useState<IncomeEntry[]>([]);
  const [incomeError, setIncomeError] = useState<string | null>(null);
  const [savingIncomeId, setSavingIncomeId] = useState<string | null>(null);
  const [releaseReview, setReleaseReview] = useState<ReleaseReview | null>(null);
  const [releaseReviewError, setReleaseReviewError] = useState<string | null>(null);
  const [savingReleaseReview, setSavingReleaseReview] = useState(false);
  const [taskSaveError, setTaskSaveError] = useState<string | null>(null);
  const [form, setForm] = useState<PlanForm | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeStep, setActiveStep] = useState(1);
  const [saveError, setSaveError] = useState<string | null>(null);
  const formRef = useRef<PlanForm | null>(null);
  const saveRequestId = useRef(0);
  const metadataRef = useRef<MetadataRecord | null>(null);
  const metadataRequestId = useRef(0);
  const reportRef = useRef<PostLaunchReport | null>(null);
  const reportRequestId = useRef(0);
  const taskTimers = useRef(new Map<string, number>());

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setLoadError(null);
      try {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(workId)) {
          throw new Error("work_not_found");
        }

        const supabase = createClient();
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError) throw authError;
        if (!user) throw new Error("auth_required");

        const { data: work, error: workError } = await supabase.from("works")
          .select("id, studio_id, title")
          .eq("id", workId)
          .maybeSingle();
        if (workError) throw workError;
        if (!work) throw new Error("work_not_found");

        const [{ data: studio }, { data: membership, error: membershipError }] = await Promise.all([
          supabase.from("studios").select("name").eq("id", work.studio_id).maybeSingle(),
          supabase.from("studio_memberships").select("role, person_id")
            .eq("studio_id", work.studio_id).eq("user_id", user.id).eq("status", "active").maybeSingle(),
        ]);
        if (membershipError) throw membershipError;
        if (!membership) throw new Error("studio_access_denied");

        const editable = editableRoles.has(membership.role);
        const isStudioTeam = ["owner", "admin", "production", "finance", "technical", "viewer"].includes(membership.role);
        let isRelatedArtist = false;
        if (membership.role === "collaborator" && membership.person_id) {
          const { data: participant, error: participantError } = await supabase.from("work_participants")
            .select("id").eq("studio_id", work.studio_id).eq("work_id", workId).eq("person_id", membership.person_id).maybeSingle();
          if (participantError) throw participantError;
          isRelatedArtist = Boolean(participant);
        }
        if (!isStudioTeam && !isRelatedArtist) throw new Error("work_access_denied");

        const { data: existingPlan, error: planError } = await supabase.from("work_prelaunch_plans")
          .select("id, studio_id, work_id, status, objective, release_date, summary, updated_at")
          .eq("studio_id", work.studio_id)
          .eq("work_id", workId)
          .maybeSingle();
        if (planError) throw planError;

        let loadedPlan = existingPlan as PlanRecord | null;
        if (!loadedPlan && editable) {
          const { data: createdPlan, error: insertError } = await supabase.from("work_prelaunch_plans")
            .insert({ studio_id: work.studio_id, work_id: workId, created_by: user.id, updated_by: user.id })
            .select("id, studio_id, work_id, status, objective, release_date, summary, updated_at")
            .single();
          if (insertError?.code === "23505") {
            const { data: racedPlan, error: racedError } = await supabase.from("work_prelaunch_plans")
              .select("id, studio_id, work_id, status, objective, release_date, summary, updated_at")
              .eq("studio_id", work.studio_id).eq("work_id", workId).single();
            if (racedError) throw racedError;
            loadedPlan = racedPlan as PlanRecord;
          } else if (insertError) {
            throw insertError;
          } else {
            loadedPlan = createdPlan as PlanRecord;
          }
        }

        let loadedTasks: PrelaunchTask[] = [];
        let loadedMetadata: MetadataRecord | null = null;
        let loadedMetrics: DailyMetricRow[] = [];
        let loadedReport: PostLaunchReport | null = null;
        let loadedIncome: IncomeEntry[] = [];
        let loadedReview: ReleaseReview | null = null;
        if (loadedPlan) {
          const [tasksResult, metadataResult, metricsResult, reportResult, incomeResult, reviewResult] = await Promise.all([
            supabase.from("work_prelaunch_tasks")
              .select("id, task_key, phase, sort_order, title, is_required, is_financial, is_file_spec, status, responsible, due_date, notes, budget_estimate, actual_cost, budget_currency, support_reference")
              .eq("studio_id", work.studio_id).eq("work_id", workId)
              .order("phase", { ascending: true }).order("sort_order", { ascending: true }),
            supabase.from("work_prelaunch_distribution_metadata")
              .select("id, studio_id, work_id, distributor, distribution_plan, commission_details, release_title, release_version, primary_artists, featured_artists, composers_legal_names, splits_percentages, producer_credits, mix_master_credits, musician_credits, genre, subgenre, lyrics_language, is_explicit, isrc, upc, label, phonogram_copyright, composition_copyright, territories, presave_date, spotify_profile, apple_profile, amazon_profile, youtube_profile, editorial_pitch, lyrics_sync_notes, updated_at")
              .eq("studio_id", work.studio_id).eq("work_id", workId).maybeSingle(),
            supabase.from("work_prelaunch_daily_metrics")
              .select("id, metric_date, channel, spend, currency, followers, streams, listeners, presaves, clicks, attributed_revenue, notes, support_reference")
              .eq("studio_id", work.studio_id).eq("work_id", workId)
              .order("metric_date", { ascending: false }).order("channel", { ascending: true }),
            supabase.from("work_prelaunch_postlaunch_reports")
              .select("id, studio_id, work_id, updated_at, target_followers, target_streams, target_listeners, target_presaves, target_clicks, target_spend, budget_currency, revenue_split_agreement, tax_invoice_notes, payout_calendar, next_release_budget, next_release_currency, lessons_learned")
              .eq("studio_id", work.studio_id).eq("work_id", workId).maybeSingle(),
            supabase.from("work_prelaunch_income_entries")
              .select("id, source, period_start, period_end, received_at, amount, currency, status, notes")
              .eq("studio_id", work.studio_id).eq("work_id", workId)
              .order("period_start", { ascending: false, nullsFirst: false }).order("source", { ascending: true }),
            supabase.from("work_prelaunch_release_reviews").select("id, status, approved_by, approved_at, notes, updated_at")
              .eq("studio_id", work.studio_id).eq("work_id", workId).maybeSingle(),
          ]);
          if (tasksResult.error) throw tasksResult.error;
          if (metadataResult.error) throw metadataResult.error;
          if (metricsResult.error) throw metricsResult.error;
          if (reportResult.error) throw reportResult.error;
          if (incomeResult.error) throw incomeResult.error;
          if (reviewResult.error) throw reviewResult.error;
          loadedTasks = (tasksResult.data ?? []) as PrelaunchTask[];
          loadedMetadata = metadataResult.data as MetadataRecord | null;
          loadedMetrics = (metricsResult.data ?? []).map((row) => dailyMetricForm(row as Record<string, unknown>));
          loadedReport = reportResult.data ? reportForm(reportResult.data as Record<string, unknown>) : null;
          loadedIncome = (incomeResult.data ?? []).map((row) => incomeForm(row as Record<string, unknown>));
          loadedReview = reviewResult.data as ReleaseReview | null;
        }

        if (cancelled) return;
        setWorkTitle(work.title);
        setStudioName(studio?.name ?? "Estudio");
        setUserId(user.id);
        setCanEdit(editable);
        setPlan(loadedPlan);
        setTasks(loadedTasks);
        setDistributionMetadata(loadedMetadata);
        metadataRef.current = loadedMetadata;
        setMetadataDirty(false);
        setDailyMetrics(loadedMetrics);
        setPostLaunchReport(loadedReport);
        reportRef.current = loadedReport;
        setReportDirty(false);
        setIncomeEntries(loadedIncome);
        setReleaseReview(loadedReview);
        if (loadedPlan) {
          const initialForm = formFromPlan(loadedPlan);
          formRef.current = initialForm;
          setForm(initialForm);
        }
        document.title = `${work.title} · Prelanzamiento — LegalMusic`;
      } catch (error) {
        if (!cancelled) setLoadError(errorText(error));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [workId]);

  const savePlan = useCallback(async (snapshot: PlanForm) => {
    if (!plan || !userId || !canEdit) return;
    const requestId = ++saveRequestId.current;
    setSaving(true);
    setSaveError(null);
    try {
      const { data, error } = await createClient().from("work_prelaunch_plans")
        .update({
          status: snapshot.status,
          objective: snapshot.objective,
          release_date: snapshot.releaseDate || null,
          summary: snapshot.summary,
          updated_by: userId,
        })
        .eq("id", plan.id)
        .select("id, studio_id, work_id, status, objective, release_date, summary, updated_at")
        .single();
      if (error) throw error;
      if (requestId === saveRequestId.current) {
        setPlan(data as PlanRecord);
        if (JSON.stringify(formRef.current) === JSON.stringify(snapshot)) setDirty(false);
      }
    } catch {
      if (requestId === saveRequestId.current) setSaveError("No se guardaron los cambios. Comprueba tu conexión e inténtalo de nuevo.");
    } finally {
      if (requestId === saveRequestId.current) setSaving(false);
    }
  }, [plan, userId, canEdit]);

  const saveTask = useCallback(async (task: PrelaunchTask) => {
    if (!userId || !canEdit) return;
    try {
      const { error } = await createClient().from("work_prelaunch_tasks").update({
        status: task.status,
        responsible: task.responsible,
        due_date: task.due_date || null,
        notes: task.notes,
        budget_estimate: task.budget_estimate,
        actual_cost: task.actual_cost,
        budget_currency: task.budget_currency,
        support_reference: task.support_reference,
        updated_by: userId,
      }).eq("id", task.id);
      if (error) throw error;
      setTaskSaveError(null);
    } catch {
      setTaskSaveError("No se guardaron los cambios del checklist. Comprueba tu conexión e inténtalo de nuevo.");
    }
  }, [userId, canEdit]);

  const saveMetadata = useCallback(async (snapshot: DistributionMetadata) => {
    if (!distributionMetadata || !userId || !canEdit) return;
    const requestId = ++metadataRequestId.current;
    setMetadataSaving(true);
    setMetadataError(null);
    const { presave_date, ...fields } = snapshot;
    try {
      const { data, error } = await createClient().from("work_prelaunch_distribution_metadata")
        .update({ ...fields, presave_date: presave_date || null, updated_by: userId })
        .eq("id", distributionMetadata.id)
        .select("updated_at")
        .single();
      if (error) throw error;
      const latest = metadataRef.current;
      if (requestId === metadataRequestId.current && latest) {
        const currentSnapshot = metadataSnapshot(latest);
        if (JSON.stringify(currentSnapshot) === JSON.stringify(snapshot)) {
          const updated = { ...latest, updated_at: data.updated_at };
          metadataRef.current = updated;
          setDistributionMetadata(updated);
          setMetadataDirty(false);
        }
      }
    } catch {
      setMetadataError("No se guardó la ficha técnica. Comprueba tu conexión e inténtalo de nuevo.");
    } finally {
      setMetadataSaving(false);
    }
  }, [distributionMetadata, userId, canEdit]);

  useEffect(() => {
    if (!metadataDirty || !distributionMetadata) return;
    const snapshot = metadataSnapshot(distributionMetadata);
    const timer = window.setTimeout(() => { void saveMetadata(snapshot); }, 650);
    return () => window.clearTimeout(timer);
  }, [metadataDirty, distributionMetadata, saveMetadata]);

  function updateMetadata<K extends MetadataKey>(key: K, value: DistributionMetadata[K]) {
    if (!canEdit) return;
    invalidateReleaseReviewLocally();
    setDistributionMetadata((current) => {
      if (!current) return current;
      const next = { ...current, [key]: value } as MetadataRecord;
      metadataRef.current = next;
      return next;
    });
    setMetadataDirty(true);
    setMetadataError(null);
  }

  function addDailyMetric() {
    if (!canEdit) return;
    const today = new Date();
    const localDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    setDailyMetrics((current) => [{
      id: `new-${crypto.randomUUID()}`, metric_date: localDate, channel: "General", spend: "0", currency: "COP",
      followers: "0", streams: "0", listeners: "0", presaves: "0", clicks: "0", attributed_revenue: "0", notes: "", support_reference: "", isNew: true, dirty: true,
    }, ...current]);
    setDailyMetricsError(null);
  }

  function updateDailyMetric(id: string, patch: Partial<DailyMetricRow>) {
    if (!canEdit) return;
    invalidateReleaseReviewLocally();
    setDailyMetrics((current) => current.map((row) => row.id === id ? { ...row, ...patch, dirty: true } : row));
    setDailyMetricsError(null);
  }

  async function saveDailyMetric(row: DailyMetricRow) {
    if (!plan || !userId || !canEdit || !row.metric_date || !row.channel.trim()) return;
    setSavingMetricId(row.id);
    setDailyMetricsError(null);
    const values = {
      metric_date: row.metric_date,
      channel: row.channel.trim(),
      spend: Number(row.spend) || 0,
      currency: row.currency.trim().toUpperCase(),
      followers: Number(row.followers) || 0,
      streams: Number(row.streams) || 0,
      listeners: Number(row.listeners) || 0,
      presaves: Number(row.presaves) || 0,
      clicks: Number(row.clicks) || 0,
      attributed_revenue: Number(row.attributed_revenue) || 0,
      notes: row.notes,
      support_reference: row.support_reference,
      updated_by: userId,
    };
    try {
      const supabase = createClient();
      const result = row.isNew
        ? await supabase.from("work_prelaunch_daily_metrics")
          .insert({ ...values, studio_id: plan.studio_id, work_id: plan.work_id, created_by: userId })
          .select("id, metric_date, channel, spend, currency, followers, streams, listeners, presaves, clicks, attributed_revenue, notes, support_reference").single()
        : await supabase.from("work_prelaunch_daily_metrics")
          .update(values).eq("id", row.id)
          .select("id, metric_date, channel, spend, currency, followers, streams, listeners, presaves, clicks, attributed_revenue, notes, support_reference").single();
      if (result.error) throw result.error;
      const savedRow = dailyMetricForm(result.data as Record<string, unknown>);
      setDailyMetrics((current) => current.map((item) => item.id === row.id ? savedRow : item)
        .sort((left, right) => right.metric_date.localeCompare(left.metric_date) || left.channel.localeCompare(right.channel)));
    } catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
      setDailyMetricsError(code === "23505"
        ? "Ya existe un registro para ese canal y fecha. Edita el registro existente."
        : "No se pudo guardar el registro diario. Revisa fecha, moneda y métricas e inténtalo de nuevo.");
    } finally {
      setSavingMetricId(null);
    }
  }

  function updatePostLaunchReport<K extends keyof PostLaunchReport>(key: K, value: PostLaunchReport[K]) {
    if (!canEdit) return;
    setPostLaunchReport((current) => {
      if (!current) return current;
      const next = { ...current, [key]: value };
      reportRef.current = next;
      return next;
    });
    setReportDirty(true);
    setReportError(null);
  }

  const saveReport = useCallback(async (snapshot: PostLaunchReport) => {
    if (!userId || !canEdit) return;
    const requestId = ++reportRequestId.current;
    setReportSaving(true);
    setReportError(null);
    const nullableNumber = (value: string) => value.trim() ? Number(value) : null;
    try {
      const { data, error } = await createClient().from("work_prelaunch_postlaunch_reports").update({
        target_followers: nullableNumber(snapshot.target_followers),
        target_streams: nullableNumber(snapshot.target_streams),
        target_listeners: nullableNumber(snapshot.target_listeners),
        target_presaves: nullableNumber(snapshot.target_presaves),
        target_clicks: nullableNumber(snapshot.target_clicks),
        target_spend: nullableNumber(snapshot.target_spend),
        budget_currency: snapshot.budget_currency.toUpperCase(),
        revenue_split_agreement: snapshot.revenue_split_agreement,
        tax_invoice_notes: snapshot.tax_invoice_notes,
        payout_calendar: snapshot.payout_calendar,
        next_release_budget: nullableNumber(snapshot.next_release_budget),
        next_release_currency: snapshot.next_release_currency.toUpperCase(),
        lessons_learned: snapshot.lessons_learned,
        updated_by: userId,
      }).eq("id", snapshot.id).select("updated_at").single();
      if (error) throw error;
      const latest = reportRef.current;
      if (requestId === reportRequestId.current && latest) {
        const { updated_at: _updatedAt, ...latestFields } = latest;
        const { updated_at: _snapshotUpdatedAt, ...snapshotFields } = snapshot;
        if (JSON.stringify(latestFields) === JSON.stringify(snapshotFields)) {
          const updated = { ...latest, updated_at: data.updated_at };
          reportRef.current = updated;
          setPostLaunchReport(updated);
          setReportDirty(false);
        }
      }
    } catch {
      setReportError("No se guardó el informe. Comprueba los importes, la moneda y la conexión e inténtalo de nuevo.");
    } finally {
      if (requestId === reportRequestId.current) setReportSaving(false);
    }
  }, [userId, canEdit]);

  useEffect(() => {
    if (!reportDirty || !postLaunchReport) return;
    const snapshot = postLaunchReport;
    const timer = window.setTimeout(() => { void saveReport(snapshot); }, 650);
    return () => window.clearTimeout(timer);
  }, [reportDirty, postLaunchReport, saveReport]);

  function addIncomeEntry() {
    if (!canEdit) return;
    setIncomeEntries((current) => [{
      id: `new-${crypto.randomUUID()}`, source: "streaming", period_start: "", period_end: "", received_at: "",
      amount: "0", currency: "COP", status: "expected", notes: "", isNew: true, dirty: true,
    }, ...current]);
    setIncomeError(null);
  }

  function updateIncomeEntry(id: string, patch: Partial<IncomeEntry>) {
    if (!canEdit) return;
    setIncomeEntries((current) => current.map((entry) => entry.id === id ? { ...entry, ...patch, dirty: true } : entry));
    setIncomeError(null);
  }

  async function saveIncomeEntry(entry: IncomeEntry) {
    if (!plan || !userId || !canEdit) return;
    setSavingIncomeId(entry.id);
    setIncomeError(null);
    const values = {
      source: entry.source, period_start: entry.period_start || null, period_end: entry.period_end || null,
      received_at: entry.received_at || null, amount: Number(entry.amount) || 0,
      currency: entry.currency.trim().toUpperCase(), status: entry.status, notes: entry.notes, updated_by: userId,
    };
    try {
      const supabase = createClient();
      const result = entry.isNew
        ? await supabase.from("work_prelaunch_income_entries")
          .insert({ ...values, studio_id: plan.studio_id, work_id: plan.work_id, created_by: userId })
          .select("id, source, period_start, period_end, received_at, amount, currency, status, notes").single()
        : await supabase.from("work_prelaunch_income_entries").update(values).eq("id", entry.id)
          .select("id, source, period_start, period_end, received_at, amount, currency, status, notes").single();
      if (result.error) throw result.error;
      const saved = incomeForm(result.data as Record<string, unknown>);
      setIncomeEntries((current) => current.map((item) => item.id === entry.id ? saved : item));
    } catch {
      setIncomeError("No se pudo guardar este ingreso. Revisa moneda, importes y rango de fechas.");
    } finally {
      setSavingIncomeId(null);
    }
  }

  function invalidateReleaseReviewLocally() {
    setReleaseReview((current) => current?.status === "approved"
      ? { ...current, status: "pending", approved_by: null, approved_at: null }
      : current);
  }

  async function updateReleaseReview(status: "pending" | "approved") {
    if (!releaseReview || !userId || !canEdit) return;
    if (status === "approved" && releaseBlockers.length > 0) return;
    setSavingReleaseReview(true);
    setReleaseReviewError(null);
    try {
      const { data, error } = await createClient().from("work_prelaunch_release_reviews")
        .update({ status, notes: releaseReview.notes, updated_by: userId })
        .eq("id", releaseReview.id)
        .select("id, status, approved_by, approved_at, notes, updated_at")
        .single();
      if (error) throw error;
      setReleaseReview(data as ReleaseReview);
    } catch (error) {
      const message = typeof error === "object" && error !== null && "message" in error ? String(error.message) : "";
      setReleaseReviewError(message || "No se pudo actualizar la aprobación. Vuelve a revisar los requisitos.");
    } finally {
      setSavingReleaseReview(false);
    }
  }

  function updateTask(taskId: string, patch: Partial<PrelaunchTask>) {
    if (!canEdit) return;
    invalidateReleaseReviewLocally();
    const nextTasks = tasks.map((task) => task.id === taskId ? { ...task, ...patch } : task);
    setTasks(nextTasks);
    const nextTask = nextTasks.find((task) => task.id === taskId);
    if (!nextTask) return;
    const previousTimer = taskTimers.current.get(taskId);
    if (previousTimer) window.clearTimeout(previousTimer);
    taskTimers.current.set(taskId, window.setTimeout(() => {
      taskTimers.current.delete(taskId);
      void saveTask(nextTask);
    }, 500));
  }

  useEffect(() => () => {
    taskTimers.current.forEach((timer) => window.clearTimeout(timer));
    taskTimers.current.clear();
  }, []);

  useEffect(() => {
    if (!dirty || !form) return;
    const snapshot = form;
    const timer = window.setTimeout(() => { void savePlan(snapshot); }, 650);
    return () => window.clearTimeout(timer);
  }, [dirty, form, savePlan]);

  function updateForm<K extends keyof PlanForm>(key: K, value: PlanForm[K]) {
    if (!formRef.current) return;
    invalidateReleaseReviewLocally();
    const next = { ...formRef.current, [key]: value };
    formRef.current = next;
    setForm(next);
    setDirty(true);
    setSaveError(null);
  }

  const unsavedMetricCount = dailyMetrics.filter((row) => row.isNew || row.dirty).length;
  const unsavedIncomeCount = incomeEntries.filter((entry) => entry.isNew || entry.dirty).length;
  const pendingManualSavesCount = unsavedMetricCount + unsavedIncomeCount;
  const hasAnyUnsavedChanges = dirty || metadataDirty || reportDirty || pendingManualSavesCount > 0;

  useEffect(() => {
    if (!hasAnyUnsavedChanges) return;
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, [hasAnyUnsavedChanges]);

  const lastSavedLabel = plan?.updated_at
    ? new Date(plan.updated_at).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })
    : null;
  const metricTotals = dailyMetrics.reduce((totals, row) => ({
    followers: totals.followers + (Number(row.followers) || 0),
    streams: totals.streams + (Number(row.streams) || 0),
    listeners: totals.listeners + (Number(row.listeners) || 0),
    presaves: totals.presaves + (Number(row.presaves) || 0),
    clicks: totals.clicks + (Number(row.clicks) || 0),
  }), { followers: 0, streams: 0, listeners: 0, presaves: 0, clicks: 0 });
  const spendByCurrency = new Map<string, number>();
  const otherCostsByCurrency = new Map<string, number>();
  const roiByChannel = new Map<string, { currency: string; spend: number; revenue: number }>();
  for (const row of dailyMetrics) {
    const currency = row.currency.trim().toUpperCase() || "COP";
    spendByCurrency.set(currency, (spendByCurrency.get(currency) ?? 0) + (Number(row.spend) || 0));
    const key = `${row.channel} · ${currency}`;
    const channel = roiByChannel.get(key) ?? { currency, spend: 0, revenue: 0 };
    channel.spend += Number(row.spend) || 0;
    channel.revenue += Number(row.attributed_revenue) || 0;
    roiByChannel.set(key, channel);
  }
  for (const task of tasks) {
    if (!task.is_financial || task.actual_cost == null) continue;
    const currency = task.budget_currency.trim().toUpperCase() || "COP";
    otherCostsByCurrency.set(currency, (otherCostsByCurrency.get(currency) ?? 0) + task.actual_cost);
  }
  const totalSpentInCurrency = (currency: string) =>
    (spendByCurrency.get(currency.toUpperCase()) ?? 0) + (otherCostsByCurrency.get(currency.toUpperCase()) ?? 0);
  const tasksMissingOwnerOrDate = tasks.filter((task) => !task.responsible.trim() || !task.due_date).length;
  const taskExpensesMissingSupport = tasks.filter((task) => task.is_financial && (task.actual_cost ?? 0) > 0 && !task.support_reference.trim()).length;
  const dailyExpensesMissingSupport = dailyMetrics.filter((row) => (Number(row.spend) || 0) > 0 && !row.support_reference.trim()).length;
  const requiredFileSupportMissing = tasks.filter((task) => task.is_required && task.is_file_spec && !task.support_reference.trim()).length;
  const expensesMissingSupport = taskExpensesMissingSupport + dailyExpensesMissingSupport + requiredFileSupportMissing;
  const approvalMetadataMissing = approvalMetadataRequired.filter(({ key }) => !String(distributionMetadata?.[key] ?? "").trim());
  const releaseBlockers = [
    ...tasks.filter((task) => task.is_required && task.status !== "complete").map((task) => `Indispensable pendiente: ${task.title}`),
    ...(tasksMissingOwnerOrDate > 0 ? [`Falta asignar responsable o fecha a ${tasksMissingOwnerOrDate} tareas`] : []),
    ...(expensesMissingSupport > 0 ? [`Faltan ${expensesMissingSupport} soportes de gastos o entregables`] : []),
    ...approvalMetadataMissing.map(({ label }) => `Falta metadata: ${label}`),
    ...(!form?.releaseDate ? ["Falta definir la fecha de lanzamiento"] : []),
  ];
  const essentialTasks = tasks.filter((task) => task.is_required);
  const completedEssentials = essentialTasks.filter((task) => task.status === "complete").length;
  const essentialProgress = essentialTasks.length ? Math.round(completedEssentials / essentialTasks.length * 100) : 0;
  const activeStepInfo = prelaunchSteps.find((step) => step.id === activeStep) ?? prelaunchSteps[0];
  function stepState(stepId: number): "complete" | "blocked" | "in-progress" | "pending" | "ready" {
    if (stepId === 1) return form?.releaseDate && form.objective.trim() ? "complete" : form?.releaseDate || form?.objective.trim() ? "in-progress" : "pending";
    if (stepId === 10) return releaseReview?.status === "approved" ? "complete" : releaseBlockers.length === 0 ? "ready" : "blocked";
    const phaseTasks = tasks.filter((task) => task.phase === stepId);
    const required = phaseTasks.filter((task) => task.is_required);
    if (phaseTasks.some((task) => task.status === "blocked")) return "blocked";
    if (required.length > 0 && required.every((task) => task.status === "complete")) return "complete";
    if (phaseTasks.some((task) => task.status !== "pending")) return "in-progress";
    return "pending";
  }
  const incomeBySource = new Map<string, { currency: string; received: number; pending: number }>();
  for (const entry of incomeEntries) {
    const key = `${entry.source} · ${entry.currency}`;
    const totals = incomeBySource.get(key) ?? { currency: entry.currency, received: 0, pending: 0 };
    if (entry.status === "received") totals.received += Number(entry.amount) || 0;
    else totals.pending += Number(entry.amount) || 0;
    incomeBySource.set(key, totals);
  }

  return <main className="prelaunch-workspace">
    <header className="prelaunch-header">
      <Link className="prelaunch-brand" href="/works" aria-label="LegalMusic, volver a Obras">
        <span className="brand-mark">L</span><span>legal<span className="brand-light">music</span></span>
      </Link>
      <div className="prelaunch-header-meta"><span>{studioName || "Espacio del estudio"}</span><i aria-hidden="true">/</i><span>Prelanzamiento</span></div>
      <Link className="prelaunch-back-link" href="/works">Volver a Obras <span aria-hidden="true">↗</span></Link>
    </header>

    <div className="prelaunch-content">
      {loading ? <section className="prelaunch-loading" aria-live="polite"><span className="loading-spinner" />Cargando el borrador…</section>
        : loadError ? <section className="prelaunch-error" role="alert"><b>No se pudo abrir el plan</b><p>{loadError}</p><Link href="/works">Volver al catálogo</Link></section>
          : !plan || !form ? <section className="prelaunch-error"><b>Este plan todavía no está disponible</b><p>Un responsable del estudio puede iniciarlo desde el detalle de la obra.</p><Link href="/works">Volver al catálogo</Link></section>
            : <>
              <section className="prelaunch-hero">
                <div>
                  <p className="eyebrow">ESPACIO DE LANZAMIENTO · BORRADOR POR CANCIÓN</p>
                  <h1>{workTitle}</h1>
                  <p>Organiza la estrategia, el equipo y la fecha del lanzamiento en un espacio independiente para esta obra.</p>
                </div>
                <label className="prelaunch-status-field">Estado del plan
                  <select disabled={!canEdit} value={form.status} onChange={(event) => updateForm("status", event.target.value as PlanStatus)}>
                    {Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              </section>

              <section className="prelaunch-overview" aria-label="Resumen del plan">
                <article><small>LANZAMIENTO</small><b>{form.releaseDate ? new Date(`${form.releaseDate}T12:00:00`).toLocaleDateString("es-CO", { dateStyle: "long" }) : "Fecha por definir"}</b></article>
                <article><small>ESTADO</small><b><span className={`prelaunch-status-dot status-${form.status}`} />{statusLabels[form.status]}</b></article>
                <article><small>GUARDADO</small><b>{saving ? "Guardando…" : dirty ? "Cambios pendientes" : lastSavedLabel ?? "Borrador nuevo"}</b></article>
                <article className="prelaunch-overview-progress"><small>INDISPENSABLES</small><b>{completedEssentials}/{essentialTasks.length} completos</b><span><i style={{ width: `${essentialProgress}%` }} /></span></article>
              </section>

              <div className="prelaunch-flow-shell">
                <aside className="prelaunch-stepper" aria-label="Pasos del plan de lanzamiento">
                  <div className="prelaunch-stepper-heading"><span>RECORRIDO</span><b>10 pasos</b></div>
                  <div className="prelaunch-stepper-list">
                    {prelaunchSteps.map((step) => {
                      const state = stepState(step.id);
                      return <button type="button" key={step.id} className={`prelaunch-stepper-item ${activeStep === step.id ? "is-current" : ""} is-${state}`} aria-current={activeStep === step.id ? "step" : undefined} onClick={() => setActiveStep(step.id)}>
                        <span className="prelaunch-stepper-number">{state === "complete" ? "✓" : state === "blocked" ? "!" : String(step.id).padStart(2, "0")}</span>
                        <span className="prelaunch-stepper-copy"><b>{step.label}</b><small>{step.detail}</small></span>
                        <span className="prelaunch-stepper-state" aria-hidden="true">{state === "complete" ? "✓" : state === "blocked" ? "!" : state === "ready" ? "•" : ""}</span>
                      </button>;
                    })}
                  </div>
                  <div className="prelaunch-stepper-progress"><div><small>AVANCE ESENCIAL</small><b>{essentialProgress}%</b></div><span><i style={{ width: `${essentialProgress}%` }} /></span><small>{completedEssentials} de {essentialTasks.length} indispensables listos</small></div>
                </aside>

                <div className="prelaunch-flow-main" key={activeStep}>
                  <div className="prelaunch-current-step"><div><span>PASO {String(activeStep).padStart(2, "0")} <i>/ 10</i></span><h2>{activeStepInfo.label}</h2><p>{activeStepInfo.detail}</p></div><span className={`prelaunch-current-state is-${stepState(activeStep)}`}>{stepState(activeStep) === "complete" ? "Completo" : stepState(activeStep) === "blocked" ? "Revisar bloqueo" : stepState(activeStep) === "ready" ? "Listo para aprobar" : stepState(activeStep) === "in-progress" ? "En progreso" : "Por empezar"}</span></div>
              {!canEdit && <p className="prelaunch-readonly-note">Tienes acceso de consulta. Un responsable del estudio puede editar este plan.</p>}
              {saveError && <p className="prelaunch-save-error" role="alert">{saveError}<button type="button" onClick={() => { if (form) void savePlan(form); }}>Reintentar</button></p>}

              {activeStep === 1 && <section className="prelaunch-form-card">
                <div className="prelaunch-section-heading"><div><p className="eyebrow">PUNTO DE PARTIDA</p><h2>Define el lanzamiento</h2><p>Este borrador se guarda automáticamente y sirve como base para el checklist.</p></div><span className="prelaunch-draft-badge">{statusLabels[form.status]}</span></div>
                <div className="prelaunch-form-grid">
                  <label>Fecha de lanzamiento<input disabled={!canEdit} type="date" value={form.releaseDate} onChange={(event) => updateForm("releaseDate", event.target.value)} /><small>Las fechas de preparación se organizarán alrededor de este día.</small></label>
                  <label className="prelaunch-field-wide">Objetivo del lanzamiento<textarea disabled={!canEdit} rows={3} maxLength={1200} value={form.objective} onChange={(event) => updateForm("objective", event.target.value)} placeholder="Ej. presentar el nuevo sencillo y atraer oyentes a los perfiles del artista." /><small>{form.objective.length}/1200</small></label>
                  <label className="prelaunch-field-wide">Notas del borrador<textarea disabled={!canEdit} rows={5} maxLength={8000} value={form.summary} onChange={(event) => updateForm("summary", event.target.value)} placeholder="Ideas iniciales, acuerdos por confirmar o contexto que quieras conservar…" /><small>{form.summary.length}/8000</small></label>
                </div>
              </section>}

              {activeStep >= 2 && activeStep <= 9 && <section className="prelaunch-checklist-card">
                <div className="prelaunch-section-heading"><div><p className="eyebrow">FASE {activeStep}</p><h2>{activeStepInfo.label}</h2><p>Trabaja esta etapa y avanza cuando la tengas lista. Los cambios se guardan automáticamente.</p></div></div>
                {!canEdit && <p className="prelaunch-readonly-note">Puedes consultar el avance. El estudio gestiona el estado y las asignaciones del checklist.</p>}
                {taskSaveError && <p className="prelaunch-save-error" role="alert">{taskSaveError}</p>}
                {[activeStep].map((phase) => {
                  const phaseTasks = tasks.filter((task) => task.phase === phase);
                  const required = phaseTasks.filter((task) => task.is_required);
                  const completed = required.filter((task) => task.status === "complete").length;
                  const phaseName = phase === 2 ? "PRODUCTO, LEGAL Y AUDIO" : phase === 3 ? "DISTRIBUCIÓN Y METADATA" : phase === 4 ? "CONTENIDO Y MATERIAL VISUAL" : phase === 5 ? "PRELANZAMIENTO" : phase === 6 ? "PAUTA Y PROMOCIÓN" : phase === 7 ? "SEMANA DE LANZAMIENTO" : phase === 8 ? "POST-LANZAMIENTO" : "CONTROLES TRANSVERSALES";
                  const phaseTitle = phase === 2 ? "Deja la canción lista" : phase === 3 ? "Prepara la entrega a plataformas" : phase === 4 ? "Prepara los activos de promoción" : phase === 5 ? "Coordina la salida y la campaña previa" : phase === 6 ? "Prueba, mide y escala la promoción" : phase === 7 ? "Coordina el estreno y el seguimiento diario" : phase === 8 ? "Cierra resultados, ingresos y aprendizajes" : "Mantén el lanzamiento bajo control";
                  return <section className="prelaunch-phase-group" key={phase}>
                  <div className="prelaunch-phase-heading"><div><p className="eyebrow">FASE {phase} · {phaseName}</p><h3>{phaseTitle}</h3></div><span className="prelaunch-progress-badge">{completed} / {required.length} indispensables</span></div>
                {phase === 9 && <div className="prelaunch-transversal-audit"><span>{tasksMissingOwnerOrDate === 0 ? "✓" : tasksMissingOwnerOrDate} tareas sin responsable o fecha</span><span>{expensesMissingSupport === 0 ? "✓" : expensesMissingSupport} gastos o entregables sin soporte</span><small>Completa la asignación en cada tarea y enlaza respaldos antes de cerrar estos controles.</small></div>}
                <div className="prelaunch-task-list">
                  {phaseTasks.map((task) => <article className={`prelaunch-task status-${task.status}`} key={task.id}>
                    <div className="prelaunch-task-main">
                      <span className="prelaunch-task-order">{String(task.sort_order).padStart(2, "0")}</span>
                      <div className="prelaunch-task-title"><h3>{task.title}</h3><div className="prelaunch-task-tags">
                        {task.is_required && <span className="task-tag task-tag-required">Indispensable</span>}
                        {task.is_financial && <span className="task-tag">💰 Financiero</span>}
                        {task.is_file_spec && <span className="task-tag">📦 Archivo</span>}
                      </div></div>
                      <label className="prelaunch-task-status">Estado<select disabled={!canEdit} value={task.status} onChange={(event) => updateTask(task.id, { status: event.target.value as TaskStatus })}>
                        <option value="pending">Pendiente</option><option value="in_progress">En curso</option><option value="complete" disabled={(task.task_key === "cross_responsibles_dates" && tasksMissingOwnerOrDate > 0) || (task.task_key === "cross_expense_supports" && expensesMissingSupport > 0)}>Completo</option><option value="blocked">Bloqueado</option><option value="not_applicable">No aplica</option>
                      </select></label>
                    </div>
                    <div className="prelaunch-task-fields">
                      <label>Responsable<input disabled={!canEdit} maxLength={180} value={task.responsible} onChange={(event) => updateTask(task.id, { responsible: event.target.value })} placeholder="Nombre del responsable" /></label>
                      <label>Fecha objetivo<input disabled={!canEdit} type="date" value={task.due_date ?? ""} onChange={(event) => updateTask(task.id, { due_date: event.target.value || null })} /></label>
                      <label className="prelaunch-task-notes">Notas<textarea disabled={!canEdit} rows={2} maxLength={3000} value={task.notes} onChange={(event) => updateTask(task.id, { notes: event.target.value })} placeholder="Acuerdos, enlaces o detalles por confirmar" /></label>
                      {task.is_financial && <>
                        <label>Presupuesto<input disabled={!canEdit} type="number" min="0" step="0.01" value={task.budget_estimate ?? ""} onChange={(event) => updateTask(task.id, { budget_estimate: event.target.value ? Number(event.target.value) : null })} placeholder="Estimado" /></label>
                        <label>Gasto real<input disabled={!canEdit} type="number" min="0" step="0.01" value={task.actual_cost ?? ""} onChange={(event) => updateTask(task.id, { actual_cost: event.target.value ? Number(event.target.value) : null })} placeholder="Ejecutado" /></label>
                        <label>Moneda<input disabled={!canEdit} maxLength={3} value={task.budget_currency} onChange={(event) => updateTask(task.id, { budget_currency: event.target.value.toUpperCase().slice(0, 3) })} placeholder="COP" /></label>
                      </>}
                      {(task.is_financial || task.is_file_spec) && <label className="prelaunch-task-proof">{task.is_financial ? "Soporte del gasto" : "Enlace o soporte del material"}<input disabled={!canEdit} maxLength={1000} value={task.support_reference} onChange={(event) => updateTask(task.id, { support_reference: event.target.value })} placeholder={task.is_financial ? "Enlace a factura, contrato o cuenta de cobro" : "Enlace a Drive u otra ubicación del archivo"} /></label>}
                    </div>
                  </article>)}
                  {phaseTasks.length === 0 && <p className="prelaunch-readonly-note">Esta fase no está disponible todavía.</p>}
                </div></section>;
                })}
              </section>}

              {activeStep === 3 && distributionMetadata && <section className="prelaunch-form-card prelaunch-metadata-card">
                <div className="prelaunch-section-heading"><div><p className="eyebrow">FASE 3 · FICHA TÉCNICA</p><h2>Metadata de distribución</h2><p>Concentra los datos que vas a copiar a la distribuidora y contrasta nombres, créditos y porcentajes antes de enviar.</p></div><span className="prelaunch-draft-badge">{metadataSaving ? "Guardando…" : metadataDirty ? "Cambios pendientes" : "Guardado automático"}</span></div>
                {metadataError && <p className="prelaunch-save-error" role="alert">{metadataError}<button type="button" onClick={() => {
                  if (!distributionMetadata) return;
                  void saveMetadata(metadataSnapshot(distributionMetadata));
                }}>Reintentar</button></p>}
                <div className="prelaunch-metadata-grid">
                  {metadataFields.map(({ key, label, multiline, placeholder }) => <label className={multiline ? "prelaunch-metadata-wide" : ""} key={key}>{label}
                    {multiline ? <textarea disabled={!canEdit} rows={key === "editorial_pitch" ? 4 : 2} maxLength={key === "editorial_pitch" ? 3000 : undefined} value={String(distributionMetadata[key] ?? "")} onChange={(event) => updateMetadata(key, event.target.value)} placeholder={placeholder} />
                      : <input disabled={!canEdit} type={key === "presave_date" ? "date" : "text"} value={String(distributionMetadata[key] ?? "")} onChange={(event) => updateMetadata(key, event.target.value)} placeholder={placeholder} />}
                  </label>)}
                  <label className="prelaunch-explicit-toggle"><input type="checkbox" disabled={!canEdit} checked={Boolean(distributionMetadata.is_explicit)} onChange={(event) => updateMetadata("is_explicit", event.target.checked)} />Contenido explícito</label>
                </div>
              </section>}

              {activeStep === 7 && <section className="prelaunch-checklist-card prelaunch-daily-card">
                <div className="prelaunch-section-heading"><div><p className="eyebrow">FASE 7 · MÉTRICAS DE LANZAMIENTO</p><h2>Seguimiento diario de métricas y gasto</h2><p>Registra resultados por fecha y canal; el costo por resultado se calcula automáticamente. Cada fila se guarda por separado con su botón «Guardar».</p></div>{canEdit && <button type="button" className="primary-button" onClick={addDailyMetric}>＋ Agregar registro</button>}</div>
                {!canEdit && <p className="prelaunch-readonly-note">Puedes consultar el seguimiento. El equipo del estudio registra y ajusta estos datos.</p>}
                {dailyMetricsError && <p className="prelaunch-save-error" role="alert">{dailyMetricsError}</p>}
                <div className="prelaunch-metrics-list">
                  {dailyMetrics.map((row) => {
                    const rowDirty = Boolean(row.isNew || row.dirty);
                    return <article className={`prelaunch-metric-row ${rowDirty ? "is-dirty" : ""}`} key={row.id}>
                    <div className="prelaunch-metric-inputs">
                      <label>Fecha<input disabled={!canEdit} required type="date" value={row.metric_date} onChange={(event) => updateDailyMetric(row.id, { metric_date: event.target.value })} /></label>
                      <label>Canal<input disabled={!canEdit} required maxLength={120} value={row.channel} onChange={(event) => updateDailyMetric(row.id, { channel: event.target.value })} placeholder="TikTok, Instagram…" /></label>
                      <label>Gasto<input disabled={!canEdit} type="number" min="0" step="0.01" value={row.spend} onChange={(event) => updateDailyMetric(row.id, { spend: event.target.value })} /></label>
                      <label>Moneda<input disabled={!canEdit} maxLength={3} value={row.currency} onChange={(event) => updateDailyMetric(row.id, { currency: event.target.value.toUpperCase().slice(0, 3) })} /></label>
                      <label>Seguidores<input disabled={!canEdit} type="number" min="0" step="1" value={row.followers} onChange={(event) => updateDailyMetric(row.id, { followers: event.target.value })} /></label>
                      <label>Streams<input disabled={!canEdit} type="number" min="0" step="1" value={row.streams} onChange={(event) => updateDailyMetric(row.id, { streams: event.target.value })} /></label>
                      <label>Oyentes<input disabled={!canEdit} type="number" min="0" step="1" value={row.listeners} onChange={(event) => updateDailyMetric(row.id, { listeners: event.target.value })} /></label>
                      <label>Pre-saves<input disabled={!canEdit} type="number" min="0" step="1" value={row.presaves} onChange={(event) => updateDailyMetric(row.id, { presaves: event.target.value })} /></label>
                      <label>Clics<input disabled={!canEdit} type="number" min="0" step="1" value={row.clicks} onChange={(event) => updateDailyMetric(row.id, { clicks: event.target.value })} /></label>
                      <label>Ingresos atribuidos<input disabled={!canEdit} type="number" min="0" step="0.01" value={row.attributed_revenue} onChange={(event) => updateDailyMetric(row.id, { attributed_revenue: event.target.value })} /></label>
                      <label className="prelaunch-metric-notes">Notas / ajuste aplicado<input disabled={!canEdit} maxLength={1500} value={row.notes} onChange={(event) => updateDailyMetric(row.id, { notes: event.target.value })} placeholder="Qué se observó y qué se cambió en la pauta" /></label>
                      <label className="prelaunch-metric-notes">Soporte del gasto<input disabled={!canEdit} maxLength={1000} value={row.support_reference} onChange={(event) => updateDailyMetric(row.id, { support_reference: event.target.value })} placeholder="Enlace a factura o comprobante de pauta" /></label>
                    </div>
                    <div className="prelaunch-metric-costs" aria-label="Costos por resultado calculados">
                      <span><small>Por seguidor</small><b>{costPer(row.spend, row.followers, row.currency)}</b></span>
                      <span><small>Por stream</small><b>{costPer(row.spend, row.streams, row.currency)}</b></span>
                      <span><small>Por pre-save</small><b>{costPer(row.spend, row.presaves, row.currency)}</b></span>
                      <span><small>Por clic</small><b>{costPer(row.spend, row.clicks, row.currency)}</b></span>
                      {canEdit && (
                        <div className="prelaunch-row-actions">
                          <span className={`prelaunch-row-state ${rowDirty ? "is-dirty" : "is-saved"}`}>
                            {rowDirty ? "Sin guardar" : "Guardado"}
                          </span>
                          <button className={rowDirty ? "primary-button" : "secondary-button"} type="button" disabled={savingMetricId === row.id} onClick={() => void saveDailyMetric(row)}>{savingMetricId === row.id ? "Guardando…" : row.isNew ? "Guardar registro" : "Guardar cambios"}</button>
                        </div>
                      )}
                    </div>
                  </article>;
                  })}
                  {dailyMetrics.length === 0 && <p className="prelaunch-readonly-note">Todavía no hay registros. Durante la semana de lanzamiento, agrega uno por canal y día.</p>}
                </div>
              </section>}

              {activeStep === 8 && postLaunchReport && <section className="prelaunch-form-card prelaunch-postlaunch-card">
                <div className="prelaunch-section-heading"><div><p className="eyebrow">FASE 8 · INFORME POST-LANZAMIENTO</p><h2>Resultados frente a objetivos</h2><p>Los resultados reales se agregan desde el seguimiento diario. Las sumas por canal pueden contar una misma audiencia en más de un canal.</p></div><span className="prelaunch-draft-badge">{reportSaving ? "Guardando…" : reportDirty ? "Cambios pendientes" : "Guardado automático"}</span></div>
                {reportError && <p className="prelaunch-save-error" role="alert">{reportError}<button type="button" onClick={() => { if (postLaunchReport) void saveReport(postLaunchReport); }}>Reintentar</button></p>}
                <div className="prelaunch-results-grid">
                  {([
                    ["Seguidores", "target_followers", metricTotals.followers, postLaunchReport.target_followers],
                    ["Streams", "target_streams", metricTotals.streams, postLaunchReport.target_streams],
                    ["Oyentes", "target_listeners", metricTotals.listeners, postLaunchReport.target_listeners],
                    ["Pre-saves", "target_presaves", metricTotals.presaves, postLaunchReport.target_presaves],
                    ["Clics", "target_clicks", metricTotals.clicks, postLaunchReport.target_clicks],
                  ] as const).map(([label, key, actual, target]) => <article className="prelaunch-result-card" key={label}><small>{label.toUpperCase()}</small><b>{actual.toLocaleString("es-CO")}</b><label>Objetivo<input disabled={!canEdit} type="number" min="0" step="1" value={target} onChange={(event) => updatePostLaunchReport(key, event.target.value)} /></label><span>{target && Number(target) > 0 ? `${Math.round(actual / Number(target) * 100)}% del objetivo` : "Objetivo por definir"}</span></article>)}
                </div>
                <div className="prelaunch-report-finance">
                  <label>Presupuesto objetivo<input disabled={!canEdit} type="number" min="0" step="0.01" value={postLaunchReport.target_spend} onChange={(event) => updatePostLaunchReport("target_spend", event.target.value)} /></label>
                  <label>Moneda<input disabled={!canEdit} maxLength={3} value={postLaunchReport.budget_currency} onChange={(event) => updatePostLaunchReport("budget_currency", event.target.value.toUpperCase().slice(0, 3))} /></label>
                  <article><small>GASTO TOTAL REGISTRADO EN {postLaunchReport.budget_currency}</small><b>{postLaunchReport.budget_currency} {totalSpentInCurrency(postLaunchReport.budget_currency).toLocaleString("es-CO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</b></article>
                  <article><small>COSTO POR STREAM</small><b>{costPer(String(totalSpentInCurrency(postLaunchReport.budget_currency)), String(metricTotals.streams), postLaunchReport.budget_currency)}</b></article>
                  <article><small>COSTO POR OYENTE</small><b>{costPer(String(totalSpentInCurrency(postLaunchReport.budget_currency)), String(metricTotals.listeners), postLaunchReport.budget_currency)}</b></article>
                  <label>Presupuesto base para el siguiente lanzamiento<input disabled={!canEdit} type="number" min="0" step="0.01" value={postLaunchReport.next_release_budget} onChange={(event) => updatePostLaunchReport("next_release_budget", event.target.value)} /></label>
                  <label>Moneda siguiente lanzamiento<input disabled={!canEdit} maxLength={3} value={postLaunchReport.next_release_currency} onChange={(event) => updatePostLaunchReport("next_release_currency", event.target.value.toUpperCase().slice(0, 3))} /></label>
                </div>
                <p className="prelaunch-readonly-note">El gasto total combina pauta diaria y gastos reales anotados en tareas financieras. Evita registrar el mismo gasto en ambos lugares.</p>
                <div className="prelaunch-roi-section"><div><p className="eyebrow">ROI POR CANAL</p><h3>Ingresos atribuidos frente al gasto</h3></div>
                  {[...roiByChannel.entries()].length === 0 ? <p className="prelaunch-readonly-note">Agrega gasto e ingresos atribuidos en los registros diarios para calcular el ROI.</p> : <div className="prelaunch-roi-list">{[...roiByChannel.entries()].map(([channelName, values]) => <article key={channelName}><span>{channelName}</span><span>{values.currency} {values.revenue.toFixed(2)} / {values.currency} {values.spend.toFixed(2)}</span><b>{values.spend > 0 ? `${(((values.revenue - values.spend) / values.spend) * 100).toFixed(1)}%` : "—"}</b></article>)}</div>}
                </div>
                <div className="prelaunch-report-notes">
                  <label>Acuerdo de reparto de ingresos<textarea disabled={!canEdit} rows={3} maxLength={3000} value={postLaunchReport.revenue_split_agreement} onChange={(event) => updatePostLaunchReport("revenue_split_agreement", event.target.value)} placeholder="Autores, productores, artista y equipo; referencia al acuerdo firmado" /></label>
                  <label>Impuestos y facturación<textarea disabled={!canEdit} rows={3} maxLength={3000} value={postLaunchReport.tax_invoice_notes} onChange={(event) => updatePostLaunchReport("tax_invoice_notes", event.target.value)} placeholder="Retenciones, IVA, facturas y cuentas de cobro" /></label>
                  <label>Calendario de cobros<textarea disabled={!canEdit} rows={3} maxLength={3000} value={postLaunchReport.payout_calendar} onChange={(event) => updatePostLaunchReport("payout_calendar", event.target.value)} placeholder="Periodos reportados, fechas estimadas y cobros pendientes" /></label>
                  <label>Lecciones aprendidas<textarea disabled={!canEdit} rows={4} maxLength={5000} value={postLaunchReport.lessons_learned} onChange={(event) => updatePostLaunchReport("lessons_learned", event.target.value)} placeholder="Qué funcionó, qué ajustar y qué repetir en el siguiente lanzamiento" /></label>
                </div>
              </section>}

              {activeStep === 8 && <section className="prelaunch-checklist-card prelaunch-income-card">
                <div className="prelaunch-section-heading"><div><p className="eyebrow">FASE 8 · MAPA DE INGRESOS Y REGALÍAS</p><h2>Registra ingresos y cobros</h2><p>Separa lo esperado, pendiente y recibido por fuente. Cada ingreso se guarda por separado con su botón «Guardar».</p></div>{canEdit && <button type="button" className="primary-button" onClick={addIncomeEntry}>＋ Agregar ingreso</button>}</div>
                {incomeError && <p className="prelaunch-save-error" role="alert">{incomeError}</p>}
                <div className="prelaunch-income-map">{[...incomeBySource.entries()].length === 0 ? <p className="prelaunch-readonly-note">El mapa se completa al registrar ingresos.</p> : [...incomeBySource.entries()].map(([key, totals]) => <article key={key}><small>{key}</small><b>Recibido: {totals.currency} {totals.received.toFixed(2)}</b><span>Pendiente / esperado: {totals.currency} {totals.pending.toFixed(2)}</span></article>)}</div>
                <div className="prelaunch-income-list">{incomeEntries.map((entry) => {
                  const entryDirty = Boolean(entry.isNew || entry.dirty);
                  return <article className={`prelaunch-income-row ${entryDirty ? "is-dirty" : ""}`} key={entry.id}>
                  <label>Fuente<select disabled={!canEdit} value={entry.source} onChange={(event) => updateIncomeEntry(entry.id, { source: event.target.value as IncomeSource })}>{Object.entries(incomeSourceLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
                  <label>Inicio del periodo<input disabled={!canEdit} type="date" value={entry.period_start} onChange={(event) => updateIncomeEntry(entry.id, { period_start: event.target.value })} /></label>
                  <label>Fin del periodo<input disabled={!canEdit} type="date" value={entry.period_end} onChange={(event) => updateIncomeEntry(entry.id, { period_end: event.target.value })} /></label>
                  <label>Fecha de cobro<input disabled={!canEdit} type="date" value={entry.received_at} onChange={(event) => updateIncomeEntry(entry.id, { received_at: event.target.value })} /></label>
                  <label>Importe<input disabled={!canEdit} type="number" min="0" step="0.01" value={entry.amount} onChange={(event) => updateIncomeEntry(entry.id, { amount: event.target.value })} /></label>
                  <label>Moneda<input disabled={!canEdit} maxLength={3} value={entry.currency} onChange={(event) => updateIncomeEntry(entry.id, { currency: event.target.value.toUpperCase().slice(0, 3) })} /></label>
                  <label>Estado<select disabled={!canEdit} value={entry.status} onChange={(event) => updateIncomeEntry(entry.id, { status: event.target.value as IncomeEntry["status"] })}><option value="expected">Esperado</option><option value="pending">Pendiente</option><option value="received">Recibido</option></select></label>
                  <label className="prelaunch-income-notes">Notas<input disabled={!canEdit} maxLength={1500} value={entry.notes} onChange={(event) => updateIncomeEntry(entry.id, { notes: event.target.value })} placeholder="Distribuidora, periodo de regalías, comprobante…" /></label>
                  {canEdit && (
                    <div className="prelaunch-row-actions">
                      <span className={`prelaunch-row-state ${entryDirty ? "is-dirty" : "is-saved"}`}>
                        {entryDirty ? "Sin guardar" : "Guardado"}
                      </span>
                      <button className={entryDirty ? "primary-button" : "secondary-button"} type="button" disabled={savingIncomeId === entry.id} onClick={() => void saveIncomeEntry(entry)}>{savingIncomeId === entry.id ? "Guardando…" : entry.isNew ? "Guardar ingreso" : "Guardar cambios"}</button>
                    </div>
                  )}
                </article>;
                })}</div>
              </section>}

              {activeStep === 10 && <section className="prelaunch-checklist-card prelaunch-release-review">
                <div className="prelaunch-section-heading"><div><p className="eyebrow">FASE 10 · REVISIÓN FINAL</p><h2>Puerta de aprobación para publicar</h2><p>Comprueba los indispensables, la ficha técnica y los respaldos antes de confirmar la salida.</p></div><span className={`prelaunch-review-badge ${releaseReview?.status === "approved" ? "is-approved" : ""}`}>{releaseReview?.status === "approved" ? "Aprobación vigente" : "Pendiente de aprobación"}</span></div>
                {releaseReviewError && <p className="prelaunch-save-error" role="alert">{releaseReviewError}</p>}
                {releaseReview?.status === "approved" && releaseReview.approved_at && <p className="prelaunch-review-approved">Aprobado por el estudio el {new Date(releaseReview.approved_at).toLocaleString("es-CO", { dateStyle: "long", timeStyle: "short" })}.</p>}
                <div className="prelaunch-review-summary"><b>{releaseBlockers.length === 0 ? "La revisión no encuentra bloqueos." : `${releaseBlockers.length} puntos requieren atención antes de aprobar.`}</b>
                  {releaseBlockers.length > 0 && <ul>{releaseBlockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul>}
                </div>
                <label className="prelaunch-review-notes">Notas de aprobación<textarea disabled={!canEdit || releaseReview?.status === "approved"} rows={3} maxLength={3000} value={releaseReview?.notes ?? ""} onChange={(event) => setReleaseReview((current) => current ? { ...current, notes: event.target.value } : current)} placeholder="Observaciones finales, condiciones acordadas o referencia de aprobación" /></label>
                <div className="prelaunch-review-actions">
                  {canEdit && releaseReview && releaseReview.status === "pending" && <button type="button" className="secondary-button" disabled={savingReleaseReview} onClick={() => void updateReleaseReview("pending")}>Guardar notas</button>}
                  {canEdit && releaseReview?.status === "pending" && <button type="button" className="primary-button" disabled={savingReleaseReview || releaseBlockers.length > 0} onClick={() => void updateReleaseReview("approved")}>{savingReleaseReview ? "Revisando…" : "Aprobar salida"}</button>}
                  {canEdit && releaseReview?.status === "approved" && <button type="button" className="secondary-button" disabled={savingReleaseReview} onClick={() => void updateReleaseReview("pending")}>{savingReleaseReview ? "Actualizando…" : "Reabrir revisión"}</button>}
                  {!canEdit && <span className="prelaunch-readonly-note">La aprobación final solo la puede registrar un responsable del estudio.</span>}
                </div>
              </section>}

                  <nav className="prelaunch-step-navigation" aria-label="Navegación entre pasos">
                    <button type="button" className="secondary-button" disabled={activeStep === 1} onClick={() => setActiveStep((step) => Math.max(1, step - 1))}>← Anterior</button>
                    <span className={pendingManualSavesCount > 0 ? "prelaunch-nav-pending" : undefined}>
                      {saving || metadataSaving || reportSaving
                        ? "Guardando cambios…"
                        : pendingManualSavesCount > 0
                          ? `${pendingManualSavesCount} ${pendingManualSavesCount === 1 ? "fila con cambios sin guardar" : "filas con cambios sin guardar"} — pulsa «Guardar» en cada fila.`
                          : "El progreso del plan y checklist se guarda automáticamente"}
                    </span>
                    <button type="button" className="primary-button" disabled={activeStep === 10} onClick={() => setActiveStep((step) => Math.min(10, step + 1))}>{activeStep === 9 ? "Ir a revisión final" : "Siguiente paso"} <span aria-hidden="true">→</span></button>
                  </nav>
                  <p className="prelaunch-footer-note">Este espacio pertenece al estudio <b>{studioName}</b> y solo es visible para el equipo y los artistas participantes.</p>
                </div>
              </div>
            </>}
    </div>
  </main>;
}
