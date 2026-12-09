"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { createClient } from "../../lib/supabase/client";

type DirectoryKind = "studios" | "artists" | "accounts";
type PlatformCounts = {
  profiles: number;
  artists: number;
  studios: number;
  activeMemberships: number;
  suspendedMemberships: number;
};
type AccountItem = {
  id: string;
  email: string | null;
  createdAt: string;
  lastSignInAt: string | null;
  bannedUntil: string | null;
  isSuspended: boolean;
  isPlatformAdmin: boolean;
  profile: { username: string; account_type: "studio_manager" | "collaborator" } | null;
};
type ArtistItem = {
  id: string;
  username: string;
  email: string | null;
  createdAt: string;
  bannedUntil: string | null;
  isSuspended: boolean;
  isPlatformAdmin: boolean;
  artist: { artist_name: string; city: string; country_code: string | null } | null;
};
type StudioMembership = {
  id: string;
  userId: string;
  username: string | null;
  role: string;
  status: string;
};
type StudioItem = {
  id: string;
  name: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  members: StudioMembership[];
};
type DirectoryResponse =
  | { kind: "accounts"; page: number; hasMore: boolean; items: AccountItem[] }
  | { kind: "artists"; page: number; hasMore: boolean; items: ArtistItem[] }
  | { kind: "studios"; page: number; hasMore: boolean; items: StudioItem[] };

const TABS: { id: DirectoryKind; label: string }[] = [
  { id: "studios", label: "Estudios" },
  { id: "artists", label: "Artistas" },
  { id: "accounts", label: "Cuentas" },
];

function formatDate(value: string | null) {
  if (!value) return "Sin actividad";
  return new Intl.DateTimeFormat("es", { dateStyle: "medium" }).format(new Date(value));
}

export default function PlatformAdminPage() {
  const [kind, setKind] = useState<DirectoryKind>("studios");
  const [page, setPage] = useState(1);
  const [directory, setDirectory] = useState<DirectoryResponse | null>(null);
  const [counts, setCounts] = useState<PlatformCounts | null>(null);
  const [loadingDirectory, setLoadingDirectory] = useState(true);
  const [error, setError] = useState("");
  const [busyAction, setBusyAction] = useState("");

  async function loadOverview() {
    const response = await fetch("/api/admin/overview", { cache: "no-store" });
    const result = await response.json() as { counts?: PlatformCounts; error?: string };
    if (!response.ok || !result.counts) throw new Error(result.error ?? "No se pudo cargar el resumen.");
    setCounts(result.counts);
  }

  async function loadDirectory(nextKind: DirectoryKind, nextPage: number) {
    setLoadingDirectory(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/directory?kind=${nextKind}&page=${nextPage}`, { cache: "no-store" });
      const result = await response.json() as DirectoryResponse | { error?: string };
      if (!response.ok || !("items" in result)) throw new Error("error" in result ? result.error : "No se pudo cargar el directorio.");
      setDirectory(result);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "No se pudo cargar el directorio.");
      setDirectory(null);
    } finally {
      setLoadingDirectory(false);
    }
  }

  useEffect(() => {
    void loadOverview().catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : "No se pudo cargar el resumen.");
    });
  }, []);

  useEffect(() => {
    void loadDirectory(kind, page);
  }, [kind, page]);

  async function performAction(key: string, url: string, payload: object) {
    setBusyAction(key);
    setError("");
    try {
      const response = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "No se pudo guardar el cambio.");
      await Promise.all([loadDirectory(kind, page), loadOverview()]);
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "No se pudo guardar el cambio.");
    } finally {
      setBusyAction("");
    }
  }

  async function renameStudio(event: FormEvent<HTMLFormElement>, studioId: string) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    await performAction(`studio:${studioId}`, `/api/admin/studios/${studioId}`, { name: formData.get("name") });
  }

  async function signOut() {
    setBusyAction("signout");
    const { error: signOutError } = await createClient().auth.signOut();
    if (signOutError) {
      setError(signOutError.message);
      setBusyAction("");
      return;
    }
    window.location.assign("/access");
  }

  function selectDirectory(nextKind: DirectoryKind) {
    setPage(1);
    setKind(nextKind);
  }

  const visibleDirectory = directory?.kind === kind && directory.page === page ? directory : null;

  return (
    <main className="platform-admin">
      <header className="platform-admin-header">
        <a className="platform-admin-brand" href="/" aria-label="LegalMusic">
          <span className="brand-mark">L</span>
          <span>legal<span>music</span></span>
        </a>
        <div className="platform-admin-header-actions">
          <span className="platform-admin-tag">Administración de plataforma</span>
          <button type="button" className="platform-admin-button platform-admin-button-quiet" onClick={() => void signOut()} disabled={busyAction === "signout"}>
            Cerrar sesión
          </button>
        </div>
      </header>

      <div className="platform-admin-content">
        <section className="platform-admin-intro">
          <div>
            <p className="platform-admin-eyebrow">Entorno LegalMusic</p>
            <h1>Administración</h1>
            <p>Gestiona cuentas, estudios y permisos de la plataforma, sin acceso al contenido de trabajo de cada estudio.</p>
          </div>
          <span className="platform-admin-shield" aria-label="Acceso restringido">◆</span>
        </section>

        {error && <div className="platform-admin-alert" role="alert">{error}</div>}

        <section className="platform-admin-stats" aria-label="Resumen de la plataforma">
          {[
            ["Perfiles de app", counts?.profiles],
            ["Artistas", counts?.artists],
            ["Estudios", counts?.studios],
            ["Accesos activos", counts?.activeMemberships],
            ["Accesos suspendidos", counts?.suspendedMemberships],
          ].map(([label, count]) => (
            <article className="platform-admin-stat" key={label}>
              <span>{label}</span>
              <strong>{count === undefined ? "—" : count.toLocaleString("es")}</strong>
            </article>
          ))}
        </section>

        <section className="platform-admin-directory">
          <div className="platform-admin-directory-heading">
            <div>
              <p className="platform-admin-eyebrow">Directorio global</p>
              <h2>Entidades de la app</h2>
            </div>
            <div className="platform-admin-tabs" role="tablist" aria-label="Tipo de entidad">
              {TABS.map((tab) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={kind === tab.id}
                  className={kind === tab.id ? "is-active" : ""}
                  key={tab.id}
                  onClick={() => selectDirectory(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loadingDirectory && <div className="platform-admin-state">Cargando directorio…</div>}
          {!loadingDirectory && visibleDirectory?.kind === "studios" && (
            <div className="platform-admin-list">
              {visibleDirectory.items.map((studio) => (
                <article className="platform-admin-row platform-admin-studio" key={studio.id}>
                  <div className="platform-admin-row-main">
                    <form className="platform-admin-rename" onSubmit={(event) => void renameStudio(event, studio.id)}>
                      <input name="name" aria-label={`Nombre de ${studio.name}`} defaultValue={studio.name} maxLength={120} required />
                      <button className="platform-admin-button" type="submit" disabled={busyAction === `studio:${studio.id}`}>Guardar</button>
                    </form>
                    <p className="platform-admin-row-meta">Creado {formatDate(studio.createdAt)} · {studio.members.length} integrantes</p>
                  </div>
                  <div className="platform-admin-permissions">
                    {studio.members.map((member) => (
                      <div className="platform-admin-member" key={member.userId}>
                        <span><b>{member.username ?? "Cuenta"}</b><small>{member.role} · {member.status}</small></span>
                        <select
                          aria-label={`Rol para ${member.username ?? member.userId}`}
                          value={member.role}
                          disabled={busyAction === `membership:${studio.id}:${member.userId}`}
                          onChange={(event) => {
                            const role = event.target.value;
                            if (role !== member.role && window.confirm(`¿Cambiar el permiso de ${member.username ?? "esta cuenta"} a ${role}?`)) {
                              void performAction(
                                `membership:${studio.id}:${member.userId}`,
                                `/api/admin/memberships/${member.id}`,
                                { role },
                              );
                            }
                          }}
                        >
                          {["owner", "admin", "production", "finance", "technical", "viewer"].map((role) => <option key={role} value={role}>{role}</option>)}
                        </select>
                        <button
                          type="button"
                          className="platform-admin-text-button"
                          disabled={busyAction === `membership:${studio.id}:${member.userId}`}
                          onClick={() => {
                            const nextStatus = member.status === "active" ? "suspended" : "active";
                            if (window.confirm(`¿${nextStatus === "suspended" ? "Suspender" : "Reactivar"} el acceso de ${member.username ?? "esta cuenta"}?`)) {
                              void performAction(
                                `membership:${studio.id}:${member.userId}`,
                                `/api/admin/memberships/${member.id}`,
                                { status: nextStatus },
                              );
                            }
                          }}
                        >
                          {member.status === "active" ? "Suspender" : "Reactivar"}
                        </button>
                      </div>
                    ))}
                    {studio.members.length === 0 && <span className="platform-admin-row-meta">Sin integrantes registrados</span>}
                  </div>
                </article>
              ))}
              {visibleDirectory.items.length === 0 && <div className="platform-admin-state">Todavía no hay estudios.</div>}
            </div>
          )}
          {!loadingDirectory && visibleDirectory?.kind === "artists" && (
            <div className="platform-admin-list">
              {visibleDirectory.items.map((artist) => (
                <article className="platform-admin-row" key={artist.id}>
                  <div className="platform-admin-row-main">
                    <strong>{artist.artist?.artist_name || artist.username}</strong>
                    <span className="platform-admin-row-detail">{artist.email ?? "Sin correo visible"} · @{artist.username}</span>
                    {artist.isPlatformAdmin && <span className="platform-admin-account-badge">Administrador de plataforma</span>}
                    <p className="platform-admin-row-meta">
                      {[artist.artist?.city, artist.artist?.country_code].filter(Boolean).join(", ") || "Ubicación no indicada"}
                      {" · "}Cuenta creada {formatDate(artist.createdAt)}
                    </p>
                  </div>
                  <button
                    className={`platform-admin-button ${artist.isSuspended ? "platform-admin-button-quiet" : "platform-admin-button-danger"}`}
                    type="button"
                    disabled={artist.isPlatformAdmin || busyAction === `account:${artist.id}`}
                    onClick={() => {
                      const nextStatus = artist.isSuspended ? "active" : "suspended";
                      if (window.confirm(`¿${nextStatus === "suspended" ? "Suspender" : "Reactivar"} la cuenta de ${artist.artist?.artist_name || artist.username}?`)) {
                        void performAction(
                          `account:${artist.id}`,
                          `/api/admin/accounts/${artist.id}`,
                          { status: nextStatus },
                        );
                      }
                    }}
                  >
                    {artist.isPlatformAdmin ? "Acceso protegido" : artist.isSuspended ? "Reactivar cuenta" : "Suspender cuenta"}
                  </button>
                </article>
              ))}
              {visibleDirectory.items.length === 0 && <div className="platform-admin-state">Todavía no hay artistas.</div>}
            </div>
          )}
          {!loadingDirectory && visibleDirectory?.kind === "accounts" && (
            <div className="platform-admin-list">
              {visibleDirectory.items.map((account) => (
                <article className="platform-admin-row" key={account.id}>
                  <div className="platform-admin-row-main">
                    <strong>{account.profile?.username ?? account.email ?? account.id}</strong>
                    <span className="platform-admin-row-detail">{account.email ?? "Sin correo visible"}</span>
                    {account.isPlatformAdmin && <span className="platform-admin-account-badge">Administrador de plataforma</span>}
                    <p className="platform-admin-row-meta">
                      {account.profile?.account_type === "collaborator" ? "Artista" : account.profile?.account_type === "studio_manager" ? "Cuenta de estudio" : "Sin perfil de app"}
                      {" · "}Creada {formatDate(account.createdAt)} · Último acceso {formatDate(account.lastSignInAt)}
                    </p>
                  </div>
                  <button
                    className={`platform-admin-button ${account.isSuspended ? "platform-admin-button-quiet" : "platform-admin-button-danger"}`}
                    type="button"
                    disabled={account.isPlatformAdmin || busyAction === `account:${account.id}`}
                    onClick={() => {
                      const nextStatus = account.isSuspended ? "active" : "suspended";
                      if (window.confirm(`¿${nextStatus === "suspended" ? "Suspender" : "Reactivar"} ${account.profile?.username ?? account.email ?? "esta cuenta"}?`)) {
                        void performAction(
                          `account:${account.id}`,
                          `/api/admin/accounts/${account.id}`,
                          { status: nextStatus },
                        );
                      }
                    }}
                  >
                    {account.isPlatformAdmin ? "Acceso protegido" : account.isSuspended ? "Reactivar cuenta" : "Suspender cuenta"}
                  </button>
                </article>
              ))}
              {visibleDirectory.items.length === 0 && <div className="platform-admin-state">No hay cuentas en esta página.</div>}
            </div>
          )}

          {!loadingDirectory && visibleDirectory && (
            <footer className="platform-admin-pagination">
              <span>Página {page}</span>
              <div>
                <button type="button" className="platform-admin-button platform-admin-button-quiet" disabled={page === 1} onClick={() => setPage((current) => current - 1)}>Anterior</button>
                <button type="button" className="platform-admin-button platform-admin-button-quiet" disabled={!visibleDirectory.hasMore} onClick={() => setPage((current) => current + 1)}>Siguiente</button>
              </div>
            </footer>
          )}
        </section>
        <p className="platform-admin-footnote">La consola solo consulta metadatos de usuarios, estudios y permisos. Obras, contratos, pagos, archivos y mensajes permanecen fuera de este entorno.</p>
      </div>
    </main>
  );
}
