import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./payment-management.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { validateInstallmentDraft, normalizePaymentRecord, paymentMethods } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

test("validateInstallmentDraft normalizes concept, comma decimals and due date", () => {
  assert.deepEqual(
    validateInstallmentDraft({ concept: "  Cuota 3  ", amount: "1250,50", dueDate: "2027-02-28" }),
    { concept: "Cuota 3", amount_minor: 125050, due_date: "2027-02-28" },
  );
});

test("validateInstallmentDraft rejects empty or oversized concepts", () => {
  assert.throws(() => validateInstallmentDraft({ concept: "   ", amount: "10", dueDate: "2027-01-05" }), /concepto/i);
  assert.throws(() => validateInstallmentDraft({ concept: "x".repeat(241), amount: "10", dueDate: "2027-01-05" }), /concepto/i);
});

test("validateInstallmentDraft rejects non-positive or unsafe amounts", () => {
  for (const amount of ["0", "-5", "abc", "", "99999999999999999"]) {
    assert.throws(() => validateInstallmentDraft({ concept: "Cuota", amount, dueDate: "2027-01-05" }), /valor/i);
  }
});

test("validateInstallmentDraft rejects malformed or impossible dates", () => {
  for (const dueDate of ["", "2027-13-01", "2027-02-30", "05/01/2027", "2027-1-5"]) {
    assert.throws(() => validateInstallmentDraft({ concept: "Cuota", amount: "10", dueDate }), /fecha/i);
  }
});

test("normalizePaymentRecord trims fields and maps blanks to null", () => {
  assert.deepEqual(
    normalizePaymentRecord({ paidAt: "2027-01-02", method: "Transferencia", reference: "  004512  ", notes: "  abono parcial  " }, "2027-01-02"),
    { paid_at: "2027-01-02", method: "Transferencia", reference: "004512", notes: "abono parcial" },
  );
  assert.deepEqual(
    normalizePaymentRecord({ paidAt: "", method: "", reference: "", notes: "" }, "2027-01-02"),
    { paid_at: null, method: null, reference: null, notes: null },
  );
});

test("normalizePaymentRecord rejects future or invalid payment dates", () => {
  assert.throws(() => normalizePaymentRecord({ paidAt: "2027-01-03", method: "", reference: "", notes: "" }, "2027-01-02"), /futuro/i);
  assert.throws(() => normalizePaymentRecord({ paidAt: "2027-02-30", method: "", reference: "", notes: "" }, "2027-01-02"), /fecha/i);
});

test("normalizePaymentRecord only accepts known methods and bounded text", () => {
  assert.throws(() => normalizePaymentRecord({ paidAt: "", method: "Cripto", reference: "", notes: "" }, "2027-01-02"), /método/i);
  assert.throws(() => normalizePaymentRecord({ paidAt: "", method: "", reference: "x".repeat(241), notes: "" }, "2027-01-02"), /referencia/i);
  assert.throws(() => normalizePaymentRecord({ paidAt: "", method: "", reference: "", notes: "x".repeat(2001) }, "2027-01-02"), /notas/i);
  for (const method of paymentMethods) {
    assert.equal(normalizePaymentRecord({ paidAt: "", method, reference: "", notes: "" }, "2027-01-02").method, method);
  }
});
