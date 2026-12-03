"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { createClient } from "../../lib/supabase/client";

type Mode = "signin" | "signup" | "reset";
type AccountType = "studio_manager" | "collaborator";

export default function AccessPage() {
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState("");
  const [signinIdentifier, setSigninIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [signupStep, setSignupStep] = useState(0);
  const [signinStep, setSigninStep] = useState(0);
  const [signupComplete, setSignupComplete] = useState(false);
  const [username, setUsername] = useState("");
  const [accountType, setAccountType] = useState<AccountType>("studio_manager");

  function changeMode(nextMode: Mode) {
    setMode(nextMode);
    setSignupStep(0);
    setSigninStep(0);
    setSignupComplete(false);
    setPassword("");
    setSigninIdentifier("");
    setMessage("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "signin" && signinStep === 0) {
      if (!signinIdentifier.trim()) {
        setMessage("Escribe tu correo o nombre de usuario.");
        return;
      }
      setSigninStep(1);
      setMessage("");
      return;
    }
    if (mode === "signup" && signupStep < 2) {
      if (signupStep === 1 && accountType === "collaborator" && !username.trim()) {
        setMessage("Elige el nombre de usuario con el que podrán invitarte.");
        return;
      }
      setSignupStep((step) => step + 1);
      setMessage("");
      return;
    }

    setBusy(true);
    setMessage("");
    try {
      const supabase = createClient();
      if (mode === "signin") {
        const identifier = signinIdentifier.trim();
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
        window.location.assign("/");
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/access`,
            data: {
              ...(accountType === "collaborator" ? { username: username.trim().toLowerCase() } : {}),
              account_type: accountType,
            },
          },
        });
        if (error) throw error;
        if (data.session) {
          window.location.assign("/");
          return;
        }
        setPassword("");
        setSignupComplete(true);
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/access` });
        if (error) throw error;
        setMessage("Si el correo está registrado, recibirás un enlace para recuperar el acceso.");
      }
    } catch (error) {
      const description = error instanceof Error ? error.message : "No se pudo completar la solicitud.";
      if (/invalid login credentials|usuario o la contraseña no coinciden/i.test(description)) setMessage("El correo o nombre de usuario y la contraseña no coinciden.");
      else if (/already registered|user already exists/i.test(description)) setMessage("Este correo ya tiene una cuenta. Prueba iniciar sesión o recuperar el acceso.");
      else if (/user_profiles_username_key|duplicate key.*username/i.test(description)) setMessage("Ese nombre de usuario ya está en uso. Elige otro.");
      else if (/password.*(least|characters)|weak password/i.test(description)) setMessage("Usa una contraseña de al menos 8 caracteres.");
      else if (/too many requests|rate limit/i.test(description)) setMessage("Se hicieron demasiados intentos. Espera un momento y vuelve a probar.");
      else setMessage(description);
    } finally { setBusy(false); }
  }

  const title = mode === "signin" ? "Qué bueno verte" : mode === "signup" ? "Crea tu acceso" : "Recupera tu acceso";
  const copy = mode === "signup"
    ? accountType === "studio_manager"
      ? "Crea el espacio de tu negocio y administra desde allí contratos, obras, personas y colaboradores."
      : "Crea tu perfil personal para acceder únicamente a la información asociada contigo en los estudios que te inviten."
    : mode === "reset"
      ? "Te enviaremos un enlace de recuperación si el correo está registrado."
      : "Avanza en dos pasos para entrar de forma segura a tu espacio de trabajo con tu correo o nombre de usuario.";
  const progressLabels = mode === "signin"
    ? ["Correo o usuario", "Tu contraseña"]
    : mode === "signup"
      ? ["Tipo de cuenta", "Tu correo", "Contraseña"]
      : [];
  return <main className="access-page"><Link className="brand access-brand" href="/"><span className="brand-mark">L</span><span>legal<span className="brand-light">music</span></span></Link>
    <section className="access-card"><p className="eyebrow">TU ESTUDIO, EN ORDEN</p><h1>{signupComplete ? "Revisa tu correo" : title}</h1>
      {signupComplete ? <>
        <p className="access-copy">Enviamos un enlace de confirmación a <b>{email}</b>. Confirma tu cuenta y luego inicia sesión con ese correo.{accountType === "collaborator" ? " Los estudios podrán encontrarte con tu nombre de usuario." : " Después podrás configurar tu estudio e invitar a tu equipo."}</p>
        <button className="primary-button access-submit" type="button" onClick={() => changeMode("signin")}>Volver a iniciar sesión <span aria-hidden="true">›</span></button>
      </> : <>
        <p className="access-copy">{copy}</p>
        {mode !== "reset" && <ol className="access-progress" aria-label={mode === "signup" ? "Pasos para crear una cuenta" : "Pasos para iniciar sesión"}>
          {progressLabels.map((label, index) => {
            const currentStep = mode === "signup" ? signupStep : signinStep;
            return <li key={label} aria-current={currentStep === index ? "step" : undefined} className={currentStep === index ? "access-step-active" : currentStep > index ? "access-step-done" : ""}>
              <span>{currentStep > index ? "✓" : index + 1}</span>{label}
            </li>;
          })}
        </ol>}
        <form onSubmit={submit} className="access-form">
          {mode === "signup" && signupStep === 0 && <fieldset className="account-type-picker">
              <legend>¿Cómo quieres comenzar?</legend>
              <label><input type="radio" name="account-type" value="studio_manager" checked={accountType === "studio_manager"} onChange={() => setAccountType("studio_manager")} /><span><b>Crear mi estudio</b><small>Administraré la información y el equipo del estudio.</small></span></label>
              <label><input type="radio" name="account-type" value="collaborator" checked={accountType === "collaborator"} onChange={() => setAccountType("collaborator")} /><span><b>Cuenta colaboradora</b><small>Veré mi trabajo y participación en los estudios que me inviten.</small></span></label>
            </fieldset>}
          {(mode === "signup" && signupStep === 1 || mode === "reset" || mode === "signin" && signinStep === 0) && <>
            {mode === "signup" && accountType === "collaborator" && <label>Nombre de usuario<input required minLength={3} maxLength={30} pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{2,29}" autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value.toLowerCase())} placeholder="ej. maria.artista" /><small>Solo las cuentas colaboradoras necesitan usuario. El estudio y el negocio se gestionan con correo.</small></label>}
            {mode === "signin"
              ? <label>Correo o nombre de usuario<input required type="text" autoComplete="username" value={signinIdentifier} onChange={(event) => setSigninIdentifier(event.target.value)} placeholder="nombre@estudio.com o maria.artista" /></label>
              : <label>Correo electrónico<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="nombre@estudio.com" /></label>}
          </>}
          {mode === "signup" && signupStep === 2 && <p className="signup-email">Cuenta {accountType === "studio_manager" ? "de estudio" : "colaboradora"} para <b>{email}</b><button type="button" onClick={() => { setSignupStep(1); setMessage(""); }}>Cambiar</button></p>}
          {mode === "signin" && signinStep === 1 && <p className="signup-email">Entrando como <b>{signinIdentifier}</b><button type="button" onClick={() => { setSigninStep(0); setPassword(""); setMessage(""); }}>Cambiar</button></p>}
          {(mode === "signup" && signupStep === 2 || mode === "signin" && signinStep === 1) && <label>Contraseña<input required minLength={8} type="password" autoComplete={mode === "signup" ? "new-password" : "current-password"} value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Mínimo 8 caracteres" /></label>}
          <div className="access-actions">
            {mode === "signup" && signupStep > 0 && <button type="button" className="secondary-button" disabled={busy} onClick={() => { setSignupStep((step) => step - 1); setPassword(""); setMessage(""); }}>Atrás</button>}
            {mode === "signin" && signinStep === 1 && <button type="button" className="secondary-button" disabled={busy} onClick={() => { setSigninStep(0); setPassword(""); setMessage(""); }}>Atrás</button>}
            <button type="submit" className="primary-button access-submit" disabled={busy}>{busy ? "Un momento…" : mode === "signin" ? signinStep === 0 ? "Continuar" : "Entrar" : mode === "signup" ? signupStep < 2 ? "Continuar" : "Crear cuenta" : "Enviar enlace"}<span aria-hidden="true">›</span></button>
          </div>
        </form>
        {message && <p className="access-message" role="alert">{message}</p>}
        <div className="access-links">{mode !== "signin" && <button type="button" onClick={() => changeMode("signin")}>Volver a entrar</button>}{mode === "signin" && <><button type="button" onClick={() => changeMode("reset")}>Olvidé mi contraseña</button><button type="button" onClick={() => changeMode("signup")}>Crear cuenta</button></>}</div>
        <p className="access-note">{mode === "signup" ? accountType === "studio_manager" ? "Tu estudio se administra con correo. No crearemos un usuario para el negocio; desde el estudio podrás invitar y asignar colaboradores." : "Tu usuario sirve para recibir invitaciones. El acceso se limita a tus participaciones personales en cada estudio." : mode === "reset" ? "Por seguridad, no confirmamos si una dirección está registrada." : "Puedes entrar con el correo de tu cuenta o con tu nombre de usuario de colaborador."}</p>
      </>}
    </section>
  </main>;
}
