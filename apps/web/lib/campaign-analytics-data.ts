export type CampaignReport = {
  id: string;
  studioId: string;
  studioName: string;
  workId: string;
  workTitle: string;
  campaignName: string;
  platform: string;
  periodStart: string;
  periodEnd: string;
  reach: number;
  impressions: number;
  clicks: number;
  streams: number;
  saves: number;
  spendMinor: number;
  currency: string;
};

type JsonRecord = Record<string, unknown>;

function object(value: unknown): JsonRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Supabase devolvió métricas de campaña con formato inválido.");
  }
  return value as JsonRecord;
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`Las métricas de campaña contienen ${label} inválido.`);
  }
  return value;
}

function count(value: unknown, label: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`Las métricas de campaña contienen ${label} inválido.`);
  }
  return parsed;
}

export function parseCampaignReports(value: unknown): CampaignReport[] {
  if (!Array.isArray(value)) throw new Error("Supabase no devolvió una lista de métricas de campaña.");
  return value.map((item) => {
    const row = object(item);
    const currency = text(row.currency, "moneda").toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error("Las métricas de campaña contienen una moneda inválida.");
    const periodStart = text(row.period_start, "inicio del periodo");
    const periodEnd = text(row.period_end, "fin del periodo");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(periodStart) || !/^\d{4}-\d{2}-\d{2}$/.test(periodEnd) || periodEnd < periodStart) {
      throw new Error("Las métricas de campaña contienen un periodo inválido.");
    }
    return {
      id: text(row.id, "identificador"),
      studioId: text(row.studio_id, "estudio"),
      studioName: text(row.studio_name, "estudio"),
      workId: text(row.work_id, "obra"),
      workTitle: text(row.work_title, "obra"),
      campaignName: text(row.campaign_name, "campaña"),
      platform: text(row.platform, "plataforma"),
      periodStart,
      periodEnd,
      reach: count(row.reach, "alcance"),
      impressions: count(row.impressions, "impresiones"),
      clicks: count(row.clicks, "clics"),
      streams: count(row.streams, "reproducciones"),
      saves: count(row.saves, "guardados"),
      spendMinor: count(row.spend_minor, "inversión"),
      currency,
    };
  });
}

export function clickThroughRate(report: Pick<CampaignReport, "clicks" | "impressions">) {
  return report.impressions === 0 ? null : report.clicks / report.impressions * 100;
}
