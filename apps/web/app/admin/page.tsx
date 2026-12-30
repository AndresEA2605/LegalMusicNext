"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { roleLabels } from "@legalmusic/domain/access";
import { createClient } from "../../lib/supabase/client";

type DirectoryKind = "studios" | "artists" | "accounts";
type StatusFilter = "all" | "active" | "suspended";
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

type PendingConfirmation = {
  key: string;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  method?: "PATCH" | "DELETE";
  url: string;
  payload?: object;
  successMessage: string;
};

const TABS: { id: DirectoryKind; label: string }[] = [
  { id: "studios", label: "Estudios" },
  { id: "artists", label: "Artistas" },
  { id: "accounts", label: "Cuentas" },
];

const ROLE_OPTIONS = ["owner", "admin", "production", "finance", "technical", "viewer"] as const;

function roleLabel(role: string) {
  if (role in roleLabels) return roleLabels[role as keyof typeof roleLabels];
  if (role === "collaborator") return "Colaborador";
  return role;
}

function membershipStatusLabel(status: string) {
  if (status === "active") return "Activo";
  if (status === "suspended") return "Suspendido";
  if (status === "pending") return "Pendiente";
  return status;
}

function formatDate(value: string | null) {
  if (!value) return "Sin actividad";
  return new Intl.DateTimeFormat("es", { dateStyle: "medium" }).format(new Date(value));
}

function initials(value: string | null | undefined) {
  const clean = (value ?? "").replace(/^@/, "").trim();
  if (!clean) return "LM";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

export default function PlatformAdminPage() {
  const [kind, setKind] = useState<DirectoryKind>("studios");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [directory, setDirectory] = useState<DirectoryResponse | null>(null);
  const [counts, setCounts] = useState<PlatformCounts | null>(null);
  const [loadingDirectory, setLoadingDirectory] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyAction, setBusyAction] = useState("");
  const [editingStudioId, setEditingStudioId] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);

  const loadOverview = useCallback(async () => {
    const response = await fetch("/api/admin/overview", { cache: "no-store" });
    const result = await response.json() as { counts?: PlatformCounts; error?: string };
    if (!response.ok || !result.counts) throw new Error(result.error ?? "No se pudo cargar el resumen.");
    setCounts(result.counts);
  }, []);

  const loadDirectory = useCallback(async (nextKind: DirectoryKind, nextPage: number) => {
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
  }, []);

  useEffect(() => {
    void loadOverview().catch((loadError: unknown) => {
      setError(loadError instanceof Error ? loadError.message : "No se pudo cargar el resumen.");
    });
  }, [loadOverview]);

  useEffect(() => {
    void loadDirectory(kind, page);
  }, [kind, page, loadDirectory]);

  async function refreshAll() {
    setRefreshing(true);
    setError("");
    try {
      await Promise.all([loadOverview(), loadDirectory(kind, page)]);
    } catch (refreshError) {
      setError(refreshError instanceof Error ? refreshError.message : "No se pudo actualizar.");
    } finally {
      setRefreshing(false);
    }
  }

  async function performAction(
    key: string,
    url: string,
    payload: object | undefined,
    successMessage: string,
    method: "PATCH" | "DELETE" = "PATCH",
  ) {
    setBusyAction(key);
    setError("");
    setNotice("");
    try {
      const response = await fetch(url, {
        method,
        headers: payload ? { "Content-Type": "application/json" } : undefined,
        body: payload ? JSON.stringify(payload) : undefined,
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? "No se pudo guardar el cambio.");
      await Promise.all([loadDirectory(kind, page), loadOverview()]);
      setNotice(successMessage);
      return true;
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : "No se pudo guardar el cambio.");
      return false;
    } finally {
      setBusyAction("");
    }
  }

  async function renameStudio(event: FormEvent<HTMLFormElement>, studioId: string) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const ok = await performAction(
      `studio:${studioId}`,
      `/api/admin/studios/${studioId}`,
      { name: formData.get("name") },
      "Nombre del estudio actualizado.",
    );
    if (ok) setEditingStudioId(null);
  }

  async function confirmPendingAction() {
    if (!pendingConfirm) return;
    const action = pendingConfirm;
    setPendingConfirm(null);
    await performAction(action.key, action.url, action.payload, action.successMessage, action.method ?? "PATCH");
  }

  async function signOut() {
    setBusyAction("signout");
    const { error: signOutError } = await createClient().auth.signOut();
    if (signOutError) {
      setError(signOutError.message);
      setBusyAction("");
      return;
    }
    try { window.localStorage.removeItem("legalmusic-active-studio-v1"); } catch { /* ignore */ }
    window.location.assign("/access");
  }

  function selectDirectory(nextKind: DirectoryKind, nextStatus: StatusFilter = "all") {
    setPage(1);
    setKind(nextKind);
    setStatusFilter(nextStatus);
    setEditingStudioId(null);
  }

  const visibleDirectory = directory?.kind === kind && directory.page === page ? directory : null;
  const normalizedQuery = search.trim().toLowerCase();

  const filteredStudios = useMemo(() => {
    if (visibleDirectory?.kind !== "studios") return [];
    return visibleDirectory.items.filter((studio) => {
      const matchesStatus = statusFilter === "all"
        || (statusFilter === "active" && studio.members.some((member) => member.status === "active"))
        || (statusFilter === "suspended" && studio.members.some((member) => member.status === "suspended"));
      if (!matchesStatus) return false;
      if (!normalizedQuery) return true;
      return (
        studio.name.toLowerCase().includes(normalizedQuery)
        || studio.members.some((member) => (member.username ?? "").toLowerCase().includes(normalizedQuery))
      );
    });
  }, [visibleDirectory, normalizedQuery, statusFilter]);

  const filteredArtists = useMemo(() => {
    if (visibleDirectory?.kind !== "artists") return [];
    return visibleDirectory.items.filter((artist) => {
      if (statusFilter === "active" && artist.isSuspended) return false;
      if (statusFilter === "suspended" && !artist.isSuspended) return false;
      if (!normalizedQuery) return true;
      return [
        artist.artist?.artist_name,
        artist.username,
        artist.email,
        artist.artist?.city,
        artist.artist?.country_code,
      ].some((field) => (field ?? "").toLowerCase().includes(normalizedQuery));
    });
  }, [visibleDirectory, normalizedQuery, statusFilter]);

  const filteredAccounts = useMemo(() => {
    if (visibleDirectory?.kind !== "accounts") return [];
    return visibleDirectory.items.filter((account) => {
      if (statusFilter === "active" && account.isSuspended) return false;
      if (statusFilter === "suspended" && !account.isSuspended) return false;
      if (!normalizedQuery) return true;
      return [
        account.profile?.username,
        account.email,
        account.id,
      ].some((field) => (field ?? "").toLowerCase().includes(normalizedQuery));
    });
  }, [visibleDirectory, normalizedQuery, statusFilter]);

  const totalOnPage = visibleDirectory?.items.length ?? 0;
  const shownCount = visibleDirectory?.kind === "studios"
    ? filteredStudios.length
    : visibleDirectory?.kind === "artists"
    ? filteredArtists.length
    : visibleDirectory?.kind === "accounts"
    ? filteredAccounts.length
    : 0;

  const hasActiveFilters = Boolean(normalizedQuery || statusFilter !== "all");

  return (
    <main className="platform-admin">
      <header className="platform-admin-header">
        <Link className="platform-admin-brand" href="/" aria-label="LegalMusic">
          <span className="brand-mark">L</span>
          <span>legal<span>music</span></span>
        </Link>
        <div className="platform-admin-header-actions">
          <span className="platform-admin-tag">Administración de plataforma</span>
          <Link className="platform-admin-button platform-admin-button-quiet" href="/">Ir al estudio ↗</Link>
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
          <button
            type="button"
            className="platform-admin-button platform-admin-button-quiet platform-admin-refresh"
            onClick={() => void refreshAll()}
            disabled={refreshing || loadingDirectory}
          >
            <span aria-hidden="true">↻</span>
            <span>{refreshing ? "Actualizando…" : "Actualizar"}</span>
          </button>
        </section>

        {error && (
          <div className="platform-admin-alert" role="alert">
            <span>{error}</span>
            <button type="button" className="platform-admin-text-button" onClick={() => setError("")}>Cerrar</button>
          </div>
        )}
        {notice && (
          <div className="platform-admin-notice" role="status">
            <span>{notice}</span>
            <button type="button" className="platform-admin-text-button" onClick={() => setNotice("")}>Cerrar</button>
          </div>
        )}

        <section className="platform-admin-stats" aria-label="Resumen de la plataforma">
          <button type="button" className={`platform-admin-stat ${kind === "accounts" && statusFilter === "all" ? "is-selected" : ""}`} onClick={() => selectDirectory("accounts", "all")}>
            <span>Perfiles de app</span>
            <strong>{counts === null ? "—" : counts.profiles.toLocaleString("es")}</strong>
          </button>
          <button type="button" className={`platform-admin-stat ${kind === "artists" ? "is-selected" : ""}`} onClick={() => selectDirectory("artists", "all")}>
            <span>Artistas</span>
            <strong>{counts === null ? "—" : counts.artists.toLocaleString("es")}</strong>
          </button>
          <button type="button" className={`platform-admin-stat ${kind === "studios" ? "is-selected" : ""}`} onClick={() => selectDirectory("studios", "all")}>
            <span>Estudios</span>
            <strong>{counts === null ? "—" : counts.studios.toLocaleString("es")}</strong>
          </button>
          <button type="button" className={`platform-admin-stat ${statusFilter === "active" ? "is-selected" : ""}`} onClick={() => selectDirectory("studios", "active")}>
            <span>Accesos activos</span>
            <strong className="is-good">{counts === null ? "—" : counts.activeMemberships.toLocaleString("es")}</strong>
          </button>
          <button type="button" className={`platform-admin-stat ${statusFilter === "suspended" ? "is-selected" : ""} ${(counts?.suspendedMemberships ?? 0) > 0 ? "has-warning" : ""}`} onClick={() => selectDirectory("studios", "suspended")}>
            <span>Accesos suspendidos</span>
            <strong className={(counts?.suspendedMemberships ?? 0) > 0 ? "is-warn" : ""}>{counts === null ? "—" : counts.suspendedMemberships.toLocaleString("es")}</strong>
          </button>
        </section>

        <section className="platform-admin-directory">
          <div className="platform-admin-directory-heading">
            <div>
              <p className="platform-admin-eyebrow">Directorio global</p>
              <h2>Entidades de la app</h2>
            </div>
            <div className="platform-admin-tabs" role="tablist" aria-label="Tipo de entidad">
              {TABS.map((tab) => {
                const tabCount = tab.id === "studios"
                  ? counts?.studios
                  : tab.id === "artists"
                  ? counts?.artists
                  : counts?.profiles;
                return (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={kind === tab.id}
                    className={kind === tab.id ? "is-active" : ""}
                    key={tab.id}
                    onClick={() => selectDirectory(tab.id)}
                  >
                    {tab.label}
                    {tabCount !== undefined && <small>{tabCount}</small>}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="platform-admin-toolbar">
            <label className="platform-admin-search">
              <span aria-hidden="true">⌕</span>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={
                  kind === "studios"
                    ? "Buscar estudio o integrante…"
                    : kind === "artists"
                    ? "Buscar artista, @usuario, correo o ciudad…"
                    : "Buscar cuenta por @usuario o correo…"
                }
                aria-label="Buscar en el directorio"
              />
              {search && (
                <button type="button" className="platform-admin-clear-search" onClick={() => setSearch("")} aria-label="Limpiar búsqueda">×</button>
              )}
            </label>
            <div className="platform-admin-filters" role="group" aria-label="Filtrar por estado">
              {([
                ["all", "Todos"],
                ["active", "Activos"],
                ["suspended", "Suspendidos"],
              ] as const).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  className={statusFilter === value ? "is-active" : ""}
                  onClick={() => setStatusFilter(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            {!loadingDirectory && visibleDirectory && (
              <span className="platform-admin-count">
                {shownCount} de {totalOnPage}
              </span>
            )}
          </div>

          {loadingDirectory && <div className="platform-admin-state">Cargando directorio…</div>}

          {!loadingDirectory && visibleDirectory?.kind === "studios" && (
            <div className="platform-admin-list platform-admin-studios-grid">
              {filteredStudios.map((studio) => {
                const isEditing = editingStudioId === studio.id;
                return (
                  <article className="platform-admin-studio-card" key={studio.id}>
                    <div className="platform-admin-studio-head">
                      <span className="platform-admin-avatar is-studio" aria-hidden="true">{initials(studio.name)}</span>
                      <div className="platform-admin-row-main">
                        {isEditing ? (
                          <form className="platform-admin-rename" onSubmit={(event) => void renameStudio(event, studio.id)}>
                            <input name="name" aria-label={`Nombre de ${studio.name}`} defaultValue={studio.name} maxLength={120} required autoFocus />
                            <button className="platform-admin-button" type="submit" disabled={busyAction === `studio:${studio.id}`}>
                              {busyAction === `studio:${studio.id}` ? "Guardando…" : "Guardar"}
                            </button>
                            <button className="platform-admin-button platform-admin-button-quiet" type="button" onClick={() => setEditingStudioId(null)}>
                              Cancelar
                            </button>
                          </form>
                        ) : (
                          <div className="platform-admin-studio-title">
                            <strong>{studio.name}</strong>
                            <button
                              type="button"
                              className="platform-admin-text-button"
                              onClick={() => setEditingStudioId(studio.id)}
                              disabled={busyAction === `studio-delete:${studio.id}`}
                            >
                              Renombrar
                            </button>
                            <button
                              type="button"
                              className="platform-admin-text-button is-danger"
                              disabled={busyAction === `studio-delete:${studio.id}`}
                              onClick={() => {
                                setPendingConfirm({
                                  key: `studio-delete:${studio.id}`,
                                  title: "Eliminar estudio",
                                  description: `¿Eliminar permanentemente "${studio.name}"? Se borrarán sus membresías, obras, contratos, eventos y registros asociados. Esta acción no se puede deshacer.`,
                                  confirmLabel: "Eliminar estudio",
                                  danger: true,
                                  method: "DELETE",
                                  url: `/api/admin/studios/${studio.id}`,
                                  successMessage: `Estudio "${studio.name}" eliminado.`,
                                });
                              }}
                            >
                              Eliminar
                            </button>
                          </div>
                        )}
                        <p className="platform-admin-row-meta">
                          Creado {formatDate(studio.createdAt)} · {studio.members.length === 1 ? "1 integrante" : `${studio.members.length} integrantes`}
                        </p>
                      </div>
                    </div>
                    <div className="platform-admin-permissions">
                      {studio.members.map((member) => (
                        <div className="platform-admin-member" key={member.userId}>
                          <span className="platform-admin-member-avatar" aria-hidden="true">{initials(member.username)}</span>
                          <span className="platform-admin-member-info">
                            <b>{member.username ? `@${member.username}` : "Cuenta"}</b>
                            <small className={`platform-admin-status ${member.status === "active" ? "is-active" : "is-suspended"}`}>
                              {roleLabel(member.role)} · {membershipStatusLabel(member.status)}
                            </small>
                          </span>
                          <select
                            aria-label={`Rol para ${member.username ?? member.userId}`}
                            value={member.role}
                            disabled={busyAction === `membership:${studio.id}:${member.userId}`}
                            onChange={(event) => {
                              const role = event.target.value;
                              if (role === member.role) return;
                              setPendingConfirm({
                                key: `membership:${studio.id}:${member.userId}`,
                                title: "Cambiar rol en el estudio",
                                description: `¿Cambiar el permiso de ${member.username ? `@${member.username}` : "esta cuenta"} en "${studio.name}" de ${roleLabel(member.role)} a ${roleLabel(role)}?`,
                                confirmLabel: "Cambiar rol",
                                url: `/api/admin/memberships/${member.id}`,
                                payload: { role },
                                successMessage: `Rol actualizado a ${roleLabel(role)}.`,
                              });
                            }}
                          >
                            {ROLE_OPTIONS.map((role) => <option key={role} value={role}>{roleLabel(role)}</option>)}
                          </select>
                          <button
                            type="button"
                            className={`platform-admin-text-button ${member.status === "active" ? "is-danger" : ""}`}
                            disabled={busyAction === `membership:${studio.id}:${member.userId}`}
                            onClick={() => {
                              const nextStatus = member.status === "active" ? "suspended" : "active";
                              setPendingConfirm({
                                key: `membership:${studio.id}:${member.userId}`,
                                title: nextStatus === "suspended" ? "Suspender acceso al estudio" : "Reactivar acceso al estudio",
                                description: `¿${nextStatus === "suspended" ? "Suspender" : "Reactivar"} el acceso de ${member.username ? `@${member.username}` : "esta cuenta"} en "${studio.name}"?`,
                                confirmLabel: nextStatus === "suspended" ? "Suspender" : "Reactivar",
                                danger: nextStatus === "suspended",
                                url: `/api/admin/memberships/${member.id}`,
                                payload: { status: nextStatus },
                                successMessage: nextStatus === "suspended" ? "Acceso suspendido." : "Acceso reactivado.",
                              });
                            }}
                          >
                            {member.status === "active" ? "Suspender" : "Reactivar"}
                          </button>
                        </div>
                      ))}
                      {studio.members.length === 0 && <span className="platform-admin-row-meta">Sin integrantes registrados</span>}
                    </div>
                  </article>
                );
              })}
              {filteredStudios.length === 0 && (
                <div className="platform-admin-state">
                  <p>{hasActiveFilters ? "Ningún estudio coincide con los filtros." : "Todavía no hay estudios."}</p>
                  {hasActiveFilters && (
                    <button type="button" className="platform-admin-button platform-admin-button-quiet" onClick={() => { setSearch(""); setStatusFilter("all"); }}>
                      Limpiar filtros
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {!loadingDirectory && visibleDirectory?.kind === "artists" && (
            <div className="platform-admin-list">
              {filteredArtists.map((artist) => (
                <article className="platform-admin-row" key={artist.id}>
                  <div className="platform-admin-row-entity">
                    <span className="platform-admin-avatar" aria-hidden="true">{initials(artist.artist?.artist_name || artist.username)}</span>
                    <div className="platform-admin-row-main">
                      <div className="platform-admin-row-title">
                        <strong>{artist.artist?.artist_name || artist.username}</strong>
                        <span className={`platform-admin-pill ${artist.isSuspended ? "is-suspended" : "is-active"}`}>
                          {artist.isSuspended ? "Suspendido" : "Activo"}
                        </span>
                        {artist.isPlatformAdmin && <span className="platform-admin-account-badge">Admin plataforma</span>}
                      </div>
                      <span className="platform-admin-row-detail">{artist.email ?? "Sin correo visible"} · @{artist.username}</span>
                      <p className="platform-admin-row-meta">
                        {[artist.artist?.city, artist.artist?.country_code].filter(Boolean).join(", ") || "Ubicación no indicada"}
                        {" · "}Cuenta creada {formatDate(artist.createdAt)}
                      </p>
                    </div>
                  </div>
                  <button
                    className={`platform-admin-button ${artist.isSuspended ? "platform-admin-button-quiet" : "platform-admin-button-danger"}`}
                    type="button"
                    disabled={artist.isPlatformAdmin || busyAction === `account:${artist.id}`}
                    onClick={() => {
                      const nextStatus = artist.isSuspended ? "active" : "suspended";
                      setPendingConfirm({
                        key: `account:${artist.id}`,
                        title: nextStatus === "suspended" ? "Suspender cuenta de artista" : "Reactivar cuenta de artista",
                        description: `¿${nextStatus === "suspended" ? "Suspender" : "Reactivar"} la cuenta de ${artist.artist?.artist_name || `@${artist.username}`}?`,
                        confirmLabel: nextStatus === "suspended" ? "Suspender cuenta" : "Reactivar cuenta",
                        danger: nextStatus === "suspended",
                        url: `/api/admin/accounts/${artist.id}`,
                        payload: { status: nextStatus },
                        successMessage: nextStatus === "suspended" ? "Cuenta suspendida." : "Cuenta reactivada.",
                      });
                    }}
                  >
                    {artist.isPlatformAdmin ? "Acceso protegido" : artist.isSuspended ? "Reactivar cuenta" : "Suspender cuenta"}
                  </button>
                </article>
              ))}
              {filteredArtists.length === 0 && (
                <div className="platform-admin-state">
                  <p>{hasActiveFilters ? "Ningún artista coincide con los filtros." : "Todavía no hay artistas."}</p>
                  {hasActiveFilters && (
                    <button type="button" className="platform-admin-button platform-admin-button-quiet" onClick={() => { setSearch(""); setStatusFilter("all"); }}>
                      Limpiar filtros
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {!loadingDirectory && visibleDirectory?.kind === "accounts" && (
            <div className="platform-admin-list">
              {filteredAccounts.map((account) => (
                <article className="platform-admin-row" key={account.id}>
                  <div className="platform-admin-row-entity">
                    <span className="platform-admin-avatar" aria-hidden="true">{initials(account.profile?.username ?? account.email)}</span>
                    <div className="platform-admin-row-main">
                      <div className="platform-admin-row-title">
                        <strong>{account.profile?.username ? `@${account.profile.username}` : account.email ?? account.id}</strong>
                        <span className={`platform-admin-pill ${account.isSuspended ? "is-suspended" : "is-active"}`}>
                          {account.isSuspended ? "Suspendida" : "Activa"}
                        </span>
                        {account.isPlatformAdmin && <span className="platform-admin-account-badge">Admin plataforma</span>}
                      </div>
                      <span className="platform-admin-row-detail">{account.email ?? "Sin correo visible"}</span>
                      <p className="platform-admin-row-meta">
                        {account.profile?.account_type === "collaborator" ? "Artista" : account.profile?.account_type === "studio_manager" ? "Cuenta de estudio" : "Sin perfil de app"}
                        {" · "}Creada {formatDate(account.createdAt)} · Último acceso {formatDate(account.lastSignInAt)}
                      </p>
                    </div>
                  </div>
                  <button
                    className={`platform-admin-button ${account.isSuspended ? "platform-admin-button-quiet" : "platform-admin-button-danger"}`}
                    type="button"
                    disabled={account.isPlatformAdmin || busyAction === `account:${account.id}`}
                    onClick={() => {
                      const nextStatus = account.isSuspended ? "active" : "suspended";
                      setPendingConfirm({
                        key: `account:${account.id}`,
                        title: nextStatus === "suspended" ? "Suspender cuenta" : "Reactivar cuenta",
                        description: `¿${nextStatus === "suspended" ? "Suspender" : "Reactivar"} la cuenta ${account.profile?.username ? `@${account.profile.username}` : account.email ?? account.id}?`,
                        confirmLabel: nextStatus === "suspended" ? "Suspender cuenta" : "Reactivar cuenta",
                        danger: nextStatus === "suspended",
                        url: `/api/admin/accounts/${account.id}`,
                        payload: { status: nextStatus },
                        successMessage: nextStatus === "suspended" ? "Cuenta suspendida." : "Cuenta reactivada.",
                      });
                    }}
                  >
                    {account.isPlatformAdmin ? "Acceso protegido" : account.isSuspended ? "Reactivar cuenta" : "Suspender cuenta"}
                  </button>
                </article>
              ))}
              {filteredAccounts.length === 0 && (
                <div className="platform-admin-state">
                  <p>{hasActiveFilters ? "Ninguna cuenta coincide con los filtros." : "No hay cuentas en esta página."}</p>
                  {hasActiveFilters && (
                    <button type="button" className="platform-admin-button platform-admin-button-quiet" onClick={() => { setSearch(""); setStatusFilter("all"); }}>
                      Limpiar filtros
                    </button>
                  )}
                </div>
              )}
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

      {pendingConfirm && (
        <div className="platform-admin-modal-backdrop" role="presentation" onClick={() => setPendingConfirm(null)}>
          <div
            className="platform-admin-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="admin-confirm-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h3 id="admin-confirm-title">{pendingConfirm.title}</h3>
            <p>{pendingConfirm.description}</p>
            <div className="platform-admin-modal-actions">
              <button type="button" className="platform-admin-button platform-admin-button-quiet" onClick={() => setPendingConfirm(null)}>
                Cancelar
              </button>
              <button
                type="button"
                className={`platform-admin-button ${pendingConfirm.danger ? "platform-admin-button-danger" : ""}`}
                onClick={() => void confirmPendingAction()}
              >
                {pendingConfirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
