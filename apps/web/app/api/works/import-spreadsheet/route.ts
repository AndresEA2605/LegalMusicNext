import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { enforceRateLimit } from "../../../../lib/security/rate-limit";
import { createClient } from "../../../../lib/supabase/server";
import {
  detectHeaderRowIndex,
  detectSheetArtistName,
  normalizeHeaderName,
  scoreWorksheetCandidate,
  suggestWorkColumnMapping,
  unwrapGoogleRedirectUrl,
  workImportMaxFileBytes,
  workImportMaxRows,
} from "../../../../lib/works-spreadsheet";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const maxColumns = 60;
const maxZipEntries = 300;
const maxUncompressedXlsxBytes = 25 * 1024 * 1024;

function assertSafeXlsxArchive(buffer: ArrayBuffer) {
  const bytes = Buffer.from(buffer);
  if (bytes.length < 22 || bytes.readUInt32LE(0) !== 0x04034b50) {
    throw new Error("El archivo .xlsx no es un paquete Excel válido.");
  }

  const searchStart = Math.max(0, bytes.length - 65_557);
  let eocdOffset = -1;
  for (let offset = bytes.length - 22; offset >= searchStart; offset -= 1) {
    if (bytes.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error("El archivo .xlsx tiene una estructura dañada o incompleta.");
  }

  const totalEntries = bytes.readUInt16LE(eocdOffset + 10);
  const centralDirSize = bytes.readUInt32LE(eocdOffset + 12);
  const centralDirOffset = bytes.readUInt32LE(eocdOffset + 16);
  if (
    totalEntries === 0xffff
    || centralDirSize === 0xffffffff
    || centralDirOffset === 0xffffffff
    || totalEntries > maxZipEntries
    || centralDirOffset + centralDirSize > bytes.length
  ) {
    throw new Error("El archivo Excel excede el límite seguro de contenido permitido.");
  }

  let cursor = centralDirOffset;
  let totalUncompressed = 0;
  for (let entry = 0; entry < totalEntries; entry += 1) {
    if (cursor + 46 > bytes.length || bytes.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error("El archivo .xlsx contiene encabezados inválidos.");
    }
    const compressedSize = bytes.readUInt32LE(cursor + 20);
    const uncompressedSize = bytes.readUInt32LE(cursor + 24);
    const nameLen = bytes.readUInt16LE(cursor + 28);
    const extraLen = bytes.readUInt16LE(cursor + 30);
    const commentLen = bytes.readUInt16LE(cursor + 32);
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      throw new Error("El archivo Excel excede el límite seguro de tamaño al descomprimir.");
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > maxUncompressedXlsxBytes) {
      throw new Error("El archivo Excel excede el límite seguro de tamaño al descomprimir (25 MB).");
    }
    cursor += 46 + nameLen + extraLen + commentLen;
  }
}

function jsonError(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } },
  );
}

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

function formatUtcDate(date: Date) {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? "" : formatUtcDate(value);
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value).trim();
  }
  if (typeof value === "object") {
    if ("formula" in value && typeof value.formula === "string") {
      const formulaUrl = value.formula.match(/^\s*HYPERLINK\(\s*"(https?:\/\/[^"]+)"/i)?.[1];
      if (formulaUrl) return formulaUrl.trim();
    }
    if ("result" in value && value.result !== undefined && value.result !== null) {
      if (typeof value.result === "object" && "error" in value.result) return "";
      return cellToString(value.result as ExcelJS.CellValue);
    }
    if ("hyperlink" in value) {
      const rawLink = typeof value.hyperlink === "string" ? value.hyperlink.trim() : "";
      const link = unwrapGoogleRedirectUrl(rawLink);
      const text = "text" in value && typeof value.text === "string" ? value.text.trim() : "";
      if (link && /^https?:\/\//i.test(link)) return link;
      return text || link;
    }
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text ?? "").join("").trim();
    }
    if ("text" in value && typeof value.text === "string") {
      return value.text.trim();
    }
  }
  return "";
}

function parseDelimitedText(source: string): string[][] {
  const clean = source.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  const semicolonCount = (firstLine.match(/;/g) ?? []).length;
  const delimiter = semicolonCount > commaCount ? ";" : ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < clean.length; index += 1) {
    const ch = clean[index];
    if (quoted) {
      if (ch === '"' && clean[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell.length === 0) {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      row.push(cell.trim());
      cell = "";
      if (row.some((item) => item.length > 0)) rows.push(row);
      row = [];
      if (ch === "\r" && clean[index + 1] === "\n") index += 1;
    } else {
      cell += ch;
    }
  }
  if (quoted) throw new Error("El archivo CSV tiene una comilla sin cerrar.");
  row.push(cell.trim());
  if (row.some((item) => item.length > 0)) rows.push(row);
  return rows;
}

function buildUniqueHeaders(rawHeaders: string[]): string[] {
  const counts = new Map<string, number>();
  return rawHeaders.map((raw, index) => {
    const base = raw.trim() || `Columna ${index + 1}`;
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    return seen === 0 ? base : `${base} (${seen + 1})`;
  });
}

function isMeaningfulRow(values: string[]): boolean {
  return values.some((item) => item.length > 0 && !/^(false|true)$/i.test(item));
}

function extractWorksheetGrid(
  worksheet: ExcelJS.Worksheet,
): { headers: string[]; rows: string[][]; detectedArtist: string | null } {
  const rawRows: string[][] = [];
  let width = 0;

  worksheet.eachRow({ includeEmpty: false }, (row) => {
    if (rawRows.length >= 2000) return;
    const values: string[] = [];
    const columnLimit = Math.min(Math.max(row.cellCount, worksheet.columnCount, 1), maxColumns);
    for (let col = 1; col <= columnLimit; col += 1) {
      const cell = row.getCell(col);
      const rawLink = typeof cell.hyperlink === "string" ? cell.hyperlink.trim() : "";
      const cellLink = unwrapGoogleRedirectUrl(rawLink);
      const cellText = cellToString(cell.value);
      const value = cellLink && /drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com/i.test(cellLink)
        ? cellLink
        : cellText;
      values.push(value);
    }
    if (isMeaningfulRow(values)) {
      width = Math.max(width, values.length);
      rawRows.push(values);
    }
  });

  if (rawRows.length < 2) {
    throw new Error("La hoja seleccionada necesita una fila de encabezados y al menos una obra.");
  }

  const headerIndex = detectHeaderRowIndex(rawRows);
  const normalizedWidth = Math.min(width, maxColumns);
  const headers = buildUniqueHeaders(
    Array.from({ length: normalizedWidth }, (_, index) => rawRows[headerIndex][index] ?? ""),
  );
  const rows: string[][] = [];
  for (const cells of rawRows.slice(headerIndex + 1)) {
    if (rows.length >= workImportMaxRows + 20) break;
    const firstCellNormalized = normalizeHeaderName(cells[0] ?? "");
    if (firstCellNormalized === "compromisos" || firstCellNormalized === "convocatorias y trabajos") break;
    rows.push(Array.from({ length: normalizedWidth }, (_, index) => (cells[index] ?? "").trim()));
  }

  return {
    headers,
    rows,
    detectedArtist: detectSheetArtistName(worksheet.name, rawRows.slice(0, 4)),
  };
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return jsonError("Inicia sesión para descargar la plantilla.", 401);

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Obras");
  sheet.columns = [
    { header: "Título", key: "title", width: 28 },
    { header: "Título alternativo", key: "alternative_title", width: 22 },
    { header: "Estado", key: "status", width: 14 },
    { header: "Tipo de obra", key: "work_type", width: 16 },
    { header: "Género", key: "genre", width: 18 },
    { header: "Fecha de lanzamiento", key: "release_date", width: 20 },
    { header: "Idioma", key: "language", width: 14 },
    { header: "ISRC", key: "isrc", width: 16 },
    { header: "ISWC", key: "iswc", width: 18 },
    { header: "Link de Google Drive", key: "audio_drive_url", width: 44 },
    { header: "Descripción", key: "description", width: 32 },
    { header: "Notas", key: "notes", width: 28 },
  ];

  sheet.getRow(1).font = { bold: true };
  sheet.addRow({
    title: "Noche de estudio",
    alternative_title: "Versión acústica",
    status: "borrador",
    work_type: "Sencillo",
    genre: "Pop latino",
    release_date: "2026-12-15",
    language: "Español",
    isrc: "",
    iswc: "",
    audio_drive_url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view?usp=sharing",
    description: "Maqueta principal del sencillo.",
    notes: "",
  });

  const buffer = await workbook.xlsx.writeBuffer();
  return new NextResponse(Buffer.from(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="legalmusic-plantilla-obras.xlsx"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin) return jsonError("Solicitud no válida.", 403);

  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return jsonError("Inicia sesión para leer el archivo de Excel.", 401);

  const rateLimited = await enforceRateLimit(request, {
    keyPrefix: "works:import-spreadsheet",
    limit: 15,
    windowMs: 60_000,
    identifier: user.id,
  });
  if (rateLimited) return rateLimited;

  try {
    const formData = await request.formData();
    const file = formData.get("file");
    const requestedSheet = formData.get("sheetName");
    if (typeof requestedSheet === "string" && requestedSheet.length > 120) {
      return jsonError("El nombre de la hoja supera el límite permitido.", 400);
    }
    if (!(file instanceof File)) return jsonError("Selecciona un archivo Excel (.xlsx) o CSV.", 400);
    if (file.size <= 0) return jsonError("El archivo seleccionado está vacío.", 400);
    if (file.size > workImportMaxFileBytes) {
      return jsonError("El archivo supera el límite permitido de 5 MB.", 400);
    }

    const lowerName = file.name.toLowerCase();
    if (lowerName.endsWith(".xls")) {
      return jsonError(
        "El formato antiguo .xls (Excel 97-2003) no es compatible directamente. Guárdalo como .xlsx o .csv desde Excel o Google Sheets e inténtalo de nuevo.",
        400,
      );
    }

    if (lowerName.endsWith(".csv") || file.type === "text/csv") {
      const text = await file.text();
      const parsed = parseDelimitedText(text);
      if (parsed.length < 2) {
        return jsonError("El CSV necesita encabezados y al menos una obra.", 400);
      }
      const width = Math.min(Math.max(...parsed.map((item) => item.length)), maxColumns);
      const headerIndex = detectHeaderRowIndex(parsed);
      const headers = buildUniqueHeaders(Array.from({ length: width }, (_, index) => parsed[headerIndex][index] ?? ""));
      const rows = parsed
        .slice(headerIndex + 1, headerIndex + 1 + workImportMaxRows + 20)
        .map((cells) => Array.from({ length: width }, (_, index) => (cells[index] ?? "").trim()));
      return NextResponse.json(
        {
          sheetNames: ["CSV"],
          selectedSheet: "CSV",
          detectedArtist: null,
          headers,
          rows,
          suggestedMapping: suggestWorkColumnMapping(headers),
        },
        { headers: { "Cache-Control": "private, no-store" } },
      );
    }

    if (
      !lowerName.endsWith(".xlsx")
      && file.type !== "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    ) {
      return jsonError("Formato no compatible. Sube un archivo Excel (.xlsx) o CSV.", 400);
    }

    const rawBuffer = await file.arrayBuffer();
    assertSafeXlsxArchive(rawBuffer);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(rawBuffer);

    const sheetsWithData = workbook.worksheets.filter((sheet) => sheet.rowCount > 0);
    if (sheetsWithData.length === 0) {
      return jsonError("El archivo de Excel no contiene hojas con datos.", 400);
    }

    const sheetNames = sheetsWithData.map((sheet) => sheet.name);
    let chosenSheetName = typeof requestedSheet === "string" && sheetNames.includes(requestedSheet) ? requestedSheet : "";
    let extracted: { headers: string[]; rows: string[][]; detectedArtist: string | null } | null = null;

    if (chosenSheetName) {
      const targetSheet = sheetsWithData.find((sheet) => sheet.name === chosenSheetName) ?? sheetsWithData[0];
      chosenSheetName = targetSheet.name;
      extracted = extractWorksheetGrid(targetSheet);
    } else {
      let bestScore = -1;
      for (const sheet of sheetsWithData) {
        try {
          const candidate = extractWorksheetGrid(sheet);
          const score = scoreWorksheetCandidate(sheet.name, candidate.headers, candidate.rows.length);
          if (score > bestScore) {
            bestScore = score;
            chosenSheetName = sheet.name;
            extracted = candidate;
          }
        } catch {
          // Skip sheets without a table header and at least one data row.
        }
      }
    }

    if (!extracted || !chosenSheetName) {
      return jsonError("No se encontró una tabla con obras y encabezados válidos en este archivo.", 400);
    }

    return NextResponse.json(
      {
        sheetNames,
        selectedSheet: chosenSheetName,
        detectedArtist: extracted.detectedArtist,
        headers: extracted.headers,
        rows: extracted.rows,
        suggestedMapping: suggestWorkColumnMapping(extracted.headers),
      },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return jsonError(
      message || "No se pudo leer el archivo de Excel. Comprueba que no esté dañado ni protegido con contraseña.",
      400,
    );
  }
}
