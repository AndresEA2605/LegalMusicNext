import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./contract-schedule.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { buildPaymentSchedule } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

test("derives monthly installments through the contract end date and clamps month-end dates", () => {
  const schedule = buildPaymentSchedule({
    totalMinor: 1_000_001,
    currency: "COP",
    frequency: "mensual",
    firstDueDate: "2026-01-31",
    lastDueDate: "2026-03-31",
    firstInstallmentMinor: null,
    installmentMinor: null,
    customDays: null,
  });

  assert.deepEqual(schedule.payments.map(({ amount_minor, due_date }) => [amount_minor, due_date]), [
    [333_333, "2026-01-31"],
    [333_334, "2026-02-28"],
    [333_334, "2026-03-31"],
  ]);
  assert.equal(schedule.payments.reduce((sum, payment) => sum + payment.amount_minor, 0), 1_000_001);
});

test("supports a customized first payment and derives a custom interval schedule", () => {
  const schedule = buildPaymentSchedule({
    totalMinor: 10_000,
    currency: "USD",
    frequency: "personalizado",
    firstDueDate: "2026-12-03",
    lastDueDate: "2026-12-23",
    firstInstallmentMinor: 2_000,
    installmentMinor: null,
    customDays: 10,
  });

  assert.deepEqual(schedule.payments.map(({ amount_minor, due_date }) => [amount_minor, due_date]), [
    [2_000, "2026-12-03"],
    [4_000, "2026-12-13"],
    [4_000, "2026-12-23"],
  ]);
});

test("derives bimonthly and quarterly due dates from the first payment date", () => {
  const bimonthly = buildPaymentSchedule({
    totalMinor: 12_000,
    currency: "COP",
    frequency: "bimestral",
    firstDueDate: "2026-01-31",
    lastDueDate: "2026-06-30",
    firstInstallmentMinor: null,
    installmentMinor: null,
    customDays: null,
  });
  assert.deepEqual(bimonthly.payments.map(({ due_date }) => due_date), [
    "2026-01-31", "2026-03-31", "2026-05-31",
  ]);
  assert.equal(bimonthly.payments.reduce((sum, payment) => sum + payment.amount_minor, 0), 12_000);

  const quarterly = buildPaymentSchedule({
    totalMinor: 40_000,
    currency: "COP",
    frequency: "trimestral",
    firstDueDate: "2026-01-31",
    lastDueDate: "2026-12-31",
    firstInstallmentMinor: null,
    installmentMinor: null,
    customDays: null,
  });
  assert.deepEqual(quarterly.payments.map(({ due_date }) => due_date), [
    "2026-01-31", "2026-04-30", "2026-07-31", "2026-10-31",
  ]);
});

test("keeps a single payment at the full contract value", () => {
  assert.deepEqual(buildPaymentSchedule({
    totalMinor: 5_000,
    currency: "COP",
    frequency: "unico",
    firstDueDate: "2026-12-03",
    lastDueDate: "",
    firstInstallmentMinor: null,
    installmentMinor: null,
    customDays: null,
  }).payments, [{
    concept: "Pago único",
    amount_minor: 5_000,
    due_date: "2026-12-03",
  }]);
});

test("returns no rows when the schedule is intentionally deferred", () => {
  assert.deepEqual(buildPaymentSchedule({
    totalMinor: 12_500,
    currency: "COP",
    frequency: null,
    firstDueDate: "",
    lastDueDate: "",
    firstInstallmentMinor: null,
    installmentMinor: null,
    customDays: null,
  }), { payments: [], firstInstallmentMinor: null, installmentMinor: null });
});

test("rejects installments that cannot be distributed without negative or zero balances", () => {
  assert.throws(() => buildPaymentSchedule({
    totalMinor: 100,
    currency: "COP",
    frequency: "mensual",
    firstDueDate: "2026-12-03",
    lastDueDate: "2027-02-03",
    firstInstallmentMinor: 100,
    installmentMinor: null,
    customDays: null,
  }), /no alcanza/);
});

test("rejects a payment schedule for a zero-value contract", () => {
  assert.throws(() => buildPaymentSchedule({
    totalMinor: 0,
    currency: "COP",
    frequency: "unico",
    firstDueDate: "2026-12-03",
    lastDueDate: "",
    firstInstallmentMinor: null,
    installmentMinor: null,
    customDays: null,
  }), /mayor que cero/);
});

test("rejects invalid dates, reversed payment windows, and schedules larger than the database guard", () => {
  const base = {
    totalMinor: 10_000,
    currency: "COP",
    frequency: "semanal",
    firstDueDate: "2026-02-30",
    lastDueDate: "2026-03-28",
    firstInstallmentMinor: null,
    installmentMinor: null,
    customDays: null,
  };
  assert.throws(() => buildPaymentSchedule(base), /fecha válida/);
  assert.throws(() => buildPaymentSchedule({ ...base, firstDueDate: "2026-02-28", lastDueDate: "2026-02-27" }), /posterior/);
  assert.throws(() => buildPaymentSchedule({ ...base, firstDueDate: "2026-02-28", lastDueDate: "2036-02-28" }), /más de 500/);
});
