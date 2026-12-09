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

export type DashboardPayable = {
  id: string;
  payee: string;
  concept: string;
  amountMinor: number;
  currency: string;
  dueDate: string;
  status: "pending" | "overdue";
};

export type DashboardCurrencyTotal = { currency: string; amountMinor: number };

export type DashboardMonthlyTotal = {
  year: number;
  month: number;
  currency: string;
  amountMinor: number;
  itemCount: number;
};

export type DashboardAlerts = {
  unsignedContracts: number;
  incompleteSplits: number;
  overduePayments: number;
  missingDocuments: number;
};

export type DashboardSnapshot = {
  counts: {
    people: number;
    works: number;
    contracts: number;
    events: number;
    payments: number;
    riders: number;
    accountsPayable: number;
  };
  accountsPayableAvailable: boolean;
  activeContracts: number;
  outstandingByCurrency: DashboardCurrencyTotal[];
  accountsReceivableByCurrency: DashboardCurrencyTotal[];
  accountsPayableByCurrency: DashboardCurrencyTotal[];
  monthlyReceivables: DashboardMonthlyTotal[];
  monthlyPayables: DashboardMonthlyTotal[];
  alerts: DashboardAlerts;
  upcomingPayments: DashboardPayment[];
  upcomingPayables: DashboardPayable[];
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
  const sourceReceivable = root.accounts_receivable_by_currency ?? sourceOutstanding;
  const sourcePayable = root.accounts_payable_by_currency;
  const sourcePayments = root.upcoming_payments;
  const sourceUpcomingPayables = root.upcoming_payables;
  const sourceMonthlyReceivables = root.monthly_receivables ?? [];
  const sourceMonthlyPayables = root.monthly_payables ?? [];
  const sourceAlerts = root.alerts === undefined ? null : object(root.alerts);
  const accountsPayableAvailable = sourceCounts.accounts_payable !== undefined
    || sourcePayable !== undefined
    || sourceUpcomingPayables !== undefined;
  const normalizedPayables = accountsPayableAvailable
    ? { totals: sourcePayable, upcoming: sourceUpcomingPayables }
    : { totals: [], upcoming: [] };
  if (
    !Array.isArray(sourceContracts)
    || !Array.isArray(sourceOutstanding)
    || !Array.isArray(sourceReceivable)
    || !Array.isArray(normalizedPayables.totals)
    || !Array.isArray(sourcePayments)
    || !Array.isArray(normalizedPayables.upcoming)
    || !Array.isArray(sourceMonthlyReceivables)
    || !Array.isArray(sourceMonthlyPayables)
  ) {
    throw new Error("Supabase devolvió un resumen con formato inválido.");
  }
  const parseCurrencyTotals = (source: unknown[]) => source.map((entry) => {
    const item = object(entry);
    if (typeof item.currency !== "string") throw new Error("Supabase devolvió una moneda inválida.");
    return { currency: item.currency, amountMinor: amount(item.amount_minor, "saldo pendiente") };
  });
  const outstandingByCurrency = parseCurrencyTotals(sourceOutstanding);
  const accountsReceivableByCurrency = parseCurrencyTotals(sourceReceivable);
  const accountsPayableByCurrency = parseCurrencyTotals(normalizedPayables.totals);
  const parseMonthlyTotals = (source: unknown[], label: string) => source.map((entry): DashboardMonthlyTotal => {
    const item = object(entry);
    const year = Number(item.year);
    const month = Number(item.month);
    if (
      typeof item.currency !== "string"
      || !Number.isInteger(year)
      || !Number.isInteger(month)
      || month < 1
      || month > 12
    ) {
      throw new Error(`Supabase devolvió un mes inválido en ${label}.`);
    }
    return {
      year,
      month,
      currency: item.currency,
      amountMinor: amount(item.amount_minor, label),
      itemCount: count(item.item_count, label),
    };
  });
  const monthlyReceivables = parseMonthlyTotals(sourceMonthlyReceivables, "cobros mensuales");
  const monthlyPayables = parseMonthlyTotals(sourceMonthlyPayables, "pagos mensuales");
  const alertCount = (key: string, label: string) => {
    if (!sourceAlerts) return 0;
    return count(sourceAlerts[key], label);
  };
  const alerts: DashboardAlerts = {
    unsignedContracts: alertCount("unsigned_contracts", "contratos sin firmar"),
    incompleteSplits: alertCount("incomplete_splits", "splits incompletos"),
    overduePayments: alertCount("overdue_payments", "cuotas vencidas"),
    missingDocuments: alertCount("missing_documents", "documentos faltantes"),
  };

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

  const upcomingPayables = normalizedPayables.upcoming.map((entry): DashboardPayable => {
    const item = object(entry);
    if (
      typeof item.id !== "string"
      || typeof item.payee !== "string"
      || typeof item.concept !== "string"
      || typeof item.currency !== "string"
      || typeof item.due_date !== "string"
      || (item.status !== "pending" && item.status !== "overdue")
    ) {
      throw new Error("Supabase devolvió una cuenta por pagar con datos incompletos.");
    }
    return {
      id: item.id,
      payee: item.payee,
      concept: item.concept,
      amountMinor: amount(item.amount_minor, "cuenta por pagar"),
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
      accountsPayable: accountsPayableAvailable ? count(sourceCounts.accounts_payable, "cuentas por pagar") : 0,
    },
    accountsPayableAvailable,
    activeContracts: count(root.active_contracts, "contratos activos"),
    outstandingByCurrency,
    accountsReceivableByCurrency,
    accountsPayableByCurrency,
    monthlyReceivables,
    monthlyPayables,
    alerts,
    upcomingPayments,
    upcomingPayables,
    contracts,
    nextEvent,
  };
}
