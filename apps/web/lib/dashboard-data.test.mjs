import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./dashboard-data.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { parseDashboardSnapshot } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

test("keeps a new studio's dashboard counts and totals at zero", () => {
  const dashboard = parseDashboardSnapshot({
    counts: { people: 0, works: 0, contracts: 0, events: 0, payments: 0, riders: 0 },
    active_contracts: 0,
    outstanding_by_currency: [],
    upcoming_payments: [],
    recent_contracts: [],
    next_event: null,
  });

  assert.deepEqual(Object.values(dashboard.counts), [0, 0, 0, 0, 0, 0]);
  assert.equal(dashboard.activeContracts, 0);
  assert.deepEqual(dashboard.outstandingByCurrency, []);
  assert.deepEqual(dashboard.upcomingPayments, []);
  assert.deepEqual(dashboard.contracts, []);
  assert.equal(dashboard.nextEvent, null);
});

test("preserves separate outstanding totals by currency", () => {
  const dashboard = parseDashboardSnapshot({
    counts: { people: 1, works: 0, contracts: 1, events: 0, payments: 2, riders: 0 },
    active_contracts: 1,
    outstanding_by_currency: [
      { currency: "COP", amount_minor: "250000" },
      { currency: "USD", amount_minor: 3500 },
    ],
    upcoming_payments: [
      {
        id: "p1", contract_id: "c1", title: "Contrato", concept: "Primera cuota",
        amount_minor: "125000", currency: "COP", due_date: "2026-12-10", status: "overdue",
      },
    ],
    recent_contracts: [{
      id: "c1", title: "Contrato", category: "produccion", status: "en_ejecucion",
      amount_minor: "500000", collected_minor: 250000, currency: "COP", next_payment_date: "2026-12-10",
    }],
    next_event: { name: "Evento", event_date: "2026-12-11", show_time: "19:00:00", venue: "Bogotá" },
  });

  assert.deepEqual(dashboard.outstandingByCurrency, [
    { currency: "COP", amountMinor: 250000 },
    { currency: "USD", amountMinor: 3500 },
  ]);
  assert.equal(dashboard.contracts[0].amountMinor, 500000);
  assert.deepEqual(dashboard.upcomingPayments[0], {
    id: "p1", contractId: "c1", title: "Contrato", concept: "Primera cuota",
    amountMinor: 125000, currency: "COP", dueDate: "2026-12-10", status: "overdue",
  });
  assert.equal(dashboard.nextEvent?.showTime, "19:00:00");
});

test("rejects malformed or negative dashboard values", () => {
  assert.throws(() => parseDashboardSnapshot({
    counts: { people: -1, works: 0, contracts: 0, events: 0, payments: 0, riders: 0 },
    active_contracts: 0, outstanding_by_currency: [], upcoming_payments: [], recent_contracts: [], next_event: null,
  }), /conteo válido/);
  assert.throws(() => parseDashboardSnapshot({
    counts: { people: 0, works: 0, contracts: 0, events: 0, payments: 0, riders: 0 },
    active_contracts: 0, outstanding_by_currency: [], upcoming_payments: [{
      id: "p1", contract_id: "c1", title: "Contrato", amount_minor: -1,
      currency: "COP", due_date: "2026-12-10", status: "pending",
    }], recent_contracts: [], next_event: null,
  }), /valor válido/);
  assert.throws(() => parseDashboardSnapshot({}), /formato inválido/);
});
