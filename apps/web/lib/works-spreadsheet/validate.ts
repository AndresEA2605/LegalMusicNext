import { normalizeHeaderName } from "./parse";
import type { WorkImportRow, WorkImportRowError, WorkImportStatus } from "./types";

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
      "en proceso",
      "proceso",
      "in progress",
      "produccion",
      "en produccion",
      "mixmas",
      "mix",
      "master",
      "mezcla",
      "distribucion",
      "proxima a lanzamiento",
      "en preparacion",
    ].includes(normalized)
  ) {
    return { status: "en_proceso" };
  }
  return { status: "borrador" };
}

function validCalendarIsoDate(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const candidate = new Date(Date.UTC(year, month - 1, day));
  if (candidate.getUTCFullYear() !== year || candidate.getUTCMonth() + 1 !== month || candidate.getUTCDate() !== day) {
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
    parsed.protocol !== "https:" ||
    !["drive.google.com", "docs.google.com", "drive.usercontent.google.com"].includes(parsed.hostname)
  ) {
    return { url: null, error: "el link de audio debe ser un enlace https:// de drive.google.com" };
  }

  if (/\/folders\/[a-zA-Z0-9_-]+/.test(parsed.pathname)) {
    return { url: null, error: "el link apunta a una carpeta de Drive; pega el enlace directo al archivo de audio" };
  }

  const fileId =
    parsed.pathname.match(/\/file\/(?:u\/\d+\/)?d\/([a-zA-Z0-9_-]+)/)?.[1] ?? parsed.searchParams.get("id");
  if (!fileId || !/^[a-zA-Z0-9_-]{10,}$/.test(fileId)) {
    return { url: null, error: "el link de Drive no contiene un ID de archivo válido" };
  }

  return { url: parsed.toString() };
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
