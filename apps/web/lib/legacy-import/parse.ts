import { collections, type Collection, type UnknownRecord } from "./types";
import { assertUniqueIds, required } from "./validate";

export const record = (value: unknown): UnknownRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as UnknownRecord) : {};

export const text = (value: unknown): string =>
  typeof value === "string" || typeof value === "number" ? String(value).trim() : "";

export const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export const normalized = (value: unknown): string =>
  text(value)
    .toLocaleLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

export type ParsedLegacyBackup = {
  sourceId: string;
  source: Record<Collection, UnknownRecord[]>;
};

export function parseLegacyBackupSource(input: unknown): ParsedLegacyBackup {
  const backup = record(input);
  if (backup.format !== "legalmusic-local-export" || backup.version !== 1) {
    throw new Error("El archivo no es una exportación compatible de LegalMusic.");
  }
  const sourceId = required(backup.sourceId, "identificador de la exportación");
  if (sourceId.length > 180) {
    throw new Error("El identificador de exportación no es válido.");
  }
  const sourceData = record(backup.data);
  const source = Object.fromEntries(
    collections.map((key) => {
      const values = sourceData[key];
      if (values !== undefined && !Array.isArray(values)) {
        throw new Error(`La sección ${key} no contiene una lista válida.`);
      }
      return [key, list(values).map(record)];
    }),
  ) as Record<Collection, UnknownRecord[]>;

  collections.forEach((kind) => assertUniqueIds(source[kind], kind));
  return { sourceId, source };
}
