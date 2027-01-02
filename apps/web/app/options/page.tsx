"use client";

import { useState } from "react";
import type { ThemeMode } from "@legalmusic/design/tokens";
import { createClient } from "../../lib/supabase/client";
import { useTheme } from "../../components/theme-provider";
import { CollaboratorInvite } from "../../components/collaborator-invite";
import { TeamManagement } from "../../components/team-management";
import { useStudio } from "../../components/studio-context";

const choices: { id: ThemeMode; label: string; description: string; icon: string }[] = [
  { id: "dark", label: "Oscuro", description: "Contraste suave para trabajar de noche.", icon: "◐" },
  { id: "light", label: "Claro", description: "Superficies luminosas y lectura limpia.", icon: "☼" },
  { id: "system", label: "Sistema", description: "Se adapta a la apariencia del dispositivo.", icon: "◑" },
];

export default function OptionsPage() {
  const { mode, resolved, setMode } = useTheme();
  const { accountType } = useStudio();
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const isCollaborator = accountType === "collaborator";

  async function signOut() {
    setSigningOut(true);
    setSignOutError(null);
    try {
      const { error } = await createClient().auth.signOut();
      if (error) throw error;
      try {
        window.localStorage.removeItem("legalmusic-active-studio-v1");
      } catch {
        /* ignore */
      }
      window.location.assign("/access");
    } catch (error) {
      setSignOutError(error instanceof Error ? error.message : "No se pudo cerrar la sesión. Inténtalo de nuevo.");
      setSigningOut(false);
    }
  }

  return (
    <div className="content options-content">
      <div className="welcome-row options-header">
        <div>
          <p className="eyebrow">{isCollaborator ? "PREFERENCIAS PERSONALES" : "PREFERENCIAS DEL ESTUDIO"}</p>
          <h1>
            Opciones<span className="period">.</span>
          </h1>
          <p className="subheading">Organiza tu equipo, colaboradores, apariencia y sesión activa.</p>
        </div>
        <nav className="options-jump-links" aria-label="Secciones de opciones">
          {!isCollaborator && <a href="#team">Equipo</a>}
          {!isCollaborator && <a href="#collaborators">Invitar artista</a>}
          <a href="#appearance">Apariencia</a>
          <a href="#session">Sesión</a>
        </nav>
      </div>

      <div id="team">
        <TeamManagement />
      </div>
      <div id="collaborators">
        <CollaboratorInvite />
      </div>

      <section className="settings-section" id="appearance">
        <div className="settings-title">
          <span className="settings-icon" aria-hidden="true">
            ◐
          </span>
          <div>
            <h2>Apariencia</h2>
            <p>Elige cómo se ve LegalMusic en este dispositivo.</p>
          </div>
          <span className="resolved-label">Ahora: {resolved === "dark" ? "oscuro" : "claro"}</span>
        </div>
        <div className="theme-choices">
          {choices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              className={`theme-choice ${mode === choice.id ? "selected" : ""}`}
              aria-pressed={mode === choice.id}
              onClick={() => setMode(choice.id)}
            >
              <span className="theme-preview" data-preview={choice.id}>
                <i />
                <i />
                <i />
              </span>
              <span className="theme-choice-copy">
                <b>
                  {choice.icon} {choice.label}
                </b>
                <small>{choice.description}</small>
              </span>
              <span className="theme-check" aria-hidden="true">
                {mode === choice.id ? "✓" : ""}
              </span>
            </button>
          ))}
        </div>
      </section>

      <section className="settings-section signout-section" id="session" aria-labelledby="signout-title">
        <div>
          <h2 id="signout-title">Sesión</h2>
          <p>Cierra el acceso a tu cuenta en este dispositivo.</p>
        </div>
        {signOutError && (
          <p className="form-error" role="alert">
            {signOutError}
          </p>
        )}
        <button className="danger-button" type="button" onClick={() => void signOut()} disabled={signingOut}>
          {signingOut ? "Cerrando sesión…" : "Cerrar sesión"}
        </button>
      </section>
    </div>
  );
}
