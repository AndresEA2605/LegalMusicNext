export type WorkImportStatus = "borrador" | "en_proceso" | "lanzada" | "archivada";

export type WorkImportField =
  | "title"
  | "alternative_title"
  | "status"
  | "work_type"
  | "genre"
  | "release_date"
  | "language"
  | "isrc"
  | "iswc"
  | "audio_drive_url"
  | "audio_drive_url_alt"
  | "artist_participants"
  | "producers"
  | "description"
  | "notes";

export type WorkColumnMapping = Record<WorkImportField, string | null>;

export type WorkImportRow = {
  rowNumber: number;
  title: string;
  alternative_title: string | null;
  status: WorkImportStatus;
  raw_status: string | null;
  work_type: string | null;
  genre: string | null;
  release_date: string | null;
  language: string | null;
  isrc: string | null;
  iswc: string | null;
  audio_drive_url: string | null;
  participants_text: string | null;
  producers_text: string | null;
  description: string | null;
  notes: string | null;
};

export type WorkImportRowError = {
  rowNumber: number;
  title: string;
  message: string;
};

export type WorkImportBuildResult = {
  items: WorkImportRow[];
  errors: WorkImportRowError[];
  skippedBlankRows: number;
};

export type WorkImportFieldSpec = {
  field: WorkImportField;
  label: string;
  required?: boolean;
  hint: string;
  aliases: string[];
};

export const workImportMaxRows = 500;
export const workImportMaxFileBytes = 5 * 1024 * 1024;

export const workImportFieldSpecs: WorkImportFieldSpec[] = [
  {
    field: "title",
    label: "Título",
    required: true,
    hint: "Obligatorio. Nombre principal de la obra o canción.",
    aliases: [
      "titulo", "title", "nombre", "nombre de la obra", "titulo de la obra", "titulo de la cancion",
      "titulo cancion", "nombre de la cancion", "nombre cancion", "obra", "cancion", "tema", "tema musical",
      "track", "song", "song title", "work title",
    ],
  },
  {
    field: "audio_drive_url",
    label: "Link de Google Drive (audio)",
    hint: "Enlace del archivo de audio en Drive para reproducirla.",
    aliases: [
      "audio_drive_url", "link drive", "link de drive", "link de google drive", "enlace drive", "enlace de drive",
      "url drive", "google drive", "drive", "audio drive", "link archivo wav", "archivo wav", "link wav",
      "link audio", "link de audio", "enlace audio", "url audio", "link cancion", "enlace cancion",
      "audio url", "audio", "enlace", "link", "url",
    ],
  },
  {
    field: "audio_drive_url_alt",
    label: "Link alternativo (MP3 / respaldo)",
    hint: "Opcional. Se usa si la fila no tiene enlace en la columna principal de audio.",
    aliases: [
      "link archivo mp3", "archivo mp3", "link mp3", "mp3", "audio alternativo", "link alternativo",
      "enlace mp3", "enlace alternativo", "link 2",
    ],
  },
  {
    field: "alternative_title",
    label: "Título alternativo",
    hint: "Versión, subtítulo o remix (opcional).",
    aliases: ["titulo alternativo", "alternative title", "alternative_title", "alt title", "subtitulo", "subtitle", "version"],
  },
  {
    field: "status",
    label: "Estado",
    hint: "Borrador, en proceso, lanzada o archivada (por defecto borrador).",
    aliases: ["estado", "status", "situacion", "state"],
  },
  {
    field: "work_type",
    label: "Tipo de obra",
    hint: "Ej. Sencillo, EP, Álbum, Instrumental, Demo.",
    aliases: ["tipo", "tipo de obra", "work_type", "work type", "formato", "format", "tipo lanzamiento", "release type"],
  },
  {
    field: "genre",
    label: "Género",
    hint: "Ej. Reguetón, Pop, Rock, Trap latino.",
    aliases: ["genero", "genre", "estilo", "style"],
  },
  {
    field: "release_date",
    label: "Fecha de lanzamiento / creación",
    hint: "Acepta fechas de Excel, AAAA-MM-DD o DD/MM/AAAA.",
    aliases: [
      "fecha de lanzamiento", "fecha lanzamiento", "release_date", "release date", "lanzamiento",
      "fecha publicacion", "release", "fecha de creacion", "fecha creacion", "fecha",
    ],
  },
  {
    field: "language",
    label: "Idioma",
    hint: "Ej. Español, Inglés.",
    aliases: ["idioma", "language", "lenguaje"],
  },
  {
    field: "isrc",
    label: "ISRC",
    hint: "Código de grabación (hasta 12 caracteres).",
    aliases: ["isrc", "codigo isrc", "isrc code"],
  },
  {
    field: "iswc",
    label: "ISWC",
    hint: "Código de obra musical (ej. T-034.524.680-1).",
    aliases: ["iswc", "codigo iswc", "iswc code"],
  },
  {
    field: "artist_participants",
    label: "Artista / Participantes",
    hint: "Usado para filtrar y verificar que los temas correspondan al artista.",
    aliases: ["participantes", "artista", "artistas", "artista productor", "colaboradores", "interprete", "interpretes", "participants", "artists"],
  },
  {
    field: "producers",
    label: "Productor(es)",
    hint: "También se revisa en la doble verificación por artista.",
    aliases: ["productor", "productor es", "productores", "producer", "producers"],
  },
  {
    field: "description",
    label: "Descripción",
    hint: "Resumen creativo o detalles generales.",
    aliases: ["descripcion", "description", "resumen", "sinopsis", "detalle", "detalles"],
  },
  {
    field: "notes",
    label: "Notas internas",
    hint: "Comentarios visibles solo para tu estudio.",
    aliases: ["notas", "notas internas", "notes", "observaciones", "comentarios", "comment", "comments"],
  },
];

export function normalizeHeaderName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[_/\\.-]+/g, " ")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function suggestWorkColumnMapping(headers: string[]): WorkColumnMapping {
  const mapping = Object.fromEntries(
    workImportFieldSpecs.map((spec) => [spec.field, null]),
  ) as WorkColumnMapping;

  const cleanHeaders = headers
    .map((raw) => ({ raw, normalized: normalizeHeaderName(raw) }))
    .filter((header) => header.normalized.length > 0);
  const usedHeaders = new Set<string>();

  for (const spec of workImportFieldSpecs) {
    const exactMatch = cleanHeaders.find(
      (header) => !usedHeaders.has(header.raw) && spec.aliases.includes(header.normalized),
    );
    if (exactMatch) {
      mapping[spec.field] = exactMatch.raw;
      usedHeaders.add(exactMatch.raw);
    }
  }

  for (const spec of workImportFieldSpecs) {
    if (mapping[spec.field]) continue;
    const partialMatch = cleanHeaders.find(
      (header) => !usedHeaders.has(header.raw)
        && spec.aliases.some((alias) => alias.length >= 4 && (header.normalized.includes(alias) || alias.includes(header.normalized))),
    );
    if (partialMatch) {
      mapping[spec.field] = partialMatch.raw;
      usedHeaders.add(partialMatch.raw);
    }
  }

  return mapping;
}

export function detectHeaderRowIndex(rows: string[][]): number {
  const titleAliases = workImportFieldSpecs[0].aliases;
  const limit = Math.min(rows.length - 1, 1500);
  let bestIndex = 0;
  let bestScore = -1;

  for (let index = 0; index < limit; index += 1) {
    const row = rows[index];
    const normalizedCells = row.map((cell) => normalizeHeaderName(cell)).filter(Boolean);
    if (normalizedCells.length < 2) continue;

    let hasTitleHit = false;
    let aliasHits = 0;
    for (const spec of workImportFieldSpecs) {
      const exact = normalizedCells.some((cell) => spec.aliases.includes(cell));
      const partial = !exact && normalizedCells.some(
        (cell) => spec.aliases.some((alias) => alias.length >= 4 && cell.includes(alias)),
      );
      if (exact || partial) {
        if (spec.field === "title") {
          hasTitleHit = true;
          aliasHits += exact ? 12 : 8;
        } else {
          aliasHits += exact ? 2 : 1;
        }
      }
    }
    const titleBonus = hasTitleHit
      ? 1000
      : normalizedCells.some((cell) => titleAliases.some((alias) => cell === alias))
        ? 1000
        : 0;
    const score = titleBonus + aliasHits * 100 + normalizedCells.length;
    if (aliasHits > 0 && score > bestScore) {
      bestScore = score;
      bestIndex = index;
    }
  }
  return bestIndex;
}

export function scoreWorksheetCandidate(sheetName: string, headers: string[], rowCount: number): number {
  const mapping = suggestWorkColumnMapping(headers);
  const mappedCount = Object.values(mapping).filter(Boolean).length;
  const normalizedName = normalizeHeaderName(sheetName);
  let score = mappedCount * 50 + Math.min(rowCount, 100);
  if (mapping.title) score += 2000;
  if (mapping.audio_drive_url || mapping.audio_drive_url_alt) score += 250;
  if (/(maqueta|obra|catalogo|cancion|tema|repertorio|track|songs|works)/.test(normalizedName)) score += 300;
  if (/(vista maestra|plantilla|resumen|summary)/.test(normalizedName)) score -= 120;
  return score;
}

export function normalizeWorkStatus(raw: string): { status: WorkImportStatus } {
  const normalized = normalizeHeaderName(raw);
  if (!normalized) return { status: "borrador" };
  if (["lanzada", "lanzado", "publicada", "publicado", "released", "published", "live"].includes(normalized)) {
    return { status: "lanzada" };
  }
  if (["archivada", "archivado", "archived", "descartada", "cancelada"].includes(normalized)) {
    return { status: "archivada" };
  }
  if (
    [
      "en proceso", "proceso", "in progress", "produccion", "en produccion", "mixmas", "mix",
      "master", "mezcla", "distribucion", "proxima a lanzamiento", "en preparacion",
    ].includes(normalized)
  ) {
    return { status: "en_proceso" };
  }
  return { status: "borrador" };
}

function validCalendarIsoDate(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (
    candidate.getUTCFullYear() !== year
    || candidate.getUTCMonth() + 1 !== month
    || candidate.getUTCDate() !== day
  ) {
    return null;
  }
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function normalizeWorkDate(raw: string): { date: string | null; error?: string } {
  const value = raw.trim();
  if (!value) return { date: null };

  const isoMatch = value.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    const formatted = validCalendarIsoDate(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    return formatted ? { date: formatted } : { date: null, error: `fecha «${value}» no es válida` };
  }

  const dmyMatch = value.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const formatted = validCalendarIsoDate(Number(dmyMatch[3]), Number(dmyMatch[2]), Number(dmyMatch[1]));
    return formatted ? { date: formatted } : { date: null, error: `fecha «${value}» no es válida` };
  }

  if (/^\d{4,6}(?:\.\d+)?$/.test(value)) {
    const serial = Math.floor(Number(value));
    if (serial > 59 && serial < 100000) {
      const utcMs = Date.UTC(1899, 11, 30) + serial * 86_400_000;
      const parsed = new Date(utcMs);
      const formatted = validCalendarIsoDate(parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, parsed.getUTCDate());
      if (formatted) return { date: formatted };
    }
  }

  return { date: null, error: `fecha «${value}» no reconocida (usa AAAA-MM-DD o DD/MM/AAAA)` };
}

export function unwrapGoogleRedirectUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    if ((url.hostname === "www.google.com" || url.hostname === "google.com") && url.pathname === "/url") {
      const target = url.searchParams.get("q") || url.searchParams.get("url");
      if (target && /^https?:\/\//i.test(target)) return target.trim();
    }
  } catch {
    return trimmed;
  }
  return trimmed;
}

export function normalizeDriveAudioUrl(raw: string): { url: string | null; error?: string } {
  const unwrapped = unwrapGoogleRedirectUrl(raw);
  const trimmed = unwrapped.trim();
  if (!trimmed) return { url: null };

  const looksLikeUrl = /^(https?:\/\/|www\.|(?:drive|docs|drive\.usercontent)\.google\.com\/)/i.test(trimmed);
  if (!looksLikeUrl) {
    return { url: null };
  }

  const withScheme = /^(drive|docs|drive\.usercontent)\.google\.com\//i.test(trimmed)
    ? `https://${trimmed}`
    : /^www\.google\.com\//i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return { url: null, error: `el link de Drive «${trimmed}» no es una URL válida` };
  }

  if (
    parsed.protocol !== "https:"
    || !["drive.google.com", "docs.google.com", "drive.usercontent.google.com"].includes(parsed.hostname)
  ) {
    return { url: null, error: "el link de audio debe ser un enlace https:// de drive.google.com" };
  }

  if (/\/folders\/[a-zA-Z0-9_-]+/.test(parsed.pathname)) {
    return { url: null, error: "el link apunta a una carpeta de Drive; pega el enlace directo al archivo de audio" };
  }

  const fileId = parsed.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/)?.[1] ?? parsed.searchParams.get("id");
  if (!fileId || !/^[a-zA-Z0-9_-]{10,}$/.test(fileId)) {
    return { url: null, error: "el link de Drive no contiene un ID de archivo válido" };
  }

  return { url: parsed.toString() };
}

export function buildWorkImportsFromGrid(
  headers: string[],
  rows: string[][],
  mapping: WorkColumnMapping,
): WorkImportBuildResult {
  const headerIndex = new Map<string, number>();
  headers.forEach((header, index) => {
    if (!headerIndex.has(header)) headerIndex.set(header, index);
  });

  const mappedIndexes = Object.values(mapping)
    .map((header) => (header ? headerIndex.get(header) : undefined))
    .filter((index): index is number => index !== undefined);

  const cell = (row: string[], field: WorkImportField) => {
    const columnHeader = mapping[field];
    if (!columnHeader) return "";
    const position = headerIndex.get(columnHeader);
    return position === undefined ? "" : (row[position] ?? "").trim();
  };

  const items: WorkImportRow[] = [];
  const errors: WorkImportRowError[] = [];
  let skippedBlankRows = 0;
  const seenIsrc = new Map<string, number>();
  const seenIswc = new Map<string, number>();

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex += 1) {
    const row = rows[rowIndex];
    const rowNumber = rowIndex + 2;
    const hasMappedValue = mappedIndexes.some((index) => (row[index] ?? "").trim().length > 0);
    if (!hasMappedValue) {
      skippedBlankRows += 1;
      continue;
    }

    if (items.length + errors.length >= workImportMaxRows) {
      errors.push({
        rowNumber,
        title: cell(row, "title") || `Fila ${rowNumber}`,
        message: `El archivo supera el máximo de ${workImportMaxRows} obras por importación.`,
      });
      break;
    }

    const title = cell(row, "title");
    if (!title) {
      errors.push({ rowNumber, title: `Fila ${rowNumber}`, message: "Falta el título obligatorio de la obra." });
      continue;
    }
    if (title.length > 240) {
      errors.push({ rowNumber, title, message: "El título supera los 240 caracteres." });
      continue;
    }

    const alternativeTitleRaw = cell(row, "alternative_title");
    if (alternativeTitleRaw.length > 240) {
      errors.push({ rowNumber, title, message: "El título alternativo supera los 240 caracteres." });
      continue;
    }

    const statusRaw = cell(row, "status");
    const statusResult = normalizeWorkStatus(statusRaw);

    const releaseDateResult = normalizeWorkDate(cell(row, "release_date"));
    if (releaseDateResult.error) {
      errors.push({ rowNumber, title, message: releaseDateResult.error });
      continue;
    }

    const primaryDrive = normalizeDriveAudioUrl(cell(row, "audio_drive_url"));
    const altDrive = !primaryDrive.url ? normalizeDriveAudioUrl(cell(row, "audio_drive_url_alt")) : { url: null };
    const resolvedDriveUrl = primaryDrive.url ?? altDrive.url;
    if (!resolvedDriveUrl && (primaryDrive.error || altDrive.error)) {
      errors.push({ rowNumber, title, message: primaryDrive.error ?? altDrive.error ?? "Enlace de Drive no válido." });
      continue;
    }

    const isrcInput = cell(row, "isrc").toUpperCase();
    const isrcCompact = isrcInput.replace(/[^A-Z0-9]/g, "");
    const isrcRaw = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrcCompact) ? isrcCompact : isrcInput;
    if (isrcRaw.length > 12) {
      errors.push({ rowNumber, title, message: "El código ISRC no debe superar los 12 caracteres." });
      continue;
    }
    if (isrcRaw) {
      const previousRow = seenIsrc.get(isrcRaw);
      if (previousRow !== undefined) {
        errors.push({ rowNumber, title, message: `El ISRC ${isrcRaw} está repetido (ya aparece en la fila ${previousRow}).` });
        continue;
      }
      seenIsrc.set(isrcRaw, rowNumber);
    }

    const iswcRaw = cell(row, "iswc").toUpperCase();
    if (iswcRaw.length > 20) {
      errors.push({ rowNumber, title, message: "El código ISWC no debe superar los 20 caracteres." });
      continue;
    }
    if (iswcRaw) {
      const previousRow = seenIswc.get(iswcRaw);
      if (previousRow !== undefined) {
        errors.push({ rowNumber, title, message: `El ISWC ${iswcRaw} está repetido (ya aparece en la fila ${previousRow}).` });
        continue;
      }
      seenIswc.set(iswcRaw, rowNumber);
    }

    const descriptionRaw = cell(row, "description");
    if (descriptionRaw.length > 4000) {
      errors.push({ rowNumber, title, message: "La descripción supera los 4000 caracteres." });
      continue;
    }
    const notesRaw = cell(row, "notes");
    if (notesRaw.length > 4000) {
      errors.push({ rowNumber, title, message: "Las notas superan los 4000 caracteres." });
      continue;
    }

    const optionalText = (value: string, max = 120) => {
      if (!value) return null;
      return value.slice(0, max);
    };

    items.push({
      rowNumber,
      title,
      alternative_title: alternativeTitleRaw || null,
      status: statusResult.status,
      raw_status: statusRaw || null,
      work_type: optionalText(cell(row, "work_type")),
      genre: optionalText(cell(row, "genre")),
      release_date: releaseDateResult.date,
      language: optionalText(cell(row, "language")),
      isrc: isrcRaw || null,
      iswc: iswcRaw || null,
      audio_drive_url: resolvedDriveUrl,
      participants_text: cell(row, "artist_participants") || null,
      producers_text: cell(row, "producers") || null,
      description: descriptionRaw || null,
      notes: notesRaw || null,
    });
  }

  return { items, errors, skippedBlankRows };
}

const genericSheetPattern = /^(registro|maqueta|obra|obras|catalogo|repertorio|vista maestra|convocatoria|compromiso|plantilla|hoja|sheet|csv|data|sin nombre|unnamed)\b/i;

export function detectSheetArtistName(sheetName: string, bannerRows: string[][]): string | null {
  for (const row of bannerRows.slice(0, 4)) {
    for (let index = 0; index < row.length; index += 1) {
      const value = (row[index] ?? "").trim();
      const normalized = normalizeHeaderName(value);
      if (normalized === "nombre de la pestana" || normalized === "artista") {
        const candidate = (row[index + 1] ?? "").trim();
        if (candidate && !genericSheetPattern.test(normalizeHeaderName(candidate))) {
          return candidate;
        }
      }
      const templateMatch = value.match(/^([^\n—-]+?)\s*[—-]\s*Plantilla de gestión/i);
      if (templateMatch?.[1]) {
        const candidate = templateMatch[1].trim();
        if (candidate && !genericSheetPattern.test(normalizeHeaderName(candidate))) {
          return candidate;
        }
      }
    }
  }
  const cleanSheet = sheetName.trim();
  const normalizedSheet = normalizeHeaderName(cleanSheet);
  if (!normalizedSheet || genericSheetPattern.test(normalizedSheet)) return null;
  if (/(maqueta|obra|catalogo|repertorio|vista maestra|convocatoria|compromiso|sin nombre)/i.test(normalizedSheet)) {
    return null;
  }
  return cleanSheet;
}

const ignoredArtistTokens = new Set([
  "falta",
  "sin definir",
  "por definir",
  "n/a",
  "na",
  "ninguno",
  "ninguna",
  "ejemplo",
  "desconocido",
  "varios",
  "etc",
  "tbd",
]);

export type WorkPersonType = "individual" | "band" | "company" | "other";

export type WorkPersonCandidate = {
  key: string;
  displayName: string;
  personType: WorkPersonType;
  roles: string[];
  trackCount: number;
  isArtist: boolean;
  isProducer: boolean;
};

export type WorkCreditLink = {
  key: string;
  displayName: string;
  roles: string[];
};

export function normalizePersonKey(value: string): string {
  return normalizeHeaderName(value);
}

function formatPersonToken(raw: string): string {
  const cleaned = raw.trim();
  if (!cleaned) return "";
  return cleaned
    .split(/\s+/)
    .map((word) => (word === word.toLowerCase() ? `${word.charAt(0).toUpperCase()}${word.slice(1)}` : word))
    .join(" ");
}

function preferPersonDisplayName(existing: string | undefined, rawToken: string): string {
  const formatted = formatPersonToken(rawToken);
  if (!existing) return formatted;
  const rawHasIntentionalUpper = rawToken !== rawToken.toLowerCase();
  if (rawHasIntentionalUpper && formatted !== existing && existing === formatPersonToken(existing.toLowerCase())) {
    return rawToken.trim();
  }
  return existing;
}

function splitArtistTokens(value: string | null): string[] {
  if (!value) return [];
  return value
    .split(/[,;/|]+|\s+\bx\b\s+|\s+&\s+/i)
    .map((part) => part.replace(/\([^)]*\)/g, "").replace(/^[\s.:;\-–—]+|[\s.:;\-–—]+$/g, "").trim())
    .filter((part) => part.length >= 2 && !ignoredArtistTokens.has(normalizeHeaderName(part)));
}

export function extractRowCreditLinks(row: WorkImportRow): WorkCreditLink[] {
  const byKey = new Map<string, { displayName: string; isArtist: boolean; isProducer: boolean }>();

  for (const raw of splitArtistTokens(row.participants_text)) {
    const key = normalizePersonKey(raw);
    if (!key) continue;
    const existing = byKey.get(key);
    byKey.set(key, {
      displayName: preferPersonDisplayName(existing?.displayName, raw),
      isArtist: true,
      isProducer: existing?.isProducer ?? false,
    });
  }

  for (const raw of splitArtistTokens(row.producers_text)) {
    const key = normalizePersonKey(raw);
    if (!key) continue;
    const existing = byKey.get(key);
    byKey.set(key, {
      displayName: preferPersonDisplayName(existing?.displayName, raw),
      isArtist: existing?.isArtist ?? false,
      isProducer: true,
    });
  }

  return [...byKey.entries()].map(([key, info]) => {
    const roles: string[] = [];
    if (info.isArtist) roles.push("Artista");
    if (info.isProducer) roles.push("Productor/a musical");
    return {
      key,
      displayName: info.displayName,
      roles,
    };
  });
}

export function extractPeopleCandidatesFromWorkRows(
  rows: WorkImportRow[],
  detectedSheetArtist?: string | null,
): WorkPersonCandidate[] {
  const byKey = new Map<string, {
    displayName: string;
    trackCount: number;
    isArtist: boolean;
    isProducer: boolean;
  }>();

  for (const row of rows) {
    for (const credit of extractRowCreditLinks(row)) {
      const existing = byKey.get(credit.key);
      const isArtist = credit.roles.includes("Artista") || (existing?.isArtist ?? false);
      const isProducer = credit.roles.includes("Productor/a musical") || (existing?.isProducer ?? false);
      byKey.set(credit.key, {
        displayName: preferPersonDisplayName(existing?.displayName, credit.displayName),
        trackCount: (existing?.trackCount ?? 0) + 1,
        isArtist,
        isProducer,
      });
    }
  }

  if (detectedSheetArtist?.trim()) {
    const sheetKey = normalizePersonKey(detectedSheetArtist);
    if (sheetKey && !byKey.has(sheetKey) && !ignoredArtistTokens.has(sheetKey)) {
      byKey.set(sheetKey, {
        displayName: formatPersonToken(detectedSheetArtist),
        trackCount: 0,
        isArtist: true,
        isProducer: false,
      });
    }
  }

  return [...byKey.entries()]
    .map(([key, info]) => {
      const roles: string[] = [];
      if (info.isArtist) roles.push("Artista");
      if (info.isProducer) roles.push("Productor/a musical");
      return {
        key,
        displayName: info.displayName,
        personType: "individual" as WorkPersonType,
        roles,
        trackCount: info.trackCount,
        isArtist: info.isArtist,
        isProducer: info.isProducer,
      };
    })
    .sort((a, b) => (b.trackCount - a.trackCount) || a.displayName.localeCompare(b.displayName, "es"));
}

export function extractArtistsFromWorkRows(rows: WorkImportRow[]): string[] {
  return extractPeopleCandidatesFromWorkRows(rows)
    .map((candidate) => candidate.displayName)
    .sort((a, b) => a.localeCompare(b, "es"));
}

export function rowMatchesArtist(row: WorkImportRow, targetArtist: string): boolean {
  const target = normalizeHeaderName(targetArtist);
  if (!target) return true;

  const explicitFields = [row.participants_text, row.producers_text].filter((value): value is string => Boolean(value));
  const searchPool = explicitFields.length > 0
    ? explicitFields
    : [row.title, row.alternative_title ?? "", row.notes ?? ""];

  for (const text of searchPool) {
    const tokens = splitArtistTokens(text).map((token) => normalizeHeaderName(token));
    if (tokens.some((token) => token === target)) return true;
    const normalizedText = normalizeHeaderName(text);
    const words = normalizedText.split(" ");
    if (words.includes(target) || normalizedText === target) return true;
  }
  return false;
}

export function validateEditableWorkRows(rows: WorkImportRow[]): WorkImportRowError[] {
  const errors: WorkImportRowError[] = [];
  const seenIsrc = new Map<string, number>();
  const seenIswc = new Map<string, number>();

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const lineLabel = row.rowNumber || index + 1;
    const title = row.title.trim();
    if (!title) {
      errors.push({ rowNumber: lineLabel, title: `Fila ${lineLabel}`, message: "Falta el título obligatorio." });
      continue;
    }
    if (title.length > 240) {
      errors.push({ rowNumber: lineLabel, title, message: "El título supera los 240 caracteres." });
    }
    if (row.audio_drive_url) {
      const drive = normalizeDriveAudioUrl(row.audio_drive_url);
      if (drive.error || !drive.url) {
        errors.push({
          rowNumber: lineLabel,
          title,
          message: drive.error ?? "El enlace de Drive no es un enlace directo válido al archivo.",
        });
      }
    }
    if (row.release_date) {
      const dateCheck = normalizeWorkDate(row.release_date);
      if (dateCheck.error) {
        errors.push({ rowNumber: lineLabel, title, message: dateCheck.error });
      }
    }
    const isrc = (row.isrc ?? "").trim().toUpperCase();
    if (isrc) {
      if (isrc.length > 12) {
        errors.push({ rowNumber: lineLabel, title, message: "El ISRC no debe superar los 12 caracteres." });
      } else if (seenIsrc.has(isrc)) {
        errors.push({ rowNumber: lineLabel, title, message: `ISRC ${isrc} repetido dentro de la lista.` });
      } else {
        seenIsrc.set(isrc, lineLabel);
      }
    }
    const iswc = (row.iswc ?? "").trim().toUpperCase();
    if (iswc) {
      if (iswc.length > 20) {
        errors.push({ rowNumber: lineLabel, title, message: "El ISWC no debe superar los 20 caracteres." });
      } else if (seenIswc.has(iswc)) {
        errors.push({ rowNumber: lineLabel, title, message: `ISWC ${iswc} repetido dentro de la lista.` });
      } else {
        seenIswc.set(iswc, lineLabel);
      }
    }
  }
  return errors;
}
