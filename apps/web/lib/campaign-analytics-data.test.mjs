import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./campaign-analytics-data.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { parseCampaignReports, clickThroughRate } = await import(
  `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`
);

const report = {
  id: "report-1",
  studio_id: "studio-1",
  studio_name: "Estudio",
  work_id: "work-1",
  work_title: "Canción",
  campaign_name: "Lanzamiento",
  platform: "Instagram",
  period_start: "2026-12-01",
  period_end: "2026-12-03",
  reach: "1000",
  impressions: 1200,
  clicks: 100,
  streams: 75,
  saves: 12,
  spend_minor: "50000",
  currency: "cop",
};

test("parses campaign reports with database bigint values and normalizes currency", () => {
  const [parsed] = parseCampaignReports([report]);
  assert.equal(parsed.reach, 1000);
  assert.equal(parsed.spendMinor, 50000);
  assert.equal(parsed.currency, "COP");
  assert.equal(parsed.workTitle, "Canción");
});

test("calculates click-through rate and handles reports without impressions", () => {
  const [parsed] = parseCampaignReports([report]);
  assert.equal(clickThroughRate(parsed), 100 / 1200 * 100);
  assert.equal(clickThroughRate({ clicks: 5, impressions: 0 }), null);
});

test("rejects malformed or unsafe campaign metrics", () => {
  assert.throws(() => parseCampaignReports({}), /lista de métricas/);
  assert.throws(() => parseCampaignReports([{ ...report, clicks: -1 }]), /clics inválido/);
  assert.throws(() => parseCampaignReports([{ ...report, spend_minor: Number.MAX_SAFE_INTEGER + 1 }]), /inversión inválido/);
  assert.throws(() => parseCampaignReports([{ ...report, period_end: "2026-11-30" }]), /periodo inválido/);
});
