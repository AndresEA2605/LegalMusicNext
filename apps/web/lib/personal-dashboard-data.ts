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
  studioId: string | null;
  studioName: string;
  studioContactEmail: string | null;
  studioContactPhone: string | null;
  contractId: string | null;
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

export type PersonalContractPayment = {
  id: string;
  concept: string;
  amountMinor: number;
  currency: string;
  dueDate: string;
  paidAt: string | null;
  paymentMethod: string | null;
  notes: string | null;
  status: "pending" | "overdue" | "paid";
};

export type PersonalStudioContact = {
  email: string | null;
  phone: string | null;
  location: string | null;
};

export type PersonalEvent = {
  id: string;
  studioId: string;
  studioName: string;
  name: string;
  status: string;
  eventDate: string;
  soundcheckTime: string | null;
  showTime: string | null;
  venue: string | null;
  capacity: number | null;
  notes: string | null;
  contact: {
    displayName: string;
    companyName: string | null;
    phone: string | null;
    whatsapp: string | null;
    email: string | null;
  } | null;
  studioContact: PersonalStudioContact;
  works: { id: string; title: string }[];
  rider: {
    pa: string | null;
    monitoring: string | null;
    backline: string | null;
    production: string | null;
    stageNotes: string | null;
    microphones: { name: string; quantity: number; intendedUse: string | null }[];
  } | null;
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
  studioId: string | null;
  studioName: string;
  isCounterparty: boolean;
  studioContact: PersonalStudioContact;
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
  payments: PersonalContractPayment[];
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

function parseStudioContact(value: unknown): PersonalStudioContact {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { email: null, phone: null, location: null };
  }
  const record = value as JsonRecord;
  return {
    email: optionalText(record.email),
    phone: optionalText(record.phone),
    location: optionalText(record.location),
  };
}

export function parsePersonalContractDetail(value: unknown): PersonalContractDetail {
  const row = object(value);
  const paymentRows = Array.isArray(row.payments) ? rows(row.payments, "pagos del contrato") : [];
  return {
    id: text(row.id, "contrato"),
    studioId: optionalText(row.studio_id),
    studioName: text(row.studio_name, "estudio"),
    isCounterparty: typeof row.is_counterparty === "boolean" ? row.is_counterparty : row.amount_minor !== null,
    studioContact: parseStudioContact(row.studio_contact),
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
    payments: paymentRows.map((payment) => {
      if (payment.status !== "pending" && payment.status !== "overdue" && payment.status !== "paid") {
        throw new Error("El contrato contiene un estado de pago inválido.");
      }
      return {
        id: text(payment.id, "pago"),
        concept: text(payment.concept, "concepto"),
        amountMinor: amount(payment.amount_minor),
        currency: text(payment.currency, "moneda"),
        dueDate: text(payment.due_date, "fecha de pago"),
        paidAt: optionalText(payment.paid_at),
        paymentMethod: optionalText(payment.payment_method),
        notes: optionalText(payment.notes),
        status: payment.status,
      };
    }),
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
      studioId: optionalText(row.studio_id),
      studioName: text(row.studio_name, "estudio"),
      studioContactEmail: optionalText(row.studio_contact_email),
      studioContactPhone: optionalText(row.studio_contact_phone),
      contractId: optionalText(row.contract_id),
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

export function parsePersonalEvents(value: unknown): PersonalEvent[] {
  const root = object(value);
  return rows(root.events, "eventos").map((row) => {
    const contactRow = typeof row.contact === "object" && row.contact !== null && !Array.isArray(row.contact)
      ? row.contact as JsonRecord
      : null;
    const riderRow = typeof row.rider === "object" && row.rider !== null && !Array.isArray(row.rider)
      ? row.rider as JsonRecord
      : null;
    const workRows = Array.isArray(row.works) ? rows(row.works, "obras del evento") : [];
    const micRows = riderRow && Array.isArray(riderRow.microphones)
      ? rows(riderRow.microphones, "micrófonos")
      : [];

    return {
      id: text(row.id, "evento"),
      studioId: text(row.studio_id, "estudio"),
      studioName: text(row.studio_name, "estudio"),
      name: text(row.name, "evento"),
      status: text(row.status, "estado de evento"),
      eventDate: text(row.event_date, "fecha de evento"),
      soundcheckTime: optionalText(row.soundcheck_time),
      showTime: optionalText(row.show_time),
      venue: optionalText(row.venue),
      capacity: typeof row.capacity === "number" && Number.isSafeInteger(row.capacity) ? row.capacity : null,
      notes: optionalText(row.notes),
      contact: contactRow && typeof contactRow.display_name === "string"
        ? {
          displayName: contactRow.display_name,
          companyName: optionalText(contactRow.company_name),
          phone: optionalText(contactRow.phone),
          whatsapp: optionalText(contactRow.whatsapp),
          email: optionalText(contactRow.email),
        }
        : null,
      studioContact: parseStudioContact(row.studio_contact),
      works: workRows.map((work) => ({
        id: text(work.id, "obra"),
        title: text(work.title, "obra"),
      })),
      rider: riderRow
        ? {
          pa: optionalText(riderRow.pa),
          monitoring: optionalText(riderRow.monitoring),
          backline: optionalText(riderRow.backline),
          production: optionalText(riderRow.production),
          stageNotes: optionalText(riderRow.stage_notes),
          microphones: micRows.map((mic) => ({
            name: text(mic.name, "micrófono"),
            quantity: typeof mic.quantity === "number" && Number.isFinite(mic.quantity) ? mic.quantity : 1,
            intendedUse: optionalText(mic.intended_use),
          })),
        }
        : null,
    };
  });
}
