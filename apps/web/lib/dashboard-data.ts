export type DashboardContract = {
  id: string;
  title: string;
  category: string;
  status: string;
  amountMinor: number;
  collectedMinor: number;
  currency: string;
  nextPaymentDate: string | null;
};

export type DashboardPayment = {
  id: string;
  contractId: string;
  title: string;
  concept: string;
  amountMinor: number;
  currency: string;
  dueDate: string;
  status: "pending" | "overdue";
};

export type DashboardSnapshot = {
  counts: {
    people: number;
    works: number;
    contracts: number;
    events: number;
    payments: number;
    riders: number;
  };
  activeContracts: number;
  outstandingByCurrency: { currency: string; amountMinor: number }[];
  upcomingPayments: DashboardPayment[];
  contracts: DashboardContract[];
  nextEvent: { name: string; eventDate: string; showTime: string | null; venue: string | null } | null;
};

type JsonRecord = Record<string, unknown>;

function object(value: unknown): JsonRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Supabase devolvió un resumen con formato inválido.");
  }
  return value as JsonRecord;
}

function count(value: unknown, label: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`El resumen de ${label} no contiene un conteo válido.`);
  }
  return parsed;
}

function amount(value: unknown, label: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`El resumen de ${label} no contiene un valor válido.`);
  }
  return parsed;
}

function nullableText(value: unknown): string | null {
  return typeof value === "string" && value.length ? value : null;
}

export function parseDashboardSnapshot(value: unknown): DashboardSnapshot {
  const root = object(value);
  const sourceCounts = object(root.counts);
  const sourceContracts = root.recent_contracts;
  const sourceOutstanding = root.outstanding_by_currency;
  const sourcePayments = root.upcoming_payments;
  if (!Array.isArray(sourceContracts) || !Array.isArray(sourceOutstanding) || !Array.isArray(sourcePayments)) {
    throw new Error("Supabase devolvió un resumen con formato inválido.");
  }
  const outstandingByCurrency = sourceOutstanding.map((entry) => {
    const item = object(entry);
    if (typeof item.currency !== "string") throw new Error("Supabase devolvió una moneda inválida.");
    return { currency: item.currency, amountMinor: amount(item.amount_minor, "saldo pendiente") };
  });

  const contracts = sourceContracts.map((entry): DashboardContract => {
    const item = object(entry);
    if (typeof item.id !== "string" || typeof item.title !== "string" || typeof item.currency !== "string") {
      throw new Error("Supabase devolvió un contrato con datos incompletos.");
    }
    return {
      id: item.id,
      title: item.title,
      category: nullableText(item.category) ?? "Contrato",
      status: nullableText(item.status) ?? "borrador",
      amountMinor: amount(item.amount_minor, "contrato"),
      collectedMinor: amount(item.collected_minor, "pago"),
      currency: item.currency,
      nextPaymentDate: nullableText(item.next_payment_date),
    };
  });

  const upcomingPayments = sourcePayments.map((entry): DashboardPayment => {
    const item = object(entry);
    if (
      typeof item.id !== "string"
      || typeof item.contract_id !== "string"
      || typeof item.title !== "string"
      || typeof item.currency !== "string"
      || typeof item.due_date !== "string"
      || (item.status !== "pending" && item.status !== "overdue")
    ) {
      throw new Error("Supabase devolvió un pago con datos incompletos.");
    }
    return {
      id: item.id,
      contractId: item.contract_id,
      title: item.title,
      concept: nullableText(item.concept) ?? "Cuota",
      amountMinor: amount(item.amount_minor, "pago"),
      currency: item.currency,
      dueDate: item.due_date,
      status: item.status,
    };
  });

  const nextEventSource = root.next_event === null ? null : object(root.next_event);
  const nextEvent = nextEventSource
    ? {
      name: typeof nextEventSource.name === "string" ? nextEventSource.name : "Evento",
      eventDate: typeof nextEventSource.event_date === "string" ? nextEventSource.event_date : "",
      showTime: nullableText(nextEventSource.show_time),
      venue: nullableText(nextEventSource.venue),
    }
    : null;

  return {
    counts: {
      people: count(sourceCounts.people, "personas"),
      works: count(sourceCounts.works, "obras"),
      contracts: count(sourceCounts.contracts, "contratos"),
      events: count(sourceCounts.events, "eventos"),
      payments: count(sourceCounts.payments, "pagos"),
      riders: count(sourceCounts.riders, "riders"),
    },
    activeContracts: count(root.active_contracts, "contratos activos"),
    outstandingByCurrency,
    upcomingPayments,
    contracts,
    nextEvent,
  };
}
