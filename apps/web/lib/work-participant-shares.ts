export const shareFields = [
  ["composition_percentage", "composición"],
  ["lyrics_percentage", "letra"],
  ["publishing_percentage", "publishing"],
  ["master_percentage", "máster"],
] as const;

export type ShareField = typeof shareFields[number][0];
export type ShareParticipant = Record<ShareField, string>;

function splitHundredPercent(count: number) {
  const totalUnits = 10_000;
  const base = Math.floor(totalUnits / count);
  const remainder = totalUnits % count;
  return Array.from({ length: count }, (_, index) => (base + (index < remainder ? 1 : 0)) / 100);
}

export function distributeShares<T extends ShareParticipant>(participants: T[]): T[] {
  if (participants.length === 0) return participants;
  const shares = splitHundredPercent(participants.length);
  return participants.map((participant, index) => ({
    ...participant,
    composition_percentage: shares[index].toFixed(2),
    lyrics_percentage: shares[index].toFixed(2),
    publishing_percentage: shares[index].toFixed(2),
    master_percentage: shares[index].toFixed(2),
  }));
}

export function fillMissingShares<T extends ShareParticipant>(participants: T[]): T[] {
  return shareFields.reduce((current, [field]) => {
    if (current.length === 0 || current.some((participant) => participant[field].trim())) return current;
    const shares = splitHundredPercent(current.length);
    return current.map((participant, index) => ({ ...participant, [field]: shares[index].toFixed(2) }));
  }, participants);
}

export function updateShare<T extends ShareParticipant>(
  participants: T[],
  index: number,
  field: ShareField,
  value: string,
): T[] {
  const updated = participants.map((participant, position) => position === index
    ? { ...participant, [field]: value }
    : participant);
  const amount = Number(value);
  if (!value.trim() || !Number.isFinite(amount) || amount < 0 || amount > 100 || (value.split(".")[1]?.length ?? 0) > 2) return updated;

  const others = updated.map((_, position) => position).filter((position) => position !== index);
  if (others.length === 0) return updated;

  const remaining = Math.round((100 - amount) * 100);
  const base = Math.floor(remaining / others.length);
  const remainder = remaining % others.length;
  others.forEach((position, order) => {
    updated[position] = {
      ...updated[position],
      [field]: ((base + (order < remainder ? 1 : 0)) / 100).toFixed(2),
    };
  });
  return updated;
}

export function shareTotals(participants: ShareParticipant[]) {
  return Object.fromEntries(shareFields.map(([field]) => [
    field,
    participants.reduce((total, participant) => {
      const value = Number(participant[field]);
      return total + (Number.isFinite(value) ? Math.round(value * 100) : 0);
    }, 0) / 100,
  ])) as Record<ShareField, number>;
}

export function validateShares(participants: ShareParticipant[]) {
  if (participants.length === 0) return null;

  for (const [field, label] of shareFields) {
    for (const participant of participants) {
      const value = participant[field];
      const amount = Number(value);
      if (!value.trim() || !Number.isFinite(amount) || amount < 0 || amount > 100) {
        return `Cada porcentaje de ${label} debe ser un número entre 0 y 100.`;
      }
      if ((value.split(".")[1]?.length ?? 0) > 2) {
        return `El porcentaje de ${label} admite máximo dos decimales.`;
      }
    }

    const total = shareTotals(participants)[field];
    if (total !== 100) {
      return `El reparto de ${label} debe sumar exactamente 100 % (actualmente ${total.toFixed(2)} %).`;
    }
  }
  return null;
}
