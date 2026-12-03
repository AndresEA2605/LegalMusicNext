import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./formatting.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { formatDate, formatMoney } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

test("formats valid currency amounts and supports precision for contracts", () => {
  assert.match(formatMoney(125050, "COP"), /1[.,]251/);
  assert.match(formatMoney(125050, "USD", 2), /1[.,]250[.,]50/);
});

test("falls back safely when the server returns an invalid currency", () => {
  assert.equal(formatMoney(125050, "BAD-CURRENCY", 2), "1250.50 BAD-CURRENCY");
});

test("formats dates and preserves malformed values instead of throwing", () => {
  assert.match(formatDate("2026-12-03"), /3/);
  assert.equal(formatDate("invalid-date"), "invalid-date");
  assert.match(formatDate("2026-12-03", true), /2026/);
});
