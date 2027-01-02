export type UnknownRecord = Record<string, unknown>;

export const collections = ["people", "works", "contracts", "payments", "events", "riders"] as const;
export type Collection = (typeof collections)[number];
export type ImportPayload = Record<Collection, UnknownRecord[]>;

export type NormalizedLegacyExport = {
  sourceId: string;
  payload: ImportPayload;
  counts: Record<Collection, number>;
  synthesizedClients: number;
  warnings: string[];
};
