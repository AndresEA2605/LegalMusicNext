"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { formatMoney } from "../lib/formatting";
import { buildPaymentSchedule, type PaymentFrequency, type PaymentSchedule } from "../lib/contract-schedule";
import { createContractPdf } from "../lib/contract-pdf";
import { LoadingState } from "./loading-state";
import { useStudio } from "./studio-context";

type Contract = {
  id: string;
  title: string;
  contract_type: string;
  person_id: string | null;
  person_name: string | null;
  amount_minor: number;
  currency: string;
  start_date: string | null;
  end_date: string | null;
  status: string;
  description: string | null;
  payment_frequency: string | null;
  installment_minor: number | null;
  first_installment_minor: number | null;
  payment_day: number | null;
  custom_days: number | null;
};

type ContractDraft = Omit<Contract, "id" | "person_name"> & {
  amount: string;
  installment: string;
  first_installment: string;
  custom_days_input: string;
  first_payment_date: string;
};

type PersonOption = { id: string; display_name: string };
type ContractStructure = Pick<ContractDraft, "contract_type" | "currency" | "payment_frequency" | "installment" | "first_installment" | "custom_days_input">;
type SavedContractDraft = { draft: ContractDraft; step: number };
const pageSize = 20;
const stepTitles = [
  "Nombre del proyecto",
  "Contraparte",
  "Tipo de contrato",
  "Alcance del trabajo",
  "Fecha de inicio",
  "Vigencia del contrato",
  "Valor total",
  "Plan de cobro",
  "Resumen y confirmación",
];
const stepDescriptions = [
  "Identifica el proyecto",
  "Elige una persona",
  "Define el servicio",
  "Describe lo esencial",
  "Define el inicio",
  "Define el plazo",
  "Indica el valor",
  "Frecuencia y primer vencimiento",
  "Revisa y confirma",
];
const statuses = [
  ["borrador", "Borrador"],
  ["firmado", "Firmado"],
  ["en_ejecucion", "En ejecución"],
  ["completado", "Completado"],
  ["cancelado", "Cancelado"],
];
const frequencies = [
  ["unico", "Pago único"],
  ["diario", "Diario"],
  ["semanal", "Semanal"],
  ["quincenal", "Quincenal"],
  ["mensual", "Mensual"],
  ["bimestral", "Bimestral (cada 2 meses)"],
  ["trimestral", "Trimestral (cada 3 meses)"],
  ["semestral", "Semestral (cada 6 meses)"],
  ["anual", "Anual (cada 12 meses)"],
  ["personalizado", "Personalizado"],
];
const contractTypes = [
  ["artist", "Artista"],
  ["production", "Producción"],
  ["licensing", "Licencia"],
  ["distribution", "Distribución"],
  ["publishing", "Publishing"],
  ["services", "Servicios"],
  ["other", "Otro"],
];
const contractTemplates: { label: string; description: string; structure: ContractStructure & { scope: string } }[] = [
  {
    label: "Grabación musical",
    description: "Tipo producción · pagos mensuales",
    structure: {
      contract_type: "production", currency: "COP", payment_frequency: "mensual",
      installment: "", first_installment: "",
      custom_days_input: "",
      scope: "Grabación, mezcla y masterización de material musical.",
    },
  },
  {
    label: "Producción musical",
    description: "Tipo producción · pagos mensuales",
    structure: {
      contract_type: "production", currency: "COP", payment_frequency: "mensual",
      installment: "", first_installment: "",
      custom_days_input: "",
      scope: "Producción integral de proyecto musical.",
    },
  },
  {
    label: "Evento",
    description: "Tipo servicios · pago único",
    structure: {
      contract_type: "services", currency: "COP", payment_frequency: "unico",
      installment: "", first_installment: "",
      custom_days_input: "",
      scope: "Servicios de producción y operación técnica para evento.",
    },
  },
];

const emptyDraft: ContractDraft = {
  title: "",
  contract_type: "",
  person_id: null,
  amount_minor: 0,
  currency: "COP",
  start_date: "",
  end_date: "",
  status: "borrador",
  description: "",
  payment_frequency: null,
  installment_minor: null,
  first_installment_minor: null,
  payment_day: null,
  custom_days: null,
  amount: "",
  installment: "",
  first_installment: "",
  custom_days_input: "",
  first_payment_date: "",
};

function toMinorUnits(value: string) {
  const parsed = Number(value.replace(",", "."));
  const minorUnits = Math.round(parsed * 100);
  return Number.isSafeInteger(minorUnits) ? minorUnits : null;
}

function statusLabel(status: string) {
  return statuses.find(([value]) => value === status)?.[1] ?? status;
}

function isPaymentFrequency(value: string): value is PaymentFrequency {
  return frequencies.some(([candidate]) => candidate === value);
}

function isSavedDraft(value: unknown): value is SavedContractDraft {
  if (typeof value !== "object" || value === null || !("draft" in value) || !("step" in value)) return false;
  const saved = value as { draft: unknown; step: unknown };
  if (typeof saved.step !== "number" || !Number.isInteger(saved.step) || saved.step < 0 || saved.step >= stepTitles.length) return false;
  if (typeof saved.draft !== "object" || saved.draft === null) return false;
  const draft = saved.draft as Record<string, unknown>;
  return typeof draft.title === "string"
    && typeof draft.contract_type === "string"
    && typeof draft.currency === "string"
    && typeof draft.amount === "string"
    && typeof draft.first_payment_date === "string";
}

function structureFromDraft(draft: ContractDraft): ContractStructure {
  return {
    contract_type: draft.contract_type,
    currency: draft.currency,
    payment_frequency: draft.payment_frequency,
    installment: draft.installment,
    first_installment: draft.first_installment,
    custom_days_input: draft.custom_days_input,
  };
}

function emptyDraftWithStructure(structure: ContractStructure): ContractDraft {
  return {
    ...emptyDraft,
    ...structure,
    title: "",
    person_id: null,
    description: "",
    start_date: "",
    end_date: "",
    amount: "",
    amount_minor: 0,
    first_payment_date: "",
    status: "borrador",
  };
}

export function ContractsWorkflow() {
  const { activeStudio, userId } = useStudio();
  const canUpdateContracts = Boolean(activeStudio && ["owner", "admin", "production"].includes(activeStudio.role));
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [peopleLoaded, setPeopleLoaded] = useState(false);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Contract | null>(null);
  const [draft, setDraft] = useState<ContractDraft>(emptyDraft);
  const [step, setStep] = useState(0);
  const [hasSavedDraft, setHasSavedDraft] = useState(false);
  const [quickStart, setQuickStart] = useState<"template" | "repeat" | null>(null);
  const [repeatAfterSave, setRepeatAfterSave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusDraft, setStatusDraft] = useState<{ contractId: string; status: string } | null>(null);
  const [statusSavingId, setStatusSavingId] = useState<string | null>(null);
  const [sharingContractId, setSharingContractId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Contract | null>(null);
  const draftStorageKey = userId && activeStudio
    ? `legalmusic-contract-draft-v1:${userId}:${activeStudio.id}`
    : null;
  const structureStorageKey = userId && activeStudio
    ? `legalmusic-contract-structure-v1:${userId}:${activeStudio.id}`
    : null;

  const paymentPreview = useMemo((): { schedule: PaymentSchedule | null; error: string | null } => {
    if (!draft.payment_frequency) return { schedule: null, error: null };
    if (!isPaymentFrequency(draft.payment_frequency)) return { schedule: null, error: "Selecciona una frecuencia de cobro válida." };
    const totalMinor = toMinorUnits(draft.amount);
    if (totalMinor === null || totalMinor < 0) return { schedule: null, error: null };
    const firstInstallmentMinor = draft.first_installment ? toMinorUnits(draft.first_installment) : null;
    const installmentMinor = draft.installment ? toMinorUnits(draft.installment) : null;
    if ((draft.first_installment && firstInstallmentMinor === null) || (draft.installment && installmentMinor === null)) {
      return { schedule: null, error: "Los valores personalizados de las cuotas deben ser importes válidos." };
    }
    try {
      return {
        schedule: buildPaymentSchedule({
          totalMinor,
          currency: draft.currency,
          frequency: draft.payment_frequency,
          firstDueDate: draft.first_payment_date,
          lastDueDate: draft.end_date ?? "",
          firstInstallmentMinor,
          installmentMinor,
          customDays: draft.custom_days_input ? Number(draft.custom_days_input) : null,
        }),
        error: null,
      };
    } catch (previewError) {
      return { schedule: null, error: errorMessage(previewError, "No se pudo calcular el plan de cobro.") };
    }
  }, [draft.amount, draft.currency, draft.custom_days_input, draft.end_date, draft.first_installment, draft.first_payment_date, draft.installment, draft.payment_frequency]);

  useEffect(() => {
    if (!editorOpen || editing || !draftStorageKey) return;
    try {
      const hasDraftContent = Boolean(
        draft.title.trim() || draft.contract_type || draft.person_id || draft.amount
        || draft.start_date || draft.end_date || draft.description?.trim() || draft.payment_frequency,
      );
      if (!hasDraftContent) {
        window.localStorage.removeItem(draftStorageKey);
        setHasSavedDraft(false);
        return;
      }
      window.localStorage.setItem(draftStorageKey, JSON.stringify({ draft, step } satisfies SavedContractDraft));
      setHasSavedDraft(true);
    } catch {
      setError("No se pudo guardar el borrador en este dispositivo. Mantén esta ventana abierta para no perderlo.");
    }
  }, [draft, draftStorageKey, editing, editorOpen, step]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setPage(0);
      setSearchQuery(search.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadContracts = useCallback(async () => {
    if (!activeStudio) return;
    setLoading(true);
    setError(null);
    try {
      let request = createClient().from("contracts")
        .select("id, title, contract_type, person_id, people(display_name), amount_minor, currency, start_date, end_date, status, description, payment_frequency, installment_minor, first_installment_minor, payment_day, custom_days", { count: "exact" })
        .eq("studio_id", activeStudio.id);
      if (searchQuery) request = request.ilike("title", `%${searchQuery}%`);
      if (statusFilter) request = request.eq("status", statusFilter);
      const { data, error: queryError, count } = await request
        .order("updated_at", { ascending: false })
        .range(page * pageSize, (page + 1) * pageSize - 1);
      if (queryError) throw queryError;
      setContracts((data ?? []).map((row) => {
        const relation = Array.isArray(row.people) ? row.people[0] : row.people;
        return { ...row, person_name: relation?.display_name ?? null } as Contract;
      }));
      setTotal(count ?? 0);
    } catch (loadError) {
      setError(errorMessage(loadError, "No se pudieron cargar los contratos."));
      setContracts([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [activeStudio, page, searchQuery, statusFilter]);

  useEffect(() => { void loadContracts(); }, [loadContracts]);
  useEffect(() => {
    setPeople([]);
    setPeopleLoaded(false);
  }, [activeStudio?.id]);

  const loadPeople = useCallback(async () => {
    if (!activeStudio || peopleLoaded) return;
    try {
      const { data, error: peopleError } = await createClient().from("people")
        .select("id, display_name").eq("studio_id", activeStudio.id).order("display_name").limit(500);
      if (peopleError) throw peopleError;
      setPeople((data ?? []) as PersonOption[]);
      setPeopleLoaded(true);
    } catch (loadError) {
      setError(errorMessage(loadError, "No se pudieron cargar las personas."));
    }
  }, [activeStudio?.id, peopleLoaded]);

  useEffect(() => {
    if (editorOpen) void loadPeople();
  }, [editorOpen, loadPeople]);

  function startCreate() {
    setEditing(null);
    setHasSavedDraft(false);
    setQuickStart(null);
    setRepeatAfterSave(false);
    setError(null);
    setNotice(null);
    let restored = false;
    if (draftStorageKey) {
      try {
        const saved = window.localStorage.getItem(draftStorageKey);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (!isSavedDraft(parsed)) throw new Error("El borrador guardado tiene un formato inválido.");
          setDraft(parsed.draft);
          setStep(parsed.step);
          setHasSavedDraft(true);
          restored = true;
          setNotice("Se recuperó el borrador que dejaste pendiente.");
        }
      } catch (restoreError) {
        setError(`No se pudo recuperar el borrador: ${errorMessage(restoreError, "error desconocido")}`);
      }
    }
    if (!restored) {
      setDraft(emptyDraft);
      setStep(0);
    }
    setEditorOpen(true);
  }

  function closeEditor() {
    setEditorOpen(false);
    setError(null);
  }

  function startEdit(contract: Contract) {
    setEditing(contract);
    setHasSavedDraft(false);
    setQuickStart(null);
    setRepeatAfterSave(false);
    setDraft({
      ...contract,
      amount: (contract.amount_minor / 100).toString(),
      installment: contract.installment_minor === null ? "" : (contract.installment_minor / 100).toString(),
      first_installment: contract.first_installment_minor === null ? "" : (contract.first_installment_minor / 100).toString(),
      custom_days_input: contract.custom_days?.toString() ?? "",
      first_payment_date: contract.start_date ?? "",
    });
    setStep(0);
    setError(null);
    setNotice(null);
    setEditorOpen(true);
  }

  function updateDraft<K extends keyof ContractDraft>(key: K, value: ContractDraft[K]) {
    setError(null);
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function applyTemplate(template: typeof contractTemplates[number]) {
    setDraft((current) => ({
      ...current,
      contract_type: template.structure.contract_type,
      currency: template.structure.currency,
      payment_frequency: template.structure.payment_frequency,
      installment: template.structure.installment,
      first_installment: template.structure.first_installment,
      custom_days_input: template.structure.custom_days_input,
      description: template.structure.scope,
    }));
    setQuickStart(null);
    setNotice(`${template.label}: se aplicó la estructura. Revisa cada dato antes de confirmar.`);
  }

  function applyPreviousStructure() {
    let previousStructure: ContractStructure | null = null;
    if (structureStorageKey) {
      try {
        const saved = window.localStorage.getItem(structureStorageKey);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (typeof parsed === "object" && parsed !== null && "contract_type" in parsed
            && "currency" in parsed && "payment_frequency" in parsed && "custom_days_input" in parsed) {
            previousStructure = parsed as ContractStructure;
          }
        }
      } catch (loadError) {
        setError(`No se pudo recuperar la estructura anterior: ${errorMessage(loadError, "error desconocido")}`);
        return;
      }
    }
    if (!previousStructure) {
      const previousContract = contracts[0];
      if (previousContract) {
        previousStructure = {
          contract_type: previousContract.contract_type,
          currency: previousContract.currency,
          payment_frequency: previousContract.payment_frequency,
          installment: previousContract.installment_minor === null ? "" : (previousContract.installment_minor / 100).toString(),
          first_installment: previousContract.first_installment_minor === null ? "" : (previousContract.first_installment_minor / 100).toString(),
          custom_days_input: previousContract.custom_days?.toString() ?? "",
        };
      }
    }
    if (!previousStructure) {
      setError("Todavía no hay una estructura anterior guardada. Puedes elegir una plantilla.");
      return;
    }
    setDraft((current) => ({ ...current, ...previousStructure }));
    setQuickStart(null);
    setNotice("Se reutilizó solo la estructura del contrato anterior. Proyecto, persona, alcance y fechas están vacíos.");
  }

  function discardDraft() {
    if (draftStorageKey) {
      try {
        window.localStorage.removeItem(draftStorageKey);
        setHasSavedDraft(false);
      } catch (discardError) {
        setError(`No se pudo eliminar el borrador local: ${errorMessage(discardError, "error desconocido")}`);
        return;
      }
    }
    setDraft(emptyDraft);
    setStep(0);
    setHasSavedDraft(false);
    setQuickStart(null);
    setError(null);
    setNotice("Borrador eliminado.");
    setEditorOpen(false);
  }

  function validateStep(currentStep: number) {
    if (currentStep === 0) {
      if (!draft.title.trim()) return "Escribe el nombre del proyecto.";
    }
    if (currentStep === 2) {
      if (!draft.contract_type) return "Selecciona el tipo de contrato.";
    }
    if (currentStep === 4 && draft.start_date && Number.isNaN(Date.parse(`${draft.start_date}T00:00:00`))) {
      return "Selecciona una fecha de inicio válida.";
    }
    if (currentStep === 5) {
      if (draft.start_date && draft.end_date && draft.end_date < draft.start_date) return "La fecha final no puede ser anterior a la fecha de inicio.";
      if (draft.end_date && Number.isNaN(Date.parse(`${draft.end_date}T00:00:00`))) return "Selecciona una fecha final válida.";
    }
    if (currentStep === 6) {
      const amount = toMinorUnits(draft.amount);
      if (amount === null || amount < 0) return "Ingresa un valor válido igual o mayor que cero.";
    }
    if (currentStep === 7 && !editing && draft.payment_frequency && paymentPreview.error) {
      return paymentPreview.error;
    }
    return null;
  }

  function nextStep() {
    const validationError = validateStep(step);
    if (validationError) {
      setError(validationError);
      return;
    }
    setError(null);
    setStep((current) => Math.min(stepTitles.length - 1, current + 1));
  }

  async function saveContract(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step < stepTitles.length - 1) {
      nextStep();
      return;
    }
    const earlierStepError = [0, 2, 4, 5, 6, 7].map(validateStep).find(Boolean);
    if (earlierStepError) {
      setError(earlierStepError);
      setStep([0, 2, 4, 5, 6, 7].find((index) => validateStep(index) !== null) ?? 0);
      return;
    }
    if (!activeStudio || !userId) {
      setError("No hay una sesión o estudio activo para guardar el contrato.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    const payload = {
      title: draft.title.trim(),
      contract_type: draft.contract_type,
      person_id: draft.person_id || null,
      amount_minor: toMinorUnits(draft.amount) ?? 0,
      currency: draft.currency,
      start_date: draft.start_date || null,
      end_date: draft.end_date || null,
      status: editing ? draft.status : "borrador",
      description: draft.description?.trim() || null,
      payment_frequency: editing ? editing.payment_frequency : draft.payment_frequency || null,
      installment_minor: editing ? editing.installment_minor : paymentPreview.schedule?.installmentMinor ?? null,
      first_installment_minor: editing ? editing.first_installment_minor : paymentPreview.schedule?.firstInstallmentMinor ?? null,
      payment_day: editing ? editing.payment_day : null,
      custom_days: editing ? editing.custom_days : draft.payment_frequency === "personalizado" && draft.custom_days_input ? Number(draft.custom_days_input) : null,
    };
    try {
      const supabase = createClient();
      if (editing) {
        const { error: updateError } = await supabase.from("contracts").update(payload)
          .eq("id", editing.id).eq("studio_id", activeStudio.id);
        if (updateError) throw updateError;
      } else {
        const { error: createError } = await supabase.rpc("create_contract_with_schedule", {
          p_studio_id: activeStudio.id,
          p_title: payload.title,
          p_contract_type: payload.contract_type,
          p_person_id: payload.person_id,
          p_amount_minor: payload.amount_minor,
          p_currency: payload.currency,
          p_start_date: payload.start_date,
          p_end_date: payload.end_date,
          p_status: payload.status,
          p_description: payload.description,
          p_payment_frequency: payload.payment_frequency,
          p_installment_minor: payload.installment_minor,
          p_first_installment_minor: payload.first_installment_minor,
          p_payment_day: payload.payment_day,
          p_custom_days: payload.custom_days,
          p_payments: paymentPreview.schedule?.payments ?? [],
        });
        if (createError) throw createError;
      }
      if (draftStorageKey && !editing) {
        try {
          window.localStorage.removeItem(draftStorageKey);
          setHasSavedDraft(false);
        } catch (storageError) {
          setNotice(`Contrato guardado, pero no se pudo eliminar el borrador local: ${errorMessage(storageError, "error desconocido")}`);
        }
      }
      if (structureStorageKey && !editing) {
        try {
          window.localStorage.setItem(structureStorageKey, JSON.stringify(structureFromDraft(draft)));
        } catch (storageError) {
          setNotice(`Contrato guardado, pero no se pudo recordar la estructura: ${errorMessage(storageError, "error desconocido")}`);
        }
      }
      setEditorOpen(false);
      setSelected(null);
      const savedStructure = structureFromDraft(draft);
      const nextDraft = emptyDraftWithStructure(savedStructure);
      setNotice(editing ? "Contrato actualizado." : "Contrato y calendario guardados.");
      if (!editing && repeatAfterSave) {
        setDraft(nextDraft);
        setStep(0);
        setQuickStart(null);
        setRepeatAfterSave(false);
        setNotice("Contrato guardado. El siguiente empieza con la misma estructura; revisa los datos específicos.");
        setEditorOpen(true);
      }
      setPage(0);
      await loadContracts();
    } catch (saveError) {
      setError(errorMessage(saveError, "No se pudo guardar el contrato."));
    } finally {
      setBusy(false);
    }
  }

  async function deleteContract(contract: Contract) {
    if (!activeStudio || !window.confirm(`¿Eliminar «${contract.title}»? Esta acción no se puede deshacer.`)) return;
    setError(null);
    setNotice(null);
    try {
      const { error: deleteError } = await createClient().from("contracts")
        .delete().eq("id", contract.id).eq("studio_id", activeStudio.id);
      if (deleteError) throw deleteError;
      setSelected(null);
      setNotice("Contrato eliminado.");
      await loadContracts();
    } catch (deleteError) {
      setError(errorMessage(deleteError, "No se pudo eliminar el contrato."));
    }
  }

  async function shareContractPdf(contract: Contract) {
      if (!activeStudio || sharingContractId) return;
      setSharingContractId(contract.id);
      setError(null);
      setNotice(null);
      const fallbackWindow = typeof navigator.share === "function"
        ? null
        : window.open("about:blank", "_blank");
      if (fallbackWindow) fallbackWindow.opener = null;
      try {
        const { data: paymentRows, error: paymentError } = await createClient().from("payments")
          .select("concept, amount_minor, currency, due_date, status")
          .eq("studio_id", activeStudio.id)
          .eq("contract_id", contract.id)
          .order("due_date", { ascending: true })
          .limit(500);
        if (paymentError) throw paymentError;
        const contractType = contractTypes.find(([value]) => value === contract.contract_type)?.[1] ?? contract.contract_type;
        const frequency = frequencies.find(([value]) => value === contract.payment_frequency)?.[1] ?? contract.payment_frequency;
        const { blob, fileName } = createContractPdf({
          title: contract.title,
          contractType,
          personName: contract.person_name,
          amountMinor: contract.amount_minor,
          currency: contract.currency,
          startDate: contract.start_date,
          endDate: contract.end_date,
          status: statusLabel(contract.status),
          description: contract.description,
          paymentFrequency: frequency,
          payments: (paymentRows ?? []).map((payment) => ({
            concept: payment.concept,
            amountMinor: Number(payment.amount_minor),
            currency: payment.currency,
            dueDate: payment.due_date,
            status: payment.status,
          })),
        });
        const file = new File([blob], fileName, { type: "application/pdf" });
        if (typeof navigator.share === "function" && navigator.canShare?.({ files: [file] })) {
          try {
            await navigator.share({
              files: [file],
              title: `Contrato: ${contract.title}`,
              text: "Resumen PDF del contrato.",
            });
            setNotice("PDF listo para compartir. Elige WhatsApp en el menú de compartir.");
            return;
          } catch (shareError) {
            if (shareError instanceof Error && shareError.name === "AbortError") {
              fallbackWindow?.close();
              return;
            }
          }
        }

        const downloadUrl = URL.createObjectURL(blob);
        const downloadLink = document.createElement("a");
        downloadLink.href = downloadUrl;
        downloadLink.download = fileName;
        downloadLink.click();
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 60_000);
        const message = `Te comparto el resumen PDF del contrato ${contract.title}. Adjunta el archivo ${fileName} que se acaba de descargar.`;
        const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
        if (fallbackWindow && !fallbackWindow.closed) fallbackWindow.location.href = whatsappUrl;
        else window.open(whatsappUrl, "_blank", "noopener,noreferrer");
        setNotice("Se descargó el PDF y abrimos WhatsApp. Adjunta el archivo descargado al mensaje.");
      } catch (shareError) {
        fallbackWindow?.close();
        setError(errorMessage(shareError, "No se pudo compartir el PDF."));
      } finally {
        setSharingContractId(null);
      }
  }

  async function saveContractStatus(contract: Contract) {
    if (!activeStudio || !canUpdateContracts || statusDraft?.contractId !== contract.id) return;
    if (!statuses.some(([value]) => value === statusDraft.status)) {
      setError("Selecciona un estado válido para el contrato.");
      return;
    }

    if (statusDraft.status === contract.status) return;

    setStatusSavingId(contract.id);
    setError(null);
    setNotice(null);
    try {
      const { data, error: updateError } = await createClient().from("contracts")
        .update({ status: statusDraft.status })
        .eq("id", contract.id)
        .eq("studio_id", activeStudio.id)
        .select("id")
        .maybeSingle();
      if (updateError) throw updateError;
      if (!data) throw new Error("No se pudo actualizar el estado. Puede que el contrato ya no exista o que tu rol haya cambiado.");

      const nextStatus = statusDraft.status;
      setContracts((current) => current.map((item) => item.id === contract.id ? { ...item, status: nextStatus } : item));
      setSelected((current) => current?.id === contract.id ? { ...current, status: nextStatus } : current);
      setStatusDraft(null);
      setNotice("Estado del contrato actualizado.");
    } catch (statusError) {
      setError(errorMessage(statusError, "No se pudo actualizar el estado del contrato."));
    } finally {
      setStatusSavingId(null);
    }
  }

  function editSection(index: number) {
    setError(null);
    setQuickStart(null);
    setStep(index);
  }

  const personName = people.find((person) => person.id === draft.person_id)?.display_name
    ?? contracts.find((contract) => contract.id === editing?.id)?.person_name
    ?? "Sin persona vinculada";
  const frequencyLabel = frequencies.find(([value]) => value === draft.payment_frequency)?.[1] ?? "Sin frecuencia definida";
  const formatOptionalMoney = (value: string) => value ? formatMoney(toMinorUnits(value) ?? 0, draft.currency, 2) : "Sin definir";

  return <div className="contracts-workflow">
    <div className="welcome-row">
      <div><p className="eyebrow">ACUERDOS DEL ESTUDIO</p><h1>Contratos<span className="period">.</span></h1><p className="subheading">Crea y administra acuerdos y sus condiciones.</p></div>
      <button className="primary-button" type="button" onClick={startCreate}>Nuevo contrato <span aria-hidden="true">＋</span></button>
    </div>

    <section className="workflow-panel">
      <div className="workflow-toolbar">
        <label className="workflow-search"><span aria-hidden="true">⌕</span><input aria-label="Buscar contratos" placeholder="Buscar por nombre" value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} /></label>
        <label className="filter-label">Estado
          <select value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(0); }}>
            <option value="">Todos</option>{statuses.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select>
        </label>
        <span className="result-count">{total} {total === 1 ? "contrato" : "contratos"}</span>
      </div>
      {error && !editorOpen && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {loading ? <LoadingState label="Cargando contratos…" rows={4} />
        : contracts.length === 0 ? <div className="workflow-state"><span className="module-icon" aria-hidden="true">▤</span><h2>{searchQuery || statusFilter ? "No hay coincidencias" : "Aún no hay contratos"}</h2><p>{searchQuery || statusFilter ? "Prueba con otros términos o filtros." : "Crea el primer contrato de este estudio. No se guardará nada hasta que confirmes el resumen."}</p>{!searchQuery && !statusFilter && <button className="secondary-button" type="button" onClick={startCreate}>Crear el primer contrato</button>}</div>
        : <div className="record-list" aria-live="polite">{contracts.map((contract) => <article className={`record-row ${selected?.id === contract.id ? "record-selected" : ""}`} key={contract.id}>
          <button type="button" className="contract-record-main" onClick={() => setSelected(selected?.id === contract.id ? null : contract)} aria-expanded={selected?.id === contract.id}>
            <span className="record-avatar" aria-hidden="true">▤</span>
            <span className="record-copy"><b>{contract.title}</b><small>{contract.person_name ?? "Sin persona vinculada"} · {contractTypes.find(([value]) => value === contract.contract_type)?.[1] ?? contract.contract_type}</small></span>
            <span className={`status-pill status-${contract.status}`}>{statusLabel(contract.status)}</span>
            <span className="contract-record-amount">{formatMoney(contract.amount_minor, contract.currency, 2)}</span>
            <span className="record-chevron" aria-hidden="true">{selected?.id === contract.id ? "⌃" : "›"}</span>
          </button>
          {selected?.id === contract.id && <div className="record-detail">
            <p><b>Vigencia:</b> {contract.start_date ?? "Sin inicio"}{contract.end_date ? ` — ${contract.end_date}` : ""}</p>
            {contract.payment_frequency && <p><b>Forma de pago:</b> {frequencies.find(([value]) => value === contract.payment_frequency)?.[1] ?? contract.payment_frequency}</p>}
            {contract.description && <p><b>Descripción:</b> {contract.description}</p>}
            {canUpdateContracts && <div className="contract-status-editor">
              <label htmlFor={`contract-status-${contract.id}`}>Estado del contrato
                <select
                  id={`contract-status-${contract.id}`}
                  value={statusDraft?.contractId === contract.id ? statusDraft.status : contract.status}
                  disabled={statusSavingId === contract.id}
                  onChange={(event) => setStatusDraft({ contractId: contract.id, status: event.target.value })}
                >
                  {statuses.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
                </select>
              </label>
              <button
                type="button"
                className="secondary-button"
                disabled={statusSavingId === contract.id || statusDraft?.contractId !== contract.id || statusDraft.status === contract.status}
                onClick={() => void saveContractStatus(contract)}
              >
                {statusSavingId === contract.id ? "Guardando…" : "Actualizar estado"}
              </button>
            </div>}
            <div className="record-actions"><button type="button" className="secondary-button" onClick={() => startEdit(contract)}>Editar</button><button type="button" className="danger-button" onClick={() => void deleteContract(contract)}>Eliminar</button></div>
            <div className="record-actions">
              <button type="button" className="secondary-button" disabled={sharingContractId !== null} onClick={() => void shareContractPdf(contract)}>
                {sharingContractId === contract.id ? "Preparando PDF…" : "Enviar PDF por WhatsApp"}
              </button>
            </div>
          </div>}
        </article>)}</div>}
      {total > pageSize && <nav className="pagination" aria-label="Paginación de contratos"><button className="secondary-button" type="button" disabled={page === 0} onClick={() => setPage((current) => current - 1)}>Anterior</button><span>Página {page + 1} de {Math.ceil(total / pageSize)}</span><button className="secondary-button" type="button" disabled={(page + 1) * pageSize >= total} onClick={() => setPage((current) => current + 1)}>Siguiente</button></nav>}
    </section>

    {editorOpen && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) closeEditor(); }}>
      <section className="workflow-editor workflow-editor-wide" role="dialog" aria-modal="true" aria-labelledby="contract-editor-title">
        <div className="editor-heading"><div><p className="eyebrow">{editing ? "EDITAR CONTRATO" : "NUEVO CONTRATO"} · PASO {step + 1} DE {stepTitles.length}</p><h2 id="contract-editor-title">{editing ? "Editar contrato" : stepTitles[step]}</h2><p className="wizard-subtitle" aria-live="polite">{stepDescriptions[step]}</p></div><button className="close-button" type="button" aria-label="Cerrar" disabled={busy} onClick={closeEditor}>×</button></div>
        <div className="contract-progress" role="progressbar" aria-valuemin={1} aria-valuemax={stepTitles.length} aria-valuenow={step + 1} aria-valuetext={`Paso ${step + 1}: ${stepTitles[step]}`} aria-label={`Paso ${step + 1} de ${stepTitles.length}`}>
          {stepTitles.map((title, index) => <span key={title} className={index <= step ? "contract-progress-active" : ""} />)}
        </div>
        <form className="editor-form" onSubmit={(event) => void saveContract(event)}>
          {step === 0 && <div key={step} className="wizard-content">
            <h3>¿Cómo se llama el proyecto?</h3>
            <p>Un nombre para reconocer el contrato en tu estudio.</p>
            {!editing && <div className="quick-start">
              <button type="button" onClick={() => setQuickStart(quickStart === "template" ? null : "template")}>✦ Usar plantilla</button>
              <button type="button" onClick={() => setQuickStart(quickStart === "repeat" ? null : "repeat")}>↻ Repetir anterior</button>
            </div>}
            {!editing && quickStart === "template" && <div className="quick-start-options" aria-label="Plantillas de contrato">
              {contractTemplates.map((template) => <button key={template.label} type="button" onClick={() => applyTemplate(template)}><b>{template.label}</b><small>{template.description}</small><small>Alcance sugerido: {template.structure.scope}</small><small>No copia personas, fechas, valor ni nombre.</small></button>)}
            </div>}
            {!editing && quickStart === "repeat" && <div className="quick-start-options">
              <p>Se copiará solo la estructura del contrato anterior. El nombre del proyecto, contraparte, alcance, fechas y valor quedarán vacíos.</p>
              <button type="button" onClick={applyPreviousStructure}><b>Usar estructura anterior</b><small>Tipo, moneda y configuración del cobro</small></button>
            </div>}
            <label className="wizard-single-field">¿Cómo se llama el proyecto?<input autoFocus required maxLength={240} value={draft.title} onChange={(event) => updateDraft("title", event.target.value)} placeholder="Ej. Producción de un EP" /></label>
            {hasSavedDraft && <button className="text-button wizard-discard" type="button" onClick={discardDraft}>Descartar borrador guardado</button>}
          </div>}
          {step === 1 && <div key={step} className="wizard-content">
            <h3>¿Quién es la contraparte?</h3>
            <p>Elige una persona guardada para no volver a escribir sus datos.</p>
            <label className="wizard-single-field">Contraparte
              <select autoFocus value={draft.person_id ?? ""} onChange={(event) => updateDraft("person_id", event.target.value || null)}>
                <option value="">Elegir después</option>{people.map((person) => <option value={person.id} key={person.id}>{person.display_name}</option>)}
              </select>
            </label>
            {!peopleLoaded && <p className="inline-hint">Cargando contactos…</p>}
            {peopleLoaded && people.length === 0 && <p className="inline-hint">Aún no hay contactos. Puedes continuar y vincular una persona después.</p>}
          </div>}
          {step === 2 && <div key={step} className="wizard-content">
            <h3>¿Qué tipo de contrato necesitas?</h3>
            <p>El tipo ayuda a reconocer el acuerdo en el estudio.</p>
            <div className="contract-type-options">
              {contractTypes.map(([value, label]) => <button key={value} type="button" className={draft.contract_type === value ? "contract-type-selected" : ""} aria-pressed={draft.contract_type === value} onClick={() => updateDraft("contract_type", value)}>{label}</button>)}
            </div>
          </div>}
          {step === 3 && <div key={step} className="wizard-content">
            <h3>¿Qué trabajo incluye?</h3>
            <p>Escribe solo lo esencial. Las cláusulas y archivos se agregan después.</p>
            <label className="wizard-single-field">Alcance del trabajo<textarea autoFocus rows={5} maxLength={4000} value={draft.description ?? ""} onChange={(event) => updateDraft("description", event.target.value)} placeholder="Producción y mezcla de cuatro temas…" /></label>
          </div>}
          {step === 4 && <div key={step} className="wizard-content">
            <h3>¿Cuándo empieza?</h3><p>Fecha de inicio del contrato. Es opcional.</p>
            <label className="wizard-single-field">Fecha de inicio<input autoFocus type="date" value={draft.start_date ?? ""} onChange={(event) => updateDraft("start_date", event.target.value)} /></label>
          </div>}
          {step === 5 && <div key={step} className="wizard-content">
            <h3>¿Hasta cuándo estará vigente?</h3><p>La fecha final del contrato es opcional, salvo que programes cobros recurrentes. En ese caso determina automáticamente cuántas cuotas caben.</p>
            <label className="wizard-single-field">Fecha final del contrato<input autoFocus type="date" min={draft.start_date || undefined} value={draft.end_date ?? ""} onChange={(event) => updateDraft("end_date", event.target.value)} /></label>
          </div>}
          {step === 6 && <div key={step} className="wizard-content">
            <h3>¿Cuál es el valor total?</h3><p>El saldo y las cuotas se calcularán con este valor.</p>
            {editing && <p className="schedule-edit-note">Cambiar el valor del contrato no ajusta cuotas ya registradas; revísalas desde el módulo de pagos.</p>}
            <div className="wizard-amount-fields">
              <label className="wizard-single-field">Valor total<input autoFocus required type="number" min="0" step="0.01" value={draft.amount} onChange={(event) => updateDraft("amount", event.target.value)} placeholder="0" /></label>
              <label className="wizard-single-field">Moneda<select value={draft.currency} onChange={(event) => updateDraft("currency", event.target.value)}><option value="COP">COP · Peso colombiano</option><option value="USD">USD · Dólar estadounidense</option><option value="EUR">EUR · Euro</option><option value="MXN">MXN · Peso mexicano</option><option value="ARS">ARS · Peso argentino</option><option value="CLP">CLP · Peso chileno</option><option value="PEN">PEN · Sol peruano</option></select></label>
            </div>
          </div>}
          {step === 7 && <div key={step} className="wizard-content">
            <h3>¿Cómo prefieres cobrar?</h3><p>La frecuencia define cada cuánto vence una cuota. El número de cuotas se calcula hasta la fecha final del contrato.</p>
            {editing
              ? <div className="schedule-edit-note">La edición conserva este plan y no modifica las cuotas ya registradas. Para ajustar fechas o importes, usa el módulo de pagos.</div>
              : <div className="wizard-schedule-fields">
                <label className="wizard-single-field">Plan de cobro<select autoFocus value={draft.payment_frequency ?? ""} onChange={(event) => {
                  const frequency = event.target.value || null;
                  updateDraft("payment_frequency", frequency);
                }}><option value="">Definir cuotas después</option>{frequencies.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
                {draft.payment_frequency && <>
                  <label className="wizard-single-field">¿Cuándo vence la primera cuota?<input type="date" required value={draft.first_payment_date} onChange={(event) => updateDraft("first_payment_date", event.target.value)} /><small>Las siguientes fechas y la cantidad total se calculan automáticamente.</small></label>
                  {draft.payment_frequency === "personalizado" && <label className="wizard-single-field">¿Cada cuántos días?<input required type="number" min="1" max="3650" value={draft.custom_days_input} onChange={(event) => updateDraft("custom_days_input", event.target.value)} /></label>}
                  {draft.payment_frequency !== "unico" && <details className="schedule-customize"><summary>Personalizar valores de las cuotas</summary>
                    <div className="editor-grid">
                      <label>Primera cuota <small>Opcional</small><input type="number" min="0" step="0.01" value={draft.first_installment} onChange={(event) => updateDraft("first_installment", event.target.value)} /></label>
                      <label>Cuota regular <small>Opcional; el saldo se ajusta en la última.</small><input type="number" min="0" step="0.01" value={draft.installment} onChange={(event) => updateDraft("installment", event.target.value)} /></label>
                    </div>
                  </details>}
                  {paymentPreview.error
                    ? <p className="form-error" role="status">{paymentPreview.error}</p>
                    : paymentPreview.schedule && <div className="schedule-preview"><div className="schedule-preview-heading"><b>{paymentPreview.schedule.payments.length} {paymentPreview.schedule.payments.length === 1 ? "cuota" : "cuotas"}</b><span>Total {formatOptionalMoney(draft.amount)}</span></div>
                      {paymentPreview.schedule.payments.slice(0, 4).map((payment) => <div className="schedule-preview-row" key={`${payment.due_date}-${payment.concept}`}><span>{payment.concept} · {payment.due_date}</span><b>{formatMoney(payment.amount_minor, draft.currency, 2)}</b></div>)}
                      {paymentPreview.schedule.payments.length > 4 && <small>y {paymentPreview.schedule.payments.length - 4} cuotas más</small>}
                      <p>Las cuotas se guardarán junto con el contrato.</p>
                    </div>}
                </>}
                {!draft.payment_frequency && <p className="inline-hint">No se crearán cuotas todavía; podrás registrarlas más adelante.</p>}
              </div>}
          </div>}
          {step === 8 && <div key={step} className="wizard-content">
            <h3>¿Estás seguro de crear este contrato?</h3><p>Confirma los datos. Puedes editar cada sección antes de guardar.</p>
            <div className="wizard-review">
              <section><div><h4>Proyecto</h4><button type="button" className="text-button" onClick={() => editSection(0)}>Editar</button></div><p><b>{draft.title || "Sin nombre"}</b></p></section>
              <section><div><h4>Contraparte</h4><button type="button" className="text-button" onClick={() => editSection(1)}>Editar</button></div><p>{personName}</p></section>
              <section><div><h4>Tipo de contrato</h4><button type="button" className="text-button" onClick={() => editSection(2)}>Editar</button></div><p>{contractTypes.find(([value]) => value === draft.contract_type)?.[1] ?? draft.contract_type}</p></section>
              <section><div><h4>Alcance</h4><button type="button" className="text-button" onClick={() => editSection(3)}>Editar</button></div><p>{draft.description?.trim() || "Sin descripción"}</p></section>
              <section><div><h4>Inicio</h4><button type="button" className="text-button" onClick={() => editSection(4)}>Editar</button></div><p>{draft.start_date || "Sin fecha definida"}</p></section>
              <section><div><h4>Vigencia</h4><button type="button" className="text-button" onClick={() => editSection(5)}>Editar</button></div><p>{draft.end_date || "Sin fecha final definida"}</p></section>
              <section><div><h4>Valor</h4><button type="button" className="text-button" onClick={() => editSection(6)}>Editar</button></div><p><b>{formatOptionalMoney(draft.amount)}</b></p></section>
              <section><div><h4>Cobro</h4><button type="button" className="text-button" onClick={() => editSection(7)}>Editar</button></div>
                {editing
                  ? <p>{frequencyLabel} · Las cuotas existentes se conservan sin cambios.</p>
                  : paymentPreview.schedule?.payments.length
                  ? paymentPreview.schedule.payments.map((payment) => <p key={`${payment.concept}-${payment.due_date}`}>{payment.concept} · {payment.due_date} · {formatMoney(payment.amount_minor, draft.currency, 2)}</p>)
                  : <p>Sin calendario de cobro definido.</p>}
              </section>
            </div>
            {!editing && <label className="repeat-option"><input type="checkbox" checked={repeatAfterSave} onChange={(event) => setRepeatAfterSave(event.target.checked)} /><span>Al terminar, crear otro parecido<br /><small>Se conserva la estructura; revisarás los datos del nuevo proyecto.</small></span></label>}
          </div>}
          {notice && editorOpen && <p className="form-success" role="status">{notice}</p>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="editor-footer wizard-footer">
            {step > 0 && <button className="secondary-button" type="button" disabled={busy} onClick={() => { setError(null); setStep((current) => current - 1); }}>Atrás</button>}
            <button className="secondary-button" type="button" disabled={busy} onClick={closeEditor}>Guardar borrador y salir</button>
            {step < stepTitles.length - 1
              ? <button className="primary-button" type="button" disabled={busy} onClick={nextStep}>Continuar <span aria-hidden="true">›</span></button>
              : <button className="primary-button" type="submit" disabled={busy}>{busy ? "Guardando…" : editing ? "Sí, guardar cambios" : "Sí, crear contrato"} <span aria-hidden="true">›</span></button>}
          </div>
        </form>
      </section>
    </div>}
  </div>;
}
