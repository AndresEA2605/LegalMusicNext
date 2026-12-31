"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { createClient } from "../../lib/supabase/client";
import { useTheme } from "../../components/theme-provider";

type Mode = "signin" | "signup" | "reset" | "update-password";
type AccountType = "studio_manager" | "collaborator";

export default function AccessPage() {
  const { resolved, setMode: setThemeMode } = useTheme();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [signinIdentifier, setSigninIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messageKind, setMessageKind] = useState<"error" | "success">("error");
  const [signupComplete, setSignupComplete] = useState(false);
  const [username, setUsername] = useState("");
  const [accountType, setAccountType] = useState<AccountType>("studio_manager");
  const [showSignInPassword, setShowSignInPassword] = useState(false);
  const [showSignUpPassword, setShowSignUpPassword] = useState(false);

  const isSignUp = mode === "signup";
  const isReset = mode === "reset";
  const isUpdatePassword = mode === "update-password";

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "recovery" || params.get("type") === "recovery") {
      setMode("update-password");
      setMessage("");
    } else if (params.get("auth_error")) {
      setMessageKind("error");
      setMessage("El enlace de confirmación caducó o no es válido. Inicia sesión o solicita uno nuevo.");
    }

    if (params.has("code")) {
      const code = params.get("code");
      if (code) {
        const supabase = createClient();
        void supabase.auth.exchangeCodeForSession(code).then(({ error }) => {
          if (error) {
            setMessageKind("error");
            setMessage("No se pudo confirmar tu acceso con ese enlace. Intenta iniciar sesión.");
            return;
          }
          if (params.get("type") === "recovery") {
            setMode("update-password");
          } else {
            window.location.assign("/?welcome=1");
          }
        });
      }
    }

    try {
      const supabase = createClient();
      const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
        if (event === "PASSWORD_RECOVERY") {
          setMode("update-password");
          setMessage("");
        }
      });
      return () => subscription.unsubscribe();
    } catch {
      return undefined;
    }
  }, []);

  function switchMode(nextMode: Mode) {
    setMode(nextMode);
    setSignupComplete(false);
    setPassword("");
    setConfirmPassword("");
    setShowSignInPassword(false);
    setShowSignUpPassword(false);
    setMessage("");
    setMessageKind("error");
  }

  function friendlyError(error: unknown) {
    const description = error instanceof Error ? error.message : "No se pudo completar la solicitud.";
    if (/invalid login credentials|usuario o la contraseña no coinciden/i.test(description)) {
      return "El correo o nombre de usuario y la contraseña no coinciden.";
    }
    if (/email not confirmed/i.test(description)) {
      return "Tu correo aún no está confirmado. Revisa tu bandeja de entrada antes de iniciar sesión.";
    }
    if (/already registered|user already exists/i.test(description)) {
      return "Este correo ya tiene una cuenta. Prueba iniciar sesión o recuperar el acceso.";
    }
    if (/user_profiles_username_key|duplicate key.*username/i.test(description)) {
      return "Ese nombre de usuario ya está en uso. Elige otro.";
    }
    if (/database error saving new user/i.test(description)) {
      return accountType === "collaborator"
        ? "No se pudo crear la cuenta. Ese nombre de usuario ya puede estar en uso; prueba con otro."
        : "No se pudo registrar la cuenta en este momento. Verifica tus datos e inténtalo de nuevo.";
    }
    if (/password.*(least|characters)|weak password/i.test(description)) {
      return "Usa una contraseña de al menos 8 caracteres.";
    }
    if (/too many requests|rate limit/i.test(description)) {
      return "Se hicieron demasiados intentos. Espera un momento y vuelve a probar.";
    }
    return description;
  }

  async function submitSignIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessageKind("error");
    const identifier = signinIdentifier.trim();
    if (!identifier) {
      setMessage("Escribe tu correo o nombre de usuario.");
      return;
    }

    setBusy(true);
    setMessage("");
    try {
      const supabase = createClient();
      if (identifier.includes("@")) {
        const { error } = await supabase.auth.signInWithPassword({ email: identifier, password });
        if (error) throw error;
      } else {
        const response = await fetch("/api/auth/username-login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: identifier, password }),
        });
        const result = await response.json() as { error?: string };
        if (!response.ok) throw new Error(result.error ?? "No se pudo iniciar sesión.");
      }

      try {
        const adminSession = await fetch("/api/admin/session?mode=check", { cache: "no-store" });
        if (adminSession.ok) {
          const result = await adminSession.json() as { isPlatformAdmin?: boolean };
          if (result.isPlatformAdmin) {
            window.location.assign("/admin");
            return;
          }
        }
      } catch {
        // Optional admin role check; regular accounts proceed directly to the dashboard.
      }
      window.location.assign("/");
    } catch (error) {
      setMessageKind("error");
      setMessage(friendlyError(error));
    } finally {
      setBusy(false);
    }
  }

  async function submitSignUp(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessageKind("error");
    if (accountType === "collaborator" && !username.trim()) {
      setMessage("Elige el nombre de usuario con el que podrán invitarte.");
      return;
    }

    setBusy(true);
    setMessage("");
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent("/?welcome=1")}`,
          data: {
            ...(accountType === "collaborator" ? { username: username.trim().toLowerCase() } : {}),
            account_type: accountType,
          },
        },
      });
      if (error) throw error;
      if (data.session) {
        window.location.assign("/?welcome=1");
        return;
      }
      setPassword("");
      setSignupComplete(true);
    } catch (error) {
      setMessageKind("error");
      setMessage(friendlyError(error));
    } finally {
      setBusy(false);
    }
  }

  async function submitReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessageKind("error");
    setBusy(true);
    setMessage("");
    try {
      const { error } = await createClient().auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/auth/callback?type=recovery`,
      });
      if (error) throw error;
      setMessageKind("success");
      setMessage("Si el correo está registrado, recibirás un enlace para recuperar el acceso.");
    } catch (error) {
      setMessageKind("error");
      setMessage(friendlyError(error));
    } finally {
      setBusy(false);
    }
  }

  async function submitUpdatePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessageKind("error");
    if (password !== confirmPassword) {
      setMessage("Las contraseñas no coinciden.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { error } = await createClient().auth.updateUser({ password });
      if (error) throw error;
      window.location.assign("/");
    } catch (error) {
      setMessageKind("error");
      setMessage(friendlyError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-stage">
      <header className="auth-topbar">
        <Link className="brand auth-brand" href="/access">
          <span className="brand-mark" aria-hidden="true">L</span>
          <span>legal<span className="brand-light">music</span></span>
        </Link>
        <button
          type="button"
          className="access-theme-toggle"
          onClick={() => setThemeMode(resolved === "dark" ? "light" : "dark")}
          aria-label={resolved === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
        >
          <span aria-hidden="true">{resolved === "dark" ? "☼" : "◐"}</span>
          <span>{resolved === "dark" ? "Modo claro" : "Modo oscuro"}</span>
        </button>
      </header>

      {signupComplete ? (
        <section className="auth-single-card" aria-labelledby="signup-complete-title">
          <div className="auth-single-badge" aria-hidden="true">✓</div>
          <h1 id="signup-complete-title">Revisa tu correo</h1>
          <p className="auth-subtitle">
            Enviamos un enlace de confirmación a <b>{email}</b>. Confirma tu cuenta para continuar con la configuración paso a paso de tu espacio.
            {accountType === "collaborator"
              ? " Los estudios podrán invitarte con tu usuario."
              : " Después podrás acomodar tu estudio e invitar a tu equipo."}
          </p>
          <button className="auth-cta" type="button" onClick={() => switchMode("signin")}>
            Ir a iniciar sesión
          </button>
        </section>
      ) : isUpdatePassword ? (
        <section className="auth-single-card" aria-labelledby="update-password-title">
          <h1 id="update-password-title">Nueva contraseña</h1>
          <p className="auth-subtitle">Elige una nueva contraseña para entrar a tu cuenta.</p>
          <form className="auth-form" onSubmit={(event) => void submitUpdatePassword(event)}>
            <label className="auth-input-row">
              <span className="auth-field-icon" aria-hidden="true">⚿</span>
              <input
                required
                minLength={8}
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Nueva contraseña (mín. 8 caracteres)"
                aria-label="Nueva contraseña"
              />
            </label>
            <label className="auth-input-row">
              <span className="auth-field-icon" aria-hidden="true">⚿</span>
              <input
                required
                minLength={8}
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                placeholder="Confirma tu nueva contraseña"
                aria-label="Confirmar nueva contraseña"
              />
            </label>
            {message && (
              <p className={`auth-alert ${messageKind === "success" ? "auth-alert-success" : "auth-alert-error"}`} role="alert">
                {message}
              </p>
            )}
            <button className="auth-cta" type="submit" disabled={busy}>
              {busy ? "Guardando…" : "Actualizar contraseña"}
            </button>
            <button type="button" className="auth-text-link" onClick={() => switchMode("signin")}>
              ← Volver a Iniciar Sesión
            </button>
          </form>
        </section>
      ) : (
        <section className={`auth-card ${isSignUp ? "auth-card-signup" : ""}`} aria-label="Acceso a LegalMusic">
          {/* Panel de Iniciar Sesión / Recuperar */}
          <div
            className={`auth-form-pane auth-signin-pane ${isSignUp ? "auth-pane-hidden" : ""}`}
            aria-hidden={isSignUp}
            inert={isSignUp}
          >
            {isReset ? (
              <form className="auth-form" onSubmit={(event) => void submitReset(event)}>
                <h1>Recuperar acceso</h1>
                <p className="auth-subtitle">Escribe tu correo electrónico para enviarte un enlace de recuperación.</p>
                <label className="auth-input-row">
                  <span className="auth-field-icon" aria-hidden="true">✉</span>
                  <input
                    required
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="Correo electrónico"
                    aria-label="Correo electrónico"
                  />
                </label>
                {message && (
                  <p className={`auth-alert ${messageKind === "success" ? "auth-alert-success" : "auth-alert-error"}`} role="alert">
                    {message}
                  </p>
                )}
                <button className="auth-cta" type="submit" disabled={busy}>
                  {busy ? "Enviando…" : "Enviar enlace"}
                </button>
                <button type="button" className="auth-text-link" onClick={() => switchMode("signin")}>
                  ← Volver a Iniciar Sesión
                </button>
              </form>
            ) : (
              <form className="auth-form" onSubmit={(event) => void submitSignIn(event)}>
                <h1>Iniciar sesión</h1>
                <div className="auth-feature-icons" aria-hidden="true">
                  <span title="Obras">♫</span>
                  <span title="Contratos">▤</span>
                  <span title="Eventos">▦</span>
                  <span title="Artistas">◉</span>
                </div>
                <p className="auth-subtitle">Usa tu correo o usuario y contraseña</p>
                <label className="auth-input-row">
                  <span className="auth-field-icon" aria-hidden="true">✉</span>
                  <input
                    required
                    type="text"
                    autoComplete="username"
                    value={signinIdentifier}
                    onChange={(event) => setSigninIdentifier(event.target.value)}
                    placeholder="Correo o @usuario"
                    aria-label="Correo o nombre de usuario"
                  />
                </label>
                <label className="auth-input-row auth-password-row">
                  <span className="auth-field-icon" aria-hidden="true">⚿</span>
                  <input
                    required
                    minLength={8}
                    type={showSignInPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Contraseña"
                    aria-label="Contraseña"
                  />
                  <button
                    type="button"
                    className="auth-password-eye"
                    onClick={() => setShowSignInPassword((current) => !current)}
                    aria-label={showSignInPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                  >
                    {showSignInPassword ? "Ocultar" : "Ver"}
                  </button>
                </label>
                <button type="button" className="auth-text-link" onClick={() => switchMode("reset")}>
                  ¿Olvidaste tu contraseña?
                </button>
                {message && !isSignUp && (
                  <p className={`auth-alert ${messageKind === "success" ? "auth-alert-success" : "auth-alert-error"}`} role="alert">
                    {message}
                  </p>
                )}
                <button className="auth-cta" type="submit" disabled={busy}>
                  {busy ? "Entrando…" : "Iniciar sesión"}
                </button>
                <Link className="auth-admin-entry" href="/admin-access">Acceso de administración</Link>
                <p className="auth-mobile-switch">
                  ¿No tienes cuenta?{" "}
                  <button type="button" onClick={() => switchMode("signup")}>Registrarse</button>
                </p>
              </form>
            )}
          </div>

          {/* Panel de Registrarse */}
          <div
            className={`auth-form-pane auth-signup-pane ${!isSignUp ? "auth-pane-hidden" : ""}`}
            aria-hidden={!isSignUp}
            inert={!isSignUp}
          >
            <form className="auth-form" onSubmit={(event) => void submitSignUp(event)}>
              <h1>Crear cuenta</h1>
              <div className="auth-role-tabs" role="radiogroup" aria-label="Tipo de cuenta">
                <button
                  type="button"
                  role="radio"
                  aria-checked={accountType === "studio_manager"}
                  className={accountType === "studio_manager" ? "active" : ""}
                  onClick={() => setAccountType("studio_manager")}
                >
                  Estudio
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={accountType === "collaborator"}
                  className={accountType === "collaborator" ? "active" : ""}
                  onClick={() => setAccountType("collaborator")}
                >
                  Colaborador
                </button>
              </div>
              <p className="auth-subtitle">
                {accountType === "studio_manager"
                  ? "Usa tu correo electrónico para crear tu estudio"
                  : "Elige tu usuario y correo para recibir invitaciones"}
              </p>
              {accountType === "collaborator" && (
                <label className="auth-input-row">
                  <span className="auth-field-icon" aria-hidden="true">@</span>
                  <input
                    required
                    minLength={3}
                    maxLength={30}
                    pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{2,29}"
                    autoComplete="username"
                    value={username}
                    onChange={(event) => setUsername(event.target.value.toLowerCase())}
                    placeholder="Nombre de usuario (ej. maria.artista)"
                    aria-label="Nombre de usuario"
                  />
                </label>
              )}
              <label className="auth-input-row">
                <span className="auth-field-icon" aria-hidden="true">✉</span>
                <input
                  required
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="Email"
                  aria-label="Correo electrónico"
                />
              </label>
              <label className="auth-input-row auth-password-row">
                <span className="auth-field-icon" aria-hidden="true">⚿</span>
                <input
                  required
                  minLength={8}
                  type={showSignUpPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Contraseña (mín. 8 caracteres)"
                  aria-label="Contraseña"
                />
                <button
                  type="button"
                  className="auth-password-eye"
                  onClick={() => setShowSignUpPassword((current) => !current)}
                  aria-label={showSignUpPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                >
                  {showSignUpPassword ? "Ocultar" : "Ver"}
                </button>
              </label>
              {message && isSignUp && (
                <p className="auth-alert auth-alert-error" role="alert">
                  {message}
                </p>
              )}
              <button className="auth-cta" type="submit" disabled={busy}>
                {busy ? "Creando…" : "Crear cuenta"}
              </button>
              <p className="auth-mobile-switch">
                ¿Ya tienes cuenta?{" "}
                <button type="button" onClick={() => switchMode("signin")}>Iniciar sesión</button>
              </p>
            </form>
          </div>

          {/* Panel curvo deslizante */}
          <div className="auth-overlay-wrap" aria-hidden="false">
            <div className="auth-overlay-track">
              <div className="auth-overlay-panel auth-overlay-left">
                <h2>¡Hola!</h2>
                <p>Regístrate con tus datos para administrar obras, contratos y fechas en LegalMusic.</p>
                <button type="button" className="auth-ghost-btn" onClick={() => switchMode("signin")}>
                  Iniciar sesión
                </button>
              </div>
              <div className="auth-overlay-panel auth-overlay-right">
                <h2>¡Bienvenido!</h2>
                <p>Ingresa con tus datos personales para utilizar todas las funciones de tu estudio.</p>
                <button type="button" className="auth-ghost-btn" onClick={() => switchMode("signup")}>
                  Registrarse
                </button>
              </div>
            </div>
          </div>
        </section>
      )}
    </main>
  );
}
