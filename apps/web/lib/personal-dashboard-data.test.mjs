import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./personal-dashboard-data.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { parsePersonalContractDetail, parsePersonalDashboard, parsePersonalPaymentHistory, parsePersonalWorks } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);

test("keeps a new collaborator's dashboard empty until an invitation is accepted", () => {
  const dashboard = parsePersonalDashboard({
    studios: [],
    works: [],
    contracts: [],
    payments: [],
    events: [],
  });

  assert.deepEqual(dashboard, { studios: [], works: [], contracts: [], payments: [], events: [] });
});

test("preserves only the collaborator's assigned records and percentages", () => {
  const dashboard = parsePersonalDashboard({
    studios: [{ studio_id: "s1", studio_name: "Estudio", person_name: "Artista" }],
    works: [{
      studio_id: "s1", studio_name: "Estudio", title: "Obra", status: "registered",
      roles: ["compositor"], composition_percentage: "50", lyrics_percentage: null,
      publishing_percentage: 25, master_percentage: 0,
    }],
    contracts: [{
      studio_id: "s1", studio_name: "Estudio", id: "c1", title: "Acuerdo",
      contract_type: "produccion", status: "firmado", amount_minor: null, currency: null,
      start_date: "2026-01-01", end_date: null, my_role: "Participación en obra",
    }],
    payments: [{
      studio_name: "Estudio", contract_title: "Acuerdo", concept: "Anticipo",
      amount_minor: "125000", currency: "COP", due_date: "2026-12-10", status: "pending",
    }],
    events: [],
  });

  assert.equal(dashboard.works[0].compositionPercentage, 50);
  assert.equal(dashboard.works[0].lyricsPercentage, null);
  assert.equal(dashboard.contracts[0].amountMinor, null);
  assert.equal(dashboard.payments[0].amountMinor, 125000);
});

test("rejects malformed personal dashboard values", () => {
  assert.throws(() => parsePersonalDashboard({ studios: [], works: [], contracts: [], payments: [] }), /lista válida de eventos/);
  assert.throws(() => parsePersonalDashboard({
    studios: [], works: [], contracts: [], events: [],
    payments: [{ studio_name: "Estudio", contract_title: "Acuerdo", concept: "Cuota", amount_minor: -1, currency: "COP", due_date: "2026-12-10", status: "pending" }],
  }), /valor monetario inválido/);
});

test("parses paid and outstanding personal payments for export", () => {
  const payments = parsePersonalPaymentHistory({
    payments: [
      {
        id: "p1",
        studio_name: "Estudio", contract_title: "Acuerdo", concept: "Regalías",
        amount_minor: "125000", currency: "COP", due_date: "2026-12-10", paid_at: "2026-12-09T12:00:00Z",
        payment_method: "Transferencia", notes: "Comprobante enviado", status: "paid",
      },
      {
        id: "p2",
        studio_name: "Estudio", contract_title: "Acuerdo", concept: "Anticipo",
        amount_minor: 50000, currency: "COP", due_date: "2026-12-20", paid_at: null,
        payment_method: null, notes: null, status: "overdue",
      },
    ],
  });

  assert.equal(payments[0].id, "p1");
  assert.equal(payments[0].amountMinor, 125000);
  assert.equal(payments[0].status, "paid");
  assert.equal(payments[0].paidAt, "2026-12-09T12:00:00Z");
  assert.equal(payments[0].paymentMethod, "Transferencia");
  assert.equal(payments[0].notes, "Comprobante enviado");
  assert.equal(payments[1].status, "overdue");
});

test("rejects invalid personal payment history rows", () => {
  assert.throws(() => parsePersonalPaymentHistory({ payments: [{ status: "cancelled" }] }), /estado de pago inválido/);
});

test("parses linked works with playback metadata", () => {
  const works = parsePersonalWorks({ works: [{
    work_id: "w1", studio_id: "s1", studio_name: "Estudio", title: "Obra", status: "lanzada",
    roles: ["compositor"], composition_percentage: 50, lyrics_percentage: null,
    publishing_percentage: 25, master_percentage: 0, audio_drive_url: "https://drive.google.com/file/d/abc/view",
    has_audio: true,
  }] });

  assert.equal(works[0].workId, "w1");
  assert.equal(works[0].hasAudio, true);
  assert.equal(works[0].audioDriveUrl, "https://drive.google.com/file/d/abc/view");
});

test("parses personal contract details and private document metadata", () => {
  const contract = parsePersonalContractDetail({
    id: "c1", studio_name: "Estudio", title: "Acuerdo", contract_type: "produccion",
    status: "firmado", amount_minor: 500000, currency: "COP", start_date: "2026-01-01",
    end_date: null, description: "Condiciones acordadas", payment_frequency: "mensual",
    works: [{ title: "Obra" }],
    documents: [{ id: "f1", storage_path: "s1/f1/contrato.pdf", file_name: "contrato.pdf", media_type: "application/pdf", size_bytes: 4096 }],
  });

  assert.equal(contract.amountMinor, 500000);
  assert.deepEqual(contract.works, ["Obra"]);
  assert.equal(contract.documents[0].storagePath, "s1/f1/contrato.pdf");
});
