const migrationName = "20261203200600_people_audio_payables.sql";
const workColumns = ["allow_downloads", "audio_drive_url"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === "string";
}

export function workErrorText(error: unknown) {
  if (error instanceof Error) return error.message;
  if (!isRecord(error)) return "Ocurrió un error inesperado al guardar la obra.";

  const message = isString(error.message) ? error.message : "";
  const details = isString(error.details) ? error.details : "";
  const hint = isString(error.hint) ? error.hint : "";
  const code = isString(error.code) ? error.code : "";
  const affectedColumns = workColumns.filter((column) =>
    `${message} ${details}`.includes(column),
  );

  if (
    affectedColumns.length > 0
    && (code === "42703" || code === "PGRST204" || /schema cache|does not exist|could not find/i.test(message))
  ) {
    return `La base de datos de Supabase no está actualizada. Faltan ${affectedColumns.join(" y ")}. Aplica la migración ${migrationName} y vuelve a intentarlo.`;
  }

  if (code === "42501") {
    return "Tu rol no tiene permiso para guardar obras. Pide al administrador del estudio que revise tus permisos.";
  }

  if (message) {
    const extra = [details, hint].filter(Boolean).join(" ");
    const errorCode = code ? ` (código ${code})` : "";
    return `${message}${extra ? ` ${extra}` : ""}${errorCode}`;
  }

  return "Supabase devolvió un error sin descripción. Comprueba los datos y vuelve a intentarlo.";
}
