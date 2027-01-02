export const paymentMethods = [
  "Efectivo",
  "Transferencia",
  "Nequi",
  "Mercado Pago",
  "Tarjeta",
  "Otro",
] as const;

export type InstallmentDraft = {
  concept: string;
  amount: string;
  dueDate: string;
};

export type RecordPaymentDraft = {
  paidAt: string;
  method: string;
  reference: string;
  notes: string;
};

export type NormalizedInstallment = {
  concept: string;
  amount_minor: number;
  due_date: string;
};

export type NormalizedPaymentRecord = {
  paid_at: string | null;
  method: string | null;
  reference: string | null;
  notes: string | null;
};

function isValidIsoDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function validateInstallmentDraft(draft: InstallmentDraft): NormalizedInstallment {
  const concept = draft.concept.trim();
  if (concept.length < 1 || concept.length > 240) {
    throw new Error("El concepto debe tener entre 1 y 240 caracteres.");
  }
  const parsed = Number(draft.amount.trim().replace(",", "."));
  const amountMinor = Math.round(parsed * 100);
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) {
    throw new Error("El valor de la cuota debe ser un importe mayor que cero.");
  }
  if (!isValidIsoDate(draft.dueDate)) {
    throw new Error("Selecciona una fecha de vencimiento válida.");
  }
  return { concept, amount_minor: amountMinor, due_date: draft.dueDate };
}

export function normalizePaymentRecord(draft: RecordPaymentDraft, todayIso: string): NormalizedPaymentRecord {
  const paidAt = draft.paidAt.trim();
  if (paidAt && !isValidIsoDate(paidAt)) {
    throw new Error("Selecciona una fecha de pago válida.");
  }
  if (paidAt && paidAt > todayIso) {
    throw new Error("La fecha de pago no puede estar en el futuro.");
  }
  const method = draft.method.trim();
  if (method && !(paymentMethods as readonly string[]).includes(method)) {
    throw new Error("Selecciona un método de pago de la lista.");
  }
  const reference = draft.reference.trim();
  if (reference.length > 240) {
    throw new Error("La referencia de pago no puede superar 240 caracteres.");
  }
  const notes = draft.notes.trim();
  if (notes.length > 2000) {
    throw new Error("Las notas del pago no pueden superar 2000 caracteres.");
  }
  return {
    paid_at: paidAt || null,
    method: method || null,
    reference: reference || null,
    notes: notes || null,
  };
}
