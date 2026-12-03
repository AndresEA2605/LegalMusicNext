"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { isRecord, isString, useWorkflowDraft } from "../lib/workflow-draft";
import { GuidedProgress } from "./guided-progress";
import { LoadingState } from "./loading-state";
import { useStudio } from "./studio-context";

type Person = {
  id: string;
  display_name: string;
  person_type: string;
  roles: string[];
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  city: string | null;
  company_name: string | null;
  notes: string | null;
};

type PersonDraft = Omit<Person, "id">;
const emptyDraft: PersonDraft = {
  display_name: "", person_type: "individual", roles: [], email: "", phone: "",
  whatsapp: "", city: "", company_name: "", notes: "",
};
const pageSize = 20;
const personSteps = ["Identidad", "Contacto", "Revisión"];
type PersonWorkflowDraft = { draft: PersonDraft; step: number };

function isPersonWorkflowDraft(value: unknown): value is PersonWorkflowDraft {
  if (!isRecord(value) || !isRecord(value.draft) || !Number.isInteger(value.step) || Number(value.step) < 0 || Number(value.step) >= personSteps.length) return false;
  const draft = value.draft;
  return isString(draft.display_name)
    && isString(draft.person_type)
    && Array.isArray(draft.roles)
    && draft.roles.every(isString)
    && ["email", "phone", "whatsapp", "city", "company_name", "notes"].every((key) => isString(draft[key]));
}

function isEmptyPersonDraft(value: PersonWorkflowDraft) {
  return value.step === 0
    && !value.draft.display_name
    && value.draft.roles.length === 0
    && !value.draft.email
    && !value.draft.phone
    && !value.draft.whatsapp
    && !value.draft.city
    && !value.draft.company_name
    && !value.draft.notes;
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : "No se pudo completar la operación.";
}

export function PeopleWorkflow() {
  const { activeStudio, userId } = useStudio();
  const [people, setPeople] = useState<Person[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Person | null>(null);
  const [draft, setDraft] = useState<PersonDraft>(emptyDraft);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Person | null>(null);
  const workflowDraft = { draft, step };
  const { warning: draftWarning, clear: clearDraft } = useWorkflowDraft({
    key: activeStudio && userId && !editing ? `legalmusic-wizard-v1:people:${userId}:${activeStudio.id}` : null,
    value: workflowDraft,
    restore: (saved) => {
      setDraft(saved.draft);
      setStep(saved.step);
    },
    reset: () => {
      setDraft(emptyDraft);
      setStep(0);
    },
    isValid: isPersonWorkflowDraft,
    isEmpty: isEmptyPersonDraft,
  });

  const loadPeople = useCallback(async () => {
    if (!activeStudio) return;
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      let request = supabase.from("people")
        .select("id, display_name, person_type, roles, email, phone, whatsapp, city, company_name, notes", { count: "exact" })
        .eq("studio_id", activeStudio.id);
      if (search.trim()) request = request.ilike("display_name", `%${search.trim()}%`);
      if (typeFilter) request = request.eq("person_type", typeFilter);
      const { data, error: queryError, count } = await request
        .order("display_name", { ascending: true })
        .range(page * pageSize, (page + 1) * pageSize - 1);
      if (queryError) throw queryError;
      setPeople((data ?? []) as Person[]);
      setTotal(count ?? 0);
    } catch (loadError) {
      setError(errorText(loadError));
      setPeople([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [activeStudio, page, search, typeFilter]);

  useEffect(() => { void loadPeople(); }, [loadPeople]);

  function startCreate() {
    setEditing(null);
    setError(null);
    setNotice(null);
    setEditorOpen(true);
  }

  function startEdit(person: Person) {
    setEditing(person);
    setStep(0);
    setDraft({
      display_name: person.display_name,
      person_type: person.person_type,
      roles: person.roles,
      email: person.email ?? "",
      phone: person.phone ?? "",
      whatsapp: person.whatsapp ?? "",
      city: person.city ?? "",
      company_name: person.company_name ?? "",
      notes: person.notes ?? "",
    });
    setError(null);
    setNotice(null);
    setEditorOpen(true);
  }

  async function savePerson(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing && step < personSteps.length - 1) {
      const stepError = validateStep(step);
      if (stepError) {
        setError(stepError);
        return;
      }
      setError(null);
      setStep((current) => current + 1);
      return;
    }
    const invalidStep = [0, 1].find((index) => validateStep(index) !== null);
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
      display_name: draft.display_name.trim(),
      person_type: draft.person_type,
      roles: draft.roles,
      email: draft.email?.trim() || null,
      phone: draft.phone?.trim() || null,
      whatsapp: draft.whatsapp?.trim() || null,
      city: draft.city?.trim() || null,
      company_name: draft.company_name?.trim() || null,
      notes: draft.notes?.trim() || null,
    };
    try {
      const supabase = createClient();
      const result = editing
        ? await supabase.from("people").update(payload).eq("id", editing.id).eq("studio_id", activeStudio.id)
        : await supabase.from("people").insert({ ...payload, studio_id: activeStudio.id, created_by: userId });
      if (result.error) throw result.error;
      setEditorOpen(false);
      if (!editing) {
        clearDraft();
        setDraft(emptyDraft);
        setStep(0);
      }
      setNotice(editing ? "Persona actualizada." : "Persona creada.");
      setPage(0);
      await loadPeople();
    } catch (saveError) {
      setError(errorText(saveError));
    } finally {
      setBusy(false);
    }
  }

  async function deletePerson(person: Person) {
    if (!activeStudio || !window.confirm(`¿Eliminar a ${person.display_name}? Esta acción no se puede deshacer.`)) return;
    setError(null);
    setNotice(null);
    try {
      const { error: deleteError } = await createClient().from("people")
        .delete().eq("id", person.id).eq("studio_id", activeStudio.id);
      if (deleteError) throw deleteError;
      setSelected(null);
      setNotice("Persona eliminada.");
      await loadPeople();
    } catch (deleteError) {
      setError(errorText(deleteError));
    }
  }

  function updateDraft<K extends keyof PersonDraft>(key: K, value: PersonDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function validateStep(currentStep: number) {
    if (currentStep === 0 && !draft.display_name.trim()) return "Escribe el nombre o la razón social.";
    if (currentStep === 1 && draft.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email.trim())) {
      return "Escribe un correo electrónico válido o deja el campo vacío.";
    }
    return null;
  }

  function editSection(index: number) {
    setError(null);
    setStep(index);
  }

  const roleLabel = draft.roles.length > 0 ? draft.roles.join(", ") : "Sin roles definidos";

  return <div className="content module-content">
    <div className="welcome-row">
      <div><p className="eyebrow">DIRECTORIO DEL ESTUDIO</p><h1>Personas<span className="period">.</span></h1><p className="subheading">Clientes, artistas y equipos de trabajo.</p></div>
      <button className="primary-button" type="button" onClick={startCreate}>{editing || isEmptyPersonDraft(workflowDraft) ? "Agregar persona" : "Continuar borrador"} <span aria-hidden="true">{editing || isEmptyPersonDraft(workflowDraft) ? "＋" : "›"}</span></button>
    </div>
    <section className="workflow-panel">
      <div className="workflow-toolbar">
        <label className="workflow-search"><span aria-hidden="true">⌕</span><input aria-label="Buscar personas" placeholder="Buscar por nombre" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} /></label>
        <label className="filter-label">Tipo
          <select value={typeFilter} onChange={(event) => { setTypeFilter(event.target.value); setPage(0); }}>
            <option value="">Todos</option><option value="individual">Persona</option><option value="company">Empresa</option><option value="band">Banda</option><option value="other">Otro</option>
          </select>
        </label>
        <span className="result-count">{total} {total === 1 ? "persona" : "personas"}</span>
      </div>
      {error && !editorOpen && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {loading ? <LoadingState label="Cargando personas…" rows={4} />
        : people.length === 0 ? <div className="workflow-state"><span className="module-icon" aria-hidden="true">◉</span><h2>{search || typeFilter ? "No hay coincidencias" : "Tu directorio empieza aquí"}</h2><p>{search || typeFilter ? "Prueba con otros términos o filtros." : "Agrega contactos para vincularlos con obras y contratos."}</p>{!search && !typeFilter && <button className="secondary-button" type="button" onClick={startCreate}>{editing || isEmptyPersonDraft(workflowDraft) ? "Agregar la primera persona" : "Continuar borrador"}</button>}</div>
        : <div className="record-list" aria-live="polite">{people.map((person) => <article className={`record-row ${selected?.id === person.id ? "record-selected" : ""}`} key={person.id}>
          <button type="button" className="record-main" onClick={() => setSelected(selected?.id === person.id ? null : person)} aria-expanded={selected?.id === person.id}>
            <span className="record-avatar" aria-hidden="true">{person.display_name.trim().charAt(0).toUpperCase()}</span>
            <span className="record-copy"><b>{person.display_name}</b><small>{person.company_name || person.city || "Sin organización ni ciudad"}</small></span>
            <span className="record-type">{person.person_type === "individual" ? "Persona" : person.person_type === "company" ? "Empresa" : person.person_type === "band" ? "Banda" : "Otro"}</span>
            <span className="record-contact">{person.email || person.phone || "Sin contacto"}</span>
            <span className="record-chevron" aria-hidden="true">{selected?.id === person.id ? "⌃" : "›"}</span>
          </button>
          {selected?.id === person.id && <div className="record-detail">
            {person.roles.length > 0 && <p><b>Roles:</b> {person.roles.join(", ")}</p>}
            {person.email && <p><b>Correo:</b> {person.email}</p>}
            {person.phone && <p><b>Teléfono:</b> {person.phone}</p>}
            {person.whatsapp && <p><b>WhatsApp:</b> {person.whatsapp}</p>}
            {person.city && <p><b>Ciudad:</b> {person.city}</p>}
            {person.notes && <p><b>Notas:</b> {person.notes}</p>}
            <div className="record-actions"><button type="button" className="secondary-button" onClick={() => startEdit(person)}>Editar</button><button type="button" className="danger-button" onClick={() => void deletePerson(person)}>Eliminar</button></div>
          </div>}
        </article>)}</div>}
      {total > pageSize && <nav className="pagination" aria-label="Paginación de personas"><button className="secondary-button" type="button" disabled={page === 0} onClick={() => setPage((current) => current - 1)}>Anterior</button><span>Página {page + 1} de {Math.ceil(total / pageSize)}</span><button className="secondary-button" type="button" disabled={(page + 1) * pageSize >= total} onClick={() => setPage((current) => current + 1)}>Siguiente</button></nav>}
    </section>

    {editorOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) setEditorOpen(false); }}>
      <section className="workflow-editor" role="dialog" aria-modal="true" aria-labelledby="person-editor-title">
        <div className="editor-heading"><div><p className="eyebrow">{editing ? "EDITAR REGISTRO" : `NUEVA PERSONA · PASO ${step + 1} DE ${personSteps.length}`}</p><h2 id="person-editor-title">{editing ? "Editar persona" : "Agregar persona"}</h2></div><button className="close-button" type="button" aria-label="Cerrar" onClick={() => setEditorOpen(false)}>×</button></div>
        {!editing && <GuidedProgress steps={personSteps} currentStep={step} onSelectStep={editSection} />}
        <form className="editor-form" onSubmit={(event) => void savePerson(event)}>
          {(editing || step === 0) && <div className="wizard-content">
            {!editing && <><h3>¿A quién vas a agregar?</h3><p>Primero identifica a la persona, empresa o equipo.</p></>}
            <div className="editor-grid">
              <label className="field-wide">Nombre o razón social<input required maxLength={180} value={draft.display_name} onChange={(event) => updateDraft("display_name", event.target.value)} autoFocus /></label>
              <label>Tipo<select value={draft.person_type} onChange={(event) => updateDraft("person_type", event.target.value)}><option value="individual">Persona</option><option value="company">Empresa</option><option value="band">Banda</option><option value="other">Otro</option></select></label>
              <label>Roles <small>Separados por coma</small><input value={draft.roles.join(", ")} onChange={(event) => updateDraft("roles", event.target.value.split(",").map((role) => role.trim()).filter(Boolean))} placeholder="Artista, compositor…" /></label>
              <label className="field-wide">Empresa o banda<input maxLength={180} value={draft.company_name ?? ""} onChange={(event) => updateDraft("company_name", event.target.value)} /></label>
            </div>
          </div>}
          {(editing || step === 1) && <div className="wizard-content">
            {!editing && <><h3>¿Cómo puedes contactarla?</h3><p>Los datos de contacto son opcionales y puedes completarlos después.</p></>}
            <div className="editor-grid">
              <label>Ciudad<input maxLength={120} value={draft.city ?? ""} onChange={(event) => updateDraft("city", event.target.value)} /></label>
              <label>Correo electrónico<input type="email" maxLength={320} value={draft.email ?? ""} onChange={(event) => updateDraft("email", event.target.value)} /></label>
              <label>Teléfono<input type="tel" maxLength={60} value={draft.phone ?? ""} onChange={(event) => updateDraft("phone", event.target.value)} /></label>
              <label>WhatsApp<input type="tel" maxLength={60} value={draft.whatsapp ?? ""} onChange={(event) => updateDraft("whatsapp", event.target.value)} /></label>
              <label className="field-wide">Notas<textarea rows={3} maxLength={4000} value={draft.notes ?? ""} onChange={(event) => updateDraft("notes", event.target.value)} /></label>
            </div>
          </div>}
          {!editing && step === 2 && <div className="wizard-content">
            <h3>Revisa antes de guardar</h3><p>No se creará el contacto hasta que confirmes.</p>
            <div className="wizard-review">
              <section><div><h4>Identidad</h4><button type="button" className="text-button" onClick={() => editSection(0)}>Editar</button></div><p><b>{draft.display_name}</b> · {draft.person_type}</p><p>{roleLabel}{draft.company_name ? ` · ${draft.company_name}` : ""}</p></section>
              <section><div><h4>Contacto</h4><button type="button" className="text-button" onClick={() => editSection(1)}>Editar</button></div><p>{draft.email || "Sin correo"} · {draft.phone || draft.whatsapp || "Sin teléfono"}</p><p>{draft.city || "Sin ciudad"}</p>{draft.notes && <p>{draft.notes}</p>}</section>
            </div>
          </div>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="editor-footer wizard-footer">
            {!editing && step > 0 && <button className="secondary-button" type="button" disabled={busy} onClick={() => { setError(null); setStep((current) => current - 1); }}>Atrás</button>}
            <button className="secondary-button" type="button" disabled={busy} onClick={() => setEditorOpen(false)}>{editing ? "Cerrar" : "Guardar borrador y salir"}</button>
            {editing || step === personSteps.length - 1
              ? <button className="primary-button" type="submit" disabled={busy}>{busy ? "Guardando…" : editing ? "Guardar cambios" : "Sí, agregar persona"} <span aria-hidden="true">›</span></button>
              : <button className="primary-button" type="submit" disabled={busy}>Continuar <span aria-hidden="true">›</span></button>}
          </div>
          {draftWarning && !editing && <p className="access-message" role="status">{draftWarning}</p>}
        </form>
      </section>
    </div>}
  </div>;
}
