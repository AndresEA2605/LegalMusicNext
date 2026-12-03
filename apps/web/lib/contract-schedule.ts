export type PaymentFrequency =
  | "unico"
  | "diario"
  | "semanal"
  | "quincenal"
  | "mensual"
  | "bimestral"
  | "trimestral"
  | "semestral"
  | "anual"
  | "personalizado";

export type ScheduledPayment = {
  concept: string;
  amount_minor: number;
  due_date: string;
};

type ScheduleInput = {
  totalMinor: number;
  currency: string;
  frequency: PaymentFrequency | null;
  firstDueDate: string;
  lastDueDate: string;
  firstInstallmentMinor: number | null;
  installmentMinor: number | null;
  customDays: number | null;
};

export type PaymentSchedule = {
  payments: ScheduledPayment[];
  firstInstallmentMinor: number | null;
  installmentMinor: number | null;
};

function parseDate(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, yearText, monthText, dayText] = match;
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date;
}

function dateString(date: Date) {
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, "0"),
    String(date.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

function dueDateAt(input: ScheduleInput, firstDate: Date, index: number) {
  if (index === 0) return firstDate;
  if (input.frequency === "diario") return new Date(firstDate.getTime() + index * 86_400_000);
  if (input.frequency === "semanal") return new Date(firstDate.getTime() + index * 7 * 86_400_000);
  if (input.frequency === "quincenal") return new Date(firstDate.getTime() + index * 15 * 86_400_000);
  if (input.frequency === "personalizado") return new Date(firstDate.getTime() + index * (input.customDays ?? 0) * 86_400_000);

  const monthsByFrequency: Record<Exclude<PaymentFrequency, "unico" | "diario" | "semanal" | "quincenal" | "personalizado">, number> = {
    mensual: 1,
    bimestral: 2,
    trimestral: 3,
    semestral: 6,
    anual: 12,
  };
  const months = monthsByFrequency[input.frequency as keyof typeof monthsByFrequency];
  const monthIndex = firstDate.getUTCMonth() + index * months;
  const year = firstDate.getUTCFullYear() + Math.floor(monthIndex / 12);
  const month = monthIndex % 12;
  const targetDay = firstDate.getUTCDate();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(targetDay, lastDay)));
}

export function buildPaymentSchedule(input: ScheduleInput): PaymentSchedule {
  if (!Number.isSafeInteger(input.totalMinor) || input.totalMinor < 0) {
    throw new Error("El valor total debe ser un importe válido.");
  }
  if (!input.frequency) {
    return { payments: [], firstInstallmentMinor: null, installmentMinor: null };
  }
  if (input.totalMinor === 0) {
    throw new Error("El valor total debe ser mayor que cero para programar cuotas.");
  }
  if (!/^[A-Z]{3}$/.test(input.currency)) {
    throw new Error("Selecciona una moneda válida.");
  }
  const firstDate = parseDate(input.firstDueDate);
  if (!firstDate) throw new Error("Selecciona una fecha válida para el primer cobro.");
  if (input.frequency === "unico") {
    return {
      payments: [{ concept: "Pago único", amount_minor: input.totalMinor, due_date: dateString(firstDate) }],
      firstInstallmentMinor: input.totalMinor,
      installmentMinor: input.totalMinor,
    };
  }

  const lastDate = parseDate(input.lastDueDate);
  if (!lastDate) throw new Error("Define una fecha final del contrato para calcular las cuotas.");
  if (lastDate < firstDate) {
    throw new Error("La fecha final del contrato debe ser igual o posterior al primer vencimiento.");
  }
  if (input.frequency === "personalizado" && (!Number.isInteger(input.customDays) || (input.customDays ?? 0) < 1 || (input.customDays ?? 0) > 3650)) {
    throw new Error("El intervalo personalizado debe estar entre 1 y 3650 días.");
  }

  const installment = input.installmentMinor;
  const firstOverride = input.firstInstallmentMinor;
  for (const amount of [installment, firstOverride]) {
    if (amount !== null && (!Number.isSafeInteger(amount) || amount < 0)) {
      throw new Error("Los valores de las cuotas deben ser importes válidos.");
    }
  }

  const dueDates: Date[] = [];
  for (let index = 0; index <= 500; index += 1) {
    const dueDate = dueDateAt(input, firstDate, index);
    if (dueDate > lastDate) break;
    dueDates.push(dueDate);
  }
  if (dueDates.length > 500) throw new Error("El plan no puede generar más de 500 cuotas.");
  const count = dueDates.length;

  if (count === 1) {
    if ([installment, firstOverride].some((amount) => amount !== null && amount !== input.totalMinor)) {
      throw new Error("El único vencimiento debe cubrir el valor total del contrato.");
    }
    return {
      payments: [{ concept: "Cuota 1", amount_minor: input.totalMinor, due_date: dateString(dueDates[0]) }],
      firstInstallmentMinor: input.totalMinor,
      installmentMinor: input.totalMinor,
    };
  }

  const firstAmount = firstOverride ?? installment ?? Math.floor(input.totalMinor / count);
  const regularAmount = installment ?? Math.floor((input.totalMinor - firstAmount) / (count - 1));
  const lastAmount = input.totalMinor - firstAmount - regularAmount * (count - 2);
  if (firstAmount <= 0 || regularAmount <= 0 || lastAmount <= 0) {
    throw new Error("El valor no alcanza para distribuirse en las cuotas calculadas. Ajusta el valor, la frecuencia o las fechas.");
  }
  const payments = dueDates.map((dueDate, index) => {
    const amount = index === 0 ? firstAmount : index === count - 1 ? lastAmount : regularAmount;
    return {
      concept: `Cuota ${index + 1}`,
      amount_minor: amount,
      due_date: dateString(dueDate),
    };
  });
  return { payments, firstInstallmentMinor: firstAmount, installmentMinor: regularAmount };
}
