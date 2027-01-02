import type { NormalizedLegacyExport } from "./types";

export type LegacyBackupRpcClient = {
  rpc: (
    fn: string,
    args: { p_studio_id: string; p_source_id: string; p_payload: NormalizedLegacyExport["payload"] },
  ) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;
};

export async function persistLegacyBackup(
  client: LegacyBackupRpcClient,
  studioId: string,
  prepared: NormalizedLegacyExport,
): Promise<{ alreadyImported: boolean }> {
  const { data, error } = await client.rpc("import_legacy_backup", {
    p_studio_id: studioId,
    p_source_id: prepared.sourceId,
    p_payload: prepared.payload,
  });
  if (error) {
    throw new Error(error.message || "No se pudo completar la importación.");
  }
  const result = data as { already_imported?: boolean } | null;
  return { alreadyImported: Boolean(result?.already_imported) };
}
