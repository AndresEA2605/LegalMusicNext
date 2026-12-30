"use client";

import { useState, type FormEvent } from "react";
import type { ThemeMode } from "@legalmusic/design/tokens";
import { createClient } from "../lib/supabase/client";
import { GuidedProgress } from "./guided-progress";
import { CollaboratorInvitationList } from "./collaborator-invitations";
import { useStudio } from "./studio-context";
import { useTheme } from "./theme-provider";

const studioSteps = ["Tu estudio", "Apariencia", "Contacto y listo"];
const studioStepDescriptions = [
  "Dale nombre y contexto a tu espacio de trabajo.",
  "Elige el tema y los colores que identifican tu estudio.",
  "Agrega un contacto opcional y entra a tu dashboard.",
];

const collaboratorSteps = ["Tu perfil", "Apariencia", "Tu espacio"];
const collaboratorStepDescriptions = [
  "Define cómo te verán los estudios que trabajen contigo.",
  "Personaliza el tema y color de tu espacio personal.",
  "Comparte tu usuario o acepta invitaciones pendientes.",
];

const colorPresets = [
  { label: "Turquesa", primary: "#2ea190", accent: "#1b695e" },
  { label: "Lima", primary: "#b5ea1d", accent: "#1d2d14" },
  { label: "Índigo", primary: "#6366f1", accent: "#232559" },
  { label: "Coral", primary: "#e8684a", accent: "#4a1e16" },
];

const themeChoices: { id: ThemeMode; label: string; description: string; icon: string }[] = [
  { id: "dark", label: "Oscuro", description: "Contraste suave para trabajar de noche.", icon: "◐" },
  { id: "light", label: "Claro", description: "Superficies luminosas y lectura limpia.", icon: "☼" },
  { id: "system", label: "Sistema", description: "Se adapta a la apariencia del dispositivo.", icon: "◑" },
];

const countryOptions = [
  ["CO", "Colombia"], ["MX", "México"], ["AR", "Argentina"], ["ES", "España"],
  ["US", "Estados Unidos"], ["CL", "Chile"], ["PE", "Perú"], ["EC", "Ecuador"],
  ["BR", "Brasil"], ["UY", "Uruguay"], ["PA", "Panamá"], ["CR", "Costa Rica"],
  ["GT", "Guatemala"], ["VE", "Venezuela"], ["BO", "Bolivia"], ["CA", "Canadá"],
];

function messageFrom(error: unknown) {
  if (
    typeof error === "object"
    && error !== null
    && "code" in error
    && (error.code === "PGRST205" || error.code === "PGRST202")
  ) {
    return "Falta aplicar el esquema inicial en Supabase. Revisa las migraciones del proyecto e inténtalo de nuevo.";
  }
  return error instanceof Error ? error.message : "No se pudo guardar la configuración inicial.";
}

export function SpaceSetupWizard() {
  const {
    userId,
    username,
    accountType,
    invitations,
    createStudio,
    completeCollaboratorSetup,
  } = useStudio();
  const { mode, setMode: setThemeMode } = useTheme();

  const isCollaborator = accountType === "collaborator";
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Studio manager draft
  const [studioName, setStudioName] = useState("");
  const [tagline, setTagline] = useState("");
  const [location, setLocation] = useState("");
  const [specialties, setSpecialties] = useState("");
  const [primaryColor, setPrimaryColor] = useState("#2ea190");
  const [accentColor, setAccentColor] = useState("#1b695e");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [website, setWebsite] = useState("");

  // Collaborator draft
  const [artistName, setArtistName] = useState(username ?? "");
  const [city, setCity] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [rolesText, setRolesText] = useState("");
  const [bio, setBio] = useState("");
  const [collabColor, setCollabColor] = useState("#2ea190");

  async function signOut() {
    setSigningOut(true);
    try {
      await createClient().auth.signOut({ scope: "local" }).catch(() => undefined);
    } finally {
      window.location.assign("/access");
    }
  }

  function nextStep() {
    setError(null);
    if (!isCollaborator && step === 0 && !studioName.trim()) {
      setError("Escribe el nombre de tu estudio para continuar.");
      return;
    }
    setStep((current) => Math.min(current + 1, 2));
  }

  function previousStep() {
    setError(null);
    setStep((current) => Math.max(current - 1, 0));
  }

  async function finishStudioSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!studioName.trim()) {
      setStep(0);
      setError("Escribe el nombre de tu estudio para continuar.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createStudio(studioName, {
        tagline,
        location,
        specialties,
        primaryColor,
        accentColor,
        email: contactEmail,
        phone: contactPhone,
        website,
      });
    } catch (createError) {
      setError(messageFrom(createError));
    } finally {
      setBusy(false);
    }
  }

  async function finishCollaboratorSetup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId) {
      completeCollaboratorSetup();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const supabase = createClient();
      const parsedRoles = rolesText.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 20);
      const { error: upsertError } = await supabase.from("collaborator_profiles").upsert({
        user_id: userId,
        artist_name: (artistName.trim() || username || "Artista").slice(0, 120),
        city: city.trim().slice(0, 120),
        country_code: countryCode ? countryCode : null,
        roles: parsedRoles,
        bio: bio.trim().slice(0, 2000),
        primary_color: /^#[0-9a-f]{6}$/i.test(collabColor) ? collabColor : "#2ea190",
      }, { onConflict: "user_id" });
      if (upsertError) throw upsertError;
      completeCollaboratorSetup();
    } catch (saveError) {
      setError(messageFrom(saveError));
    } finally {
      setBusy(false);
    }
  }

  const steps = isCollaborator ? collaboratorSteps : studioSteps;
  const descriptions = isCollaborator ? collaboratorStepDescriptions : studioStepDescriptions;

  return (
    <main className="auth-stage setup-stage">
      <header className="auth-topbar">
        <div className="brand auth-brand">
          <span className="brand-mark">L</span>
          <span>legal<span className="brand-light">music</span></span>
        </div>
        <div className="setup-topbar-actions">
          <button
            type="button"
            className="access-theme-toggle"
            onClick={() => setThemeMode(mode === "light" ? "dark" : "light")}
          >
            <span aria-hidden="true">{mode === "light" ? "◐" : "☼"}</span>
            <span>{mode === "light" ? "Modo oscuro" : "Modo claro"}</span>
          </button>
          <button
            type="button"
            className="access-theme-toggle"
            onClick={() => void signOut()}
            disabled={signingOut}
          >
            <span>{signingOut ? "Saliendo…" : "Cerrar sesión"}</span>
          </button>
        </div>
      </header>

      <section className="setup-wizard-card" aria-labelledby="setup-wizard-title">
        <div className="setup-wizard-header">
          <p className="eyebrow">CONFIGURACIÓN INICIAL DE TU ESPACIO</p>
          <h1 id="setup-wizard-title">
            {isCollaborator ? "Acomoda tu espacio artístico" : "Acomoda tu estudio"}
            <span className="period">.</span>
          </h1>
          <p className="subheading">
            {isCollaborator
              ? "Completa estos pasos rápidos para dejar listo tu perfil antes de entrar al dashboard."
              : "En tres pasos tendrás tu estudio listo para gestionar obras, contratos y equipo."}
          </p>
        </div>

        <GuidedProgress
          steps={steps}
          descriptions={descriptions}
          currentStep={step}
          onSelectStep={(next) => {
            setError(null);
            setStep(next);
          }}
        />

        {isCollaborator ? (
          <form className="setup-wizard-form" onSubmit={(event) => void finishCollaboratorSetup(event)}>
            {step === 0 && (
              <div className="wizard-content">
                <h3>Tu identidad artística</h3>
                <p>Estos datos ayudan a los estudios a reconocerte cuando te inviten a colaborar.</p>
                <div className="setup-form-grid">
                  <label className="studio-profile-field setup-field-wide">
                    Nombre artístico o proyecto
                    <input
                      autoFocus
                      maxLength={120}
                      value={artistName}
                      onChange={(event) => setArtistName(event.target.value)}
                      placeholder={username ? `@${username}` : "Ej. Luna Beats"}
                    />
                  </label>
                  <label className="studio-profile-field">
                    Ciudad
                    <input
                      maxLength={120}
                      value={city}
                      onChange={(event) => setCity(event.target.value)}
                      placeholder="Ej. Medellín"
                    />
                  </label>
                  <label className="studio-profile-field">
                    País
                    <select value={countryCode} onChange={(event) => setCountryCode(event.target.value)}>
                      <option value="">Selecciona un país (opcional)</option>
                      {countryOptions.map(([code, label]) => (
                        <option key={code} value={code}>{label}</option>
                      ))}
                    </select>
                  </label>
                  <label className="studio-profile-field setup-field-wide">
                    Roles musicales
                    <input
                      maxLength={240}
                      value={rolesText}
                      onChange={(event) => setRolesText(event.target.value)}
                      placeholder="Ej. Composición, Producción, Voz (separados por coma)"
                    />
                  </label>
                  <label className="studio-profile-field setup-field-wide">
                    Biografía breve
                    <textarea
                      rows={3}
                      maxLength={2000}
                      value={bio}
                      onChange={(event) => setBio(event.target.value)}
                      placeholder="Cuéntale brevemente a los estudios en qué proyectos trabajas."
                    />
                  </label>
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="wizard-content">
                <h3>Apariencia de tu espacio</h3>
                <p>Elige cómo prefieres ver la plataforma y el color de tu tarjeta artística.</p>
                <div className="theme-choices">
                  {themeChoices.map((choice) => (
                    <button
                      key={choice.id}
                      type="button"
                      className={`theme-choice ${mode === choice.id ? "selected" : ""}`}
                      aria-pressed={mode === choice.id}
                      onClick={() => setThemeMode(choice.id)}
                    >
                      <span className="theme-preview" data-preview={choice.id}><i /><i /><i /></span>
                      <span className="theme-choice-copy">
                        <b>{choice.icon}　{choice.label}</b>
                        <small>{choice.description}</small>
                      </span>
                      <span className="theme-check" aria-hidden="true">{mode === choice.id ? "✓" : ""}</span>
                    </button>
                  ))}
                </div>
                <div className="setup-color-presets">
                  <span>Color de acento</span>
                  <div className="setup-preset-row">
                    {colorPresets.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        className={`setup-preset-pill ${collabColor.toLowerCase() === preset.primary.toLowerCase() ? "active" : ""}`}
                        onClick={() => setCollabColor(preset.primary)}
                      >
                        <i style={{ backgroundColor: preset.primary }} aria-hidden="true" />
                        <span>{preset.label}</span>
                      </button>
                    ))}
                    <label className="setup-color-custom">
                      <input
                        type="color"
                        aria-label="Color personalizado"
                        value={collabColor}
                        onChange={(event) => setCollabColor(event.target.value)}
                      />
                      <span>Personalizado</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="wizard-content">
                <h3>Todo listo para empezar</h3>
                <p>
                  Comparte tu usuario <b>{username ? `@${username}` : ""}</b> con los estudios para recibir obras, contratos y pagos en tu dashboard.
                </p>
                <div className="wizard-review">
                  <section>
                    <h4>PERFIL ARTÍSTICO</h4>
                    <p><b>Nombre:</b> {artistName.trim() || (username ? `@${username}` : "Artista")}</p>
                    <p><b>Usuario:</b> {username ? `@${username}` : "Sin definir"}</p>
                    {(city || countryCode) && (
                      <p><b>Ubicación:</b> {[city, countryCode].filter(Boolean).join(", ")}</p>
                    )}
                    {rolesText && <p><b>Roles:</b> {rolesText}</p>}
                  </section>
                </div>
                {invitations.length > 0 && (
                  <div className="setup-invitations-box">
                    <h4>TIENES INVITACIONES PENDIENTES</h4>
                    <CollaboratorInvitationList />
                  </div>
                )}
              </div>
            )}

            {error && <p className="form-error" role="alert">{error}</p>}

            <div className="wizard-footer setup-wizard-footer">
              {step > 0 ? (
                <button className="secondary-button" type="button" onClick={previousStep} disabled={busy}>
                  ← Anterior
                </button>
              ) : (
                <button className="text-button" type="button" onClick={completeCollaboratorSetup} disabled={busy}>
                  Omitir e ir al Dashboard
                </button>
              )}
              {step < 2 ? (
                <button className="primary-button" type="button" onClick={nextStep}>
                  Siguiente paso →
                </button>
              ) : (
                <button className="primary-button" type="submit" disabled={busy}>
                  {busy ? "Guardando…" : "Guardar e ir al Dashboard"}
                </button>
              )}
            </div>
          </form>
        ) : (
          <form className="setup-wizard-form" onSubmit={(event) => void finishStudioSetup(event)}>
            {step === 0 && (
              <div className="wizard-content">
                <h3>Identidad del estudio</h3>
                <p>Este espacio privado reunirá tus artistas, obras, contratos, pagos y eventos.</p>
                <div className="setup-form-grid">
                  <label className="studio-profile-field setup-field-wide">
                    Nombre del estudio *
                    <input
                      autoFocus
                      required
                      minLength={1}
                      maxLength={120}
                      autoComplete="organization"
                      value={studioName}
                      onChange={(event) => setStudioName(event.target.value)}
                      placeholder="Ej. Estudio Norte"
                    />
                  </label>
                  <label className="studio-profile-field setup-field-wide">
                    Frase corta o descripción
                    <input
                      maxLength={120}
                      value={tagline}
                      onChange={(event) => setTagline(event.target.value)}
                      placeholder="Ej. Producción musical, publishing y management"
                    />
                  </label>
                  <label className="studio-profile-field">
                    Ciudad o ubicación
                    <input
                      maxLength={120}
                      value={location}
                      onChange={(event) => setLocation(event.target.value)}
                      placeholder="Ej. Medellín, Colombia"
                    />
                  </label>
                  <label className="studio-profile-field">
                    Especialidades
                    <input
                      maxLength={240}
                      value={specialties}
                      onChange={(event) => setSpecialties(event.target.value)}
                      placeholder="Ej. Producción, Composición, Publishing"
                    />
                  </label>
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="wizard-content">
                <h3>Apariencia de tu espacio</h3>
                <p>Personaliza cómo se ve LegalMusic para tu estudio. Podrás cambiarlo luego en Opciones o Perfil.</p>
                <div className="theme-choices">
                  {themeChoices.map((choice) => (
                    <button
                      key={choice.id}
                      type="button"
                      className={`theme-choice ${mode === choice.id ? "selected" : ""}`}
                      aria-pressed={mode === choice.id}
                      onClick={() => setThemeMode(choice.id)}
                    >
                      <span className="theme-preview" data-preview={choice.id}><i /><i /><i /></span>
                      <span className="theme-choice-copy">
                        <b>{choice.icon}　{choice.label}</b>
                        <small>{choice.description}</small>
                      </span>
                      <span className="theme-check" aria-hidden="true">{mode === choice.id ? "✓" : ""}</span>
                    </button>
                  ))}
                </div>
                <div className="setup-color-presets">
                  <span>Paleta del estudio</span>
                  <div className="setup-preset-row">
                    {colorPresets.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        className={`setup-preset-pill ${primaryColor.toLowerCase() === preset.primary.toLowerCase() ? "active" : ""}`}
                        onClick={() => {
                          setPrimaryColor(preset.primary);
                          setAccentColor(preset.accent);
                        }}
                      >
                        <i style={{ backgroundColor: preset.primary }} aria-hidden="true" />
                        <span>{preset.label}</span>
                      </button>
                    ))}
                  </div>
                  <div className="studio-profile-colors">
                    <label className="studio-profile-field">
                      Color principal
                      <span className="studio-color-picker">
                        <input
                          aria-label="Color principal del estudio"
                          type="color"
                          value={primaryColor}
                          onChange={(event) => setPrimaryColor(event.target.value)}
                        />
                        <input
                          aria-label="Código hexadecimal principal"
                          pattern="^#[0-9a-fA-F]{6}$"
                          value={primaryColor}
                          onChange={(event) => setPrimaryColor(event.target.value)}
                        />
                      </span>
                    </label>
                    <label className="studio-profile-field">
                      Color secundario
                      <span className="studio-color-picker">
                        <input
                          aria-label="Color secundario del estudio"
                          type="color"
                          value={accentColor}
                          onChange={(event) => setAccentColor(event.target.value)}
                        />
                        <input
                          aria-label="Código hexadecimal secundario"
                          pattern="^#[0-9a-fA-F]{6}$"
                          value={accentColor}
                          onChange={(event) => setAccentColor(event.target.value)}
                        />
                      </span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="wizard-content">
                <h3>Contacto y confirmación</h3>
                <p>Estos datos son opcionales. Cuando confirmes, crearemos tu estudio y te llevaremos al Dashboard.</p>
                <div className="setup-form-grid">
                  <label className="studio-profile-field">
                    Correo del estudio
                    <input
                      type="email"
                      maxLength={320}
                      value={contactEmail}
                      onChange={(event) => setContactEmail(event.target.value)}
                      placeholder="hola@tuestudio.com"
                    />
                  </label>
                  <label className="studio-profile-field">
                    Teléfono o WhatsApp
                    <input
                      type="tel"
                      maxLength={40}
                      value={contactPhone}
                      onChange={(event) => setContactPhone(event.target.value)}
                      placeholder="+57 300 000 0000"
                    />
                  </label>
                  <label className="studio-profile-field setup-field-wide">
                    Sitio web
                    <input
                      type="url"
                      maxLength={2048}
                      value={website}
                      onChange={(event) => setWebsite(event.target.value)}
                      placeholder="https://tuestudio.com"
                    />
                  </label>
                </div>

                <div className="wizard-review">
                  <section>
                    <h4>RESUMEN DE TU ESPACIO</h4>
                    <p><b>Estudio:</b> {studioName.trim()}</p>
                    {tagline && <p><b>Frase:</b> {tagline}</p>}
                    {location && <p><b>Ubicación:</b> {location}</p>}
                    {specialties && <p><b>Especialidades:</b> {specialties}</p>}
                    <p><b>Tema:</b> {themeChoices.find((choice) => choice.id === mode)?.label ?? mode}</p>
                  </section>
                </div>
              </div>
            )}

            {error && <p className="form-error" role="alert">{error}</p>}

            <div className="wizard-footer setup-wizard-footer">
              {step > 0 ? (
                <button className="secondary-button" type="button" onClick={previousStep} disabled={busy}>
                  ← Anterior
                </button>
              ) : (
                <span />
              )}
              {step < 2 ? (
                <button className="primary-button" type="button" onClick={nextStep}>
                  Siguiente paso →
                </button>
              ) : (
                <button className="primary-button" type="submit" disabled={busy}>
                  {busy ? "Creando tu espacio…" : "Crear estudio e ir al Dashboard"}
                </button>
              )}
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
