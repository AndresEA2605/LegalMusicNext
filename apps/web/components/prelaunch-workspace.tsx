"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "../lib/supabase/client";

type PlanStatus = "draft" | "planning" | "launching" | "closed";
type PlanForm = { status: PlanStatus; objective: string; releaseDate: string; summary: string };
type PlanRecord = Omit<PlanForm, "releaseDate"> & { id: string; studio_id: string; work_id: string; release_date: string | null; updated_at: string };
type TaskStatus = "pending" | "in_progress" | "complete" | "blocked" | "not_applicable";
type PrelaunchTask = {
  id: string; task_key: string; sort_order: number; title: string;
  is_required: boolean; is_financial: boolean; is_file_spec: boolean;
  status: TaskStatus; responsible: string; due_date: string | null; notes: string;
};

const statusLabels: Record<PlanStatus, string> = {
  draft: "Borrador",
  planning: "En preparación",
  launching: "En lanzamiento",
  closed: "Cerrado",
};

const editableRoles = new Set(["owner", "admin", "production"]);

function errorText(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (message.includes("work_prelaunch_plans") || message.includes("work_prelaunch_tasks") || message.includes("PGRST205") || message.includes("42P01")) {
    return "Falta aplicar las migraciones de prelanzamiento de Supabase (20261204140000 y 20261204150000).";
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
  const [taskSaveError, setTaskSaveError] = useState<string | null>(null);
  const [form, setForm] = useState<PlanForm | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const formRef = useRef<PlanForm | null>(null);
  const saveRequestId = useRef(0);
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
        if (loadedPlan) {
          const { data: taskRows, error: tasksError } = await supabase.from("work_prelaunch_tasks")
            .select("id, task_key, sort_order, title, is_required, is_financial, is_file_spec, status, responsible, due_date, notes")
            .eq("studio_id", work.studio_id).eq("work_id", workId).order("sort_order", { ascending: true });
          if (tasksError) throw tasksError;
          loadedTasks = (taskRows ?? []) as PrelaunchTask[];
        }

        if (cancelled) return;
        setWorkTitle(work.title);
        setStudioName(studio?.name ?? "Estudio");
        setUserId(user.id);
        setCanEdit(editable);
        setPlan(loadedPlan);
        setTasks(loadedTasks);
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
        updated_by: userId,
      }).eq("id", task.id);
      if (error) throw error;
      setTaskSaveError(null);
    } catch {
      setTaskSaveError("No se guardaron los cambios del checklist. Comprueba tu conexión e inténtalo de nuevo.");
    }
  }, [userId, canEdit]);

  function updateTask(taskId: string, patch: Partial<PrelaunchTask>) {
    if (!canEdit) return;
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
    const next = { ...formRef.current, [key]: value };
    formRef.current = next;
    setForm(next);
    setDirty(true);
    setSaveError(null);
  }

  const lastSavedLabel = plan?.updated_at
    ? new Date(plan.updated_at).toLocaleString("es-CO", { dateStyle: "medium", timeStyle: "short" })
    : null;
  const requiredTasks = tasks.filter((task) => task.is_required);
  const completedRequiredTasks = requiredTasks.filter((task) => task.status === "complete").length;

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
              </section>

              {!canEdit && <p className="prelaunch-readonly-note">Tienes acceso de consulta. Un responsable del estudio puede editar este plan.</p>}
              {saveError && <p className="prelaunch-save-error" role="alert">{saveError}<button type="button" onClick={() => { if (form) void savePlan(form); }}>Reintentar</button></p>}

              <section className="prelaunch-form-card">
                <div className="prelaunch-section-heading"><div><p className="eyebrow">PUNTO DE PARTIDA</p><h2>Define el lanzamiento</h2><p>Este borrador se guarda automáticamente y sirve como base para el checklist.</p></div><span className="prelaunch-draft-badge">{statusLabels[form.status]}</span></div>
                <div className="prelaunch-form-grid">
                  <label>Fecha de lanzamiento<input disabled={!canEdit} type="date" value={form.releaseDate} onChange={(event) => updateForm("releaseDate", event.target.value)} /><small>Las fechas de preparación se organizarán alrededor de este día.</small></label>
                  <label className="prelaunch-field-wide">Objetivo del lanzamiento<textarea disabled={!canEdit} rows={3} maxLength={1200} value={form.objective} onChange={(event) => updateForm("objective", event.target.value)} placeholder="Ej. presentar el nuevo sencillo y atraer oyentes a los perfiles del artista." /><small>{form.objective.length}/1200</small></label>
                  <label className="prelaunch-field-wide">Notas del borrador<textarea disabled={!canEdit} rows={5} maxLength={8000} value={form.summary} onChange={(event) => updateForm("summary", event.target.value)} placeholder="Ideas iniciales, acuerdos por confirmar o contexto que quieras conservar…" /><small>{form.summary.length}/8000</small></label>
                </div>
              </section>

              <section className="prelaunch-checklist-card">
                <div className="prelaunch-section-heading">
                  <div><p className="eyebrow">FASE 2 · PRODUCTO, LEGAL Y AUDIO</p><h2>Deja la canción lista para distribuir</h2><p>Asigna responsables y fechas. Los puntos marcados como indispensables bloquean una salida segura.</p></div>
                  <span className="prelaunch-progress-badge">{completedRequiredTasks} / {requiredTasks.length} indispensables</span>
                </div>
                {!canEdit && <p className="prelaunch-readonly-note">Puedes consultar el avance. El estudio gestiona el estado y las asignaciones del checklist.</p>}
                {taskSaveError && <p className="prelaunch-save-error" role="alert">{taskSaveError}</p>}
                <div className="prelaunch-task-list">
                  {tasks.map((task) => <article className={`prelaunch-task status-${task.status}`} key={task.id}>
                    <div className="prelaunch-task-main">
                      <span className="prelaunch-task-order">{String(task.sort_order).padStart(2, "0")}</span>
                      <div className="prelaunch-task-title"><h3>{task.title}</h3><div className="prelaunch-task-tags">
                        {task.is_required && <span className="task-tag task-tag-required">Indispensable</span>}
                        {task.is_financial && <span className="task-tag">💰 Financiero</span>}
                        {task.is_file_spec && <span className="task-tag">📦 Archivo</span>}
                      </div></div>
                      <label className="prelaunch-task-status">Estado<select disabled={!canEdit} value={task.status} onChange={(event) => updateTask(task.id, { status: event.target.value as TaskStatus })}>
                        <option value="pending">Pendiente</option><option value="in_progress">En curso</option><option value="complete">Completo</option><option value="blocked">Bloqueado</option><option value="not_applicable">No aplica</option>
                      </select></label>
                    </div>
                    <div className="prelaunch-task-fields">
                      <label>Responsable<input disabled={!canEdit} maxLength={180} value={task.responsible} onChange={(event) => updateTask(task.id, { responsible: event.target.value })} placeholder="Nombre del responsable" /></label>
                      <label>Fecha objetivo<input disabled={!canEdit} type="date" value={task.due_date ?? ""} onChange={(event) => updateTask(task.id, { due_date: event.target.value || null })} /></label>
                      <label className="prelaunch-task-notes">Notas<textarea disabled={!canEdit} rows={2} maxLength={3000} value={task.notes} onChange={(event) => updateTask(task.id, { notes: event.target.value })} placeholder="Acuerdos, enlaces o detalles por confirmar" /></label>
                    </div>
                  </article>)}
                  {tasks.length === 0 && <p className="prelaunch-readonly-note">El checklist de esta fase no está disponible.</p>}
                </div>
              </section>

              <p className="prelaunch-footer-note">Los cambios pertenecen al estudio <b>{studioName}</b> y se guardan en el plan de esta canción.</p>
            </>}
    </div>
  </main>;
}
