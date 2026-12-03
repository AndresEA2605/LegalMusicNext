export type CampaignImportRow = {
  work_id: string;
  campaign_name: string;
  platform: string;
  period_start: string;
  period_end: string;
  reach: number;
  impressions: number;
  clicks: number;
  streams: number;
  saves: number;
  spend_minor: number;
  currency: string;
};

export type ImportWork = { id: string; title: string };

const requiredColumns = ["work_title", "platform", "campaign_name", "period_start", "period_end"];
const metricColumns = ["reach", "impressions", "clicks", "streams", "saves"] as const;
const maxRows = 500;

function parseCsv(source: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
      }
    } else if (character === '"' && cell.length === 0) {
      quoted = true;
    } else if (character === ",") {
      row.push(cell.trim());
      cell = "";
    } else if (character === "\n" || character === "\r") {
      row.push(cell.trim());
      cell = "";
      if (row.some((value) => value !== "")) rows.push(row);
      row = [];
      if (character === "\r" && source[index + 1] === "\n") index += 1;
    } else {
      cell += character;
    }
  }
  if (quoted) throw new Error("El CSV tiene una comilla sin cerrar.");
  row.push(cell.trim());
  if (row.some((value) => value !== "")) rows.push(row);
  return rows;
}

function metric(value: string | undefined, column: string, line: number) {
  if (value === undefined || value === "") return 0;
  if (!/^\d+$/.test(value)) throw new Error(`Fila ${line}: «${column}» debe ser un entero no negativo.`);
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error(`Fila ${line}: «${column}» supera el límite permitido.`);
  return parsed;
}

function date(value: string, column: string, line: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`Fila ${line}: «${column}» debe tener formato AAAA-MM-DD.`);
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new Error(`Fila ${line}: «${column}» no es una fecha válida.`);
  }
  return value;
}

export function parseCampaignReportCsv(source: string, works: ImportWork[]): CampaignImportRow[] {
  if (source.length > 2_000_000) throw new Error("El archivo CSV no puede superar 2 MB.");
  const rows = parseCsv(source.replace(/^\uFEFF/, ""));
  if (rows.length < 2) throw new Error("El CSV necesita encabezados y al menos una fila de datos.");
  if (rows.length - 1 > maxRows) throw new Error(`El CSV no puede tener más de ${maxRows} filas de datos.`);

  const headers = rows[0].map((header) => header.trim().toLowerCase());
  if (new Set(headers).size !== headers.length) throw new Error("El CSV contiene encabezados duplicados.");
  const missing = requiredColumns.filter((column) => !headers.includes(column));
  if (missing.length) throw new Error(`Faltan columnas requeridas: ${missing.join(", ")}.`);
  const index = new Map(headers.map((header, position) => [header, position]));
  const workIndex = new Map<string, ImportWork[]>();
  for (const work of works) {
    const key = work.title.trim().toLocaleLowerCase();
    workIndex.set(key, [...(workIndex.get(key) ?? []), work]);
  }

  return rows.slice(1).map((cells, rowIndex) => {
    const line = rowIndex + 2;
    const get = (column: string) => cells[index.get(column) ?? -1] ?? "";
    const title = get("work_title");
    const matches = workIndex.get(title.toLocaleLowerCase()) ?? [];
    if (matches.length !== 1) {
      throw new Error(matches.length ? `Fila ${line}: el título «${title}» coincide con varias obras; corrígelo para que sea único.` : `Fila ${line}: no se encontró la obra «${title}» en este estudio.`);
    }

    const campaignName = get("campaign_name");
    const platform = get("platform");
    if (!campaignName || campaignName.length > 160) throw new Error(`Fila ${line}: el nombre del reporte debe tener entre 1 y 160 caracteres.`);
    if (!platform || platform.length > 80) throw new Error(`Fila ${line}: la plataforma debe tener entre 1 y 80 caracteres.`);
    const periodStart = date(get("period_start"), "period_start", line);
    const periodEnd = date(get("period_end"), "period_end", line);
    if (periodEnd < periodStart) throw new Error(`Fila ${line}: period_end no puede ser anterior a period_start.`);

    const spend = get("spend");
    const spendMinorValue = get("spend_minor");
    let spendMinor = 0;
    if (spendMinorValue) {
      spendMinor = metric(spendMinorValue, "spend_minor", line);
    } else if (spend) {
      if (!/^\d+(?:\.\d{1,2})?$/.test(spend)) throw new Error(`Fila ${line}: «spend» debe ser un valor monetario con máximo dos decimales.`);
      const parsed = Number(spend) * 100;
      if (!Number.isSafeInteger(Math.round(parsed))) throw new Error(`Fila ${line}: «spend» supera el límite permitido.`);
      spendMinor = Math.round(parsed);
    }
    const currency = (get("currency") || "COP").toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error(`Fila ${line}: currency debe ser un código de tres letras.`);

    return {
      work_id: matches[0].id,
      campaign_name: campaignName,
      platform,
      period_start: periodStart,
      period_end: periodEnd,
      reach: metric(get("reach"), "reach", line),
      impressions: metric(get("impressions"), "impressions", line),
      clicks: metric(get("clicks"), "clicks", line),
      streams: metric(get("streams"), "streams", line),
      saves: metric(get("saves"), "saves", line),
      spend_minor: spendMinor,
      currency,
    };
  });
}

export const campaignReportCsvTemplate = [
  "work_title,platform,campaign_name,period_start,period_end,reach,impressions,clicks,streams,saves,spend,currency",
  '"Mi canción",YouTube,"Lanzamiento diciembre",2026-12-01,2026-12-31,12000,15000,600,3000,120,0,COP',
].join("\r\n");

export const campaignReportCsvMaxRows = maxRows;
export const campaignReportMetricColumns = metricColumns;
