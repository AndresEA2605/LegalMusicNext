"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { downloadCsv } from "../lib/csv-export";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { isRecord, isString, useWorkflowDraft } from "../lib/workflow-draft";
import { consumeCreateIntent } from "../lib/navigation-intent";
import { useDebouncedValue } from "../lib/use-debounced-value";
import { GuidedProgress } from "./guided-progress";
import { RoleChoices, SelectOrCustom } from "./form-choice-fields";
import { LoadingState } from "./loading-state";
import { useStudio } from "./studio-context";
import { WorksExcelImport } from "./works-excel-import";
import { AccessibleModal, useConfirmDialog } from "./accessible-modal";
import { InlineNotice, WorkflowToolbar, WizardFooter } from "./workflow-controls";
import { EmptyState } from "./status-pill";

type Person = {
  id: string;
  display_name: string;
  person_type: string;
  roles: string[];
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  whatsapp_same_as_phone: boolean;
  city: string | null;
  company_name: string | null;
  notes: string | null;
  address: string | null;
  postal_code: string | null;
  birth_date: string | null;
  country_code: string | null;
  record_label: string | null;
  discography_category: string | null;
  soundexchange_id: string | null;
  pro: string | null;
  pro_ipi: string | null;
  publisher: string | null;
  publisher_ipi: string | null;
  document_id: string | null;
  tax_id: string | null;
  legal_representative: string | null;
  works_count: number;
  contracts_count: number;
  events_count: number;
  created_at: string;
};

type PeopleDirectorySummary = {
  people: number;
  with_works: number;
  with_contracts: number;
  new_this_month: number;
};

type PeopleDirectoryPayload = {
  items: Person[];
  total: number;
  summary: PeopleDirectorySummary;
};

type PeopleSort = "name" | "recent" | "works";
type PeopleView = "grid" | "list";

function directoryLetter(name: string) {
  const first = name
    .trim()
    .charAt(0)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  return /[A-Z]/.test(first) ? first : "#";
}

function parsePeopleDirectory(value: unknown): PeopleDirectoryPayload {
  if (!isRecord(value) || !Array.isArray(value.items)) {
    throw new Error("Supabase devolvió el directorio con formato inválido.");
  }
  const summary = isRecord(value.summary) ? value.summary : {};
  const number = (candidate: unknown) => (typeof candidate === "number" && Number.isFinite(candidate) ? candidate : 0);
  return {
    items: value.items as Person[],
    total: number(value.total),
    summary: {
      people: number(summary.people),
      with_works: number(summary.with_works),
      with_contracts: number(summary.with_contracts),
      new_this_month: number(summary.new_this_month),
    },
  };
}

type PersonDraft = Omit<Person, "id" | "works_count" | "contracts_count" | "events_count" | "created_at">;
const personTypeChoices = [
  { value: "individual", label: "Persona", description: "Artista o profesional", symbol: "◉" },
  { value: "band", label: "Banda", description: "Proyecto musical", symbol: "♫" },
  { value: "company", label: "Empresa", description: "Sello, editorial o cliente", symbol: "▦" },
  { value: "other", label: "Otro", description: "Otro tipo de contacto", symbol: "✦" },
] as const;
function PersonTypeChoices({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <fieldset className="person-type-field field-wide">
      <legend>¿Qué tipo de contacto es?</legend>
      <div className="person-type-choices" role="radiogroup" aria-label="Tipo de contacto">
        {personTypeChoices.map((choice) => (
          <label
            className={`person-type-choice ${value === choice.value ? "person-type-choice-selected" : ""}`}
            key={choice.value}
          >
            <input
              type="radio"
              name="person-type"
              value={choice.value}
              checked={value === choice.value}
              onChange={() => onChange(choice.value)}
            />
            <span className="person-type-symbol" aria-hidden="true">
              {choice.symbol}
            </span>
            <span>
              <b>{choice.label}</b>
              <small>{choice.description}</small>
            </span>
            <span className="person-type-check" aria-hidden="true">
              {value === choice.value ? "✓" : ""}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
const emptyDraft: PersonDraft = {
  display_name: "",
  person_type: "individual",
  roles: [],
  email: "",
  phone: "",
  whatsapp: "",
  whatsapp_same_as_phone: true,
  city: "",
  company_name: "",
  notes: "",
  address: "",
  postal_code: "",
  birth_date: "",
  country_code: "CO",
  record_label: "",
  discography_category: "",
  soundexchange_id: "",
  pro: "",
  pro_ipi: "",
  publisher: "",
  publisher_ipi: "",
  document_id: "",
  tax_id: "",
  legal_representative: "",
};
const pageSize = 20;
const personSteps = ["Perfil", "Contacto", "Profesional", "Revisar"];
const personStepDescriptions = [
  "Nombre, tipo de contacto (persona, empresa o banda) y roles en la industria.",
  "Correo, teléfono con indicativo y ubicación (todos opcionales).",
  "Datos opcionales para regalías, sociedades de gestión (PRO) y documentos fiscales.",
  "Revisa la ficha completa antes de guardar el contacto en tu directorio.",
];
const personRoles = [
  "Artista",
  "Compositor/a",
  "Autor/a",
  "Intérprete",
  "Músico/a",
  "Músico/a de sesión",
  "Productor/a musical",
  "Productor/a ejecutivo/a",
  "Arreglista",
  "Beatmaker",
  "DJ",
  "Ingeniero/a de grabación",
  "Ingeniero/a de mezcla",
  "Ingeniero/a de masterización",
  "Diseñador/a de sonido",
  "Fotógrafo/a",
  "Videógrafo/a",
  "Director/a audiovisual",
  "Director/a de fotografía",
  "Editor/a de video",
  "Diseñador/a gráfico/a",
  "Director/a de arte",
  "Ilustrador/a",
  "Estilista",
  "Maquillador/a",
  "Coreógrafo/a",
  "Manager",
  "Booking",
  "Agente",
  "Promotor/a",
  "Marketing",
  "Prensa y comunicaciones",
  "Abogado/a",
  "Contador/a",
  "Editorial musical",
  "Sello discográfico",
  "Distribuidor/a",
  "Supervisor/a musical",
];
const discographyCategories = ["Sencillo", "EP", "Álbum", "Mixtape", "Compilación", "Álbum en vivo", "Banda sonora"];
const performingRightsOrganizations = [
  "SAYCO",
  "ACINPRO",
  "ASCAP",
  "BMI",
  "SESAC",
  "SOCAN",
  "PRS",
  "SGAE",
  "SACM",
  "SADAIC",
  "SCD",
  "APDAYC",
  "AGADU",
];
type PersonWorkflowDraft = { draft: PersonDraft; step: number };
const dialingCodes = [
  ["CO", "Colombia", "+57"],
  ["US", "Estados Unidos", "+1"],
  ["CA", "Canadá", "+1"],
  ["MX", "México", "+52"],
  ["AR", "Argentina", "+54"],
  ["BO", "Bolivia", "+591"],
  ["BR", "Brasil", "+55"],
  ["CL", "Chile", "+56"],
  ["CR", "Costa Rica", "+506"],
  ["CU", "Cuba", "+53"],
  ["DO", "República Dominicana", "+1"],
  ["EC", "Ecuador", "+593"],
  ["SV", "El Salvador", "+503"],
  ["ES", "España", "+34"],
  ["GT", "Guatemala", "+502"],
  ["HN", "Honduras", "+504"],
  ["NI", "Nicaragua", "+505"],
  ["PA", "Panamá", "+507"],
  ["PY", "Paraguay", "+595"],
  ["PE", "Perú", "+51"],
  ["PR", "Puerto Rico", "+1"],
  ["PT", "Portugal", "+351"],
  ["GB", "Reino Unido", "+44"],
  ["UY", "Uruguay", "+598"],
  ["VE", "Venezuela", "+58"],
] as const;
const callingCodeOptions = [...new Set(dialingCodes.map(([, , callingCode]) => callingCode))];

function callingCodeFor(value: string | null) {
  const digits = (value ?? "").replace(/\D/g, "");
  const match = [...callingCodeOptions]
    .sort((a, b) => b.length - a.length)
    .find((callingCode) => digits.startsWith(callingCode.slice(1)));
  return match ?? "+57";
}

function callingCodeLabel(value: string) {
  const countries = dialingCodes.filter(([, , callingCode]) => callingCode === value).map(([, country]) => country);
  return `${countries.join(" / ")} (${value})`;
}

function nationalNumber(value: string | null, callingCode: string) {
  const digits = (value ?? "").replace(/\D/g, "");
  const prefix = callingCode.replace(/\D/g, "");
  return digits.startsWith(prefix) ? digits.slice(prefix.length) : digits;
}

function internationalNumber(callingCode: string, value: string) {
  const digits = value.replace(/\D/g, "");
  return digits ? `${callingCode}${digits}` : "";
}

function samePhoneNumber(first: string, second: string) {
  const firstDigits = first.replace(/\D/g, "");
  return firstDigits.length > 0 && firstDigits === second.replace(/\D/g, "");
}

function isPersonWorkflowDraft(value: unknown): value is PersonWorkflowDraft {
  if (
    !isRecord(value) ||
    !isRecord(value.draft) ||
    !Number.isInteger(value.step) ||
    Number(value.step) < 0 ||
    Number(value.step) >= personSteps.length
  )
    return false;
  const draft = value.draft;
  return (
    isString(draft.display_name) &&
    isString(draft.person_type) &&
    Array.isArray(draft.roles) &&
    draft.roles.every(isString) &&
    ["email", "phone", "whatsapp", "city", "company_name", "notes"].every((key) => isString(draft[key])) &&
    [
      "address",
      "postal_code",
      "birth_date",
      "country_code",
      "record_label",
      "discography_category",
      "soundexchange_id",
      "pro",
      "pro_ipi",
      "publisher",
      "publisher_ipi",
      "document_id",
      "tax_id",
      "legal_representative",
    ].every((key) => draft[key] === undefined || isString(draft[key])) &&
    (draft.whatsapp_same_as_phone === undefined || typeof draft.whatsapp_same_as_phone === "boolean")
  );
}

function isEmptyPersonDraft(value: PersonWorkflowDraft) {
  return (
    value.step === 0 &&
    !value.draft.display_name &&
    value.draft.roles.length === 0 &&
    !value.draft.email &&
    !value.draft.phone &&
    !value.draft.address &&
    !value.draft.postal_code &&
    !value.draft.birth_date &&
    !value.draft.record_label &&
    !value.draft.discography_category &&
    !value.draft.soundexchange_id &&
    !value.draft.pro &&
    !value.draft.pro_ipi &&
    !value.draft.publisher &&
    !value.draft.publisher_ipi &&
    !value.draft.document_id &&
    !value.draft.tax_id &&
    !value.draft.legal_representative &&
    !value.draft.whatsapp &&
    !value.draft.city &&
    !value.draft.company_name &&
    !value.draft.notes
  );
}

export function PeopleWorkflow() {
  const { activeStudio, userId } = useStudio();
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  const canManagePeople = Boolean(activeStudio && ["owner", "admin", "production"].includes(activeStudio.role));
  const canDeletePeople = Boolean(activeStudio && ["owner", "admin"].includes(activeStudio.role));
  const [people, setPeople] = useState<Person[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<PeopleDirectorySummary>({
    people: 0,
    with_works: 0,
    with_contracts: 0,
    new_this_month: 0,
  });
  const loadRequestId = useRef(0);
  const loadAbort = useRef<AbortController | null>(null);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim(), 250);
  const [typeFilter, setTypeFilter] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [sort, setSort] = useState<PeopleSort>("name");
  const [view, setView] = useState<PeopleView>("grid");
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);
  const [editing, setEditing] = useState<Person | null>(null);
  const [draft, setDraft] = useState<PersonDraft>(emptyDraft);
  const [phoneCallingCode, setPhoneCallingCode] = useState("+57");
  const [whatsappCallingCode, setWhatsappCallingCode] = useState("+57");
  const [step, setStep] = useState(0);
  const stepChangedAt = useRef(0);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState<Person | null>(null);
  const workflowDraft = { draft, step };
  const { warning: draftWarning, clear: clearDraft } = useWorkflowDraft({
    key: activeStudio && userId && !editing ? `legalmusic-wizard-v1:people:${userId}:${activeStudio.id}` : null,
    value: workflowDraft,
    restore: (saved) => {
      const restored = { ...emptyDraft, ...saved.draft };
      if (saved.draft.whatsapp_same_as_phone === undefined) {
        restored.whatsapp_same_as_phone = Boolean(
          restored.whatsapp && samePhoneNumber(restored.phone ?? "", restored.whatsapp),
        );
      }
      setDraft(restored);
      setPhoneCallingCode(callingCodeFor(restored.phone));
      setWhatsappCallingCode(callingCodeFor(restored.whatsapp || restored.phone));
      setStep(saved.step);
    },
    reset: () => {
      setDraft(emptyDraft);
      setPhoneCallingCode("+57");
      setWhatsappCallingCode("+57");
      setStep(0);
    },
    isValid: isPersonWorkflowDraft,
    isEmpty: isEmptyPersonDraft,
  });

  useEffect(() => {
    setPage(0);
  }, [debouncedSearch, typeFilter, roleFilter, sort]);

  useEffect(() => {
    setSelected(null);
    setEditorOpen(false);
    setExcelOpen(false);
    setEditing(null);
  }, [activeStudio?.id]);

  const loadPeople = useCallback(async () => {
    if (!activeStudio) return;
    loadAbort.current?.abort();
    const controller = new AbortController();
    loadAbort.current = controller;
    const requestId = ++loadRequestId.current;
    setLoading(true);
    setError(null);
    try {
      const { data, error: queryError } = await createClient()
        .rpc("get_people_directory", {
          p_studio_id: activeStudio.id,
          p_search: debouncedSearch,
          p_person_type: typeFilter,
          p_role: roleFilter,
          p_sort: sort,
          p_limit: pageSize,
          p_offset: page * pageSize,
        })
        .abortSignal(controller.signal);
      if (queryError) throw queryError;
      if (requestId !== loadRequestId.current) return;
      const result = parsePeopleDirectory(data);
      setPeople(result.items);
      setTotal(result.total);
      setSummary(result.summary);
    } catch (loadError) {
      if (controller.signal.aborted || requestId !== loadRequestId.current) return;
      setError(errorMessage(loadError, "No se pudieron cargar las personas."));
      setPeople([]);
      setTotal(0);
    } finally {
      if (requestId === loadRequestId.current) setLoading(false);
    }
  }, [activeStudio, page, debouncedSearch, typeFilter, roleFilter, sort]);

  useEffect(() => {
    void loadPeople();
    return () => loadAbort.current?.abort();
  }, [loadPeople]);

  function startCreate() {
    setEditing(null);
    setPhoneCallingCode("+57");
    setWhatsappCallingCode("+57");
    setDraft(emptyDraft);
    setStep(0);
    setError(null);
    setNotice(null);
    setEditorOpen(true);
  }

  useEffect(() => {
    if (canManagePeople && consumeCreateIntent()) {
      startCreate();
    }
  }, [canManagePeople]);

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
      whatsapp_same_as_phone: person.whatsapp_same_as_phone,
      city: person.city ?? "",
      company_name: person.company_name ?? "",
      notes: person.notes ?? "",
      address: person.address ?? "",
      postal_code: person.postal_code ?? "",
      birth_date: person.birth_date ?? "",
      country_code: person.country_code ?? "CO",
      record_label: person.record_label ?? "",
      discography_category: person.discography_category ?? "",
      soundexchange_id: person.soundexchange_id ?? "",
      pro: person.pro ?? "",
      pro_ipi: person.pro_ipi ?? "",
      publisher: person.publisher ?? "",
      publisher_ipi: person.publisher_ipi ?? "",
      document_id: person.document_id ?? "",
      tax_id: person.tax_id ?? "",
      legal_representative: person.legal_representative ?? "",
    });
    setPhoneCallingCode(callingCodeFor(person.phone));
    setWhatsappCallingCode(callingCodeFor(person.whatsapp ?? person.phone));
    setError(null);
    setNotice(null);
    setEditorOpen(true);
  }

  function exportPeopleCsv() {
    downloadCsv(
      `personas-${activeStudio?.name ?? "studio"}.csv`,
      [
        "Nombre",
        "Tipo",
        "Roles",
        "Email",
        "Teléfono",
        "WhatsApp",
        "Ciudad",
        "Empresa",
        "Sello",
        "PRO",
        "IPI PRO",
        "Publisher",
        "Documento",
        "NIT/Tax ID",
        "Obras",
        "Contratos",
        "Eventos",
        "Notas",
      ],
      people.map((p) => [
        p.display_name,
        p.person_type,
        (p.roles || []).join(", "),
        p.email ?? "",
        p.phone ?? "",
        p.whatsapp ?? "",
        p.city ?? "",
        p.company_name ?? "",
        p.record_label ?? "",
        p.pro ?? "",
        p.pro_ipi ?? "",
        p.publisher ?? "",
        p.document_id ?? "",
        p.tax_id ?? "",
        p.works_count,
        p.contracts_count,
        p.events_count,
        p.notes ?? "",
      ]),
    );
  }

  async function savePerson(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === personSteps.length - 1 && Date.now() - stepChangedAt.current < 500) return;
    if (step < personSteps.length - 1) {
      const stepError = validateStep(step);
      if (stepError) {
        setError(stepError);
        return;
      }
      setError(null);
      stepChangedAt.current = Date.now();
      setStep((current) => current + 1);
      return;
    }
    const invalidStep = [0, 1].find((index) => validateStep(index) !== null);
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
      display_name: draft.display_name.trim(),
      person_type: draft.person_type,
      roles: draft.roles,
      email: draft.email?.trim() || null,
      phone: internationalNumber(phoneCallingCode, nationalNumber(draft.phone, phoneCallingCode)) || null,
      whatsapp: draft.whatsapp_same_as_phone
        ? null
        : internationalNumber(whatsappCallingCode, nationalNumber(draft.whatsapp, whatsappCallingCode)) || null,
      whatsapp_same_as_phone: draft.whatsapp_same_as_phone,
      city: draft.city?.trim() || null,
      country_code: draft.country_code || null,
      company_name: draft.company_name?.trim() || null,
      notes: draft.notes?.trim() || null,
      address: draft.address?.trim() || null,
      postal_code: draft.postal_code?.trim() || null,
      birth_date: draft.birth_date || null,
      record_label: draft.record_label?.trim() || null,
      discography_category: draft.discography_category?.trim() || null,
      soundexchange_id: draft.soundexchange_id?.trim() || null,
      pro: draft.pro?.trim() || null,
      pro_ipi: draft.pro_ipi?.trim() || null,
      publisher: draft.publisher?.trim() || null,
      publisher_ipi: draft.publisher_ipi?.trim() || null,
      document_id: draft.document_id?.trim() || null,
      tax_id: draft.tax_id?.trim() || null,
      legal_representative: draft.legal_representative?.trim() || null,
    };
    try {
      const supabase = createClient();
      const result = editing
        ? await supabase
            .from("people")
            .update(payload)
            .eq("id", editing.id)
            .eq("studio_id", activeStudio.id)
            .select("id")
            .single()
        : await supabase
            .from("people")
            .insert({ ...payload, studio_id: activeStudio.id, created_by: userId })
            .select("id")
            .single();
      if (result.error) throw result.error;
      setEditorOpen(false);
      if (!editing) {
        clearDraft();
        setDraft(emptyDraft);
        setStep(0);
      }
      setNotice(editing ? "Persona actualizada." : "Persona creada.");
      if (page > 0) {
        setPage(0);
      } else {
        await loadPeople();
      }
    } catch (saveError) {
      setError(errorMessage(saveError, "No se pudo guardar la persona."));
    } finally {
      setBusy(false);
    }
  }

  async function deletePerson(person: Person) {
    if (!activeStudio) return;
    setError(null);
    setNotice(null);
    try {
      const contractCount = person.contracts_count;
      const eventCount = person.events_count;
      const workCount = person.works_count;

      if (contractCount > 0 || eventCount > 0) {
        const blocking: string[] = [];
        if (contractCount > 0) blocking.push(`${contractCount} ${contractCount === 1 ? "contrato" : "contratos"}`);
        if (eventCount > 0) blocking.push(`${eventCount} ${eventCount === 1 ? "evento" : "eventos"}`);
        setError(
          `No se puede eliminar a ${person.display_name} porque está vinculado a ${blocking.join(" y ")}. Quítalo de esos registros primero.`,
        );
        return;
      }

      const confirmMessage =
        workCount > 0
          ? `${person.display_name} está vinculado a ${workCount} ${workCount === 1 ? "obra" : "obras"}. Si lo eliminas, se quitará su crédito de esas obras. ¿Deseas eliminarlo?`
          : `¿Eliminar a ${person.display_name}? Esta acción no se puede deshacer.`;
      const confirmed = await requestConfirm({
        title: "Eliminar persona",
        description: confirmMessage,
        confirmLabel: "Eliminar",
        tone: "danger",
      });
      if (!confirmed) return;

      if (workCount > 0) {
        const { error: unlinkError } = await createClient()
          .from("work_participants")
          .delete()
          .eq("studio_id", activeStudio.id)
          .eq("person_id", person.id);
        if (unlinkError) throw unlinkError;
      }

      const { error: deleteError } = await createClient()
        .from("people")
        .delete()
        .eq("id", person.id)
        .eq("studio_id", activeStudio.id);
      if (deleteError) throw deleteError;
      setSelected(null);
      setNotice(
        workCount > 0
          ? `Persona eliminada (se desvinculó de ${workCount} ${workCount === 1 ? "obra" : "obras"}).`
          : "Persona eliminada.",
      );
      if (people.length === 1 && page > 0) {
        setPage((current) => current - 1);
      } else {
        await loadPeople();
      }
    } catch (deleteError) {
      const code =
        typeof deleteError === "object" && deleteError !== null && "code" in deleteError
          ? String((deleteError as Record<string, unknown>).code)
          : "";
      if (code === "23503") {
        setError(
          `No se puede eliminar a ${person.display_name} porque aún está vinculado a contratos, eventos u obras del estudio.`,
        );
      } else {
        setError(errorMessage(deleteError, "No se pudo eliminar la persona."));
      }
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
    if (currentStep === 1 && draft.phone && nationalNumber(draft.phone, phoneCallingCode).length < 7) {
      return "El teléfono debe tener al menos 7 dígitos además del indicativo.";
    }
    if (
      currentStep === 1 &&
      !draft.whatsapp_same_as_phone &&
      draft.whatsapp &&
      nationalNumber(draft.whatsapp, whatsappCallingCode).length < 7
    ) {
      return "El WhatsApp debe tener al menos 7 dígitos además del indicativo.";
    }
    if (
      currentStep === 1 &&
      !draft.whatsapp_same_as_phone &&
      draft.phone &&
      draft.whatsapp &&
      samePhoneNumber(draft.phone, draft.whatsapp)
    ) {
      return "Los dos números son iguales. Activa «WhatsApp es el mismo teléfono» para no repetirlo.";
    }
    return null;
  }

  function editSection(index: number) {
    setError(null);
    setStep(index);
  }

  const roleLabel = draft.roles.length > 0 ? draft.roles.join(", ") : "Sin roles definidos";
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const hasFilters = Boolean(search.trim() || typeFilter || roleFilter);
  const groupedByName = view === "grid" && sort === "name";
  const groups = useMemo(() => {
    const buckets = new Map<string, Person[]>();
    for (const person of people) {
      const letter = directoryLetter(person.display_name);
      const bucket = buckets.get(letter);
      if (bucket) bucket.push(person);
      else buckets.set(letter, [person]);
    }
    return [...buckets.entries()].sort(([left], [right]) => {
      if (left === right) return 0;
      if (left === "#") return 1;
      if (right === "#") return -1;
      return left.localeCompare(right, "es");
    });
  }, [people]);

  function typeLabel(value: string) {
    return value === "individual" ? "Persona" : value === "company" ? "Empresa" : value === "band" ? "Banda" : "Otro";
  }

  function activityLabel(person: Person) {
    return [
      `${person.works_count} ${person.works_count === 1 ? "obra" : "obras"}`,
      `${person.contracts_count} ${person.contracts_count === 1 ? "contrato" : "contratos"}`,
      `${person.events_count} ${person.events_count === 1 ? "evento" : "eventos"}`,
    ].join(" · ");
  }

  function activityChips(person: Person) {
    return (
      <span className="people-card-stats" aria-label={activityLabel(person)}>
        <small className={person.works_count === 0 ? "is-empty" : ""} title="Obras">
          <span aria-hidden="true">♫</span> {person.works_count}
        </small>
        <small className={person.contracts_count === 0 ? "is-empty" : ""} title="Contratos">
          <span aria-hidden="true">▤</span> {person.contracts_count}
        </small>
        <small className={person.events_count === 0 ? "is-empty" : ""} title="Eventos">
          <span aria-hidden="true">▦</span> {person.events_count}
        </small>
      </span>
    );
  }

  function renderPersonDetail(person: Person) {
    const countryLabel = person.country_code
      ? (dialingCodes.find(([code]) => code === person.country_code)?.[1] ?? person.country_code)
      : null;
    const hasContact = Boolean(
      person.email ||
      person.phone ||
      person.whatsapp ||
      person.whatsapp_same_as_phone ||
      person.address ||
      person.city ||
      countryLabel ||
      person.postal_code,
    );
    const hasMusicRights = Boolean(
      person.record_label ||
      person.discography_category ||
      person.soundexchange_id ||
      person.pro ||
      person.pro_ipi ||
      person.publisher ||
      person.publisher_ipi,
    );
    const hasLegal = Boolean(person.document_id || person.tax_id || person.legal_representative || person.birth_date);

    return (
      <div className="record-detail person-detail-panel">
        <div className="person-detail-header">
          <span className="person-detail-activity">{activityLabel(person)}</span>
          {person.roles.length > 0 && (
            <div className="person-detail-roles">
              {person.roles.map((role) => (
                <span key={role}>{role}</span>
              ))}
            </div>
          )}
        </div>

        <div className="person-detail-grid">
          {hasContact && (
            <section className="person-detail-card">
              <h4>Contacto y ubicación</h4>
              {person.email && (
                <p>
                  <span>Correo</span>
                  <b>{person.email}</b>
                </p>
              )}
              {person.phone && (
                <p>
                  <span>Teléfono</span>
                  <b>{person.phone}</b>
                </p>
              )}
              {person.whatsapp_same_as_phone ? (
                <p>
                  <span>WhatsApp</span>
                  <b>Igual al teléfono{person.phone ? ` (${person.phone})` : ""}</b>
                </p>
              ) : (
                person.whatsapp && (
                  <p>
                    <span>WhatsApp</span>
                    <b>{person.whatsapp}</b>
                  </p>
                )
              )}
              {(person.city || countryLabel) && (
                <p>
                  <span>Ubicación</span>
                  <b>{[person.city, countryLabel].filter(Boolean).join(", ")}</b>
                </p>
              )}
              {person.address && (
                <p>
                  <span>Dirección</span>
                  <b>{person.address}</b>
                </p>
              )}
              {person.postal_code && (
                <p>
                  <span>Código postal</span>
                  <b>{person.postal_code}</b>
                </p>
              )}
            </section>
          )}

          {hasMusicRights && (
            <section className="person-detail-card">
              <h4>Perfil musical y derechos</h4>
              {person.record_label && (
                <p>
                  <span>Sello</span>
                  <b>{person.record_label}</b>
                </p>
              )}
              {person.discography_category && (
                <p>
                  <span>Categoría</span>
                  <b>{person.discography_category}</b>
                </p>
              )}
              {person.pro && (
                <p>
                  <span>PRO</span>
                  <b>{[person.pro, person.pro_ipi ? `IPI ${person.pro_ipi}` : null].filter(Boolean).join(" · ")}</b>
                </p>
              )}
              {person.publisher && (
                <p>
                  <span>Editorial</span>
                  <b>
                    {[person.publisher, person.publisher_ipi ? `IPI ${person.publisher_ipi}` : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </b>
                </p>
              )}
              {person.soundexchange_id && (
                <p>
                  <span>SoundExchange ID</span>
                  <b>{person.soundexchange_id}</b>
                </p>
              )}
            </section>
          )}

          {hasLegal && (
            <section className="person-detail-card">
              <h4>Datos legales</h4>
              {person.document_id && (
                <p>
                  <span>Documento</span>
                  <b>{person.document_id}</b>
                </p>
              )}
              {person.tax_id && (
                <p>
                  <span>NIT / Tax ID</span>
                  <b>{person.tax_id}</b>
                </p>
              )}
              {person.legal_representative && (
                <p>
                  <span>Representante</span>
                  <b>{person.legal_representative}</b>
                </p>
              )}
              {person.birth_date && (
                <p>
                  <span>Nacimiento</span>
                  <b>{person.birth_date}</b>
                </p>
              )}
            </section>
          )}
        </div>

        {person.notes && (
          <div className="person-detail-notes">
            <span>Notas</span>
            <p>{person.notes}</p>
          </div>
        )}
        {(canManagePeople || canDeletePeople) && (
          <div className="record-actions">
            {canManagePeople && (
              <button type="button" className="secondary-button" onClick={() => startEdit(person)}>
                Editar
              </button>
            )}
            {canDeletePeople && (
              <button type="button" className="danger-button" onClick={() => void deletePerson(person)}>
                Eliminar
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  function renderPersonCard(person: Person) {
    return (
      <article
        className={`people-directory-card ${selected?.id === person.id ? "record-selected" : ""}`}
        key={person.id}
      >
        <button
          type="button"
          className="record-main people-card-main"
          onClick={() => setSelected(selected?.id === person.id ? null : person)}
          aria-expanded={selected?.id === person.id}
        >
          <span className="record-avatar" aria-hidden="true">
            {person.display_name.trim().charAt(0).toUpperCase()}
          </span>
          <span className="record-copy">
            <b>{person.display_name}</b>
            <small>{person.company_name || person.city || "Sin organización ni ciudad"}</small>
          </span>
          <span className="record-chevron" aria-hidden="true">
            {selected?.id === person.id ? "▴" : "▾"}
          </span>
          <span className="people-card-meta">
            <span className="record-type">{typeLabel(person.person_type)}</span>
            <span className="record-contact">{person.email || person.phone || "Sin contacto"}</span>
          </span>
          {person.roles.length > 0 && (
            <span className="people-card-roles">
              {person.roles.slice(0, 2).map((role) => (
                <small key={role}>{role}</small>
              ))}
              {person.roles.length > 2 && <small>+{person.roles.length - 2}</small>}
            </span>
          )}
          {activityChips(person)}
        </button>
        {selected?.id === person.id && renderPersonDetail(person)}
      </article>
    );
  }

  function renderPersonRow(person: Person) {
    return (
      <article className={`record-row ${selected?.id === person.id ? "record-selected" : ""}`} key={person.id}>
        <button
          type="button"
          className="record-main people-list-main"
          onClick={() => setSelected(selected?.id === person.id ? null : person)}
          aria-expanded={selected?.id === person.id}
        >
          <span className="record-avatar" aria-hidden="true">
            {person.display_name.trim().charAt(0).toUpperCase()}
          </span>
          <span className="record-copy">
            <b>{person.display_name}</b>
            <small>{person.company_name || person.email || person.city || "Sin organización"}</small>
          </span>
          <span className="record-type">{typeLabel(person.person_type)}</span>
          <span className="people-list-roles">
            {person.roles.slice(0, 2).map((role) => (
              <small key={role}>{role}</small>
            ))}
            {person.roles.length > 2 && <small>+{person.roles.length - 2}</small>}
          </span>
          {activityChips(person)}
          <span className="record-chevron" aria-hidden="true">
            {selected?.id === person.id ? "▴" : "▾"}
          </span>
        </button>
        {selected?.id === person.id && renderPersonDetail(person)}
      </article>
    );
  }

  return (
    <div className="content module-content">
      <div className="welcome-row">
        <div>
          <p className="eyebrow">DIRECTORIO DEL ESTUDIO</p>
          <h1>
            Personas<span className="period">.</span>
          </h1>
          <p className="subheading">
            Organiza artistas, colaboradores y equipos: busca, filtra y revisa su actividad sin perderte entre cientos
            de contactos.
          </p>
        </div>
        <div className="works-heading-actions">
          {canManagePeople && (
            <button className="secondary-button" type="button" onClick={() => setExcelOpen(true)}>
              <span aria-hidden="true">↑</span> Extraer desde Excel
            </button>
          )}
          <div className="quick-action-group">
            <button className="secondary-button" type="button" onClick={exportPeopleCsv} disabled={people.length === 0}>
              Exportar CSV
            </button>
            {canManagePeople && (
              <button className="primary-button" type="button" onClick={startCreate}>
                {editing || isEmptyPersonDraft(workflowDraft) ? "Agregar persona" : "Continuar borrador"}{" "}
                <span aria-hidden="true">{editing || isEmptyPersonDraft(workflowDraft) ? "+" : "…"}</span>
              </button>
            )}
          </div>
        </div>
      </div>
      {!loading && !error && (
        <section className="roster-stats" aria-label="Resumen del directorio">
          <article className="roster-stat">
            <span className="roster-stat-icon" aria-hidden="true">
              ◉
            </span>
            <div>
              <strong>{summary.people}</strong>
              <small>en el directorio</small>
            </div>
          </article>
          <article className="roster-stat">
            <span className="roster-stat-icon" aria-hidden="true">
              ♫
            </span>
            <div>
              <strong>{summary.with_works}</strong>
              <small>con obras</small>
            </div>
          </article>
          <article className="roster-stat">
            <span className="roster-stat-icon" aria-hidden="true">
              ▤
            </span>
            <div>
              <strong>{summary.with_contracts}</strong>
              <small>con contratos</small>
            </div>
          </article>
          <article className="roster-stat">
            <span className="roster-stat-icon" aria-hidden="true">
              ✦
            </span>
            <div>
              <strong>{summary.new_this_month}</strong>
              <small>nuevos este mes</small>
            </div>
          </article>
        </section>
      )}
      <section className="workflow-panel people-directory-panel" aria-label="Directorio de personas">
        <WorkflowToolbar
          className="roster-toolbar"
          search={search}
          onSearchChange={setSearch}
          searchLabel="Buscar personas"
          searchPlaceholder="Nombre, empresa o correo"
          filters={[
            {
              label: "Tipo",
              value: typeFilter,
              onChange: setTypeFilter,
              options: [
                { value: "", label: "Todos" },
                { value: "individual", label: "Persona" },
                { value: "company", label: "Empresa" },
                { value: "band", label: "Banda" },
                { value: "other", label: "Otro" },
              ],
            },
            {
              label: "Rol",
              value: roleFilter,
              onChange: setRoleFilter,
              options: [{ value: "", label: "Todos" }, ...personRoles.map((role) => ({ value: role, label: role }))],
            },
            {
              label: "Orden",
              value: sort,
              onChange: (value) => setSort(value as PeopleSort),
              options: [
                { value: "name", label: "Nombre (A–Z)" },
                { value: "recent", label: "Más recientes" },
                { value: "works", label: "Más obras" },
              ],
            },
          ]}
          view={{
            value: view,
            onChange: (value) => setView(value as PeopleView),
            ariaLabel: "Vista del directorio",
            options: [
              { value: "grid", icon: "▦", label: "Vista de tarjetas" },
              { value: "list", icon: "☰", label: "Vista de lista" },
            ],
          }}
          clearFilters={
            hasFilters
              ? () => {
                  setSearch("");
                  setTypeFilter("");
                  setRoleFilter("");
                  setPage(0);
                }
              : undefined
          }
          count={loading ? "Cargando..." : `${total} ${total === 1 ? "resultado" : "resultados"}`}
        />
        {!editorOpen && <InlineNotice>{error}</InlineNotice>}
        <InlineNotice tone="success">{notice}</InlineNotice>
        {loading ? (
          <LoadingState label="Cargando personas…" rows={4} />
        ) : people.length === 0 ? (
          <EmptyState
            icon="◉"
            title={hasFilters ? "No hay coincidencias" : "Tu directorio empieza aquí"}
            description={
              hasFilters
                ? "Prueba con otro nombre, rol o tipo de contacto."
                : "Agrega contactos para vincularlos con obras y contratos."
            }
            action={
              !hasFilters && canManagePeople ? (
                <button className="primary-button" type="button" onClick={startCreate}>
                  {editing || isEmptyPersonDraft(workflowDraft) ? "Agregar la primera persona" : "Continuar borrador"}
                </button>
              ) : undefined
            }
          />
        ) : view === "list" ? (
          <div className="record-list people-roster-list" aria-live="polite">
            {people.map(renderPersonRow)}
          </div>
        ) : groupedByName ? (
          <div className="roster-groups" aria-live="polite">
            {groups.map(([letter, group]) => (
              <section className="roster-group" key={letter} aria-label={`Contactos con ${letter}`}>
                <div className="roster-group-heading">
                  <span aria-hidden="true">{letter}</span>
                  <small>{group.length}</small>
                </div>
                <div className="people-directory-grid">{group.map(renderPersonCard)}</div>
              </section>
            ))}
          </div>
        ) : (
          <div className="people-directory-grid" aria-live="polite">
            {people.map(renderPersonCard)}
          </div>
        )}
        {totalPages > 1 && (
          <nav className="pagination" aria-label="Paginación de personas">
            <button
              className="secondary-button"
              type="button"
              disabled={page === 0 || loading}
              onClick={() => setPage((current) => current - 1)}
            >
              Anterior
            </button>
            <span>
              Página {page + 1} de {totalPages} · {total} contactos
            </span>
            <button
              className="secondary-button"
              type="button"
              disabled={page + 1 >= totalPages || loading}
              onClick={() => setPage((current) => current + 1)}
            >
              Siguiente
            </button>
          </nav>
        )}
      </section>

      <AccessibleModal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        closeDisabled={busy}
        dialogClassName="workflow-editor people-editor"
        labelledBy="person-editor-title"
      >
        <div className="editor-heading">
          <div>
            <p className="eyebrow">{editing ? "EDITAR REGISTRO" : "NUEVA PERSONA"}</p>
            <h2 id="person-editor-title">{editing ? "Editar persona" : "Agregar persona"}</h2>
          </div>
          <button
            className="close-button"
            type="button"
            aria-label="Cerrar"
            disabled={busy}
            onClick={() => setEditorOpen(false)}
          >
            ×
          </button>
        </div>
        <GuidedProgress
          steps={personSteps}
          currentStep={step}
          onSelectStep={editSection}
          descriptions={personStepDescriptions}
          allowFutureSteps
        />
        <form className="editor-form" onSubmit={(event) => void savePerson(event)}>
          {step === 0 && (
            <div className="wizard-content">
              {!editing && (
                <>
                  <h3>¿A quién vas a agregar?</h3>
                  <p>Solo el nombre es obligatorio; el resto te ayuda a clasificarlo en contratos y obras.</p>
                </>
              )}
              <div className="editor-grid">
                <label className="field-wide">
                  Nombre o razón social *
                  <input
                    required
                    maxLength={180}
                    value={draft.display_name}
                    onChange={(event) => updateDraft("display_name", event.target.value)}
                    placeholder="Ej. María Gómez o Sello Norte SAS"
                  />
                </label>
                <PersonTypeChoices value={draft.person_type} onChange={(value) => updateDraft("person_type", value)} />
                <RoleChoices
                  label="Roles"
                  options={personRoles}
                  value={draft.roles}
                  onChange={(roles) => updateDraft("roles", roles)}
                />
                <label className="field-wide">
                  Empresa o banda
                  <input
                    maxLength={180}
                    value={draft.company_name ?? ""}
                    onChange={(event) => updateDraft("company_name", event.target.value)}
                  />
                </label>
              </div>
            </div>
          )}
          {step === 1 && (
            <div className="wizard-content">
              {!editing && (
                <>
                  <h3>¿Cómo puedes contactarla?</h3>
                  <p>Registra ubicación y contacto. Los teléfonos quedan guardados con indicativo internacional.</p>
                </>
              )}
              <div className="editor-grid">
                <label>
                  Dirección
                  <input
                    maxLength={320}
                    value={draft.address ?? ""}
                    onChange={(event) => updateDraft("address", event.target.value)}
                  />
                </label>
                <label>
                  Ciudad
                  <input
                    maxLength={120}
                    value={draft.city ?? ""}
                    onChange={(event) => updateDraft("city", event.target.value)}
                  />
                </label>
                <label>
                  País
                  <select
                    value={draft.country_code ?? ""}
                    onChange={(event) => updateDraft("country_code", event.target.value)}
                  >
                    <option value="">Selecciona un país</option>
                    {dialingCodes.map(([code, country], index) => (
                      <option value={code} key={`${code}-${index}`}>
                        {country}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Código postal
                  <input
                    maxLength={30}
                    value={draft.postal_code ?? ""}
                    onChange={(event) => updateDraft("postal_code", event.target.value)}
                  />
                </label>
                <label>
                  Fecha de nacimiento
                  <input
                    type="date"
                    value={draft.birth_date ?? ""}
                    onChange={(event) => updateDraft("birth_date", event.target.value)}
                  />
                </label>
                <label>
                  Correo electrónico
                  <input
                    type="email"
                    maxLength={320}
                    autoComplete="email"
                    value={draft.email ?? ""}
                    onChange={(event) => updateDraft("email", event.target.value)}
                  />
                </label>
                <label>
                  Teléfono
                  <span className="phone-input-row">
                    <select
                      aria-label="Indicativo telefónico"
                      value={phoneCallingCode}
                      onChange={(event) => {
                        const local = nationalNumber(draft.phone, phoneCallingCode);
                        setPhoneCallingCode(event.target.value);
                        updateDraft("phone", internationalNumber(event.target.value, local));
                      }}
                    >
                      {callingCodeOptions.map((code) => (
                        <option value={code} key={code}>
                          {callingCodeLabel(code)}
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel-national"
                      maxLength={24}
                      placeholder="300 123 4567"
                      value={nationalNumber(draft.phone, phoneCallingCode)}
                      onChange={(event) =>
                        updateDraft("phone", internationalNumber(phoneCallingCode, event.target.value))
                      }
                    />
                  </span>
                </label>
                <label className="phone-same-option">
                  <input
                    type="checkbox"
                    checked={draft.whatsapp_same_as_phone}
                    onChange={(event) => {
                      const same = event.target.checked;
                      updateDraft("whatsapp_same_as_phone", same);
                      if (!same) {
                        setWhatsappCallingCode(phoneCallingCode);
                        updateDraft("whatsapp", "");
                      }
                    }}
                  />{" "}
                  WhatsApp es el mismo teléfono
                </label>
                {!draft.whatsapp_same_as_phone && (
                  <label>
                    WhatsApp
                    <span className="phone-input-row">
                      <select
                        aria-label="Indicativo de WhatsApp"
                        value={whatsappCallingCode}
                        onChange={(event) => {
                          const local = nationalNumber(draft.whatsapp, whatsappCallingCode);
                          setWhatsappCallingCode(event.target.value);
                          updateDraft("whatsapp", internationalNumber(event.target.value, local));
                        }}
                      >
                        {callingCodeOptions.map((code) => (
                          <option value={code} key={code}>
                            {callingCodeLabel(code)}
                          </option>
                        ))}
                      </select>
                      <input
                        type="tel"
                        inputMode="tel"
                        autoComplete="tel"
                        maxLength={24}
                        placeholder="300 123 4567"
                        value={nationalNumber(draft.whatsapp, whatsappCallingCode)}
                        onChange={(event) =>
                          updateDraft("whatsapp", internationalNumber(whatsappCallingCode, event.target.value))
                        }
                      />
                    </span>
                  </label>
                )}
                <label className="field-wide">
                  Notas
                  <textarea
                    rows={3}
                    maxLength={4000}
                    value={draft.notes ?? ""}
                    onChange={(event) => updateDraft("notes", event.target.value)}
                  />
                </label>
              </div>
            </div>
          )}
          {step === 2 && (
            <div className="wizard-content">
              {!editing && (
                <>
                  <h3>Datos profesionales y legales</h3>
                  <p>Todos estos campos son opcionales. Úsalos si gestionas regalías, editorial o facturación.</p>
                </>
              )}
              <div className="wizard-helper-box">
                <b>¿No tienes estos códigos ahora?</b>
                <span>
                  Puedes dejarlos en blanco, avanzar a Revisión y completarlos más adelante cuando edites esta ficha.
                </span>
              </div>
              <button
                type="button"
                className="person-skip-link"
                onClick={() => {
                  setError(null);
                  setStep(3);
                }}
              >
                No tengo estos datos ahora <span aria-hidden="true">→</span>
              </button>
              <div className="editor-grid">
                <label>
                  Sello discográfico
                  <input
                    maxLength={180}
                    value={draft.record_label ?? ""}
                    onChange={(event) => updateDraft("record_label", event.target.value)}
                    placeholder="Opcional"
                  />
                </label>
                <SelectOrCustom
                  label="Categoría discográfica"
                  value={draft.discography_category ?? ""}
                  options={discographyCategories}
                  onChange={(value) => updateDraft("discography_category", value)}
                />
                <label>
                  SoundExchange ID <small>Registro para derechos conexos en EE. UU.</small>
                  <input
                    maxLength={120}
                    value={draft.soundexchange_id ?? ""}
                    onChange={(event) => updateDraft("soundexchange_id", event.target.value)}
                    placeholder="Opcional"
                  />
                </label>
                <SelectOrCustom
                  label="Sociedad de gestión (PRO)"
                  value={draft.pro ?? ""}
                  options={performingRightsOrganizations}
                  onChange={(value) => updateDraft("pro", value)}
                />
                <label>
                  IPI de PRO <small>Código internacional de 9 a 11 dígitos</small>
                  <input
                    maxLength={120}
                    value={draft.pro_ipi ?? ""}
                    onChange={(event) => updateDraft("pro_ipi", event.target.value)}
                    placeholder="Opcional"
                  />
                </label>
                <label>
                  Editorial
                  <input
                    maxLength={180}
                    value={draft.publisher ?? ""}
                    onChange={(event) => updateDraft("publisher", event.target.value)}
                    placeholder="Opcional"
                  />
                </label>
                <label>
                  IPI de editorial <small>Número IPI de la editora musical</small>
                  <input
                    maxLength={120}
                    value={draft.publisher_ipi ?? ""}
                    onChange={(event) => updateDraft("publisher_ipi", event.target.value)}
                    placeholder="Opcional"
                  />
                </label>
                <label>
                  Documento de identidad
                  <input
                    maxLength={120}
                    value={draft.document_id ?? ""}
                    onChange={(event) => updateDraft("document_id", event.target.value)}
                    placeholder="Cédula o pasaporte"
                  />
                </label>
                <label>
                  NIT / Identificación fiscal
                  <input
                    maxLength={120}
                    value={draft.tax_id ?? ""}
                    onChange={(event) => updateDraft("tax_id", event.target.value)}
                    placeholder="Opcional"
                  />
                </label>
                <label className="field-wide">
                  Representante legal <small>Si firma en nombre de un menor o empresa</small>
                  <input
                    maxLength={180}
                    value={draft.legal_representative ?? ""}
                    onChange={(event) => updateDraft("legal_representative", event.target.value)}
                    placeholder="Opcional"
                  />
                </label>
              </div>
            </div>
          )}
          {step === 3 && (
            <div className="wizard-content">
              <h3>Revisa antes de guardar</h3>
              <p>
                {editing
                  ? "Confirma los cambios antes de guardar."
                  : "Tu contacto solo se guardará cuando lo confirmes."}
              </p>
              <div className="wizard-review">
                <section>
                  <div>
                    <h4>Identidad</h4>
                    <button type="button" className="text-button" onClick={() => editSection(0)}>
                      Editar
                    </button>
                  </div>
                  <p>
                    <b>{draft.display_name}</b> · {draft.person_type}
                  </p>
                  <p>
                    {roleLabel}
                    {draft.company_name ? ` · ${draft.company_name}` : ""}
                  </p>
                </section>
                <section>
                  <div>
                    <h4>Contacto y ubicación</h4>
                    <button type="button" className="text-button" onClick={() => editSection(1)}>
                      Editar
                    </button>
                  </div>
                  <p>
                    {draft.email || "Sin correo"} · {draft.phone || "Sin teléfono"}
                    {draft.whatsapp_same_as_phone
                      ? " · WhatsApp igual al teléfono"
                      : draft.whatsapp
                        ? ` · WhatsApp ${draft.whatsapp}`
                        : ""}
                  </p>
                  <p>
                    {[
                      draft.address,
                      draft.city,
                      dialingCodes.find(([code]) => code === draft.country_code)?.[1],
                      draft.postal_code,
                    ]
                      .filter(Boolean)
                      .join(", ") || "Sin dirección"}
                  </p>
                  {draft.birth_date && <p>Fecha de nacimiento: {draft.birth_date}</p>}
                </section>
                <section>
                  <div>
                    <h4>Registro profesional y legal</h4>
                    <button type="button" className="text-button" onClick={() => editSection(2)}>
                      Editar
                    </button>
                  </div>
                  {[
                    ["Sello", draft.record_label],
                    ["Categoría discográfica", draft.discography_category],
                    ["SoundExchange ID", draft.soundexchange_id],
                    ["PRO", draft.pro],
                    ["IPI PRO", draft.pro_ipi],
                    ["Editorial", draft.publisher],
                    ["IPI editorial", draft.publisher_ipi],
                    ["Documento de identidad", draft.document_id],
                    ["NIT", draft.tax_id],
                    ["Representante legal", draft.legal_representative],
                  ]
                    .filter(([, value]) => value)
                    .map(([label, value]) => (
                      <p key={label}>
                        <b>{label}:</b> {value}
                      </p>
                    ))}
                  {draft.notes && (
                    <p>
                      <b>Notas:</b> {draft.notes}
                    </p>
                  )}
                  {!draft.record_label &&
                    !draft.discography_category &&
                    !draft.soundexchange_id &&
                    !draft.pro &&
                    !draft.pro_ipi &&
                    !draft.publisher &&
                    !draft.publisher_ipi &&
                    !draft.document_id &&
                    !draft.tax_id &&
                    !draft.legal_representative &&
                    !draft.notes && <p>Sin datos adicionales</p>}
                </section>
              </div>
            </div>
          )}
          <InlineNotice>{error}</InlineNotice>
          <WizardFooter
            step={step}
            totalSteps={personSteps.length}
            busy={busy}
            onBack={() => {
              setError(null);
              setStep((current) => current - 1);
            }}
            onSaveDraft={() => setEditorOpen(false)}
            nextIsSubmit
            submitLabel={editing ? "Guardar cambios" : "Sí, agregar persona"}
            saveDraftLabel={editing ? "Cerrar" : "Guardar borrador y salir"}
          />
          <InlineNotice tone="hint">{draftWarning && !editing ? draftWarning : null}</InlineNotice>
        </form>
      </AccessibleModal>
      {confirmDialog}
      {activeStudio && userId && canManagePeople && (
        <WorksExcelImport
          studioId={activeStudio.id}
          userId={userId}
          open={excelOpen}
          mode="people"
          onClose={() => setExcelOpen(false)}
          onImported={() => setExcelOpen(false)}
          onPeopleAdded={async (count) => {
            setExcelOpen(false);
            setError(null);
            setPage(0);
            setNotice(
              `Se ${count === 1 ? "agregó 1 persona" : `agregaron ${count} personas`} al directorio desde Excel.`,
            );
            await loadPeople();
          }}
        />
      )}
    </div>
  );
}
