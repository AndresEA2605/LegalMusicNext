"use client";

import { useState } from "react";
import { normalizeLegacyExport, persistLegacyBackup } from "../lib/legacy-import";
import { createClient } from "../lib/supabase/client";
import { useStudio } from "./studio-context";

type PreparedImport = ReturnType<typeof normalizeLegacyExport>;

export function LegacyImport() {
  const { activeStudio } = useStudio();
  const [prepared, setPrepared] = useState<PreparedImport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canImport = activeStudio && ["owner", "admin", "production"].includes(activeStudio.role);

  async function selectFile(file?: File) {
    setPrepared(null);
    setError(null);
    setNotice(null);
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      setError("El archivo supera el límite de 10 MB.");
      return;
    }
    try {
      setPrepared(normalizeLegacyExport(JSON.parse(await file.text())));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo leer el archivo de exportación.");
    }
  }

  async function importData() {
    if (!prepared || !activeStudio || !canImport) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const supabase = createClient();
      const result = await persistLegacyBackup(supabase, activeStudio.id, prepared);
      setNotice(
        result.alreadyImported
          ? "Esta exportación ya se importó en este estudio; no se añadieron datos duplicados."
          : "Importación completada. Los registros y sus relaciones se guardaron en una transacción.",
      );
      setPrepared(null);
      const input = document.getElementById("legacy-import-file") as HTMLInputElement | null;
      if (input) input.value = "";
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "No se pudo completar la importación.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="settings-section legacy-import">
      <div className="settings-title">
        <span className="settings-icon" aria-hidden="true">
          ⇧
        </span>
        <div>
          <h2>Importar desde LegalMusic anterior</h2>
          <p>Lee el respaldo en este dispositivo y lo importa de forma segura.</p>
        </div>
      </div>
      <ol className="legacy-import-steps">
        <li>
          En la app anterior, inicia sesión y pulsa <strong>Exportar</strong> para descargar tus datos.
        </li>
        <li>Selecciona aquí el archivo JSON. Se valida localmente antes de enviarlo.</li>
      </ol>
      <label className="legacy-import-file">
        Archivo de respaldo (máximo 10 MB)
        <input
          id="legacy-import-file"
          type="file"
          accept=".json,application/json"
          disabled={!canImport || busy}
          onChange={(event) => void selectFile(event.currentTarget.files?.[0])}
        />
      </label>
      {!canImport && (
        <p className="legacy-import-message">
          Necesitas ser propietario, administrador o tener rol de producción para importar en este estudio.
        </p>
      )}
      {prepared && (
        <div className="legacy-import-preview">
          <strong>Vista previa</strong>
          <p>
            {Object.entries(prepared.counts)
              .map(([name, count]) => `${name}: ${count}`)
              .join(" · ")}
          </p>
          {prepared.synthesizedClients > 0 && (
            <p>
              {prepared.synthesizedClients} contactos de clientes se crearán automáticamente para conservar sus
              relaciones con contratos.
            </p>
          )}
          {prepared.warnings.map((warning) => (
            <p key={warning} className="legacy-import-message--warning">
              {warning}
            </p>
          ))}
          <p>
            La importación es atómica: si falla una validación de Supabase, no se guarda ningún registro. Este respaldo
            solo se puede importar una vez por estudio.
          </p>
          <button
            type="button"
            className="primary-button"
            disabled={busy || !canImport}
            onClick={() => void importData()}
          >
            {busy ? "Importando…" : "Importar en este estudio"}
          </button>
        </div>
      )}
      {error && (
        <p className="legacy-import-message legacy-import-message--error" role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className="legacy-import-message" role="status">
          {notice}
        </p>
      )}
    </section>
  );
}
