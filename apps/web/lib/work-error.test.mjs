import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./work-error.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { workErrorText } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

test("explains missing work columns and tells the user which migration is required", () => {
  const message = workErrorText({
    code: "PGRST204",
    message: "Could not find the 'allow_downloads' column of 'works' in the schema cache",
  });

  assert.match(message, /La base de datos de Supabase no está actualizada/);
  assert.match(message, /allow_downloads/);
  assert.match(message, /20261203200600_people_audio_payables\.sql/);
});

test("shows details for other Supabase save errors", () => {
  assert.equal(
    workErrorText({ code: "23514", message: "new row violates check constraint", details: "status is invalid" }),
    "new row violates check constraint status is invalid (código 23514)",
  );
});

test("explains permission errors and preserves regular Error messages", () => {
  assert.match(workErrorText({ code: "42501", message: "permission denied" }), /Tu rol no tiene permiso/);
  assert.equal(workErrorText(new Error("Falta el título.")), "Falta el título.");
});
