import { workImportFieldSpecs, type WorkColumnMapping } from "./types";

const genericSheetPattern =
  /^(registro|maqueta|obra|obras|catalogo|repertorio|vista maestra|convocatoria|compromiso|plantilla|hoja|sheet|csv|data|sin nombre|unnamed)\b/i;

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
  const mapping = Object.fromEntries(workImportFieldSpecs.map((spec) => [spec.field, null])) as WorkColumnMapping;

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
      (header) =>
        !usedHeaders.has(header.raw) &&
        spec.aliases.some(
          (alias) => alias.length >= 4 && (header.normalized.includes(alias) || alias.includes(header.normalized)),
        ),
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
      const partial =
        !exact &&
        normalizedCells.some((cell) => spec.aliases.some((alias) => alias.length >= 4 && cell.includes(alias)));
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
