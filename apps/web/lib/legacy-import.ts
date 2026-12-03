type UnknownRecord = Record<string, unknown>;
const collections = ["people", "works", "contracts", "payments", "events", "riders"] as const;
type Collection = (typeof collections)[number];
type ImportPayload = Record<Collection, UnknownRecord[]>;

const record = (value: unknown): UnknownRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? value as UnknownRecord : {};
const text = (value: unknown) => typeof value === "string" || typeof value === "number" ? String(value).trim() : "";
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const normalized = (value: unknown) => text(value).toLocaleLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

function required(value: unknown, label: string) {
  const result = text(value);
  if (!result) throw new Error(`Hay un registro sin ${label}. Corrige el archivo y vuelve a seleccionarlo.`);
  return result;
}

function date(value: unknown, label: string, optional = false): string | null {
  const input = text(value);
  if (!input && optional) return null;
  if (!input) throw new Error(`Hay un registro sin fecha de ${label}.`);
  const parsed = /^\d{4}-\d{2}-\d{2}$/.test(input) ? new Date(`${input}T00:00:00.000Z`) : new Date(input);
  if (Number.isNaN(parsed.valueOf()) || (/^\d{4}-\d{2}-\d{2}$/.test(input) && parsed.toISOString().slice(0, 10) !== input)) {
    throw new Error(`La fecha "${input}" de ${label} no es válida.`);
  }
  return parsed.toISOString().slice(0, 10);
}

function amountMinor(value: unknown, label: string, optional = false): number | null {
  if ((value === null || value === undefined || value === "") && optional) return null;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 9_000_000_000_000) {
    throw new Error(`El valor de ${label} debe ser un número no negativo.`);
  }
  return Math.round(amount * 100);
}

function idOf(item: UnknownRecord, index: number, kind: string) {
  return required(item.id ?? `${kind}-${index + 1}`, `identificador de ${kind}`);
}

function status(value: unknown, map: Record<string, string>, fallback: string) {
  return map[normalized(value)] ?? fallback;
}

function assertUniqueIds(items: UnknownRecord[], kind: string) {
  const ids = new Set<string>();
  items.forEach((item, index) => {
    const id = idOf(item, index, kind);
    if (ids.has(id)) throw new Error(`El archivo tiene identificadores duplicados en ${kind} (${id}).`);
    ids.add(id);
  });
}

export function normalizeLegacyExport(input: unknown): { sourceId: string; payload: ImportPayload; counts: Record<Collection, number>; synthesizedClients: number; warnings: string[] } {
  const backup = record(input);
  if (backup.format !== "legalmusic-local-export" || backup.version !== 1) {
    throw new Error("El archivo no es una exportación compatible de LegalMusic.");
  }
  const sourceId = required(backup.sourceId, "identificador de la exportación");
  if (sourceId.length > 180) throw new Error("El identificador de exportación no es válido.");
  const sourceData = record(backup.data);
  const source: Record<Collection, UnknownRecord[]> = Object.fromEntries(collections.map((key) => {
    const values = sourceData[key];
    if (values !== undefined && !Array.isArray(values)) throw new Error(`La sección ${key} no contiene una lista válida.`);
    return [key, list(values).map(record)];
  })) as Record<Collection, UnknownRecord[]>;
  collections.forEach((kind) => assertUniqueIds(source[kind], kind));

  const peopleByName = new Map<string, string>();
  const people = source.people.map((item, index) => {
    const id = idOf(item, index, "persona");
    const displayName = required(item.fullName ?? item.displayName ?? item.name, "nombre de persona");
    peopleByName.set(normalized(displayName), id);
    return {
      id,
      display_name: displayName,
      person_type: status(item.personType, { persona: "individual", natural: "individual", individual: "individual", empresa: "company", company: "company", banda: "band" }, "other"),
      roles: list(item.roles).map(text).filter(Boolean),
      email: text(item.email) || null,
      phone: text(item.phone ?? item.telefono) || null,
      whatsapp: text(item.whatsapp) || null,
      city: text(item.city) || null,
      company_name: text(item.company) || null,
      notes: [text(item.notes), text(item.document) || text(item.address) ? `Datos de perfil heredados: ${JSON.stringify({
        document: text(item.document) || undefined, address: text(item.address) || undefined,
      })}` : ""].filter(Boolean).join("\n\n") || null,
    };
  });

  let synthesizedClients = 0;
  const contracts = source.contracts.map((item, index) => {
    const id = idOf(item, index, "contrato");
    const client = text(item.client ?? item.clientName);
    let personId = text(item.personId) || peopleByName.get(normalized(client)) || "";
    if (client && !personId) {
      personId = `legacy-client-${index}-${normalized(client).slice(0, 100)}`;
      const uniqueId = personId;
      if (!people.some((person) => person.id === uniqueId)) {
        people.push({
          id: uniqueId, display_name: client, person_type: "other", roles: [],
          email: null, phone: text(item.telefono ?? item.phone) || null, whatsapp: null,
          city: null, company_name: null, notes: "Contacto creado automáticamente durante la importación del contrato.",
        });
        peopleByName.set(normalized(client), uniqueId);
        synthesizedClients += 1;
      }
    }
    const paymentFrequency = status(item.paymentFrequency, {
      unico: "unico", diario: "diario", semanal: "semanal", quincenal: "quincenal",
      mensual: "mensual", bimestral: "bimestral", trimestral: "trimestral", semestral: "semestral",
      anual: "anual", personalizado: "personalizado",
    }, "");
    return {
      id, title: required(item.title ?? item.name, "título de contrato"),
      contract_type: text(item.type ?? item.contractType) || "other",
      person_id: personId || null,
      amount_minor: amountMinor(item.amount ?? item.amount_minor, `contrato ${id}`) ?? 0,
      currency: "COP",
      start_date: date(item.startDate, `inicio del contrato ${id}`, true),
      end_date: date(item.endDate, `fin del contrato ${id}`, true),
      status: status(item.status, {
        firmado: "firmado", signed: "firmado", vigente: "en_ejecucion", activo: "en_ejecucion",
        en_ejecucion: "en_ejecucion", completado: "completado", finalizado: "completado",
        cancelado: "cancelado", cancelled: "cancelado",
      }, "borrador"),
      description: text(item.description ?? item.notes) || null,
      payment_frequency: paymentFrequency || null,
      installment_minor: amountMinor(item.installmentValue, `cuota del contrato ${id}`, true),
      first_installment_minor: amountMinor(item.firstInstallmentValue, `primera cuota del contrato ${id}`, true),
      payment_day: Number(item.paymentDay) || null,
      custom_days: Number(item.customDays) || null,
      work_ids: [
        ...list(item.workIds).map(text),
        ...source.works.filter((work) => list(work.contractIds).map(text).includes(id)).map((work) => text(work.id)),
      ].filter((value, position, values) => value && values.indexOf(value) === position),
    };
  });
  const contractIds = new Set(contracts.map((item) => item.id));
  const workIds = new Set(source.works.map((item, index) => idOf(item, index, "obra")));
  const eventIds = new Set(source.events.map((item, index) => idOf(item, index, "evento")));
  const warnings: string[] = [];
  const missingContractPeople = contracts.filter((item) => item.person_id && !people.some((person) => person.id === item.person_id)).length;
  if (missingContractPeople) warnings.push(`${missingContractPeople} contrato(s) tienen una persona relacionada que no existe; se importarán sin esa relación.`);
  const orphanPaymentCount = source.payments.filter((item) => !contractIds.has(text(item.contractId))).length;
  if (orphanPaymentCount) warnings.push(`${orphanPaymentCount} pago(s) sin contrato válido no se importarán.`);
  const orphanRiderCount = source.riders.filter((item) => !eventIds.has(text(item.eventId))).length;
  if (orphanRiderCount) warnings.push(`${orphanRiderCount} rider(s) sin evento válido no se importarán.`);
  const orphanParticipantCount = source.works.reduce((sum, work) => sum + list(work.participants)
    .filter((participant) => !people.some((person) => person.id === text(record(participant).personId))).length, 0);
  if (orphanParticipantCount) warnings.push(`${orphanParticipantCount} participación(es) sin persona válida no se importarán.`);
  const orphanEventContractCount = source.events.filter((item) => text(item.contractId) && !contractIds.has(text(item.contractId))).length;
  if (orphanEventContractCount) warnings.push(`${orphanEventContractCount} evento(s) tienen un contrato inexistente; se importarán sin esa relación.`);
  const orphanWorkLinkCount = source.works.reduce((sum, work) => sum
    + list(work.contractIds).filter((value) => !contractIds.has(text(value))).length
    + list(work.eventIds).filter((value) => !eventIds.has(text(value))).length, 0);
  if (orphanWorkLinkCount) warnings.push(`${orphanWorkLinkCount} relación(es) de obra con contrato o evento inexistente no se importarán.`);
  if (source.works.some((work) => list(work.riderIds).length)) {
    warnings.push("El modelo nuevo no tiene una relación directa obra-rider; esos identificadores se conservarán en las notas de la obra.");
  }
  const orphanEventPeopleCount = source.events.filter((item) => {
    const personId = text(item.personId);
    const artist = normalized(item.artist);
    return (personId && !people.some((person) => person.id === personId)) || (artist && !peopleByName.has(artist));
  }).length;
  if (orphanEventPeopleCount) warnings.push(`${orphanEventPeopleCount} evento(s) tienen una persona artista inexistente; se importarán sin esa relación.`);
  if (source.people.some((person) => text(person.document) || text(person.address))) {
    warnings.push("Documentos de identidad y direcciones no tienen campos propios en el modelo nuevo; se conservarán en las notas de cada persona.");
  }

  const works = source.works.map((item, index) => {
    const id = idOf(item, index, "obra");
    const legacyMetadata = ["platforms", "rights", "documents", "riderIds"].some((key) => list(item[key]).length);
    const notes = [text(item.notes), legacyMetadata ? `Datos adicionales importados: ${JSON.stringify({
      platforms: list(item.platforms), rights: list(item.rights), documents: list(item.documents),
      riderIds: list(item.riderIds),
    })}` : ""].filter(Boolean).join("\n\n") || null;
    return {
      id, title: required(item.title ?? item.name, "título de obra"),
      alternative_title: text(item.alternativeTitle) || null,
      status: status(item.status, { borrador: "borrador", draft: "borrador", en_proceso: "en_proceso", lanzada: "lanzada", released: "lanzada", archivada: "archivada", archived: "archivada" }, "borrador"),
      work_type: text(item.type ?? item.workType) || null,
      genre: text(item.genre) || null,
      release_date: date(item.releaseDate, `lanzamiento de ${id}`, true),
      created_date: date(item.createdDate, `creación de ${id}`, true),
      language: text(item.language) || null,
      duration_seconds: Number(item.durationSeconds) || null,
      internal_code: text(item.code ?? item.internalCode) || null,
      isrc: text(item.isrc) || null,
      iswc: text(item.iswc) || null,
      description: text(item.description) || null,
      notes,
      participants: list(item.participants).map((participant) => {
        const part = record(participant);
        return {
          person_id: text(part.personId), roles: list(part.roles).map(text).filter(Boolean),
          composition_percentage: Number(part.compositionPercentage) || null,
          lyrics_percentage: Number(part.lyricPercentage ?? part.lyricsPercentage) || null,
          publishing_percentage: Number(part.publishingPercentage) || null,
          master_percentage: Number(part.masterPercentage) || null,
        };
      }),
      contract_ids: list(item.contractIds).map(text).filter((value) => contractIds.has(value)),
      event_ids: list(item.eventIds).map(text).filter((value) => eventIds.has(value)),
    };
  });

  const payments = source.payments.filter((item) => contractIds.has(text(item.contractId))).map((item, index) => {
    const id = idOf(item, index, "pago");
    const paymentStatus = status(item.status, { pagado: "paid", paid: "paid", atrasado: "overdue", overdue: "overdue", cancelado: "cancelled", cancelled: "cancelled" }, "pending");
    return {
      id, contract_id: text(item.contractId),
      concept: text(item.concept) || "Pago de contrato",
      amount_minor: amountMinor(item.amount, `pago ${id}`) ?? 0,
      currency: "COP",
      due_date: date(item.dueDate, `vencimiento del pago ${id}`),
      status: paymentStatus,
      paid_at: paymentStatus === "paid" ? date(item.paidDate ?? item.paymentDate ?? item.dueDate, `pago ${id}`) : null,
      payment_method: text(item.paymentMethod) || null,
      notes: text(item.notes) || null,
    };
  });

  const events = source.events.map((item, index) => {
    const id = idOf(item, index, "evento");
    const linkedPerson = text(item.personId) || peopleByName.get(normalized(item.artist)) || "";
    const time = (value: unknown) => /^\d{2}:\d{2}(:\d{2})?$/.test(text(value)) ? text(value) : null;
    return {
      id, name: required(item.name ?? item.artist, "nombre de evento"),
      venue: text(item.venue ?? item.location) || null,
      event_date: date(item.date ?? item.eventDate, `evento ${id}`),
      soundcheck_time: time(item.soundcheckTime),
      show_time: time(item.showTime),
      capacity: Number(item.capacity) || null,
      status: status(item.status, { borrador: "draft", draft: "draft", confirmado: "scheduled", confirmado_: "scheduled", scheduled: "scheduled", completado: "completed", finalizado: "completed", cancelado: "cancelled", cancelled: "cancelled" }, "scheduled"),
      contract_id: contractIds.has(text(item.contractId ?? source.contracts.find((contract) => text(contract.linkedEventId) === id)?.id))
        ? text(item.contractId ?? source.contracts.find((contract) => text(contract.linkedEventId) === id)?.id)
        : null,
      person_id: linkedPerson && people.some((person) => person.id === linkedPerson) ? linkedPerson : null,
      notes: text(item.notes) || null,
      work_ids: [
        ...list(item.workIds).map(text),
        ...source.works.filter((work) => list(work.eventIds).map(text).includes(id)).map((work) => text(work.id)),
      ].filter((value, position, values) => value && workIds.has(value) && values.indexOf(value) === position),
    };
  });
  const eventIdSet = new Set(events.map((item) => item.id));
  const riders = source.riders.filter((item) => eventIdSet.has(text(item.eventId))).map((item, index) => ({
    id: idOf(item, index, "rider"),
    event_id: text(item.eventId),
    pa: text(item.pa) || null,
    monitoring: text(item.monitoring ?? item.monitors) || null,
    backline: text(item.backline) || null,
    production: text(item.production) || null,
    stage_notes: text(item.notes ?? item.stageNotes) || null,
    microphones: list(item.microphones).map((microphone) => {
      const mic = record(microphone);
      return { name: required(mic.name, "nombre de micrófono"), quantity: Number(mic.quantity ?? mic.qty) || 1, intended_use: text(mic.use ?? mic.intendedUse) || null };
    }),
  }));
  works.forEach((work) => {
    work.participants = work.participants.filter((participant) => people.some((person) => person.id === participant.person_id));
  });

  const payload: ImportPayload = { people, works, contracts, payments, events, riders };
  const total = collections.reduce((sum, kind) => sum + payload[kind].length, 0);
  if (total > 5000) throw new Error("El archivo supera el límite de 5.000 registros por importación.");
  return {
    sourceId,
    payload,
    counts: Object.fromEntries(collections.map((kind) => [kind, payload[kind].length])) as Record<Collection, number>,
    synthesizedClients,
    warnings,
  };
}
