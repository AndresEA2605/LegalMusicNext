"use client";

import { useEffect, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { isRecord, isString, useWorkflowDraft } from "../lib/workflow-draft";
import { GuidedProgress } from "./guided-progress";
import { useStudio } from "./studio-context";

export type RiderMicrophone = {
  id: string;
  name: string;
  quantity: number;
  intended_use: string | null;
  sort_order: number;
};

export type EventRider = {
  id: string;
  pa: string | null;
  monitoring: string | null;
  backline: string | null;
  production: string | null;
  stage_notes: string | null;
  rider_microphones: RiderMicrophone[];
};

type EventRiderEditorProps = {
  studioId: string;
  eventId: string;
  eventName: string;
  rider: EventRider | null;
  canDelete: boolean;
  onClose: () => void;
  onSaved: (rider: EventRider | null) => void;
};

type MicrophoneDraft = {
  key: string;
  name: string;
  quantity: string;
  intended_use: string;
};

const steps = ["PA y monitores", "Micrófonos", "Backline", "Producción", "Revisión"];
const stepDescriptions = [
  "Define el sistema principal de sonido (PA), consola y monitores de escenario.",
  "Lista los micrófonos necesarios, cantidad y uso previsto.",
  "Detalla amplificadores, batería, teclados y soportes en tarima.",
  "Agrega horarios de montaje, prueba de sonido y notas de escenario.",
  "Revisa todo el rider técnico antes de guardarlo en el evento.",
];
const maxMicrophones = 64;
type RiderWorkflowDraft = {
  step: number;
  pa: string;
  monitoring: string;
  backline: string;
  production: string;
  stageNotes: string;
  microphones: MicrophoneDraft[];
};

function isRiderWorkflowDraft(value: unknown): value is RiderWorkflowDraft {
  if (!isRecord(value) || !Number.isInteger(value.step) || Number(value.step) < 0 || Number(value.step) >= steps.length
    || !["pa", "monitoring", "backline", "production", "stageNotes"].every((key) => isString(value[key]))
    || !Array.isArray(value.microphones)) return false;
  return value.microphones.every((microphone: unknown) => isRecord(microphone)
    && isString(microphone.key)
    && isString(microphone.name)
    && isString(microphone.quantity)
    && isString(microphone.intended_use));
}

function isEmptyRiderDraft(value: RiderWorkflowDraft) {
  return value.step === 0
    && !value.pa
    && !value.monitoring
    && !value.backline
    && !value.production
    && !value.stageNotes
    && value.microphones.length === 0;
}

function messageFrom(error: unknown) {
  return error instanceof Error ? error.message : "No se pudo guardar el rider.";
}

export function EventRiderEditor({
  studioId,
  eventId,
  eventName,
  rider,
  canDelete,
  onClose,
  onSaved,
}: EventRiderEditorProps) {
  const { userId } = useStudio();
  const [step, setStep] = useState(0);
  const [pa, setPa] = useState(rider?.pa ?? "");
  const [monitoring, setMonitoring] = useState(rider?.monitoring ?? "");
  const [backline, setBackline] = useState(rider?.backline ?? "");
  const [production, setProduction] = useState(rider?.production ?? "");
  const [stageNotes, setStageNotes] = useState(rider?.stage_notes ?? "");
  const [microphones, setMicrophones] = useState<MicrophoneDraft[]>(
    rider?.rider_microphones.map((microphone) => ({
      key: microphone.id,
      name: microphone.name,
      quantity: String(microphone.quantity),
      intended_use: microphone.intended_use ?? "",
    })) ?? [],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [busy, onClose]);
  const workflowDraft = { step, pa, monitoring, backline, production, stageNotes, microphones };
  const { warning: draftWarning, clear: clearDraft } = useWorkflowDraft({
    key: userId ? `legalmusic-wizard-v1:riders:${userId}:${studioId}:${eventId}` : null,
    value: workflowDraft,
    restore: (saved) => {
      setStep(saved.step);
      setPa(saved.pa);
      setMonitoring(saved.monitoring);
      setBackline(saved.backline);
      setProduction(saved.production);
      setStageNotes(saved.stageNotes);
      setMicrophones(saved.microphones);
    },
    reset: () => {
      setStep(0);
      setPa(rider?.pa ?? "");
      setMonitoring(rider?.monitoring ?? "");
      setBackline(rider?.backline ?? "");
      setProduction(rider?.production ?? "");
      setStageNotes(rider?.stage_notes ?? "");
      setMicrophones(rider?.rider_microphones.map((microphone) => ({
        key: microphone.id,
        name: microphone.name,
        quantity: String(microphone.quantity),
        intended_use: microphone.intended_use ?? "",
      })) ?? []);
    },
    isValid: isRiderWorkflowDraft,
    isEmpty: isEmptyRiderDraft,
  });

  function validateStep(index: number) {
    if (index === 1) {
      if (microphones.length > maxMicrophones) return `El rider admite hasta ${maxMicrophones} micrófonos.`;
      if (microphones.some((microphone) => !microphone.name.trim())) return "Completa el nombre de cada micrófono o elimina la fila vacía.";
      if (microphones.some((microphone) => !Number.isInteger(Number(microphone.quantity)) || Number(microphone.quantity) < 1 || Number(microphone.quantity) > 32767)) {
        return "Cada cantidad debe ser un número entero mayor que cero.";
      }
    }
    if (index === 4) {
      const hasContent = [pa, monitoring, backline, production, stageNotes].some((value) => value.trim())
        || microphones.length > 0;
      if (!hasContent) return "Añade al menos un requisito antes de guardar el rider.";
    }
    return null;
  }

  function goToStep(index: number) {
    setError(null);
    setStep(index);
  }

  async function saveRider(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step < steps.length - 1) {
      const validationError = validateStep(step);
      if (validationError) {
        setError(validationError);
        return;
      }
      setError(null);
      setStep((current) => current + 1);
      return;
    }

    const invalidStep = [1, 4].find((index) => validateStep(index));
    if (invalidStep !== undefined) {
      setError(validateStep(invalidStep));
      setStep(invalidStep);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const { data, error: saveError } = await createClient().rpc("save_event_rider", {
        p_studio_id: studioId,
        p_event_id: eventId,
        p_pa: pa.trim() || null,
        p_monitoring: monitoring.trim() || null,
        p_backline: backline.trim() || null,
        p_production: production.trim() || null,
        p_stage_notes: stageNotes.trim() || null,
        p_microphones: microphones.map((microphone, index) => ({
          name: microphone.name.trim(),
          quantity: Number(microphone.quantity),
          intended_use: microphone.intended_use.trim() || null,
          sort_order: index,
        })),
      });
      if (saveError) throw saveError;
      if (typeof data !== "string") throw new Error("Supabase no devolvió el identificador del rider.");
      clearDraft();
      onSaved({
        id: data,
        pa: pa.trim() || null,
        monitoring: monitoring.trim() || null,
        backline: backline.trim() || null,
        production: production.trim() || null,
        stage_notes: stageNotes.trim() || null,
        rider_microphones: microphones.map((microphone, index) => ({
          id: microphone.key,
          name: microphone.name.trim(),
          quantity: Number(microphone.quantity),
          intended_use: microphone.intended_use.trim() || null,
          sort_order: index,
        })),
      });
    } catch (saveError) {
      setError(messageFrom(saveError));
    } finally {
      setBusy(false);
    }
  }

  async function deleteRider() {
    if (!rider || !canDelete) return;
    if (!window.confirm(`¿Eliminar el rider de «${eventName}» y sus micrófonos? Esta acción no se puede deshacer.`)) return;
    setBusy(true);
    setError(null);
    try {
      const { data, error: deleteError } = await createClient().from("riders")
        .delete().eq("id", rider.id).eq("studio_id", studioId).select("id").maybeSingle();
      if (deleteError) throw deleteError;
      if (!data) throw new Error("No se pudo eliminar el rider. Puede que ya no exista o que tu rol haya cambiado.");
      clearDraft();
      onSaved(null);
    } catch (deleteError) {
      setError(messageFrom(deleteError));
      setBusy(false);
    }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => {
    if (event.target === event.currentTarget && !busy) onClose();
  }}>
    <section className="workflow-editor workflow-editor-wide rider-editor" role="dialog" aria-modal="true" aria-labelledby="rider-editor-title">
      <div className="editor-heading">
        <div><p className="eyebrow">{rider ? "EDITAR RIDER TÉCNICO" : "NUEVO RIDER TÉCNICO"}</p><h2 id="rider-editor-title">{eventName}</h2></div>
        <button className="close-button" type="button" aria-label="Cerrar" disabled={busy} onClick={onClose}>×</button>
      </div>
      <GuidedProgress steps={steps} currentStep={step} onSelectStep={goToStep} allowFutureSteps={Boolean(rider)} descriptions={stepDescriptions} />
      <form className="editor-form" onSubmit={(event) => void saveRider(event)}>
        {step === 0 && <div className="wizard-content">
          <h3>¿Qué necesita de PA y monitoreo?</h3>
          <p>Indica sistema principal, consola, monitores o mezclas de escenario.</p>
          <div className="editor-grid">
            <label className="field-wide">PA / sistema de sonido<textarea autoFocus rows={4} maxLength={4000} value={pa} onChange={(event) => setPa(event.target.value)} placeholder="Sistema requerido, cobertura o consola…" /></label>
            <label className="field-wide">Monitoreo<textarea rows={4} maxLength={4000} value={monitoring} onChange={(event) => setMonitoring(event.target.value)} placeholder="Monitores de piso, mezclas o in-ear…" /></label>
          </div>
        </div>}
        {step === 1 && <div className="wizard-content">
          <div className="participants-heading"><div><h3>¿Qué micrófonos necesitas?</h3><p>Agrega la cantidad y el uso de cada uno.</p></div>
            <button className="secondary-button" type="button" disabled={busy || microphones.length >= maxMicrophones} onClick={() => setMicrophones((current) => [...current, { key: crypto.randomUUID(), name: "", quantity: "1", intended_use: "" }])}>Agregar micrófono</button>
          </div>
          {microphones.length === 0
            ? <div className="rider-empty">Sin micrófonos específicos. Puedes continuar y completar esta sección más adelante.</div>
            : <div className="rider-microphones">{microphones.map((microphone, index) => <div className="rider-microphone" key={microphone.key}>
              <label>Micrófono {index + 1}<input autoFocus={index === microphones.length - 1 && !microphone.name} maxLength={180} value={microphone.name} onChange={(event) => setMicrophones((current) => current.map((item) => item.key === microphone.key ? { ...item, name: event.target.value } : item))} placeholder="Ej. Micrófono dinámico" /></label>
              <label>Cantidad<input type="number" min="1" max="32767" value={microphone.quantity} onChange={(event) => setMicrophones((current) => current.map((item) => item.key === microphone.key ? { ...item, quantity: event.target.value } : item))} /></label>
              <label>Uso previsto<input maxLength={240} value={microphone.intended_use} onChange={(event) => setMicrophones((current) => current.map((item) => item.key === microphone.key ? { ...item, intended_use: event.target.value } : item))} placeholder="Voz principal" /></label>
              <button className="remove-participant" type="button" aria-label={`Quitar micrófono ${index + 1}`} onClick={() => setMicrophones((current) => current.filter((item) => item.key !== microphone.key))}>×</button>
            </div>)}</div>}
        </div>}
        {step === 2 && <div className="wizard-content">
          <h3>¿Qué backline debe estar listo?</h3>
          <p>Especifica instrumentos, amplificadores, soportes u otro equipo.</p>
          <label className="wizard-single-field">Backline<textarea autoFocus rows={6} maxLength={4000} value={backline} onChange={(event) => setBackline(event.target.value)} placeholder="Batería, amplificadores, stands…" /></label>
        </div>}
        {step === 3 && <div className="wizard-content">
          <h3>¿Qué debe saber producción?</h3>
          <p>Incluye horarios de montaje, necesidades técnicas y notas de escenario.</p>
          <div className="editor-grid">
            <label className="field-wide">Producción<textarea autoFocus rows={4} maxLength={4000} value={production} onChange={(event) => setProduction(event.target.value)} placeholder="Prueba de sonido, montaje, horarios…" /></label>
            <label className="field-wide">Notas de escenario<textarea rows={4} maxLength={4000} value={stageNotes} onChange={(event) => setStageNotes(event.target.value)} placeholder="Distribución, accesos u observaciones…" /></label>
          </div>
        </div>}
        {step === 4 && <div className="wizard-content">
          <h3>Revisa el rider técnico</h3>
          <p>{rider ? "Confirma los cambios antes de guardarlos." : "El rider se guardará al confirmar."}</p>
          <div className="wizard-review">
            <section><div><h4>PA y monitoreo</h4><button type="button" className="text-button" onClick={() => goToStep(0)}>Editar</button></div><p><b>PA</b> · {pa.trim() || "Sin especificar"}</p><p><b>Monitoreo</b> · {monitoring.trim() || "Sin especificar"}</p></section>
            <section><div><h4>Micrófonos</h4><button type="button" className="text-button" onClick={() => goToStep(1)}>Editar</button></div>
              {microphones.length ? microphones.map((microphone, index) => <p key={microphone.key}>{microphone.quantity} × {microphone.name || "Sin nombre"}{microphone.intended_use.trim() ? ` · ${microphone.intended_use.trim()}` : ""}</p>) : <p>Sin micrófonos específicos</p>}
            </section>
            <section><div><h4>Backline</h4><button type="button" className="text-button" onClick={() => goToStep(2)}>Editar</button></div><p>{backline.trim() || "Sin especificar"}</p></section>
            <section><div><h4>Producción y escenario</h4><button type="button" className="text-button" onClick={() => goToStep(3)}>Editar</button></div><p><b>Producción</b> · {production.trim() || "Sin especificar"}</p><p><b>Escenario</b> · {stageNotes.trim() || "Sin especificar"}</p></section>
          </div>
        </div>}
        {error && <p className="form-error" role="alert">{error}</p>}
        {draftWarning && <p className="access-message" role="status">{draftWarning}</p>}
        <div className="editor-footer wizard-footer">
          {step > 0 && <button className="secondary-button" type="button" disabled={busy} onClick={() => goToStep(step - 1)}>Atrás</button>}
          {step === 4 && rider && canDelete && <button className="danger-button" type="button" disabled={busy} onClick={() => void deleteRider()}>Eliminar rider</button>}
          <button className="secondary-button" type="button" disabled={busy} onClick={onClose}>Guardar borrador y salir</button>
          {step < steps.length - 1
            ? <button className="primary-button" type="submit" disabled={busy}>Continuar <span aria-hidden="true">›</span></button>
            : <button className="primary-button" type="submit" disabled={busy}>{busy ? "Guardando…" : rider ? "Sí, guardar rider" : "Sí, crear rider"} <span aria-hidden="true">›</span></button>}
        </div>
      </form>
    </section>
  </div>;
}
