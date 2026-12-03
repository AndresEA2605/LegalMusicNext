import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./campaign-report-csv.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { parseCampaignReportCsv, campaignReportCsvTemplate } = await import(
  `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`
);
const works = [{ id: "work-1", title: "Mi canción" }];

test("parses universal campaign CSV reports and converts spend to minor units", () => {
  const [report] = parseCampaignReportCsv(campaignReportCsvTemplate, works);
  assert.deepEqual(report, {
    work_id: "work-1",
    campaign_name: "Lanzamiento diciembre",
    platform: "YouTube",
    period_start: "2026-12-01",
    period_end: "2026-12-31",
    reach: 12_000,
    impressions: 15_000,
    clicks: 600,
    streams: 3_000,
    saves: 120,
    spend_minor: 0,
    currency: "COP",
  });
});

test("keeps all example CSV values under their matching headers", () => {
  const [report] = parseCampaignReportCsv(campaignReportCsvTemplate, works);
  assert.equal(report.saves, 120);
  assert.equal(report.spend_minor, 0);
  assert.equal(report.currency, "COP");
});

test("supports a BOM, quoted commas, and explicit spend values", () => {
  const [report] = parseCampaignReportCsv(
    "\uFEFFwork_title,platform,campaign_name,period_start,period_end,spend,currency\n\"Mi canción\",TikTok,\"Campaña, parte 1\",2026-12-01,2026-12-01,12.50,usd",
    works,
  );
  assert.equal(report.campaign_name, "Campaña, parte 1");
  assert.equal(report.spend_minor, 1250);
  assert.equal(report.currency, "USD");
});

test("rejects unknown works, invalid periods, malformed metrics, and duplicate headers", () => {
  const prefix = "work_title,platform,campaign_name,period_start,period_end,reach";
  assert.throws(() => parseCampaignReportCsv(`${prefix}\nNo existe,Spotify,Promo,2026-01-01,2026-01-02,1`, works), /no se encontró la obra/);
  assert.throws(() => parseCampaignReportCsv(`${prefix}\nMi canción,Spotify,Promo,2026-02-01,2026-01-01,1`, works), /no puede ser anterior/);
  assert.throws(() => parseCampaignReportCsv(`${prefix}\nMi canción,Spotify,Promo,2026-01-01,2026-01-02,1.5`, works), /entero no negativo/);
  assert.throws(() => parseCampaignReportCsv(`${prefix},reach\nMi canción,Spotify,Promo,2026-01-01,2026-01-02,1,1`, works), /encabezados duplicados/);
});
