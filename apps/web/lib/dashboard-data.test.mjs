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
    counts: { people: 0, works: 0, contracts: 0, events: 0, payments: 0, riders: 0, accounts_payable: 0 },
    active_contracts: 0,
    outstanding_by_currency: [],
    accounts_receivable_by_currency: [],
    accounts_payable_by_currency: [],
    upcoming_payments: [],
    upcoming_payables: [],
    recent_contracts: [],
    next_event: null,
  });

  assert.deepEqual(Object.values(dashboard.counts), [0, 0, 0, 0, 0, 0, 0]);
  assert.equal(dashboard.activeContracts, 0);
  assert.deepEqual(dashboard.outstandingByCurrency, []);
  assert.deepEqual(dashboard.accountsReceivableByCurrency, []);
  assert.deepEqual(dashboard.accountsPayableByCurrency, []);
  assert.deepEqual(dashboard.upcomingPayments, []);
  assert.deepEqual(dashboard.upcomingPayables, []);
  assert.deepEqual(dashboard.contracts, []);
  assert.equal(dashboard.nextEvent, null);
});

test("preserves separate outstanding totals by currency", () => {
  const dashboard = parseDashboardSnapshot({
    counts: { people: 1, works: 0, contracts: 1, events: 0, payments: 2, riders: 0, accounts_payable: 1 },
    active_contracts: 1,
    outstanding_by_currency: [
      { currency: "COP", amount_minor: "250000" },
      { currency: "USD", amount_minor: 3500 },
    ],
    accounts_receivable_by_currency: [{ currency: "COP", amount_minor: "250000" }],
    accounts_payable_by_currency: [{ currency: "COP", amount_minor: "80000" }],
    upcoming_payments: [
      {
        id: "p1", contract_id: "c1", title: "Contrato", concept: "Primera cuota",
        amount_minor: "125000", currency: "COP", due_date: "2026-12-10", status: "overdue",
      },
    ],
    upcoming_payables: [{
      id: "a1", payee: "Proveedor", concept: "Mezcla", amount_minor: "80000",
      currency: "COP", due_date: "2026-12-11", status: "pending",
    }],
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
  assert.deepEqual(dashboard.accountsReceivableByCurrency, [{ currency: "COP", amountMinor: 250000 }]);
  assert.deepEqual(dashboard.accountsPayableByCurrency, [{ currency: "COP", amountMinor: 80000 }]);
  assert.equal(dashboard.counts.accountsPayable, 1);
  assert.deepEqual(dashboard.upcomingPayables[0], {
    id: "a1", payee: "Proveedor", concept: "Mezcla", amountMinor: 80000,
    currency: "COP", dueDate: "2026-12-11", status: "pending",
  });
  assert.equal(dashboard.contracts[0].amountMinor, 500000);
  assert.deepEqual(dashboard.upcomingPayments[0], {
    id: "p1", contractId: "c1", title: "Contrato", concept: "Primera cuota",
    amountMinor: 125000, currency: "COP", dueDate: "2026-12-10", status: "overdue",
  });
  assert.equal(dashboard.nextEvent?.showTime, "19:00:00");
});

test("supports the deployed dashboard RPC before payable-account migration", () => {
  const dashboard = parseDashboardSnapshot({
    counts: { people: 1, works: 2, contracts: 3, events: 0, payments: 1, riders: 0 },
    active_contracts: 2,
    outstanding_by_currency: [{ currency: "COP", amount_minor: "125000" }],
    upcoming_payments: [{
      id: "p1",
      contract_id: "c1",
      title: "Contrato",
      concept: "Pago pendiente",
      amount_minor: "125000",
      currency: "COP",
      due_date: "2026-12-10",
      status: "pending",
    }],
    recent_contracts: [{
      id: "c1",
      title: "Contrato",
      category: "produccion",
      status: "en_ejecucion",
      amount_minor: "500000",
      collected_minor: 0,
      currency: "COP",
      next_payment_date: "2026-12-10",
    }],
    next_event: null,
  });

  assert.equal(dashboard.accountsPayableAvailable, false);
  assert.equal(dashboard.counts.accountsPayable, 0);
  assert.deepEqual(dashboard.accountsReceivableByCurrency, [{ currency: "COP", amountMinor: 125000 }]);
  assert.deepEqual(dashboard.accountsPayableByCurrency, []);
  assert.deepEqual(dashboard.upcomingPayables, []);
});

test("rejects malformed or negative dashboard values", () => {
  assert.throws(() => parseDashboardSnapshot({
    counts: { people: -1, works: 0, contracts: 0, events: 0, payments: 0, riders: 0, accounts_payable: 0 },
    active_contracts: 0, outstanding_by_currency: [], accounts_receivable_by_currency: [], accounts_payable_by_currency: [], upcoming_payments: [], upcoming_payables: [], recent_contracts: [], next_event: null,
  }), /conteo válido/);
  assert.throws(() => parseDashboardSnapshot({
    counts: { people: 0, works: 0, contracts: 0, events: 0, payments: 0, riders: 0, accounts_payable: 0 },
    active_contracts: 0, outstanding_by_currency: [], accounts_receivable_by_currency: [], accounts_payable_by_currency: [], upcoming_payments: [{
      id: "p1", contract_id: "c1", title: "Contrato", amount_minor: -1,
      currency: "COP", due_date: "2026-12-10", status: "pending",
    }], upcoming_payables: [], recent_contracts: [], next_event: null,
  }), /valor válido/);
  assert.throws(() => parseDashboardSnapshot({}), /formato inválido/);
});

test("parses dashboard alerts and monthly cashflow totals", () => {
  const dashboard = parseDashboardSnapshot({
    counts: { people: 2, works: 3, contracts: 1, events: 1, payments: 2, riders: 1, accounts_payable: 1 },
    alerts: {
      unsigned_contracts: 1,
      incomplete_splits: 2,
      overdue_payments: 3,
      missing_documents: 4,
    },
    active_contracts: 1,
    outstanding_by_currency: [],
    accounts_receivable_by_currency: [],
    accounts_payable_by_currency: [],
    monthly_receivables: [{ year: 2026, month: 12, currency: "COP", amount_minor: "260000", item_count: 1 }],
    monthly_payables: [{ year: 2026, month: 12, currency: "COP", amount_minor: 50000, item_count: 2 }],
    upcoming_payments: [],
    upcoming_payables: [],
    recent_contracts: [],
    next_event: null,
  });

  assert.deepEqual(dashboard.alerts, {
    unsignedContracts: 1,
    incompleteSplits: 2,
    overduePayments: 3,
    missingDocuments: 4,
  });
  assert.deepEqual(dashboard.monthlyReceivables, [
    { year: 2026, month: 12, currency: "COP", amountMinor: 260000, itemCount: 1 },
  ]);
  assert.deepEqual(dashboard.monthlyPayables, [
    { year: 2026, month: 12, currency: "COP", amountMinor: 50000, itemCount: 2 },
  ]);
});
