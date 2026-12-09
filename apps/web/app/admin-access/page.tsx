"use client";

import { useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { createClient } from "../../lib/supabase/client";
import { useTheme } from "../../components/theme-provider";

export default function PlatformAdminAccessPage() {
  const { resolved, setMode: setThemeMode } = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    const supabase = createClient();
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (signInError) throw signInError;

      const response = await fetch("/api/admin/session", { cache: "no-store" });
      if (response.ok) {
        window.location.assign("/admin");
        return;
      }

      if (response.status === 403) {
        const { error: signOutError } = await supabase.auth.signOut();
        if (signOutError) throw signOutError;
        throw new Error("Esta cuenta no está autorizada para administrar la plataforma.");
      }

      const result = await response.json() as { error?: string };
      throw new Error(result.error ?? "No se pudo validar el acceso de plataforma.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "No se pudo iniciar sesión.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-stage">
      <header className="auth-topbar">
        <Link className="brand auth-brand" href="/" aria-label="LegalMusic">
          <span className="brand-mark">L</span>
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

      <section className="admin-access-card" aria-labelledby="admin-access-title">
        <span className="admin-access-mark" aria-hidden="true">◆</span>
        <p className="platform-admin-eyebrow">Acceso privado</p>
        <h1 id="admin-access-title">Administración de plataforma</h1>
        <p className="admin-access-copy">
          Inicia sesión con una cuenta autorizada por el equipo creador. No existe registro público de administradores.
        </p>
        <form className="admin-access-form" onSubmit={(event) => void submit(event)}>
          <label>
            Correo electrónico
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="admin@tudominio.com"
            />
          </label>
          <label>
            Contraseña
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Tu contraseña"
            />
          </label>
          {message && <p className="auth-alert auth-alert-error" role="alert">{message}</p>}
          <button className="auth-cta" type="submit" disabled={busy}>
            {busy ? "VALIDANDO…" : "INICIAR SESIÓN"}
          </button>
        </form>
        <Link className="admin-access-back" href="/access">Volver al acceso general</Link>
      </section>
    </main>
  );
}
