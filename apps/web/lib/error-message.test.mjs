import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./error-message.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { errorMessage } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

test("returns a useful message from standard and Supabase-shaped errors", () => {
  assert.equal(errorMessage(new Error("Network unavailable"), "Fallback"), "Network unavailable");
  assert.equal(errorMessage({ message: "Permission denied", code: "42501" }, "Fallback"), "Permission denied");
});

test("returns a non-empty thrown string", () => {
  assert.equal(errorMessage(" Request failed ", "Fallback"), "Request failed");
});

test("uses the contextual fallback for missing or empty messages", () => {
  assert.equal(errorMessage(null, "Could not load records."), "Could not load records.");
  assert.equal(errorMessage({ message: "  " }, "Could not load records."), "Could not load records.");
});
