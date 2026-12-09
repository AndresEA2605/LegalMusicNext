export type PersonalDashboard = {
  studios: { studioId: string; studioName: string; personName: string }[];
  works: {
    studioId: string;
    studioName: string;
    title: string;
    status: string;
    roles: string[];
    compositionPercentage: number | null;
    lyricsPercentage: number | null;
    publishingPercentage: number | null;
    masterPercentage: number | null;
  }[];
  contracts: {
    studioId: string;
    studioName: string;
    id: string;
    title: string;
    type: string;
    status: string;
    amountMinor: number | null;
    currency: string | null;
    startDate: string | null;
    endDate: string | null;
    myRole: string;
  }[];
  payments: {
    studioName: string;
    contractTitle: string;
    concept: string;
    amountMinor: number;
    currency: string;
    dueDate: string;
    status: "pending" | "overdue";
  }[];
  events: {
    studioName: string;
    name: string;
    eventDate: string;
    showTime: string | null;
    venue: string | null;
  }[];
};

export type PersonalPayment = {
  id: string;
  studioName: string;
  contractTitle: string;
  concept: string;
  amountMinor: number;
  currency: string;
  dueDate: string;
  paidAt: string | null;
  paymentMethod: string | null;
  notes: string | null;
  status: "pending" | "overdue" | "paid";
};

export type PersonalWork = PersonalDashboard["works"][number] & {
  workId: string;
  audioDriveUrl: string | null;
  hasAudio: boolean;
};

export type PersonalContractDocument = {
  id: string;
  storagePath: string;
  fileName: string;
  mediaType: string;
  sizeBytes: number;
};

export type PersonalContractDetail = {
  id: string;
  studioName: string;
  title: string;
  type: string;
  status: string;
  amountMinor: number | null;
  currency: string | null;
  startDate: string | null;
  endDate: string | null;
  description: string | null;
  paymentFrequency: string | null;
  works: string[];
  documents: PersonalContractDocument[];
};

type JsonRecord = Record<string, unknown>;

function object(value: unknown): JsonRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Supabase devolvió un resumen personal con formato inválido.");
  }
  return value as JsonRecord;
}

function rows(value: unknown, key: string): JsonRecord[] {
  if (!Array.isArray(value)) throw new Error(`El resumen personal no contiene una lista válida de ${key}.`);
  return value.map(object);
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string") throw new Error(`El resumen personal contiene ${label} inválido.`);
  return value;
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function amount(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new Error("El resumen personal contiene un valor monetario inválido.");
  return parsed;
}

function optionalAmount(value: unknown): number | null {
  return value === null || value === undefined ? null : amount(value);
}

function percentage(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    throw new Error("El resumen personal contiene un porcentaje inválido.");
  }
  return parsed;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string");
}

export function parsePersonalDashboard(value: unknown): PersonalDashboard {
  const root = object(value);
  return {
    studios: rows(root.studios, "estudios").map((row) => ({
      studioId: text(row.studio_id, "estudio"),
      studioName: text(row.studio_name, "estudio"),
      personName: text(row.person_name, "perfil"),
    })),
    works: rows(root.works, "obras").map((row) => ({
      studioId: text(row.studio_id, "estudio"),
      studioName: text(row.studio_name, "estudio"),
      title: text(row.title, "obra"),
      status: text(row.status, "estado de obra"),
      roles: stringList(row.roles),
      compositionPercentage: percentage(row.composition_percentage),
      lyricsPercentage: percentage(row.lyrics_percentage),
      publishingPercentage: percentage(row.publishing_percentage),
      masterPercentage: percentage(row.master_percentage),
    })),
    contracts: rows(root.contracts, "contratos").map((row) => ({
      studioId: text(row.studio_id, "estudio"),
      studioName: text(row.studio_name, "estudio"),
      id: text(row.id, "contrato"),
      title: text(row.title, "contrato"),
      type: text(row.contract_type, "tipo de contrato"),
      status: text(row.status, "estado de contrato"),
      amountMinor: optionalAmount(row.amount_minor),
      currency: optionalText(row.currency),
      startDate: optionalText(row.start_date),
      endDate: optionalText(row.end_date),
      myRole: text(row.my_role, "participación"),
    })),
    payments: rows(root.payments, "pagos").map((row) => {
      if (row.status !== "pending" && row.status !== "overdue") {
        throw new Error("El resumen personal contiene un estado de pago inválido.");
      }
      return {
        studioName: text(row.studio_name, "estudio"),
        contractTitle: text(row.contract_title, "contrato"),
        concept: text(row.concept, "concepto de pago"),
        amountMinor: amount(row.amount_minor),
        currency: text(row.currency, "moneda"),
        dueDate: text(row.due_date, "fecha de pago"),
        status: row.status,
      };
    }),
    events: rows(root.events, "eventos").map((row) => ({
      studioName: text(row.studio_name, "estudio"),
      name: text(row.name, "evento"),
      eventDate: text(row.event_date, "fecha de evento"),
      showTime: optionalText(row.show_time),
      venue: optionalText(row.venue),
    })),
  };
}

export function parsePersonalWorks(value: unknown): PersonalWork[] {
  return rows(object(value).works, "obras").map((row) => ({
    workId: text(row.work_id, "obra"),
    studioId: text(row.studio_id, "estudio"),
    studioName: text(row.studio_name, "estudio"),
    title: text(row.title, "obra"),
    status: text(row.status, "estado de obra"),
    roles: stringList(row.roles),
    compositionPercentage: percentage(row.composition_percentage),
    lyricsPercentage: percentage(row.lyrics_percentage),
    publishingPercentage: percentage(row.publishing_percentage),
    masterPercentage: percentage(row.master_percentage),
    audioDriveUrl: optionalText(row.audio_drive_url),
    hasAudio: typeof row.has_audio === "boolean" ? row.has_audio : false,
  }));
}

export function parsePersonalContractDetail(value: unknown): PersonalContractDetail {
  const row = object(value);
  return {
    id: text(row.id, "contrato"),
    studioName: text(row.studio_name, "estudio"),
    title: text(row.title, "contrato"),
    type: text(row.contract_type, "tipo de contrato"),
    status: text(row.status, "estado de contrato"),
    amountMinor: optionalAmount(row.amount_minor),
    currency: optionalText(row.currency),
    startDate: optionalText(row.start_date),
    endDate: optionalText(row.end_date),
    description: optionalText(row.description),
    paymentFrequency: optionalText(row.payment_frequency),
    works: rows(row.works, "obras").map((work) => text(work.title, "obra")),
    documents: rows(row.documents, "documentos").map((document) => ({
      id: text(document.id, "documento"),
      storagePath: text(document.storage_path, "ruta del documento"),
      fileName: text(document.file_name, "nombre de archivo"),
      mediaType: text(document.media_type, "tipo de archivo"),
      sizeBytes: amount(document.size_bytes),
    })),
  };
}

export function parsePersonalPaymentHistory(value: unknown): PersonalPayment[] {
  const root = object(value);
  return rows(root.payments, "pagos").map((row) => {
    if (row.status !== "pending" && row.status !== "overdue" && row.status !== "paid") {
      throw new Error("El historial contiene un estado de pago inválido.");
    }
    return {
      id: text(row.id, "pago"),
      studioName: text(row.studio_name, "estudio"),
      contractTitle: text(row.contract_title, "contrato"),
      concept: text(row.concept, "concepto de pago"),
      amountMinor: amount(row.amount_minor),
      currency: text(row.currency, "moneda"),
      dueDate: text(row.due_date, "fecha de pago"),
      paidAt: optionalText(row.paid_at),
      paymentMethod: optionalText(row.payment_method),
      notes: optionalText(row.notes),
      status: row.status,
    };
  });
}
