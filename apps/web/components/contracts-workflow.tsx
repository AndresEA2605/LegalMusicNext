"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { formatDate, formatMoney } from "../lib/formatting";
import { downloadCsv, moneyMinorToCsv } from "../lib/csv-export";
import { buildPaymentSchedule, type PaymentFrequency, type PaymentSchedule } from "../lib/contract-schedule";
import {
  normalizePaymentRecord,
  paymentMethods,
  validateInstallmentDraft,
  type InstallmentDraft,
  type RecordPaymentDraft,
} from "../lib/payment-management";
import { PaymentSupport } from "./payment-support";
import { createContractPdf } from "../lib/contract-pdf";
import { whatsappProvider } from "../lib/integrations/messaging";
import { isRecord, isString, useWorkflowDraft } from "../lib/workflow-draft";
import { consumeCreateIntent } from "../lib/navigation-intent";
import { useDebouncedValue } from "../lib/use-debounced-value";
import { GuidedProgress } from "./guided-progress";
import { LoadingState } from "./loading-state";
import { useStudio } from "./studio-context";
import { AccessibleModal, useConfirmDialog } from "./accessible-modal";
import { ChoiceCards, InlineNotice, WorkflowToolbar, WizardFooter, type ChoiceOption } from "./workflow-controls";
import { contractStatusLabel, EmptyState, StatusPill, paymentStatusLabel } from "./status-pill";

type Contract = {
  id: string;
  title: string;
  contract_type: string;
  person_id: string | null;
  person_name: string | null;
  person_phone: string | null;
  person_whatsapp: string | null;
  person_whatsapp_same_as_phone: boolean;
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

type ContractDraft = Omit<
  Contract,
  "id" | "person_name" | "person_phone" | "person_whatsapp" | "person_whatsapp_same_as_phone"
> & {
  amount: string;
  installment: string;
  first_installment: string;
  custom_days_input: string;
  first_payment_date: string;
};

type PersonOption = { id: string; display_name: string };
type ContractPaymentRow = {
  id: string;
  concept: string;
  amount_minor: number;
  currency: string;
  due_date: string;
  status: string;
  paid_at: string | null;
  payment_link: string | null;
  payment_reference: string | null;
  reminder_sent_at: string | null;
  payment_method: string | null;
  notes: string | null;
};
type ContractStructure = Pick<
  ContractDraft,
  "contract_type" | "currency" | "payment_frequency" | "installment" | "first_installment" | "custom_days_input"
>;
type ContractWorkflowDraft = { draft: ContractDraft; step: number };
const pageSize = 20;
const stepTitles = ["Acuerdo", "Alcance y fechas", "Valor y cobros", "Confirmación"];
const stepDescriptions = [
  "Identifica el proyecto, elige la contraparte y clasifica el tipo de contrato.",
  "Describe lo esencial del trabajo y define las fechas de inicio y vigencia.",
  "Indica el valor total, moneda y genera el plan de cuotas automáticamente.",
  "Revisa cada bloque antes de guardar. Puedes volver a editar cualquier sección.",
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
const quickPaymentPlans: ChoiceOption<string>[] = [
  { value: "unico", label: "Pago único", icon: "◉", hint: "Una sola cuota" },
  { value: "mensual", label: "Mensual", icon: "◷", hint: "Cuotas cada mes" },
  { value: "trimestral", label: "Trimestral", icon: "◷", hint: "Cada 3 meses" },
  { value: "semestral", label: "Semestral", icon: "◷", hint: "Cada 6 meses" },
];
const contractTypes: readonly [string, string, string][] = [
  ["artist", "Artista", "Acuerdo artístico, management o 360°"],
  ["production", "Producción", "Grabación, beats, mezcla o máster"],
  ["licensing", "Licencia", "Uso o sincronización de una obra"],
  ["distribution", "Distribución", "Lanzamiento y distribución digital"],
  ["publishing", "Publishing", "Administración editorial y regalías"],
  ["services", "Servicios", "Honorarios técnicos, shows o sesiones"],
  ["other", "Otro", "Otro tipo de acuerdo del estudio"],
];
const contractTemplates: { label: string; description: string; structure: ContractStructure & { scope: string } }[] = [
  {
    label: "Grabación musical",
    description: "Tipo producción · pagos mensuales",
    structure: {
      contract_type: "production",
      currency: "COP",
      payment_frequency: "mensual",
      installment: "",
      first_installment: "",
      custom_days_input: "",
      scope: "Grabación, mezcla y masterización de material musical.",
    },
  },
  {
    label: "Producción musical",
    description: "Tipo producción · pagos mensuales",
    structure: {
      contract_type: "production",
      currency: "COP",
      payment_frequency: "mensual",
      installment: "",
      first_installment: "",
      custom_days_input: "",
      scope: "Producción integral de proyecto musical.",
    },
  },
  {
    label: "Evento",
    description: "Tipo servicios · pago único",
    structure: {
      contract_type: "services",
      currency: "COP",
      payment_frequency: "unico",
      installment: "",
      first_installment: "",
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

function isPaymentFrequency(value: string): value is PaymentFrequency {
  return frequencies.some(([candidate]) => candidate === value);
}

function isContractWorkflowDraft(value: unknown): value is ContractWorkflowDraft {
  if (!isRecord(value) || !isRecord(value.draft)) return false;
  if (
    typeof value.step !== "number" ||
    !Number.isInteger(value.step) ||
    value.step < 0 ||
    value.step >= stepTitles.length
  )
    return false;
  const draft = value.draft;
  return (
    isString(draft.title) &&
    isString(draft.contract_type) &&
    isString(draft.currency) &&
    isString(draft.amount) &&
    isString(draft.first_payment_date)
  );
}

function isEmptyContractDraft({ draft, step }: ContractWorkflowDraft): boolean {
  return (
    step === 0 &&
    !draft.title.trim() &&
    !draft.contract_type &&
    !draft.person_id &&
    !draft.amount &&
    !draft.start_date &&
    !draft.end_date &&
    !draft.description?.trim() &&
    !draft.payment_frequency
  );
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
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  const canUpdateContracts = Boolean(activeStudio && ["owner", "admin", "production"].includes(activeStudio.role));
  const canDeleteContracts = Boolean(activeStudio && ["owner", "admin"].includes(activeStudio.role));
  const canManagePayments = Boolean(activeStudio && ["owner", "admin", "finance"].includes(activeStudio.role));
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [contractPayments, setContractPayments] = useState<Record<string, ContractPaymentRow[]>>({});
  const [paymentsLoadingId, setPaymentsLoadingId] = useState<string | null>(null);
  const [paymentsErrorByContract, setPaymentsErrorByContract] = useState<Record<string, string>>({});
  const [markingPaymentId, setMarkingPaymentId] = useState<string | null>(null);
  const [paymentEditor, setPaymentEditor] = useState<{
    contractId: string;
    payment: ContractPaymentRow;
    mode: "record" | "edit";
  } | null>(null);
  const [recordDraft, setRecordDraft] = useState<RecordPaymentDraft>({
    paidAt: "",
    method: "",
    reference: "",
    notes: "",
  });
  const [installmentDraft, setInstallmentDraft] = useState<InstallmentDraft>({ concept: "", amount: "", dueDate: "" });
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [supportPaymentId, setSupportPaymentId] = useState<string | null>(null);
  const [linkEditor, setLinkEditor] = useState<{
    contractId: string;
    payment: ContractPaymentRow;
    provider?: "Mercado Pago" | "Nequi";
    value: string;
  } | null>(null);
  const [linkSaving, setLinkSaving] = useState(false);
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [peopleLoaded, setPeopleLoaded] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const loadRequestId = useRef(0);
  const loadAbort = useRef<AbortController | null>(null);
  const stepChangedAt = useRef(0);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 300);
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<Contract | null>(null);
  const [draft, setDraft] = useState<ContractDraft>(emptyDraft);
  const [step, setStep] = useState(0);
  const [quickStart, setQuickStart] = useState<"template" | "repeat" | null>(null);
  const [repeatAfterSave, setRepeatAfterSave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [statusDraft, setStatusDraft] = useState<{ contractId: string; status: string } | null>(null);
  const [statusSavingId, setStatusSavingId] = useState<string | null>(null);
  const [sharingContractId, setSharingContractId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Contract | null>(null);
  const draftKey =
    userId && activeStudio && editorOpen && !editing
      ? `legalmusic-wizard-v1:contracts:${userId}:${activeStudio.id}`
      : null;
  const { warning: draftWarning, clear: clearDraft } = useWorkflowDraft<ContractWorkflowDraft>({
    key: draftKey,
    value: { draft, step },
    restore: (saved) => {
      setDraft(saved.draft);
      setStep(saved.step);
    },
    reset: () => {
      setDraft(emptyDraft);
      setStep(0);
    },
    isValid: isContractWorkflowDraft,
    isEmpty: isEmptyContractDraft,
  });
  const structureStorageKey =
    userId && activeStudio ? `legalmusic-contract-structure-v1:${userId}:${activeStudio.id}` : null;

  const paymentPreview = useMemo((): { schedule: PaymentSchedule | null; error: string | null } => {
    if (!draft.payment_frequency) return { schedule: null, error: null };
    if (!isPaymentFrequency(draft.payment_frequency))
      return { schedule: null, error: "Selecciona una frecuencia de cobro válida." };
    const totalMinor = toMinorUnits(draft.amount);
    if (totalMinor === null || totalMinor < 0) return { schedule: null, error: null };
    const firstInstallmentMinor = draft.first_installment ? toMinorUnits(draft.first_installment) : null;
    const installmentMinor = draft.installment ? toMinorUnits(draft.installment) : null;
    if (
      (draft.first_installment && firstInstallmentMinor === null) ||
      (draft.installment && installmentMinor === null)
    ) {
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
  }, [
    draft.amount,
    draft.currency,
    draft.custom_days_input,
    draft.end_date,
    draft.first_installment,
    draft.first_payment_date,
    draft.installment,
    draft.payment_frequency,
  ]);

  useEffect(() => {
    setPage(0);
  }, [debouncedSearch, statusFilter]);

  const loadContracts = useCallback(async () => {
    if (!activeStudio) return;
    loadAbort.current?.abort();
    const controller = new AbortController();
    loadAbort.current = controller;
    const requestId = ++loadRequestId.current;
    setLoading(true);
    setError(null);
    try {
      let request = createClient()
        .from("contracts")
        .select(
          "id, title, contract_type, person_id, people(display_name, phone, whatsapp, whatsapp_same_as_phone), amount_minor, currency, start_date, end_date, status, description, payment_frequency, installment_minor, first_installment_minor, payment_day, custom_days",
        )
        .eq("studio_id", activeStudio.id);
      if (debouncedSearch) request = request.ilike("title", `%${debouncedSearch}%`);
      if (statusFilter) request = request.eq("status", statusFilter);
      const { data, error: queryError } = await request
        .order("updated_at", { ascending: false })
        .range(page * pageSize, page * pageSize + pageSize)
        .abortSignal(controller.signal);
      if (queryError) throw queryError;
      if (requestId !== loadRequestId.current) return;
      const rows = data ?? [];
      setHasMore(rows.length > pageSize);
      setContracts(
        rows.slice(0, pageSize).map((row) => {
          const relation = Array.isArray(row.people) ? row.people[0] : row.people;
          return {
            ...row,
            person_name: relation?.display_name ?? null,
            person_phone: relation?.phone ?? null,
            person_whatsapp: relation?.whatsapp ?? null,
            person_whatsapp_same_as_phone: relation?.whatsapp_same_as_phone ?? false,
          } as Contract;
        }),
      );
    } catch (loadError) {
      if (controller.signal.aborted || requestId !== loadRequestId.current) return;
      setError(errorMessage(loadError, "No se pudieron cargar los contratos."));
      setContracts([]);
      setHasMore(false);
    } finally {
      if (requestId === loadRequestId.current) setLoading(false);
    }
  }, [activeStudio, page, debouncedSearch, statusFilter]);

  useEffect(() => {
    void loadContracts();
    return () => loadAbort.current?.abort();
  }, [loadContracts]);
  useEffect(() => {
    setPeople([]);
    setPeopleLoaded(false);
    setSelected(null);
    setEditorOpen(false);
    setEditing(null);
    setPaymentEditor(null);
    setSupportPaymentId(null);
    setLinkEditor(null);
  }, [activeStudio?.id]);

  const loadPeople = useCallback(async () => {
    if (!activeStudio || peopleLoaded) return;
    try {
      const { data, error: peopleError } = await createClient()
        .from("people")
        .select("id, display_name")
        .eq("studio_id", activeStudio.id)
        .order("display_name")
        .limit(500);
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
    setQuickStart(null);
    setRepeatAfterSave(false);
    setError(null);
    setNotice(null);
    setEditorOpen(true);
  }

  useEffect(() => {
    if (canUpdateContracts && consumeCreateIntent()) {
      startCreate();
    }
  }, [canUpdateContracts]);

  function closeEditor() {
    setEditorOpen(false);
    setError(null);
  }

  function startEdit(contract: Contract) {
    setEditing(contract);
    setQuickStart(null);
    setRepeatAfterSave(false);
    setDraft({
      ...contract,
      amount: (contract.amount_minor / 100).toString(),
      installment: contract.installment_minor === null ? "" : (contract.installment_minor / 100).toString(),
      first_installment:
        contract.first_installment_minor === null ? "" : (contract.first_installment_minor / 100).toString(),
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

  function applyTemplate(template: (typeof contractTemplates)[number]) {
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
          if (
            typeof parsed === "object" &&
            parsed !== null &&
            "contract_type" in parsed &&
            "currency" in parsed &&
            "payment_frequency" in parsed &&
            "custom_days_input" in parsed
          ) {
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
          installment:
            previousContract.installment_minor === null ? "" : (previousContract.installment_minor / 100).toString(),
          first_installment:
            previousContract.first_installment_minor === null
              ? ""
              : (previousContract.first_installment_minor / 100).toString(),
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
    setNotice(
      "Se reutilizó solo la estructura del contrato anterior. Proyecto, persona, alcance y fechas están vacíos.",
    );
  }

  function discardDraft() {
    clearDraft();
    setDraft(emptyDraft);
    setStep(0);
    setQuickStart(null);
    setError(null);
    setNotice("Borrador eliminado.");
    setEditorOpen(false);
  }

  function validateStep(currentStep: number) {
    if (currentStep === 0) {
      if (!draft.title.trim()) return "Escribe el nombre del proyecto.";
      if (!draft.contract_type) return "Selecciona el tipo de contrato.";
    }
    if (currentStep === 1) {
      if (draft.start_date && Number.isNaN(Date.parse(`${draft.start_date}T00:00:00`))) {
        return "Selecciona una fecha de inicio válida.";
      }
      if (draft.start_date && draft.end_date && draft.end_date < draft.start_date) {
        return "La fecha final no puede ser anterior a la fecha de inicio.";
      }
      if (draft.end_date && Number.isNaN(Date.parse(`${draft.end_date}T00:00:00`))) {
        return "Selecciona una fecha final válida.";
      }
    }
    if (currentStep === 2) {
      const amount = toMinorUnits(draft.amount);
      if (amount === null || amount < 0) return "Ingresa un valor válido igual o mayor que cero.";
      if (!editing && draft.payment_frequency && paymentPreview.error) {
        return paymentPreview.error;
      }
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
    stepChangedAt.current = Date.now();
    setStep((current) => Math.min(stepTitles.length - 1, current + 1));
  }

  async function saveContract(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === stepTitles.length - 1 && Date.now() - stepChangedAt.current < 700) return;
    if (step < stepTitles.length - 1) {
      nextStep();
      return;
    }
    const earlierStepError = [0, 1, 2].map(validateStep).find(Boolean);
    if (earlierStepError) {
      setError(earlierStepError);
      stepChangedAt.current = Date.now();
      setStep([0, 1, 2].find((index) => validateStep(index) !== null) ?? 0);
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
      installment_minor: editing ? editing.installment_minor : (paymentPreview.schedule?.installmentMinor ?? null),
      first_installment_minor: editing
        ? editing.first_installment_minor
        : (paymentPreview.schedule?.firstInstallmentMinor ?? null),
      payment_day: editing ? editing.payment_day : null,
      custom_days: editing
        ? editing.custom_days
        : draft.payment_frequency === "personalizado" && draft.custom_days_input
          ? Number(draft.custom_days_input)
          : null,
    };
    try {
      const supabase = createClient();
      if (editing) {
        const { error: updateError } = await supabase
          .from("contracts")
          .update(payload)
          .eq("id", editing.id)
          .eq("studio_id", activeStudio.id);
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
      if (!editing) clearDraft();
      if (structureStorageKey && !editing) {
        try {
          window.localStorage.setItem(structureStorageKey, JSON.stringify(structureFromDraft(draft)));
        } catch (storageError) {
          setNotice(
            `Contrato guardado, pero no se pudo recordar la estructura: ${errorMessage(storageError, "error desconocido")}`,
          );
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
      if (page === 0) await loadContracts();
      else setPage(0);
    } catch (saveError) {
      setError(errorMessage(saveError, "No se pudo guardar el contrato."));
    } finally {
      setBusy(false);
    }
  }

  async function deleteContract(contract: Contract) {
    if (!activeStudio) return;
    const confirmed = await requestConfirm({
      title: "Eliminar contrato",
      description: `¿Eliminar “${contract.title}”? Se eliminarán también sus cuotas. Esta acción no se puede deshacer.`,
      confirmLabel: "Eliminar contrato",
      tone: "danger",
    });
    if (!confirmed) return;
    setError(null);
    setNotice(null);
    try {
      const supabase = createClient();
      // Remove dependent schedule rows first for compatibility with schemas where the FK is RESTRICT.
      const { error: paymentsError } = await supabase
        .from("payments")
        .delete()
        .eq("contract_id", contract.id)
        .eq("studio_id", activeStudio.id);
      if (paymentsError) throw paymentsError;
      const { error: deleteError } = await supabase
        .from("contracts")
        .delete()
        .eq("id", contract.id)
        .eq("studio_id", activeStudio.id);
      if (deleteError) throw deleteError;
      setSelected(null);
      setContracts((current) => current.filter((item) => item.id !== contract.id));
      setContractPayments((current) => {
        const next = { ...current };
        delete next[contract.id];
        return next;
      });
      setNotice("Contrato eliminado.");
      if (contracts.length === 1 && page > 0) setPage((current) => current - 1);
    } catch (deleteError) {
      setError(errorMessage(deleteError, "No se pudo eliminar el contrato."));
    }
  }

  async function shareContractPdf(contract: Contract) {
    if (!activeStudio || sharingContractId) return;
    setSharingContractId(contract.id);
    setError(null);
    setNotice(null);
    const fallbackWindow = typeof navigator.share === "function" ? null : window.open("about:blank", "_blank");
    if (fallbackWindow) fallbackWindow.opener = null;
    try {
      const { data: paymentRows, error: paymentError } = await createClient()
        .from("payments")
        .select("concept, amount_minor, currency, due_date, status")
        .eq("studio_id", activeStudio.id)
        .eq("contract_id", contract.id)
        .order("due_date", { ascending: true })
        .limit(500);
      if (paymentError) throw paymentError;
      const contractType =
        contractTypes.find(([value]) => value === contract.contract_type)?.[1] ?? contract.contract_type;
      const frequency =
        frequencies.find(([value]) => value === contract.payment_frequency)?.[1] ?? contract.payment_frequency;
      const { blob, fileName } = createContractPdf({
        title: contract.title,
        contractType,
        personName: contract.person_name,
        amountMinor: contract.amount_minor,
        currency: contract.currency,
        startDate: contract.start_date,
        endDate: contract.end_date,
        status: contractStatusLabel(contract.status),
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

  async function exportContractsCsv() {
    const supabase = createClient();
    const { data: paymentRows } = await supabase
      .from("payments")
      .select("contract_id, amount_minor, status, due_date")
      .eq("studio_id", activeStudio?.id ?? "");
    const byContract = new Map<string, { paid: number; pending: number; overdue: number }>();
    for (const row of (paymentRows ?? []) as Array<{
      contract_id: string;
      amount_minor: number;
      status: string;
      due_date: string;
    }>) {
      const entry = byContract.get(row.contract_id) ?? { paid: 0, pending: 0, overdue: 0 };
      if (row.status === "paid") entry.paid += row.amount_minor;
      else if (row.status !== "cancelled") {
        entry.pending += row.amount_minor;
        if (row.due_date < todayIso) entry.overdue += row.amount_minor;
      }
      byContract.set(row.contract_id, entry);
    }
    downloadCsv(
      `contratos-${activeStudio?.name ?? "studio"}.csv`,
      [
        "Título",
        "Tipo",
        "Contraparte",
        "Estado",
        "Valor total",
        "Cobrado",
        "Pendiente",
        "Vencido",
        "Moneda",
        "Inicio",
        "Fin",
        "Frecuencia",
      ],
      contracts.map((c) => {
        const sums = byContract.get(c.id) ?? { paid: 0, pending: 0, overdue: 0 };
        return [
          c.title,
          contractTypes.find(([value]) => value === c.contract_type)?.[1] ?? c.contract_type,
          c.person_name ?? "",
          contractStatusLabel(c.status),
          (c.amount_minor / 100).toFixed(2),
          (sums.paid / 100).toFixed(2),
          (sums.pending / 100).toFixed(2),
          (sums.overdue / 100).toFixed(2),
          c.currency,
          c.start_date ?? "",
          c.end_date ?? "",
          c.payment_frequency ?? "",
        ];
      }),
    );
  }

  async function copyContractStatement(contract: Contract) {
    let rows = contractPayments[contract.id];
    if (!rows) {
      const { data, error } = await createClient()
        .from("payments")
        .select(
          "id, concept, due_date, amount_minor, currency, status, paid_at, payment_link, payment_reference, reminder_sent_at, payment_method, notes",
        )
        .eq("studio_id", activeStudio?.id ?? "")
        .eq("contract_id", contract.id)
        .order("due_date", { ascending: true });
      if (error) {
        setError(errorMessage(error, "No se pudo cargar el estado de cuenta."));
        return;
      }
      rows = (data ?? []) as ContractPaymentRow[];
      setContractPayments((current) => ({ ...current, [contract.id]: rows! }));
    }
    const pending = rows.filter((p) => p.status !== "paid" && p.status !== "cancelled");
    const overdue = pending.filter((p) => p.due_date < todayIso);
    const paid = rows.filter((p) => p.status === "paid");
    const sum = (items: ContractPaymentRow[]) => items.reduce((a, p) => a + p.amount_minor, 0);
    const lines = [
      `Estado de cuenta - ${contract.title}`,
      `Contraparte: ${contract.person_name ?? "Sin asignar"}`,
      `Estado contrato: ${contractStatusLabel(contract.status)}`,
      `Total contrato: ${formatMoney(contract.amount_minor, contract.currency, 2)}`,
      "",
      `Cobrado: ${formatMoney(sum(paid), contract.currency, 2)} (${paid.length})`,
      `Pendiente: ${formatMoney(sum(pending), contract.currency, 2)} (${pending.length})`,
      `Vencido: ${formatMoney(sum(overdue), contract.currency, 2)} (${overdue.length})`,
      "",
      "Detalle de cuotas:",
      ...rows.map(
        (p) =>
          `- ${p.concept} | vence ${formatDate(p.due_date)} | ${formatMoney(p.amount_minor, p.currency, 2)} | ${paymentStatusLabel(p.status)}`,
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setNotice("Estado de cuenta copiado. Puedes pegarlo en WhatsApp o correo.");
      setError(null);
    } catch {
      setError("No se pudo copiar el estado de cuenta.");
    }
  }

  async function exportPaymentsCsv(contract: Contract) {
    let rows = contractPayments[contract.id];
    if (!rows) {
      const { data, error } = await createClient()
        .from("payments")
        .select(
          "id, concept, due_date, amount_minor, currency, status, paid_at, payment_link, payment_reference, reminder_sent_at, payment_method, notes",
        )
        .eq("studio_id", activeStudio?.id ?? "")
        .eq("contract_id", contract.id)
        .order("due_date", { ascending: true });
      if (error) {
        setError(errorMessage(error, "No se pudieron cargar las cuotas para exportar."));
        return;
      }
      rows = (data ?? []) as ContractPaymentRow[];
      setContractPayments((current) => ({ ...current, [contract.id]: rows! }));
    }
    if (!rows.length) {
      setNotice("Este contrato no tiene cuotas para exportar.");
      return;
    }
    downloadCsv(
      `cuotas-${contract.title}.csv`,
      ["Contrato", "Concepto", "Vence", "Valor", "Moneda", "Estado"],
      rows.map((p) => [
        contract.title,
        p.concept,
        p.due_date,
        (p.amount_minor / 100).toFixed(2),
        p.currency,
        paymentStatusLabel(p.status),
      ]),
    );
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
      const { data, error: updateError } = await createClient()
        .from("contracts")
        .update({ status: statusDraft.status })
        .eq("id", contract.id)
        .eq("studio_id", activeStudio.id)
        .select("id")
        .maybeSingle();
      if (updateError) throw updateError;
      if (!data)
        throw new Error(
          "No se pudo actualizar el estado. Puede que el contrato ya no exista o que tu rol haya cambiado.",
        );

      const nextStatus = statusDraft.status;
      setContracts((current) =>
        current.map((item) => (item.id === contract.id ? { ...item, status: nextStatus } : item)),
      );
      setSelected((current) => (current?.id === contract.id ? { ...current, status: nextStatus } : current));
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
    stepChangedAt.current = Date.now();
    setStep(index);
  }

  async function loadPaymentsForContract(contractId: string) {
    if (!activeStudio) return;
    setPaymentsLoadingId(contractId);
    setPaymentsErrorByContract((current) => {
      if (!(contractId in current)) return current;
      const next = { ...current };
      delete next[contractId];
      return next;
    });
    try {
      const { data, error: queryError } = await createClient()
        .from("payments")
        .select(
          "id, concept, amount_minor, currency, due_date, status, paid_at, payment_link, payment_reference, reminder_sent_at, payment_method, notes",
        )
        .eq("studio_id", activeStudio.id)
        .eq("contract_id", contractId)
        .order("due_date", { ascending: true })
        .limit(100);
      if (queryError) throw queryError;
      setContractPayments((current) => ({ ...current, [contractId]: (data ?? []) as ContractPaymentRow[] }));
    } catch (loadError) {
      const message = errorMessage(loadError, "No se pudieron cargar las cuotas del contrato.");
      setPaymentsErrorByContract((current) => ({ ...current, [contractId]: message }));
      setError(message);
    } finally {
      setPaymentsLoadingId((current) => (current === contractId ? null : current));
    }
  }

  function toggleContract(contract: Contract) {
    const next = selected?.id === contract.id ? null : contract;
    setSelected(next);
    if (next && (!contractPayments[next.id] || paymentsErrorByContract[next.id])) {
      void loadPaymentsForContract(next.id);
    }
  }

  async function markPaymentPaid(contractId: string, payment: ContractPaymentRow) {
    if (!activeStudio || !canManagePayments || payment.status === "paid") return;
    setMarkingPaymentId(payment.id);
    setError(null);
    setNotice(null);
    try {
      const { data, error: rpcError } = await createClient().rpc("record_payment", { p_payment_id: payment.id });
      if (rpcError) throw rpcError;
      const result = data as {
        paid_at: string;
        payment_method: string | null;
        payment_reference: string | null;
        notes: string | null;
      } | null;
      if (!result) throw new Error("No se pudo actualizar la cuota.");
      setContractPayments((current) => ({
        ...current,
        [contractId]: (current[contractId] ?? []).map((item) =>
          item.id === payment.id
            ? {
                ...item,
                status: "paid",
                paid_at: result.paid_at,
                payment_method: result.payment_method,
                payment_reference: result.payment_reference,
                notes: result.notes,
              }
            : item,
        ),
      }));
      setNotice(`Cuota «${payment.concept}» marcada como pagada.`);
    } catch (updateError) {
      setError(errorMessage(updateError, "No se pudo marcar la cuota como pagada."));
    } finally {
      setMarkingPaymentId(null);
    }
  }

  function openRecordPayment(contractId: string, payment: ContractPaymentRow) {
    setPaymentEditor({ contractId, payment, mode: "record" });
    setRecordDraft({ paidAt: todayIso, method: "", reference: payment.payment_reference ?? "", notes: "" });
    setError(null);
    setNotice(null);
  }

  function openEditInstallment(contractId: string, payment: ContractPaymentRow) {
    setPaymentEditor({ contractId, payment, mode: "edit" });
    setInstallmentDraft({
      concept: payment.concept,
      amount: (payment.amount_minor / 100).toString(),
      dueDate: payment.due_date,
    });
    setError(null);
    setNotice(null);
  }

  function closePaymentEditor() {
    if (paymentSaving) return;
    setPaymentEditor(null);
    setError(null);
  }

  async function savePaymentEditor() {
    if (!activeStudio || !canManagePayments || !paymentEditor || paymentSaving) return;
    const { contractId, payment, mode } = paymentEditor;
    setPaymentSaving(true);
    setError(null);
    try {
      const supabase = createClient();
      if (mode === "record") {
        const normalized = normalizePaymentRecord(recordDraft, todayIso);
        const { data, error: rpcError } = await supabase.rpc("record_payment", {
          p_payment_id: payment.id,
          p_paid_at: normalized.paid_at,
          p_method: normalized.method,
          p_reference: normalized.reference,
          p_notes: normalized.notes,
        });
        if (rpcError) throw rpcError;
        const result = data as {
          paid_at: string;
          payment_method: string | null;
          payment_reference: string | null;
          notes: string | null;
        } | null;
        if (!result) throw new Error("No se pudo registrar el pago.");
        setContractPayments((current) => ({
          ...current,
          [contractId]: (current[contractId] ?? []).map((item) =>
            item.id === payment.id
              ? {
                  ...item,
                  status: "paid",
                  paid_at: result.paid_at,
                  payment_method: result.payment_method,
                  payment_reference: result.payment_reference,
                  notes: result.notes,
                }
              : item,
          ),
        }));
        setNotice(`Pago de «${payment.concept}» registrado.`);
      } else {
        const normalized = validateInstallmentDraft(installmentDraft);
        const { data, error: rpcError } = await supabase.rpc("update_payment_installment", {
          p_payment_id: payment.id,
          p_concept: normalized.concept,
          p_amount_minor: normalized.amount_minor,
          p_due_date: normalized.due_date,
        });
        if (rpcError) throw rpcError;
        const result = data as {
          payment: { concept: string; amount_minor: number; due_date: string; status: string };
          schedule_total_minor: number;
          contract_amount_minor: number;
        } | null;
        if (!result) throw new Error("No se pudo actualizar la cuota.");
        setContractPayments((current) => ({
          ...current,
          [contractId]: (current[contractId] ?? []).map((item) =>
            item.id === payment.id ? { ...item, ...result.payment } : item,
          ),
        }));
        setNotice(
          result.schedule_total_minor === result.contract_amount_minor
            ? "Cuota actualizada."
            : `Cuota actualizada. Atención: las cuotas suman ${formatMoney(result.schedule_total_minor, payment.currency, 2)} y el contrato vale ${formatMoney(result.contract_amount_minor, payment.currency, 2)}.`,
        );
      }
      setPaymentEditor(null);
    } catch (saveError) {
      setError(
        errorMessage(
          saveError,
          mode === "record" ? "No se pudo registrar el pago." : "No se pudo actualizar la cuota.",
        ),
      );
    } finally {
      setPaymentSaving(false);
    }
  }

  async function reopenPayment(contractId: string, payment: ContractPaymentRow) {
    if (!activeStudio || !canManagePayments || payment.status !== "paid") return;
    const confirmed = await requestConfirm({
      title: "Reabrir cuota",
      description: `¿Reabrir «${payment.concept}»? Volverá a pendiente o vencida y se borrará la fecha de pago. El método, la referencia y las notas se conservan como historial.`,
      confirmLabel: "Reabrir",
      tone: "danger",
    });
    if (!confirmed) return;
    setMarkingPaymentId(payment.id);
    setError(null);
    setNotice(null);
    try {
      const { data, error: rpcError } = await createClient().rpc("reopen_payment", { p_payment_id: payment.id });
      if (rpcError) throw rpcError;
      const result = data as { status: string } | null;
      if (!result) throw new Error("No se pudo reabrir la cuota.");
      setContractPayments((current) => ({
        ...current,
        [contractId]: (current[contractId] ?? []).map((item) =>
          item.id === payment.id ? { ...item, status: result.status, paid_at: null } : item,
        ),
      }));
      setNotice(`Cuota «${payment.concept}» reabierta.`);
    } catch (reopenError) {
      setError(errorMessage(reopenError, "No se pudo reabrir la cuota."));
    } finally {
      setMarkingPaymentId(null);
    }
  }

  function openLinkEditor(contract: Contract, payment: ContractPaymentRow, provider?: "Mercado Pago" | "Nequi") {
    setLinkEditor({ contractId: contract.id, payment, provider, value: payment.payment_link ?? "" });
    setError(null);
    setNotice(null);
  }

  function closeLinkEditor() {
    if (linkSaving) return;
    setLinkEditor(null);
    setError(null);
  }

  async function savePaymentLink() {
    if (!activeStudio || !linkEditor || linkSaving) return;
    const { contractId, payment, provider } = linkEditor;
    const link = linkEditor.value.trim() || null;
    if (link && !/^https:\/\/\S+$/i.test(link)) {
      setError("El link de pago debe ser una URL que empiece por https://");
      return;
    }
    setLinkSaving(true);
    setError(null);
    try {
      const { error: updateError } = await createClient()
        .from("payments")
        .update({ payment_link: link, payment_reference: link ? (payment.payment_reference ?? null) : null })
        .eq("id", payment.id)
        .eq("studio_id", activeStudio.id);
      if (updateError) throw updateError;
      setContractPayments((prev) => ({
        ...prev,
        [contractId]: (prev[contractId] ?? []).map((item) =>
          item.id === payment.id
            ? { ...item, payment_link: link, payment_reference: link ? item.payment_reference : null }
            : item,
        ),
      }));
      setNotice(link ? `Link de ${provider ?? "pago"} guardado.` : "Link de pago eliminado.");
      setLinkEditor(null);
    } catch (updateError) {
      setError(errorMessage(updateError, "No se pudo guardar el link de pago."));
    } finally {
      setLinkSaving(false);
    }
  }

  async function generatePaymentLink(contract: Contract, payment: ContractPaymentRow) {
    setMarkingPaymentId(payment.id);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/payments/${payment.id}/mercadopago-link`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = (data as any).error || "No se pudo generar el link de pago.";
        // If studio has no MP token configured, fall back to manual link entry.
        if (res.status === 400 && String(msg).toLowerCase().includes("access token")) {
          setNotice(
            "Este estudio no tiene Mercado Pago configurado. Pega el link manual o configura el token en Perfil del estudio > Integraciones de cobro.",
          );
          openLinkEditor(contract, payment, "Mercado Pago");
          return;
        }
        throw new Error(msg);
      }
      const link = (data as any).link as string;
      setContractPayments((current) => ({
        ...current,
        [contract.id]: (current[contract.id] ?? []).map((item) =>
          item.id === payment.id
            ? {
                ...item,
                payment_link: link,
                payment_reference: (data as any).reference ?? item.payment_reference ?? null,
              }
            : item,
        ),
      }));
      try {
        await navigator.clipboard.writeText(link);
        setNotice("Link de pago generado y copiado.");
      } catch {
        setNotice("Link de pago generado. Usa «Copiar link» para compartirlo.");
      }
    } catch (cause) {
      setError(errorMessage(cause, "No se pudo generar el link de pago."));
    } finally {
      setMarkingPaymentId(null);
    }
  }

  async function sendPaymentReminderEmail(contract: Contract, payment: ContractPaymentRow) {
    setMarkingPaymentId(payment.id);
    setError(null);
    try {
      const res = await fetch(`/api/payments/${payment.id}/send-reminder`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as any).error || "No se pudo enviar el recordatorio.");
      setContractPayments((current) => ({
        ...current,
        [contract.id]: (current[contract.id] ?? []).map((item) =>
          item.id === payment.id ? { ...item, reminder_sent_at: new Date().toISOString() } : item,
        ),
      }));
      setNotice("Recordatorio enviado por correo.");
    } catch (cause) {
      setError(errorMessage(cause, "No se pudo enviar el recordatorio por correo."));
    } finally {
      setMarkingPaymentId(null);
    }
  }

  async function copyPaymentReminder(contract: Contract, payment: ContractPaymentRow) {
    const message = `Hola${contract.person_name ? ` ${contract.person_name}` : ""}, te recordamos la cuota "${payment.concept}" del contrato "${contract.title}". Valor: ${formatMoney(payment.amount_minor, payment.currency, 2)}. Fecha de vencimiento: ${formatDate(payment.due_date)}.`;
    try {
      await navigator.clipboard.writeText(message);
      setNotice("Recordatorio copiado. Puedes pegarlo en WhatsApp, correo o SMS.");
      setError(null);
    } catch {
      setError("No se pudo copiar el recordatorio.");
    }
  }

  function notifyPaymentByWhatsApp(contract: Contract, payment: ContractPaymentRow) {
    const phone =
      contract.person_whatsapp?.trim() ||
      (contract.person_whatsapp_same_as_phone ? contract.person_phone?.trim() : "") ||
      contract.person_phone?.trim() ||
      "";
    if (!contract.person_id || !phone) {
      setError(
        contract.person_id
          ? `"${contract.person_name ?? "La persona vinculada"}" no tiene un WhatsApp/teléfono registrado. Actualiza sus datos en Personas.`
          : "Vincula una persona al contrato para enviarle el recordatorio de cuota.",
      );
      return;
    }
    try {
      setError(null);
      const url = whatsappProvider.createMessageUrl(
        { phone, displayName: contract.person_name ?? "" },
        `Hola${contract.person_name ? ` ${contract.person_name}` : ""}, te recordamos la cuota "${payment.concept}" del contrato "${contract.title}". Valor: ${formatMoney(payment.amount_minor, payment.currency, 2)}. Fecha de vencimiento: ${formatDate(payment.due_date)}.`,
      );
      const opened = window.open(url, "_blank", "noopener,noreferrer");
      if (!opened) {
        window.location.assign(url);
        return;
      }
      setNotice(`Recordatorio preparado para ${contract.person_name ?? "la persona vinculada"} en WhatsApp.`);
    } catch (whatsappError) {
      setError(
        errorMessage(
          whatsappError,
          "El WhatsApp/teléfono registrado no es válido. Corrige el número con indicativo internacional en Personas.",
        ),
      );
    }
  }

  const personName =
    people.find((person) => person.id === draft.person_id)?.display_name ??
    contracts.find((contract) => contract.id === editing?.id)?.person_name ??
    "Sin persona vinculada";
  const frequencyLabel =
    frequencies.find(([value]) => value === draft.payment_frequency)?.[1] ?? "Sin frecuencia definida";
  const formatOptionalMoney = (value: string) =>
    value ? formatMoney(toMinorUnits(value) ?? 0, draft.currency, 2) : "Sin definir";
  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="contracts-workflow">
      <div className="welcome-row">
        <div>
          <p className="eyebrow">ACUERDOS DEL ESTUDIO</p>
          <h1>
            Contratos<span className="period">.</span>
          </h1>
          <p className="subheading">Acuerdos, vigencias, cuotas y documentos en un solo lugar.</p>
        </div>
        <div className="quick-action-group">
          <button
            className="secondary-button"
            type="button"
            onClick={exportContractsCsv}
            disabled={contracts.length === 0}
          >
            Exportar CSV
          </button>
          {canUpdateContracts && (
            <button className="primary-button" type="button" onClick={startCreate}>
              Nuevo contrato <span aria-hidden="true">＋</span>
            </button>
          )}
        </div>
      </div>

      <section className="workflow-panel contracts-panel" aria-label="Portafolio de contratos">
        <div className="contracts-panel-heading">
          <div>
            <p className="eyebrow">PORTAFOLIO</p>
            <h2>Tus acuerdos</h2>
            <p>Consulta el valor, la contraparte y el estado de cada contrato.</p>
          </div>
          <span className="contracts-total">
            <b>
              {contracts.length}
              {hasMore ? "+" : ""}
            </b>
            <span>en esta p&aacute;gina</span>
          </span>
        </div>
        <WorkflowToolbar
          className="contracts-toolbar"
          search={search}
          onSearchChange={setSearch}
          searchLabel="Buscar contratos"
          searchPlaceholder="Buscar por nombre…"
          filters={[
            {
              label: "Estado",
              value: statusFilter,
              onChange: setStatusFilter,
              options: [{ value: "", label: "Todos" }, ...statuses.map(([value, label]) => ({ value, label }))],
            },
          ]}
          clearFilters={
            search || statusFilter
              ? () => {
                  setSearch("");
                  setStatusFilter("");
                  setPage(0);
                }
              : undefined
          }
          count={loading ? "Actualizando…" : `${contracts.length}${hasMore ? "+" : ""} resultados cargados`}
        />
        {!editorOpen && <InlineNotice>{error}</InlineNotice>}
        <InlineNotice tone="success">{notice}</InlineNotice>
        {loading ? (
          <LoadingState label="Cargando contratos…" rows={4} />
        ) : contracts.length === 0 ? (
          <EmptyState
            className="contracts-empty"
            iconClassName="contracts-empty-mark"
            icon="◇"
            eyebrow={debouncedSearch || statusFilter ? "SIN RESULTADOS" : "PORTAFOLIO VACÍO"}
            title={debouncedSearch || statusFilter ? "No encontramos ese contrato" : "Empieza con tu primer acuerdo"}
            description={
              debouncedSearch || statusFilter
                ? "Prueba otro nombre o limpia los filtros para volver a ver todos tus contratos."
                : "Registra la contraparte, el alcance y las condiciones de pago. Podrás revisar las cuotas desde cada contrato."
            }
            action={
              debouncedSearch || statusFilter ? (
                <button
                  className="secondary-button"
                  type="button"
                  onClick={() => {
                    setSearch("");
                    setStatusFilter("");
                  }}
                >
                  Ver todos los contratos
                </button>
              ) : canUpdateContracts ? (
                <button className="primary-button" type="button" onClick={startCreate}>
                  Crear primer contrato <span aria-hidden="true">＋</span>
                </button>
              ) : null
            }
          />
        ) : (
          <div className="contracts-grid" aria-live="polite">
            {contracts.map((contract) => {
              const payments = contractPayments[contract.id];
              const isLoadingPayments = paymentsLoadingId === contract.id;
              const paymentsLoadError = paymentsErrorByContract[contract.id];
              const contractTypeLabel =
                contractTypes.find(([value]) => value === contract.contract_type)?.[1] ?? contract.contract_type;
              const paymentFrequencyLabel =
                frequencies.find(([value]) => value === contract.payment_frequency)?.[1] ?? "Cobro por definir";
              return (
                <article
                  className={`contract-item ${selected?.id === contract.id ? "contract-item-open" : ""}`}
                  key={contract.id}
                >
                  <button
                    type="button"
                    className="contract-card-trigger"
                    onClick={() => toggleContract(contract)}
                    aria-expanded={selected?.id === contract.id}
                  >
                    <span className="contract-card-symbol" aria-hidden="true">
                      ◇
                    </span>
                    <span className="contract-card-copy">
                      <span className="contract-card-topline">
                        <span className="contract-type-tag">{contractTypeLabel}</span>
                        <StatusPill status={contract.status} />
                      </span>
                      <strong title={contract.title}>{contract.title}</strong>
                      <span className="contract-card-counterparty">
                        <span aria-hidden="true">◉</span>
                        {contract.person_name ?? "Sin persona vinculada"}
                      </span>
                      <span className="contract-card-meta">
                        <span>
                          {contract.start_date
                            ? `Desde ${formatDate(contract.start_date, true)}`
                            : "Inicio sin definir"}
                        </span>
                        <span>{paymentFrequencyLabel}</span>
                      </span>
                    </span>
                    <span className="contract-card-value">
                      <small>VALOR DEL ACUERDO</small>
                      <b>{formatMoney(contract.amount_minor, contract.currency, 2)}</b>
                      <span>
                        {contract.end_date ? `Hasta ${formatDate(contract.end_date, true)}` : "Vigencia abierta"}
                      </span>
                    </span>
                    <span className="record-chevron" aria-hidden="true">
                      {selected?.id === contract.id ? "⌃" : "›"}
                    </span>
                  </button>
                  {selected?.id === contract.id && (
                    <div className="contract-expanded">
                      <div className="contract-summary-grid">
                        <div>
                          <small>VIGENCIA</small>
                          <b>
                            {contract.start_date ? formatDate(contract.start_date, true) : "Sin inicio"}
                            {contract.end_date ? ` · ${formatDate(contract.end_date, true)}` : " · Abierta"}
                          </b>
                        </div>
                        <div>
                          <small>PLAN DE COBRO</small>
                          <b>{paymentFrequencyLabel}</b>
                        </div>
                      </div>
                      {contract.description && (
                        <p className="contract-scope">
                          <b>Alcance</b>
                          {contract.description}
                        </p>
                      )}

                      <div className="contract-payments-box">
                        <div className="contract-payments-heading">
                          <b>Cuotas registradas</b>
                          {payments && payments.length > 0 && (
                            <small>
                              {payments.filter((item) => item.status === "paid").length} de {payments.length} pagadas
                            </small>
                          )}
                        </div>
                        {isLoadingPayments ? (
                          <p className="inline-hint" role="status">
                            Cargando cuotas…
                          </p>
                        ) : paymentsLoadError ? (
                          <div className="form-error" role="alert">
                            <p>{paymentsLoadError}</p>
                            <button
                              type="button"
                              className="secondary-button"
                              onClick={() => void loadPaymentsForContract(contract.id)}
                            >
                              Reintentar carga
                            </button>
                          </div>
                        ) : !payments || payments.length === 0 ? (
                          <p className="inline-hint">Este contrato no tiene cuotas registradas.</p>
                        ) : (
                          <>
                            {(() => {
                              const pending = payments.filter((p) => p.status !== "paid" && p.status !== "cancelled");
                              const overdue = pending.filter((p) => p.due_date < todayIso);
                              const paid = payments.filter((p) => p.status === "paid");
                              const pendingMinor = pending.reduce((sum, p) => sum + p.amount_minor, 0);
                              const overdueMinor = overdue.reduce((sum, p) => sum + p.amount_minor, 0);
                              const paidMinor = paid.reduce((sum, p) => sum + p.amount_minor, 0);
                              return (
                                <div
                                  className="contract-summary-grid contract-payment-summary-grid"
                                  aria-label="Resumen de cobros"
                                >
                                  <div className="contract-summary-stat is-overdue">
                                    <small>VENCIDO</small>
                                    <b>
                                      {overdue.length} · {formatMoney(overdueMinor, contract.currency, 2)}
                                    </b>
                                  </div>
                                  <div className="contract-summary-stat is-pending">
                                    <small>PENDIENTE</small>
                                    <b>
                                      {pending.length} · {formatMoney(pendingMinor, contract.currency, 2)}
                                    </b>
                                  </div>
                                  <div className="contract-summary-stat is-paid">
                                    <small>COBRADO</small>
                                    <b>
                                      {paid.length} · {formatMoney(paidMinor, contract.currency, 2)}
                                    </b>
                                  </div>
                                </div>
                              );
                            })()}
                            <ul className="contract-payments-list">
                              {payments.map((payment) => {
                                const isOverdue =
                                  payment.status !== "paid" &&
                                  payment.status !== "cancelled" &&
                                  payment.due_date < todayIso;
                                const label =
                                  payment.status === "paid"
                                    ? "Pagada"
                                    : payment.status === "cancelled"
                                      ? "Cancelada"
                                      : isOverdue
                                        ? "Vencida"
                                        : "Pendiente";
                                const pillClass =
                                  payment.status === "paid"
                                    ? "status-completado"
                                    : payment.status === "cancelled"
                                      ? "status-cancelado"
                                      : isOverdue
                                        ? "status-cancelado"
                                        : "status-borrador";
                                return (
                                  <li key={payment.id}>
                                    <div className="contract-payment-copy">
                                      <b>{payment.concept}</b>
                                      <small>
                                        Vence {formatDate(payment.due_date)}
                                        {payment.paid_at ? ` · Pagada ${formatDate(payment.paid_at, true)}` : ""}
                                        {payment.payment_method ? ` · ${payment.payment_method}` : ""}
                                      </small>
                                      {payment.status === "paid" && (payment.payment_reference || payment.notes) && (
                                        <small>
                                          {payment.payment_reference ? `Ref: ${payment.payment_reference}` : ""}
                                          {payment.notes
                                            ? `${payment.payment_reference ? " · " : ""}${payment.notes}`
                                            : ""}
                                        </small>
                                      )}
                                    </div>
                                    <span className={`status-pill ${pillClass}`}>{label}</span>
                                    <strong className="contract-payment-amount">
                                      {formatMoney(payment.amount_minor, payment.currency, 2)}
                                    </strong>
                                    {payment.status !== "paid" && payment.status !== "cancelled" && (
                                      <div className="contract-payment-actions">
                                        <div className="payment-provider-row" aria-label="Opciones de cobro">
                                          <Link
                                            className="text-button"
                                            href="/ayuda/cobros"
                                            target="_blank"
                                            rel="noreferrer"
                                          >
                                            ¿Cómo cobrar?
                                          </Link>
                                          <button
                                            type="button"
                                            className="payment-provider-btn payment-provider-mp"
                                            disabled={markingPaymentId === payment.id}
                                            onClick={() => void generatePaymentLink(contract, payment)}
                                            title="Generar o pegar link de Mercado Pago"
                                          >
                                            <span className="payment-provider-logo" aria-hidden="true">
                                              <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
                                                <circle cx="12" cy="12" r="10" fill="#009EE3" />
                                                <path
                                                  d="M7 12.5c1.2-2.2 2.8-3.2 5-3.2s3.8 1 5 3.2c-1.2 2.2-2.8 3.2-5 3.2s-3.8-1-5-3.2Z"
                                                  fill="#fff"
                                                />
                                                <circle cx="12" cy="12.5" r="1.6" fill="#009EE3" />
                                              </svg>
                                            </span>
                                            <span>Mercado Pago</span>
                                          </button>
                                          <button
                                            type="button"
                                            className="payment-provider-btn payment-provider-nequi"
                                            onClick={() => openLinkEditor(contract, payment, "Nequi")}
                                            title="Pegar link de cobro Nequi"
                                          >
                                            <span className="payment-provider-logo" aria-hidden="true">
                                              <svg viewBox="0 0 24 24" width="18" height="18" fill="none">
                                                <rect x="2" y="2" width="20" height="20" rx="6" fill="#200020" />
                                                <path d="M8 8h2.2l3.6 5.1V8H16v8h-2.2L10.2 11V16H8V8Z" fill="#E10098" />
                                              </svg>
                                            </span>
                                            <span>Nequi</span>
                                          </button>
                                          {payment.payment_link && (
                                            <button
                                              type="button"
                                              className="secondary-button"
                                              onClick={() => {
                                                void navigator.clipboard.writeText(payment.payment_link!);
                                                setNotice("Link de pago copiado.");
                                              }}
                                            >
                                              Copiar link
                                            </button>
                                          )}
                                          {payment.payment_link && (
                                            <button
                                              type="button"
                                              className="text-button"
                                              onClick={() => openLinkEditor(contract, payment)}
                                            >
                                              Cambiar link
                                            </button>
                                          )}
                                        </div>
                                        <div className="payment-provider-row">
                                          <button
                                            type="button"
                                            className="secondary-button"
                                            disabled={markingPaymentId === payment.id}
                                            onClick={() => void sendPaymentReminderEmail(contract, payment)}
                                          >
                                            Enviar correo
                                          </button>
                                          <button
                                            type="button"
                                            className="secondary-button contract-whatsapp-button"
                                            onClick={() => notifyPaymentByWhatsApp(contract, payment)}
                                          >
                                            WhatsApp
                                          </button>
                                          <button
                                            type="button"
                                            className="text-button"
                                            onClick={() => void copyPaymentReminder(contract, payment)}
                                          >
                                            Copiar recordatorio
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                    {canManagePayments &&
                                      payment.status !== "paid" &&
                                      payment.status !== "cancelled" && (
                                        <div className="contract-payment-manage">
                                          <button
                                            type="button"
                                            className="secondary-button"
                                            disabled={markingPaymentId === payment.id}
                                            onClick={() => void markPaymentPaid(contract.id, payment)}
                                          >
                                            {markingPaymentId === payment.id ? "Guardando…" : "Marcar pagada"}
                                          </button>
                                          <button
                                            type="button"
                                            className="text-button"
                                            onClick={() => openRecordPayment(contract.id, payment)}
                                          >
                                            Registrar detalle
                                          </button>
                                          <button
                                            type="button"
                                            className="text-button"
                                            onClick={() => openEditInstallment(contract.id, payment)}
                                          >
                                            Editar / reprogramar
                                          </button>
                                        </div>
                                      )}
                                    {payment.status === "paid" && (
                                      <div className="contract-payment-manage">
                                        <button
                                          type="button"
                                          className="text-button"
                                          aria-expanded={supportPaymentId === payment.id}
                                          onClick={() =>
                                            setSupportPaymentId(supportPaymentId === payment.id ? null : payment.id)
                                          }
                                        >
                                          {supportPaymentId === payment.id ? "Ocultar comprobantes" : "Comprobantes"}
                                        </button>
                                        {canManagePayments && (
                                          <button
                                            type="button"
                                            className="text-button"
                                            disabled={markingPaymentId === payment.id}
                                            onClick={() => void reopenPayment(contract.id, payment)}
                                          >
                                            {markingPaymentId === payment.id ? "Guardando…" : "Reabrir"}
                                          </button>
                                        )}
                                      </div>
                                    )}
                                    {supportPaymentId === payment.id && activeStudio && userId && (
                                      <PaymentSupport
                                        studioId={activeStudio.id}
                                        userId={userId}
                                        paymentId={payment.id}
                                        paymentConcept={payment.concept}
                                        canManage={canManagePayments}
                                        onClose={() => setSupportPaymentId(null)}
                                      />
                                    )}
                                  </li>
                                );
                              })}
                            </ul>
                          </>
                        )}
                      </div>

                      {canUpdateContracts && (
                        <div className="contract-status-editor">
                          <label htmlFor={`contract-status-${contract.id}`}>
                            Estado del contrato
                            <select
                              id={`contract-status-${contract.id}`}
                              value={statusDraft?.contractId === contract.id ? statusDraft.status : contract.status}
                              disabled={statusSavingId === contract.id}
                              onChange={(event) =>
                                setStatusDraft({ contractId: contract.id, status: event.target.value })
                              }
                            >
                              {statuses.map(([value, label]) => (
                                <option value={value} key={value}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </label>
                          <button
                            type="button"
                            className="secondary-button"
                            disabled={
                              statusSavingId === contract.id ||
                              statusDraft?.contractId !== contract.id ||
                              statusDraft.status === contract.status
                            }
                            onClick={() => void saveContractStatus(contract)}
                          >
                            {statusSavingId === contract.id ? "Guardando…" : "Actualizar estado"}
                          </button>
                        </div>
                      )}
                      <div className="record-actions contract-expanded-actions">
                        {canUpdateContracts && (
                          <button type="button" className="secondary-button" onClick={() => startEdit(contract)}>
                            Editar
                          </button>
                        )}
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => void exportPaymentsCsv(contract)}
                        >
                          Exportar cuotas CSV
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          onClick={() => void copyContractStatement(contract)}
                        >
                          Copiar estado de cuenta
                        </button>
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={sharingContractId !== null}
                          onClick={() => void shareContractPdf(contract)}
                        >
                          {sharingContractId === contract.id ? "Preparando PDF…" : "Enviar PDF por WhatsApp"}
                        </button>
                        {canDeleteContracts && (
                          <button type="button" className="danger-button" onClick={() => void deleteContract(contract)}>
                            Eliminar
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
        {(page > 0 || hasMore) && (
          <nav className="pagination" aria-label="Paginación de contratos">
            <button
              className="secondary-button"
              type="button"
              disabled={page === 0 || loading}
              onClick={() => setPage((current) => current - 1)}
            >
              Anterior
            </button>
            <span>Página {page + 1}</span>
            <button
              className="secondary-button"
              type="button"
              disabled={!hasMore || loading}
              onClick={() => setPage((current) => current + 1)}
            >
              Siguiente
            </button>
          </nav>
        )}
      </section>

      <AccessibleModal
        open={editorOpen}
        onClose={closeEditor}
        closeDisabled={busy}
        dialogClassName="workflow-editor workflow-editor-wide"
        labelledBy="contract-editor-title"
      >
        <div className="editor-heading">
          <div>
            <p className="eyebrow">{editing ? "EDITAR CONTRATO" : "NUEVO CONTRATO"}</p>
            <h2 id="contract-editor-title">{editing ? `Editar: ${stepTitles[step]}` : stepTitles[step]}</h2>
          </div>
          <button className="close-button" type="button" aria-label="Cerrar" disabled={busy} onClick={closeEditor}>
            ×
          </button>
        </div>
        <GuidedProgress
          steps={stepTitles}
          currentStep={step}
          onSelectStep={editSection}
          allowFutureSteps={Boolean(editing)}
          descriptions={stepDescriptions}
        />
        <form className="editor-form" onSubmit={(event) => void saveContract(event)}>
          {step === 0 && (
            <div key={step} className="wizard-content">
              <h3>¿Qué acuerdo vas a registrar?</h3>
              <p>Define el nombre del proyecto, el tipo de acuerdo y la contraparte.</p>
              {!editing && (
                <div className="quick-start">
                  <button type="button" onClick={() => setQuickStart(quickStart === "template" ? null : "template")}>
                    ✦ Usar plantilla
                  </button>
                  <button type="button" onClick={() => setQuickStart(quickStart === "repeat" ? null : "repeat")}>
                    ↻ Repetir anterior
                  </button>
                </div>
              )}
              {!editing && quickStart === "template" && (
                <div className="quick-start-options" aria-label="Plantillas de contrato">
                  {contractTemplates.map((template) => (
                    <button key={template.label} type="button" onClick={() => applyTemplate(template)}>
                      <b>{template.label}</b>
                      <small>{template.description}</small>
                      <small>Alcance sugerido: {template.structure.scope}</small>
                      <small>No copia personas, fechas, valor ni nombre.</small>
                    </button>
                  ))}
                </div>
              )}
              {!editing && quickStart === "repeat" && (
                <div className="quick-start-options">
                  <p>
                    Se copiará solo la estructura del contrato anterior. El nombre del proyecto, contraparte, alcance,
                    fechas y valor quedarán vacíos.
                  </p>
                  <button type="button" onClick={applyPreviousStructure}>
                    <b>Usar estructura anterior</b>
                    <small>Tipo, moneda y configuración del cobro</small>
                  </button>
                </div>
              )}
              <div className="editor-grid">
                <label className="field-wide">
                  Nombre del proyecto *
                  <input
                    required
                    maxLength={240}
                    value={draft.title}
                    onChange={(event) => updateDraft("title", event.target.value)}
                    placeholder="Ej. Producción EP Noche"
                  />
                </label>
                <label className="field-wide">
                  Contraparte <small>Opcional — puedes vincular a una persona o empresa existente</small>
                  <select
                    value={draft.person_id ?? ""}
                    onChange={(event) => updateDraft("person_id", event.target.value || null)}
                  >
                    <option value="">Elegir después</option>
                    {people.map((person) => (
                      <option value={person.id} key={person.id}>
                        {person.display_name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {!peopleLoaded && <p className="inline-hint">Cargando contactos…</p>}
              {peopleLoaded && people.length === 0 && (
                <p className="inline-hint">
                  Aún no hay contactos en tu estudio. Puedes continuar ahora o{" "}
                  <Link href="/people">agregar uno en Artistas ↗</Link>
                </p>
              )}
              <ChoiceCards
                label="Tipo de contrato *"
                className="contract-type-field"
                groupClassName="contract-type-options"
                selectedClassName="contract-type-selected"
                value={draft.contract_type || null}
                onChange={(value) => updateDraft("contract_type", value)}
                options={contractTypes.map(([value, label, hint]) => ({ value, label, hint }))}
              />
              {draftKey && (
                <button className="text-button wizard-discard" type="button" onClick={discardDraft}>
                  Descartar borrador guardado
                </button>
              )}
            </div>
          )}

          {step === 1 && (
            <div key={step} className="wizard-content">
              <h3>¿Qué incluye y cuándo aplica?</h3>
              <p>Describe el alcance esencial y define las fechas de inicio y cierre del contrato.</p>
              <div className="editor-grid">
                <label className="field-wide">
                  Alcance del trabajo
                  <textarea
                    rows={4}
                    maxLength={4000}
                    value={draft.description ?? ""}
                    onChange={(event) => updateDraft("description", event.target.value)}
                    placeholder="Ej. Producción, grabación, mezcla y entrega de 4 sencillos…"
                  />
                </label>
                <label>
                  Fecha de inicio <small>Opcional</small>
                  <input
                    type="date"
                    value={draft.start_date ?? ""}
                    onChange={(event) => updateDraft("start_date", event.target.value)}
                  />
                </label>
                <label>
                  Fecha final del contrato <small>Necesaria para cuotas periódicas</small>
                  <input
                    type="date"
                    min={draft.start_date || undefined}
                    value={draft.end_date ?? ""}
                    onChange={(event) => updateDraft("end_date", event.target.value)}
                  />
                </label>
              </div>
              <div className="wizard-helper-box">
                <b>Tip de vigencia</b>
                <span>
                  Si en el siguiente paso eliges cobros periódicos (mensual, quincenal, etc.), la fecha final determina
                  automáticamente cuántas cuotas se crean.
                </span>
              </div>
            </div>
          )}

          {step === 2 && (
            <div key={step} className="wizard-content">
              <h3>Valor total y plan de cobro</h3>
              <p>Indica el valor acordado y define si se cobra de una vez o en cuotas programadas.</p>
              {editing && (
                <p className="schedule-edit-note">
                  Editar el valor o el plan del contrato no modifica cuotas ya registradas anteriormente; puedes marcar
                  cuotas pagadas desde la ficha del contrato.
                </p>
              )}
              <div className="wizard-amount-fields">
                <label>
                  Valor total *
                  <input
                    required
                    type="number"
                    min="0"
                    step="0.01"
                    value={draft.amount}
                    onChange={(event) => updateDraft("amount", event.target.value)}
                    placeholder="0"
                  />
                </label>
                <label>
                  Moneda
                  <select value={draft.currency} onChange={(event) => updateDraft("currency", event.target.value)}>
                    <option value="COP">COP · Peso colombiano</option>
                    <option value="USD">USD · Dólar estadounidense</option>
                    <option value="EUR">EUR · Euro</option>
                    <option value="MXN">MXN · Peso mexicano</option>
                    <option value="ARS">ARS · Peso argentino</option>
                    <option value="CLP">CLP · Peso chileno</option>
                    <option value="PEN">PEN · Sol peruano</option>
                  </select>
                </label>
              </div>
              {!editing && (
                <div className="wizard-schedule-fields">
                  <label className="wizard-single-field">
                    Plan de cobro
                    <select
                      value={draft.payment_frequency ?? ""}
                      onChange={(event) => {
                        const frequency = event.target.value || null;
                        setDraft((current) => ({
                          ...current,
                          payment_frequency: frequency,
                          first_payment_date:
                            frequency && !current.first_payment_date && current.start_date
                              ? current.start_date
                              : current.first_payment_date,
                        }));
                      }}
                    >
                      <option value="">Definir cuotas después</option>
                      {frequencies.map(([value, label]) => (
                        <option value={value} key={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {draft.payment_frequency && (
                    <>
                      <label className="wizard-single-field">
                        ¿Cuándo vence la primera cuota? *
                        <input
                          type="date"
                          required
                          value={draft.first_payment_date}
                          onChange={(event) => updateDraft("first_payment_date", event.target.value)}
                        />
                        <small>
                          Las siguientes fechas se calculan automáticamente hasta la fecha final del contrato.
                        </small>
                        {draft.start_date && draft.first_payment_date !== draft.start_date && (
                          <button
                            className="text-button"
                            type="button"
                            onClick={() => updateDraft("first_payment_date", draft.start_date ?? "")}
                          >
                            Usar fecha de inicio ({formatDate(draft.start_date)})
                          </button>
                        )}
                      </label>
                      {draft.payment_frequency === "personalizado" && (
                        <label className="wizard-single-field">
                          ¿Cada cuántos días? *
                          <input
                            required
                            type="number"
                            min="1"
                            max="3650"
                            value={draft.custom_days_input}
                            onChange={(event) => updateDraft("custom_days_input", event.target.value)}
                          />
                        </label>
                      )}
                      {draft.payment_frequency !== "unico" && (
                        <details className="schedule-customize">
                          <summary>Personalizar valores de las cuotas (opcional)</summary>
                          <div className="editor-grid">
                            <label>
                              Primera cuota <small>Opcional</small>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={draft.first_installment}
                                onChange={(event) => updateDraft("first_installment", event.target.value)}
                              />
                            </label>
                            <label>
                              Cuota regular <small>Opcional; el saldo se ajusta en la última.</small>
                              <input
                                type="number"
                                min="0"
                                step="0.01"
                                value={draft.installment}
                                onChange={(event) => updateDraft("installment", event.target.value)}
                              />
                            </label>
                          </div>
                        </details>
                      )}
                      {paymentPreview.error ? (
                        <p className="form-error" role="status">
                          {paymentPreview.error}
                        </p>
                      ) : (
                        paymentPreview.schedule && (
                          <div className="schedule-preview">
                            <div className="schedule-preview-heading">
                              <b>
                                {paymentPreview.schedule.payments.length}{" "}
                                {paymentPreview.schedule.payments.length === 1 ? "cuota" : "cuotas"}
                              </b>
                              <span>Total {formatOptionalMoney(draft.amount)}</span>
                            </div>
                            {paymentPreview.schedule.payments.slice(0, 4).map((payment) => (
                              <div className="schedule-preview-row" key={`${payment.due_date}-${payment.concept}`}>
                                <span>
                                  {payment.concept} · {payment.due_date}
                                </span>
                                <b>{formatMoney(payment.amount_minor, draft.currency, 2)}</b>
                              </div>
                            ))}
                            {paymentPreview.schedule.payments.length > 4 && (
                              <small>y {paymentPreview.schedule.payments.length - 4} cuotas más</small>
                            )}
                            <p>Las cuotas se guardarán junto con el contrato.</p>
                          </div>
                        )
                      )}
                    </>
                  )}
                  {!draft.payment_frequency && (
                    <p className="inline-hint">No se crearán cuotas todavía; podrás gestionarlas más adelante.</p>
                  )}
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <div key={step} className="wizard-content">
              <h3>Revisa y confirma el contrato</h3>
              <p>Verifica cada sección antes de guardar. Haz clic en Editar para volver directo a ese paso.</p>
              <div className="wizard-review">
                <section>
                  <div>
                    <h4>Acuerdo</h4>
                    <button type="button" className="text-button" onClick={() => editSection(0)}>
                      Editar
                    </button>
                  </div>
                  <p>
                    <b>{draft.title || "Sin nombre"}</b> ·{" "}
                    {contractTypes.find(([value]) => value === draft.contract_type)?.[1] ?? draft.contract_type}
                  </p>
                  <p>Contraparte: {personName}</p>
                </section>
                <section>
                  <div>
                    <h4>Alcance y fechas</h4>
                    <button type="button" className="text-button" onClick={() => editSection(1)}>
                      Editar
                    </button>
                  </div>
                  <p>{draft.description?.trim() || "Sin descripción de alcance"}</p>
                  <p>
                    Inicio: {draft.start_date || "Sin definir"} · Vigencia hasta: {draft.end_date || "Sin definir"}
                  </p>
                </section>
                <section>
                  <div>
                    <h4>Valor y plan de cobro</h4>
                    <button type="button" className="text-button" onClick={() => editSection(2)}>
                      Editar
                    </button>
                  </div>
                  <p>
                    <b>{formatOptionalMoney(draft.amount)}</b> · {frequencyLabel}
                  </p>
                  {editing ? (
                    <p>Las cuotas existentes se conservan sin cambios.</p>
                  ) : paymentPreview.schedule?.payments.length ? (
                    paymentPreview.schedule.payments.map((payment) => (
                      <p key={`${payment.concept}-${payment.due_date}`}>
                        {payment.concept} · {payment.due_date} · {formatMoney(payment.amount_minor, draft.currency, 2)}
                      </p>
                    ))
                  ) : (
                    <p>Sin calendario de cobro definido.</p>
                  )}
                </section>
              </div>
              {!editing && (
                <label className="repeat-option">
                  <input
                    type="checkbox"
                    checked={repeatAfterSave}
                    onChange={(event) => setRepeatAfterSave(event.target.checked)}
                  />
                  <span>
                    Al terminar, crear otro parecido
                    <br />
                    <small>Se conserva la estructura; revisarás los datos del nuevo proyecto.</small>
                  </span>
                </label>
              )}
            </div>
          )}

          {editorOpen && <InlineNotice tone="success">{notice}</InlineNotice>}
          <InlineNotice>{error}</InlineNotice>
          <InlineNotice tone="hint">{draftWarning}</InlineNotice>
          <WizardFooter
            step={step}
            totalSteps={stepTitles.length}
            busy={busy}
            onBack={() => {
              setError(null);
              setStep((current) => current - 1);
            }}
            onSaveDraft={closeEditor}
            onNext={nextStep}
            submitLabel={editing ? "Sí, guardar cambios" : "Sí, crear contrato"}
          />
        </form>
      </AccessibleModal>
      <AccessibleModal
        open={paymentEditor !== null}
        onClose={closePaymentEditor}
        closeDisabled={paymentSaving}
        dialogClassName="workflow-editor"
        labelledBy="payment-editor-title"
      >
        {paymentEditor && (
          <form
            className="editor-form"
            onSubmit={(event) => {
              event.preventDefault();
              void savePaymentEditor();
            }}
          >
            <div className="editor-heading">
              <div>
                <p className="eyebrow">{paymentEditor.mode === "record" ? "REGISTRAR PAGO" : "EDITAR CUOTA"}</p>
                <h2 id="payment-editor-title">{paymentEditor.payment.concept}</h2>
              </div>
              <button
                className="close-button"
                type="button"
                aria-label="Cerrar"
                disabled={paymentSaving}
                onClick={closePaymentEditor}
              >
                ×
              </button>
            </div>
            {paymentEditor.mode === "record" ? (
              <div className="wizard-content">
                <p>
                  Confirma el pago de{" "}
                  <b>{formatMoney(paymentEditor.payment.amount_minor, paymentEditor.payment.currency, 2)}</b> y deja el
                  soporte registrado para el estado de cuenta.
                </p>
                <div className="editor-grid">
                  <label>
                    Fecha de pago *
                    <input
                      type="date"
                      required
                      max={todayIso}
                      value={recordDraft.paidAt}
                      onChange={(event) => setRecordDraft((current) => ({ ...current, paidAt: event.target.value }))}
                    />
                  </label>
                  <label>
                    Método
                    <select
                      value={recordDraft.method}
                      onChange={(event) => setRecordDraft((current) => ({ ...current, method: event.target.value }))}
                    >
                      <option value="">Sin especificar</option>
                      {paymentMethods.map((method) => (
                        <option value={method} key={method}>
                          {method}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field-wide">
                    Referencia o comprobante <small>Opcional — número de transferencia, recibo, etc.</small>
                    <input
                      maxLength={240}
                      value={recordDraft.reference}
                      onChange={(event) => setRecordDraft((current) => ({ ...current, reference: event.target.value }))}
                      placeholder="Ej. Transferencia 004512"
                    />
                  </label>
                  <label className="field-wide">
                    Notas <small>Opcional</small>
                    <textarea
                      rows={3}
                      maxLength={2000}
                      value={recordDraft.notes}
                      onChange={(event) => setRecordDraft((current) => ({ ...current, notes: event.target.value }))}
                    />
                  </label>
                </div>
                <p className="inline-hint">
                  Después podrás adjuntar el comprobante como archivo privado desde «Comprobantes».
                </p>
              </div>
            ) : (
              <div className="wizard-content">
                <p>Corrige el concepto, el valor o la fecha de vencimiento. Las demás cuotas no cambian.</p>
                <div className="editor-grid">
                  <label className="field-wide">
                    Concepto *
                    <input
                      required
                      maxLength={240}
                      value={installmentDraft.concept}
                      onChange={(event) =>
                        setInstallmentDraft((current) => ({ ...current, concept: event.target.value }))
                      }
                    />
                  </label>
                  <label>
                    Valor *
                    <input
                      required
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={installmentDraft.amount}
                      onChange={(event) =>
                        setInstallmentDraft((current) => ({ ...current, amount: event.target.value }))
                      }
                    />
                  </label>
                  <label>
                    Vencimiento *
                    <input
                      type="date"
                      required
                      value={installmentDraft.dueDate}
                      onChange={(event) =>
                        setInstallmentDraft((current) => ({ ...current, dueDate: event.target.value }))
                      }
                    />
                  </label>
                </div>
              </div>
            )}
            <InlineNotice>{error}</InlineNotice>
            <div className="wizard-footer">
              <button type="button" className="secondary-button" disabled={paymentSaving} onClick={closePaymentEditor}>
                Cancelar
              </button>
              <button type="submit" className="primary-button" disabled={paymentSaving}>
                {paymentSaving
                  ? "Guardando…"
                  : paymentEditor.mode === "record"
                    ? "Sí, registrar pago"
                    : "Sí, guardar cuota"}
              </button>
            </div>
          </form>
        )}
      </AccessibleModal>
      <AccessibleModal
        open={linkEditor !== null}
        onClose={closeLinkEditor}
        closeDisabled={linkSaving}
        dialogClassName="workflow-editor"
        labelledBy="payment-link-editor-title"
      >
        {linkEditor && (
          <form
            className="editor-form"
            onSubmit={(event) => {
              event.preventDefault();
              void savePaymentLink();
            }}
          >
            <div className="editor-heading">
              <div>
                <p className="eyebrow">LINK DE COBRO</p>
                <h2 id="payment-link-editor-title">{linkEditor.payment.concept}</h2>
              </div>
              <button
                className="close-button"
                type="button"
                aria-label="Cerrar"
                disabled={linkSaving}
                onClick={closeLinkEditor}
              >
                ×
              </button>
            </div>
            <div className="wizard-content">
              <p>
                {linkEditor.provider === "Nequi"
                  ? "Pega tu link de cobro de Nequi. El dinero llegará a tu cuenta Nequi."
                  : linkEditor.provider === "Mercado Pago"
                    ? "Pega tu link de cobro de Mercado Pago. Lo creas en tu app MP (Cobrar > Link de pago), sin API. El dinero llegará a tu cuenta."
                    : "Pega el link de pago para esta cuota (Mercado Pago, Nequi, Wompi, etc.). Deja vacío para quitarlo."}
              </p>
              <label className="field-wide">
                Link de pago <small>Debe empezar por https://</small>
                <input
                  type="url"
                  inputMode="url"
                  value={linkEditor.value}
                  onChange={(event) =>
                    setLinkEditor((current) => (current ? { ...current, value: event.target.value } : current))
                  }
                  placeholder="https://link.mercadopago.com.co/…"
                />
              </label>
            </div>
            <InlineNotice>{error}</InlineNotice>
            <div className="wizard-footer">
              <button type="button" className="secondary-button" disabled={linkSaving} onClick={closeLinkEditor}>
                Cancelar
              </button>
              <button type="submit" className="primary-button" disabled={linkSaving}>
                {linkSaving ? "Guardando…" : "Guardar link"}
              </button>
            </div>
          </form>
        )}
      </AccessibleModal>
      {confirmDialog}
    </div>
  );
}
