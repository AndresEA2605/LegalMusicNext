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

const { normalizeLegacyExport, persistLegacyBackup } = loadTsGraph("./legacy-import.ts");

function backup(data) {
  return { format: "legalmusic-local-export", version: 1, sourceId: "test-source", data };
}

const fixture = {
  people: [{ id: "p1", fullName: "Ana Test", personType: "persona", email: "ana@example.test" }],
  works: [
    {
      id: "w1",
      title: "Canción Test",
      participants: [{ personId: "p1", roles: ["Composición"], compositionPercentage: 50 }],
      contractIds: ["c1"],
      eventIds: ["e1"],
      platforms: [{ platform: "Spotify", url: "https://example.test" }],
    },
  ],
  contracts: [
    {
      id: "c1",
      title: "Contrato Test",
      client: "Ana Test",
      amount: 123.45,
      status: "firmado",
      startDate: "2026-01-01",
      linkedEventId: "e1",
    },
  ],
  payments: [{ id: "pay1", contractId: "c1", amount: 10.25, dueDate: "2026-02-01", status: "pagado" }],
  events: [{ id: "e1", name: "Evento Test", date: "2026-03-01", status: "programado" }],
  riders: [{ id: "r1", eventId: "e1", microphones: [{ name: "Mic", qty: 2, use: "Voz" }] }],
};

test("normalizes records, minor-unit amounts, legacy statuses and relations", () => {
  const result = normalizeLegacyExport(backup(fixture));
  assert.equal(result.payload.contracts[0].amount_minor, 12345);
  assert.equal(result.payload.payments[0].amount_minor, 1025);
  assert.equal(result.payload.payments[0].status, "paid");
  assert.equal(result.payload.works[0].participants[0].person_id, "p1");
  assert.deepEqual(result.payload.contracts[0].work_ids, ["w1"]);
  assert.deepEqual(result.payload.events[0].work_ids, ["w1"]);
  assert.equal(result.payload.events[0].contract_id, "c1");
  assert.equal(result.payload.riders[0].microphones[0].quantity, 2);
  assert.match(result.payload.works[0].notes, /Spotify/);
  assert.deepEqual(result.warnings, []);
});

test("synthesizes contract clients missing from the people list", () => {
  const result = normalizeLegacyExport(
    backup({
      contracts: [{ id: "c1", title: "Contrato", client: "Cliente faltante", amount: 100 }],
    }),
  );
  assert.equal(result.synthesizedClients, 1);
  assert.equal(result.counts.people, 1);
  assert.equal(result.payload.contracts[0].person_id, result.payload.people[0].id);
});

test("reports orphaned relations and excludes orphan payments and riders", () => {
  const result = normalizeLegacyExport(
    backup({
      payments: [{ id: "p1", contractId: "missing", amount: 5, dueDate: "2026-01-01" }],
      events: [{ id: "e1", name: "Evento", date: "2026-01-01", contractId: "missing" }],
      riders: [{ id: "r1", eventId: "missing" }],
      works: [{ id: "w1", title: "Obra", participants: [{ personId: "missing" }] }],
    }),
  );
  assert.equal(result.payload.payments.length, 0);
  assert.equal(result.payload.riders.length, 0);
  assert.ok(result.warnings.some((warning) => warning.includes("pago(s)")));
  assert.ok(result.warnings.some((warning) => warning.includes("persona válida")));
  assert.ok(result.warnings.some((warning) => warning.includes("contrato inexistente")));
});

test("rejects duplicate IDs, invalid calendar dates, and unsupported exports", () => {
  assert.throws(
    () =>
      normalizeLegacyExport(
        backup({
          people: [
            { id: "same", fullName: "Uno" },
            { id: "same", fullName: "Dos" },
          ],
        }),
      ),
    /identificadores duplicados/,
  );
  assert.throws(
    () =>
      normalizeLegacyExport(
        backup({
          events: [{ id: "e1", name: "Evento", date: "2026-02-31" }],
        }),
      ),
    /2026-02-31/,
  );
  assert.throws(
    () => normalizeLegacyExport({ format: "otra-app", version: 1, sourceId: "x", data: {} }),
    /no es una exportación compatible/,
  );
});

test("rejects import files that exceed the record limit", () => {
  assert.throws(
    () =>
      normalizeLegacyExport(
        backup({
          people: Array.from({ length: 5001 }, (_, index) => ({ id: `p${index}`, fullName: "Persona" })),
        }),
      ),
    /5.000 registros/,
  );
});

test("persistLegacyBackup delegates to import_legacy_backup RPC and handles duplicates/errors", async () => {
  const prepared = normalizeLegacyExport(backup(fixture));
  let captured = null;
  const okClient = {
    async rpc(fn, args) {
      captured = { fn, args };
      return { data: { already_imported: true }, error: null };
    },
  };
  assert.deepEqual(await persistLegacyBackup(okClient, "studio-1", prepared), { alreadyImported: true });
  assert.equal(captured.fn, "import_legacy_backup");
  assert.equal(captured.args.p_studio_id, "studio-1");
  assert.equal(captured.args.p_source_id, "test-source");

  const failClient = {
    async rpc() {
      return { data: null, error: { message: "Sin permiso" } };
    },
  };
  await assert.rejects(() => persistLegacyBackup(failClient, "studio-1", prepared), /Sin permiso/);
});
