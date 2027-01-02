import { list, normalized, record, text } from "./parse";
import type { Collection, UnknownRecord } from "./types";

export function required(value: unknown, label: string): string {
  const result = text(value);
  if (!result) throw new Error(`Hay un registro sin ${label}. Corrige el archivo y vuelve a seleccionarlo.`);
  return result;
}

export function date(value: unknown, label: string, optional = false): string | null {
  const input = text(value);
  if (!input && optional) return null;
  if (!input) throw new Error(`Hay un registro sin fecha de ${label}.`);
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(input) ? new Date(`${input}T00:00:00.000Z`) : new Date(input);
  if (
    Number.isNaN(parsed.valueOf()) ||
    (/^\d{4}-\d{2}-\d{2}$/.test(input) && parsed.toISOString().slice(0, 10) !== input)
  ) {
    throw new Error(`La fecha "${input}" de ${label} no es válida.`);
  }
  return parsed.toISOString().slice(0, 10);
}

export function amountMinor(value: unknown, label: string, optional = false): number | null {
  if ((value === null || value === undefined || value === "") && optional) return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 9_000_000_000_000) {
    throw new Error(`El valor de ${label} debe ser un número no negativo.`);
  }
  return Math.round(amount * 100);
}

export function idOf(item: UnknownRecord, index: number, kind: string): string {
  return required(item.id ?? `${kind}-${index + 1}`, `identificador de ${kind}`);
}

export function status(value: unknown, map: Record<string, string>, fallback: string): string {
  return map[normalized(value)] ?? fallback;
}

export function assertUniqueIds(items: UnknownRecord[], kind: string): void {
  const ids = new Set<string>();
  items.forEach((item, index) => {
    const id = idOf(item, index, kind);
    if (ids.has(id)) throw new Error(`El archivo tiene identificadores duplicados en ${kind} (${id}).`);
    ids.add(id);
  });
}

export function collectLegacyWarnings(params: {
  source: Record<Collection, UnknownRecord[]>;
  people: Array<{ id: string }>;
  contracts: Array<{ id: string; person_id: string | null }>;
  contractIds: Set<string>;
  eventIds: Set<string>;
  peopleByName: Map<string, string>;
}): string[] {
  const { source, people, contracts, contractIds, eventIds, peopleByName } = params;
  const warnings: string[] = [];

  const missingContractPeople = contracts.filter(
    (item) => item.person_id && !people.some((person) => person.id === item.person_id),
  ).length;
  if (missingContractPeople) {
    warnings.push(
      `${missingContractPeople} contrato(s) tienen una persona relacionada que no existe; se importarán sin esa relación.`,
    );
  }

  const orphanPaymentCount = source.payments.filter((item) => !contractIds.has(text(item.contractId))).length;
  if (orphanPaymentCount) warnings.push(`${orphanPaymentCount} pago(s) sin contrato válido no se importarán.`);

  const orphanRiderCount = source.riders.filter((item) => !eventIds.has(text(item.eventId))).length;
  if (orphanRiderCount) warnings.push(`${orphanRiderCount} rider(s) sin evento válido no se importarán.`);

  const orphanParticipantCount = source.works.reduce(
    (sum, work) =>
      sum +
      list(work.participants).filter(
        (participant) => !people.some((person) => person.id === text(record(participant).personId)),
      ).length,
    0,
  );
  if (orphanParticipantCount) {
    warnings.push(`${orphanParticipantCount} participación(es) sin persona válida no se importarán.`);
  }

  const orphanEventContractCount = source.events.filter(
    (item) => text(item.contractId) && !contractIds.has(text(item.contractId)),
  ).length;
  if (orphanEventContractCount) {
    warnings.push(
      `${orphanEventContractCount} evento(s) tienen un contrato inexistente; se importarán sin esa relación.`,
    );
  }

  const orphanWorkLinkCount = source.works.reduce(
    (sum, work) =>
      sum +
      list(work.contractIds).filter((value) => !contractIds.has(text(value))).length +
      list(work.eventIds).filter((value) => !eventIds.has(text(value))).length,
    0,
  );
  if (orphanWorkLinkCount) {
    warnings.push(`${orphanWorkLinkCount} relación(es) de obra con contrato o evento inexistente no se importarán.`);
  }

  if (source.works.some((work) => list(work.riderIds).length)) {
    warnings.push(
      "El modelo nuevo no tiene una relación directa obra-rider; esos identificadores se conservarán en las notas de la obra.",
    );
  }

  const orphanEventPeopleCount = source.events.filter((item) => {
    const personId = text(item.personId);
    const artist = normalized(item.artist);
    return (personId && !people.some((person) => person.id === personId)) || (artist && !peopleByName.has(artist));
  }).length;
  if (orphanEventPeopleCount) {
    warnings.push(
      `${orphanEventPeopleCount} evento(s) tienen una persona artista inexistente; se importarán sin esa relación.`,
    );
  }

  if (source.people.some((person) => text(person.document) || text(person.address))) {
    warnings.push(
      "Documentos de identidad y direcciones no tienen campos propios en el modelo nuevo; se conservarán en las notas de cada persona.",
    );
  }

  return warnings;
}
