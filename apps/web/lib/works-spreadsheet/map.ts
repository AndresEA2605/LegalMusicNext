import { normalizeHeaderName } from "./parse";
import {
  workImportMaxRows,
  type WorkColumnMapping,
  type WorkCreditLink,
  type WorkImportBuildResult,
  type WorkImportField,
  type WorkImportRow,
  type WorkImportRowError,
  type WorkPersonCandidate,
  type WorkPersonType,
} from "./types";
import { normalizeDriveAudioUrl, normalizeWorkDate, normalizeWorkStatus } from "./validate";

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

function checkUniqueCode(
  code: string,
  maxLen: number,
  label: string,
  seen: Map<string, number>,
  rowNumber: number,
): string | null {
  if (!code) return null;
  if (code.length > maxLen) return `El código ${label} no debe superar los ${maxLen} caracteres.`;
  const previousRow = seen.get(code);
  if (previousRow !== undefined) {
    return `El ${label} ${code} está repetido (ya aparece en la fila ${previousRow}).`;
  }
  seen.set(code, rowNumber);
  return null;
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
    const isrcError = checkUniqueCode(isrcRaw, 12, "ISRC", seenIsrc, rowNumber);
    if (isrcError) {
      errors.push({ rowNumber, title, message: isrcError });
      continue;
    }

    const iswcRaw = cell(row, "iswc").toUpperCase();
    const iswcError = checkUniqueCode(iswcRaw, 20, "ISWC", seenIswc, rowNumber);
    if (iswcError) {
      errors.push({ rowNumber, title, message: iswcError });
      continue;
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

    const optionalText = (value: string, max = 120) => (value ? value.slice(0, max) : null);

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
    .map((part) =>
      part
        .replace(/\([^)]*\)/g, "")
        .replace(/^[\s.:;\-–—]+|[\s.:;\-–—]+$/g, "")
        .trim(),
    )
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
  const byKey = new Map<
    string,
    {
      displayName: string;
      trackCount: number;
      isArtist: boolean;
      isProducer: boolean;
    }
  >();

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
    .sort((a, b) => b.trackCount - a.trackCount || a.displayName.localeCompare(b.displayName, "es"));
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
  const searchPool =
    explicitFields.length > 0 ? explicitFields : [row.title, row.alternative_title ?? "", row.notes ?? ""];

  for (const text of searchPool) {
    const tokens = splitArtistTokens(text).map((token) => normalizeHeaderName(token));
    if (tokens.some((token) => token === target)) return true;
    const normalizedText = normalizeHeaderName(text);
    const words = normalizedText.split(" ");
    if (words.includes(target) || normalizedText === target) return true;
  }
  return false;
}
