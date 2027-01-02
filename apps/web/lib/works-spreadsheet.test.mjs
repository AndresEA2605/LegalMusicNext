import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";

function loadTsGraph(entryRelativePath) {
  const baseDir = path.dirname(fileURLToPath(import.meta.url));
  const cache = new Map();

  function loadFile(absPath) {
    const normalized = path.normalize(absPath);
    if (cache.has(normalized)) return cache.get(normalized).exports;

    const source = readFileSync(normalized, "utf8");
    const javascript = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;

    const mod = { exports: {} };
    cache.set(normalized, mod);
    const dir = path.dirname(normalized);
    const localRequire = (specifier) => {
      if (!specifier.startsWith(".")) {
        throw new Error(`Unexpected external import in test: ${specifier}`);
      }
      const resolved = path.resolve(dir, specifier.endsWith(".ts") ? specifier : `${specifier}.ts`);
      return loadFile(resolved);
    };
    const fn = new Function("require", "module", "exports", javascript);
    fn(localRequire, mod, mod.exports);
    return mod.exports;
  }

  return loadFile(path.resolve(baseDir, entryRelativePath));
}

const {
  detectHeaderRowIndex,
  detectSheetArtistName,
  extractArtistsFromWorkRows,
  extractPeopleCandidatesFromWorkRows,
  extractRowCreditLinks,
  normalizePersonKey,
  rowMatchesArtist,
  scoreWorksheetCandidate,
  suggestWorkColumnMapping,
  buildWorkImportsFromGrid,
  normalizeWorkDate,
  normalizeDriveAudioUrl,
  validateEditableWorkRows,
} = loadTsGraph("./works-spreadsheet.ts");

test("auto-maps Spanish and English Excel headers and ignores unrelated columns", () => {
  const headers = [
    "N°",
    "Título",
    "Título alternativo",
    "Estado",
    "Tipo de obra",
    "Género",
    "Fecha de lanzamiento",
    "Idioma",
    "ISRC",
    "ISWC",
    "Link de Google Drive",
    "Descripción",
    "Notas internas",
    "Columna extra",
  ];
  const mapping = suggestWorkColumnMapping(headers);
  assert.equal(mapping.title, "Título");
  assert.equal(mapping.alternative_title, "Título alternativo");
  assert.equal(mapping.status, "Estado");
  assert.equal(mapping.work_type, "Tipo de obra");
  assert.equal(mapping.genre, "Género");
  assert.equal(mapping.release_date, "Fecha de lanzamiento");
  assert.equal(mapping.language, "Idioma");
  assert.equal(mapping.isrc, "ISRC");
  assert.equal(mapping.iswc, "ISWC");
  assert.equal(mapping.audio_drive_url, "Link de Google Drive");
  assert.equal(mapping.description, "Descripción");
  assert.equal(mapping.notes, "Notas internas");
});

test("builds works keeping missing columns and blank cells empty", () => {
  const headers = ["Canción", "Enlace Drive"];
  const mapping = suggestWorkColumnMapping(headers);
  const result = buildWorkImportsFromGrid(
    headers,
    [
      ["Noche en Medellín", "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view?usp=sharing"],
      ["Tema sin audio aún", ""],
      ["", ""],
    ],
    mapping,
  );

  assert.equal(result.errors.length, 0);
  assert.equal(result.skippedBlankRows, 1);
  assert.equal(result.items.length, 2);
  assert.deepEqual(result.items[0], {
    rowNumber: 2,
    title: "Noche en Medellín",
    alternative_title: null,
    status: "borrador",
    raw_status: null,
    work_type: null,
    genre: null,
    release_date: null,
    language: null,
    isrc: null,
    iswc: null,
    audio_drive_url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view?usp=sharing",
    participants_text: null,
    producers_text: null,
    description: null,
    notes: null,
  });
  assert.equal(result.items[1].audio_drive_url, null);
});

test("normalizes dates from ISO, DD/MM/YYYY, and Excel serial numbers", () => {
  assert.deepEqual(normalizeWorkDate("2026-12-04"), { date: "2026-12-04" });
  assert.deepEqual(normalizeWorkDate("04/12/2026"), { date: "2026-12-04" });
  assert.deepEqual(normalizeWorkDate("46360"), { date: "2026-12-04" });
  assert.deepEqual(normalizeWorkDate(""), { date: null });
  assert.ok(normalizeWorkDate("31/02/2026").error);
});

test("validates Google Drive links and explains folder links clearly", () => {
  assert.equal(
    normalizeDriveAudioUrl("drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view").url,
    "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQr/view",
  );
  assert.ok(
    normalizeDriveAudioUrl("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQr").error?.includes("carpeta"),
  );
  assert.ok(normalizeDriveAudioUrl("https://spotify.com/track/123").error);
});

test("flags duplicate ISRC rows and missing title while preserving valid rows", () => {
  const headers = ["Título", "ISRC", "Estado"];
  const mapping = suggestWorkColumnMapping(headers);
  const result = buildWorkImportsFromGrid(
    headers,
    [
      ["Obra Uno", "usrc17607839", "En proceso"],
      ["Obra Repetida", "USRC17607839", "Lanzada"],
      ["", "CO1234567890", "Borrador"],
    ],
    mapping,
  );
  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].status, "en_proceso");
  assert.equal(result.items[0].isrc, "USRC17607839");
  assert.equal(result.errors.length, 2);
  assert.equal(result.errors[0].rowNumber, 3);
  assert.equal(result.errors[1].rowNumber, 4);
});

test("detects header row after banner row and normalizes hyphenated ISRC and multi-account Drive links", () => {
  const rows = [
    ["REPERTORIO 2026"],
    ["Título", "ISRC", "Link de Drive"],
    ["Frecuencia", "US-RC1-76-07839", "https://drive.google.com/file/u/0/d/abcdefghijk123456/view?usp=sharing"],
  ];
  const headerIdx = detectHeaderRowIndex(rows);
  assert.equal(headerIdx, 1);
  const mapping = suggestWorkColumnMapping(rows[headerIdx]);
  const built = buildWorkImportsFromGrid(rows[headerIdx], rows.slice(headerIdx + 1), mapping);
  assert.equal(built.errors.length, 0);
  assert.equal(built.items[0].isrc, "USRC17607839");
  assert.equal(
    built.items[0].audio_drive_url,
    "https://drive.google.com/file/u/0/d/abcdefghijk123456/view?usp=sharing",
  );
});

test("handles multi-table management spreadsheets with WAV/MP3 link columns, custom statuses, and filename fallbacks", () => {
  const rows = [
    ["Registro de maquetas — pestaña central"],
    ["Una fila por canción"],
    ["Título de la canción", "Estudio", "Fecha de creación", "Link archivo WAV", "Link archivo MP3", "Estado", "Notas"],
    ["Quiero Mas", "Los Caminantes", "2026-10-01", "", "QUIERO MAS - YANO (REF01).mp3", "Por Definir", ""],
    [
      "Un Poco Y Más",
      "Los Caminantes",
      "2026-09-28",
      "",
      "https://drive.google.com/file/d/abcdefghijk123456/view",
      "Proxima a lanzamiento",
      "",
    ],
    [
      "Trap Valencia",
      "Bambuza",
      "2026-10-08",
      "https://drive.google.com/file/d/zyxwvutsrq987654/view",
      "",
      "Mixmas",
      "Demo listas",
    ],
    ["Te Vas", "Sabaneta", "2026-07-27", "reggaeton.wav", "te-vas.mp3", "Sin beat", "el wav son voces"],
  ];
  const headerIdx = detectHeaderRowIndex(rows);
  assert.equal(headerIdx, 2);
  const mapping = suggestWorkColumnMapping(rows[headerIdx]);
  assert.equal(mapping.title, "Título de la canción");
  assert.equal(mapping.release_date, "Fecha de creación");
  assert.equal(mapping.audio_drive_url, "Link archivo WAV");
  assert.equal(mapping.audio_drive_url_alt, "Link archivo MP3");

  const built = buildWorkImportsFromGrid(rows[headerIdx], rows.slice(headerIdx + 1), mapping);
  assert.equal(built.errors.length, 0);
  assert.equal(built.items.length, 4);
  assert.equal(built.items[0].audio_drive_url, null);
  assert.equal(built.items[0].status, "borrador");
  assert.equal(built.items[1].audio_drive_url, "https://drive.google.com/file/d/abcdefghijk123456/view");
  assert.equal(built.items[1].status, "en_proceso");
  assert.equal(built.items[2].audio_drive_url, "https://drive.google.com/file/d/zyxwvutsrq987654/view");
  assert.equal(built.items[2].status, "en_proceso");
  assert.equal(built.items[3].notes, "el wav son voces");

  const dreasyScore = scoreWorksheetCandidate("Dreasy", ["Fecha de entrega", "Estado", "Notas"], 32);
  const catalogScore = scoreWorksheetCandidate("Registro de maquetas", rows[headerIdx], 60);
  assert.ok(catalogScore > dreasyScore);
});

test("double verifies artist sheet tracks and validates inline edited rows", () => {
  assert.equal(
    detectSheetArtistName("Dreasy", [["Dreasy — Plantilla de gestión"], ["Nombre de la pestaña:", "Dreasy"]]),
    "Dreasy",
  );
  assert.equal(detectSheetArtistName("Registro de maquetas", [["Registro de maquetas"]]), null);

  const headers = ["Título de la canción", "Participantes", "Productor(es)", "Estado"];
  const mapping = suggestWorkColumnMapping(headers);
  const built = buildWorkImportsFromGrid(
    headers,
    [
      ["No me interesa", "Spicy, Londo, Dreasy, Loa", "Spicy, Londo", "Por definir"],
      ["Otro tema ajeno", "Loa, Londo", "Londo", "Por definir"],
      ["Fantasias", "SAVAS, Dreasy", "SAVAS", "Mixmas"],
    ],
    mapping,
  );
  const dreasyOnly = built.items.filter((row) => rowMatchesArtist(row, "Dreasy"));
  assert.equal(dreasyOnly.length, 2);
  assert.deepEqual(
    dreasyOnly.map((row) => row.title),
    ["No me interesa", "Fantasias"],
  );
  assert.ok(extractArtistsFromWorkRows(built.items).includes("Dreasy"));
  assert.equal(extractPeopleCandidatesFromWorkRows(dreasyOnly).length, 5);
  assert.equal(validateEditableWorkRows(dreasyOnly).length, 0);
  assert.equal(validateEditableWorkRows([{ ...dreasyOnly[0], isrc: "TOO-LONG-ISRC-999" }]).length, 1);
});

test("extracts, normalizes, and deduplicates people and roles from work participants and producers", () => {
  const headers = ["Título de la canción", "Participantes", "Productor(es)"];
  const mapping = suggestWorkColumnMapping(headers);
  const built = buildWorkImportsFromGrid(
    headers,
    [
      ["Quiero Mas", "Loa, ocho, Yano, nney, londo", "Ocho (g), Daniel duran (guitar grbs)"],
      ["Casi", "loa, Sains., Pau Vergara", "Sains, (falta)"],
      ["Sola", "Londo, Cami Sanabria", "Londo"],
    ],
    mapping,
  );

  const candidates = extractPeopleCandidatesFromWorkRows(built.items);
  const byKey = new Map(candidates.map((item) => [item.key, item]));

  assert.equal(byKey.has("falta"), false);
  assert.equal(byKey.get(normalizePersonKey("Loa"))?.displayName, "Loa");
  assert.equal(byKey.get(normalizePersonKey("Loa"))?.trackCount, 2);
  assert.deepEqual(byKey.get(normalizePersonKey("Loa"))?.roles, ["Artista"]);

  assert.equal(byKey.get(normalizePersonKey("nney"))?.displayName, "Nney");
  assert.equal(byKey.get(normalizePersonKey("londo"))?.trackCount, 2);
  assert.deepEqual(byKey.get(normalizePersonKey("londo"))?.roles, ["Artista", "Productor/a musical"]);

  assert.equal(byKey.get(normalizePersonKey("Ocho"))?.trackCount, 1);
  assert.deepEqual(byKey.get(normalizePersonKey("Ocho"))?.roles, ["Artista", "Productor/a musical"]);
  assert.equal(byKey.get(normalizePersonKey("Sains"))?.displayName, "Sains");
  assert.deepEqual(byKey.get(normalizePersonKey("Sains"))?.roles, ["Artista", "Productor/a musical"]);
  assert.equal(byKey.get(normalizePersonKey("Daniel duran"))?.displayName, "Daniel Duran");
  assert.deepEqual(byKey.get(normalizePersonKey("Daniel duran"))?.roles, ["Productor/a musical"]);

  const solaCredits = extractRowCreditLinks(built.items[2]);
  assert.deepEqual(solaCredits, [
    { key: "londo", displayName: "Londo", roles: ["Artista", "Productor/a musical"] },
    { key: "cami sanabria", displayName: "Cami Sanabria", roles: ["Artista"] },
  ]);
});
