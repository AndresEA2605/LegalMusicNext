"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { parseWorkspaceSnapshot, type WorkspaceSnapshot } from "../lib/workspace-data";
import { LoadingState } from "./loading-state";

export type StudioMembership = {
  id: string;
  name: string;
  role: string;
};

export type StudioInvitation = {
  id: string;
  studioId: string;
  studioName: string;
  personName: string;
  expiresAt: string;
};

export type AccountType = "studio_manager" | "collaborator";

export type StudioBranding = {
  description: string;
  logoPath: string;
  primaryColor: string;
  accentColor: string;
  tagline: string;
  specialties: string;
  location: string;
  coverPath: string;
  email: string;
  phone: string;
  website: string;
  instagram: string;
  youtube: string;
  spotify: string;
};

const defaultStudioBranding: StudioBranding = {
  description: "",
  logoPath: "",
  primaryColor: "#2ea190",
  accentColor: "#1b695e",
  tagline: "",
  specialties: "",
  location: "",
  coverPath: "",
  email: "",
  phone: "",
  website: "",
  instagram: "",
  youtube: "",
  spotify: "",
};

type StudioSetupOptions = {
  tagline?: string;
  description?: string;
  location?: string;
  specialties?: string;
  primaryColor?: string;
  accentColor?: string;
  email?: string;
  phone?: string;
  website?: string;
};

type StudioContextValue = {
  userId: string | null;
  username: string | null;
  accountType: AccountType;
  studios: StudioMembership[];
  invitations: StudioInvitation[];
  invitationsError: string | null;
  activeStudio: StudioMembership | null;
  studioBranding: StudioBranding;
  studioBrandingLoading: boolean;
  studioBrandingError: string | null;
  collaboratorSetupPending: boolean;
  completeCollaboratorSetup: () => void;
  loading: boolean;
  error: string | null;
  selectStudio: (id: string) => void;
  renameStudio: (id: string, name: string) => void;
  updateStudioBranding: (branding: StudioBranding) => void;
  createStudio: (name: string, options?: StudioSetupOptions) => Promise<void>;
  refresh: (force?: boolean, keepContentVisible?: boolean) => Promise<boolean>;
  refreshInvitations: () => Promise<void>;
  acceptInvitation: (id: string) => Promise<void>;
};

const STORAGE_KEY = "legalmusic-active-studio-v1";
const STUDIO_CACHE_TTL_MS = 30_000;
let studioCache: {
  userId: string;
  username: string | null;
  accountType: AccountType;
  studios: StudioMembership[];
  activeStudioId: string | null;
  expiresAt: number;
} | null = null;
let studioLoad: Promise<WorkspaceSnapshot> | null = null;
const StudioContext = createContext<StudioContextValue | null>(null);

async function loadStudioMemberships() {
  if (!studioLoad) {
    studioLoad = (async () => {
      const { data, error: workspaceError } = await createClient().rpc("get_my_workspace");
      if (workspaceError) throw workspaceError;
      return parseWorkspaceSnapshot(data);
    })();
  }
  const pendingLoad = studioLoad;
  try {
    return await pendingLoad;
  } finally {
    if (studioLoad === pendingLoad) studioLoad = null;
  }
}

function isAuthSessionError(error: unknown) {
  if (typeof error !== "object" || error === null) return false;
  const record = error as { code?: unknown; message?: unknown; status?: unknown };
  const code = typeof record.code === "string" ? record.code : "";
  const message = typeof record.message === "string" ? record.message : "";
  return code === "refresh_token_not_found"
    || code === "invalid_refresh_token"
    || code === "session_not_found"
    || code === "28000"
    || code === "PGRST301"
    || /refresh token|invalid jwt|jwt expired|auth session missing|authentication required/i.test(message);
}

function messageFrom(error: unknown) {
  if (
    typeof error === "object"
    && error !== null
    && "code" in error
    && (error.code === "PGRST205" || error.code === "PGRST202")
  ) {
    return "Falta aplicar el esquema inicial en Supabase. Desde la carpeta del proyecto ejecuta: npx supabase login, npx supabase link --project-ref gsfdkvujgidwcdhgxteu y npx supabase db push. Después vuelve a cargar la página.";
  }
  return error instanceof Error ? error.message : "No se pudo cargar el estudio.";
}

export function StudioProvider({ children }: Readonly<{ children: React.ReactNode }>) {
  const [userId, setUserId] = useState<string | null>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [accountType, setAccountType] = useState<AccountType>("studio_manager");
  const [studios, setStudios] = useState<StudioMembership[]>([]);
  const [invitations, setInvitations] = useState<StudioInvitation[]>([]);
  const [invitationsError, setInvitationsError] = useState<string | null>(null);
  const [activeStudioId, setActiveStudioId] = useState<string | null>(null);
  const [studioBranding, setStudioBranding] = useState(defaultStudioBranding);
  const [studioBrandingLoading, setStudioBrandingLoading] = useState(true);
  const [studioBrandingError, setStudioBrandingError] = useState<string | null>(null);
  const [collaboratorSetupPending, setCollaboratorSetupPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const completeCollaboratorSetup = useCallback(() => {
    setCollaboratorSetupPending(false);
    if (userId) {
      try {
        window.localStorage.setItem(`legalmusic-collab-setup-v1:${userId}`, "done");
      } catch {
        // Ignore storage restrictions.
      }
    }
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("welcome")) {
        url.searchParams.delete("welcome");
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore history API errors.
    }
  }, [userId]);

  const refreshInvitations = useCallback(async () => {
    setInvitationsError(null);
    const { data, error: inviteError } = await createClient().rpc("get_my_studio_invitations");
    if (inviteError) throw inviteError;
    const rows = Array.isArray(data) ? data : [];
    setInvitations(rows.flatMap((row) => {
      if (typeof row !== "object" || row === null) return [];
      const value = row as Record<string, unknown>;
      if (["id", "studio_id", "studio_name", "person_name", "expires_at"].some((key) => typeof value[key] !== "string")) return [];
      return [{
        id: value.id as string,
        studioId: value.studio_id as string,
        studioName: value.studio_name as string,
        personName: value.person_name as string,
        expiresAt: value.expires_at as string,
      }];
    }));
  }, []);

  const refresh = useCallback(async (force = false, keepContentVisible = false): Promise<boolean> => {
    if (!keepContentVisible) setLoading(true);
    setError(null);
    const supabase = createClient();
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const sessionUserId = sessionData.session?.user.id ?? null;
      if (!force && sessionUserId && studioCache?.userId === sessionUserId && studioCache.expiresAt > Date.now()) {
        setUserId(studioCache.userId);
        setUsername(studioCache.username);
        setAccountType(studioCache.accountType);
        setStudios(studioCache.studios);
        setActiveStudioId(studioCache.activeStudioId);
        if (studioCache.accountType === "collaborator") await refreshInvitations().catch((inviteError) => { setInvitationsError(messageFrom(inviteError)); console.error("No se pudieron cargar las invitaciones.", inviteError); });
        else { setInvitations([]); setInvitationsError(null); }
        return true;
      }
      if (studioCache && studioCache.userId !== sessionUserId) studioCache = null;

      const workspace = await loadStudioMemberships();
      const { userId: loadedUserId, username: loadedUsername, accountType: loadedAccountType, studios: availableStudios } = workspace;

      let savedId: string | null = null;
      try {
        savedId = window.localStorage.getItem(STORAGE_KEY);
      } catch (storageError) {
        console.error("No se pudo recuperar el estudio seleccionado del navegador.", storageError);
        savedId = null;
      }

      setUserId(loadedUserId);
      setUsername(loadedUsername);
      setAccountType(loadedAccountType);
      setStudios(availableStudios);
      if (loadedAccountType === "collaborator") {
        await refreshInvitations().catch((inviteError) => { setInvitationsError(messageFrom(inviteError)); console.error("No se pudieron cargar las invitaciones.", inviteError); });
        let collabSetupDone = false;
        let hasWelcomeParam = false;
        try {
          collabSetupDone = window.localStorage.getItem(`legalmusic-collab-setup-v1:${loadedUserId}`) === "done";
          hasWelcomeParam = new URLSearchParams(window.location.search).get("welcome") === "1";
        } catch {
          collabSetupDone = false;
          hasWelcomeParam = false;
        }
        setCollaboratorSetupPending(hasWelcomeParam && !collabSetupDone && availableStudios.length === 0);
      } else {
        setCollaboratorSetupPending(false);
        setInvitations([]);
        setInvitationsError(null);
      }
      const nextId = availableStudios.some((studio) => studio.id === savedId)
        ? savedId
        : availableStudios[0]?.id ?? null;
      setActiveStudioId(nextId);
      studioCache = {
        userId: loadedUserId,
        username: loadedUsername,
        accountType: loadedAccountType,
        studios: availableStudios,
        activeStudioId: nextId,
        expiresAt: Date.now() + STUDIO_CACHE_TTL_MS,
      };
      if (nextId) {
        try {
          window.localStorage.setItem(STORAGE_KEY, nextId);
        } catch (storageError) {
          console.error("No se pudo guardar el estudio seleccionado en el navegador.", storageError);
          setActiveStudioId(nextId);
        }
      }
      return true;
    } catch (loadError) {
      if (isAuthSessionError(loadError)) {
        studioCache = null;
        await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
        window.location.assign("/access");
        return false;
      }
      setError(messageFrom(loadError));
      return false;
    } finally {
      if (!keepContentVisible) setLoading(false);
    }
  }, [refreshInvitations]);

  const acceptInvitation = useCallback(async (id: string) => {
    const { error: acceptError } = await createClient().rpc("accept_studio_invite", { invite_id: id });
    if (acceptError) throw acceptError;
    await refresh(true, true);
  }, [refresh]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (accountType !== "collaborator") return;
    const updateInvitations = () => {
      if (document.visibilityState === "visible") void refreshInvitations().catch((inviteError) => console.error("No se pudieron actualizar las invitaciones.", inviteError));
    };
    window.addEventListener("focus", updateInvitations);
    document.addEventListener("visibilitychange", updateInvitations);
    return () => {
      window.removeEventListener("focus", updateInvitations);
      document.removeEventListener("visibilitychange", updateInvitations);
    };
  }, [accountType, refreshInvitations]);

  useEffect(() => {
    if (!activeStudioId || accountType === "collaborator") {
      setStudioBranding(defaultStudioBranding);
      setStudioBrandingLoading(false);
      setStudioBrandingError(null);
      return;
    }

    let cancelled = false;
    setStudioBranding(defaultStudioBranding);
    setStudioBrandingLoading(true);
    setStudioBrandingError(null);
    void (async () => {
      try {
        const { data, error: loadError } = await createClient()
          .from("studios")
          .select("description, brand_logo_path, brand_primary_color, brand_accent_color, brand_tagline, brand_specialties, brand_location, brand_cover_path, contact_email, contact_phone, website_url, instagram_url, youtube_url, spotify_url")
          .eq("id", activeStudioId)
          .single();
        if (loadError) throw loadError;
        if (!data) throw new Error("Supabase no devolvió la identidad del estudio.");
        if (cancelled) return;
        setStudioBranding({
          description: data.description,
          logoPath: data.brand_logo_path ?? "",
          primaryColor: data.brand_primary_color,
          accentColor: data.brand_accent_color,
          tagline: data.brand_tagline,
          specialties: data.brand_specialties,
          location: data.brand_location,
          coverPath: data.brand_cover_path ?? "",
          email: data.contact_email,
          phone: data.contact_phone,
          website: data.website_url,
          instagram: data.instagram_url,
          youtube: data.youtube_url,
          spotify: data.spotify_url,
        });
      } catch (loadError) {
        if (cancelled) return;
        const message = loadError instanceof Error ? loadError.message : "No se pudo cargar la identidad del estudio.";
        setStudioBrandingError(message);
        console.error("No se pudo cargar la identidad del estudio.", loadError);
      } finally {
        if (!cancelled) setStudioBrandingLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeStudioId, accountType]);

  const selectStudio = useCallback((id: string) => {
    if (!studios.some((studio) => studio.id === id)) return;
    setActiveStudioId(id);
    if (studioCache) studioCache = { ...studioCache, activeStudioId: id };
    try {
      window.localStorage.setItem(STORAGE_KEY, id);
    } catch (storageError) {
      console.error("No se pudo guardar el estudio seleccionado en el navegador.", storageError);
      setActiveStudioId(id);
    }
  }, [studios]);

  const createStudio = useCallback(async (name: string, options?: StudioSetupOptions) => {
    const trimmedName = name.trim();
    const supabase = createClient();
    const { data, error: createError } = await supabase.rpc("create_studio", { studio_name: trimmedName });
    if (createError) throw createError;
    if (typeof data !== "string") throw new Error("Supabase no devolvió el identificador del estudio creado.");

    if (options) {
      const updates: Record<string, string> = {};
      if (options.tagline?.trim()) updates.brand_tagline = options.tagline.trim().slice(0, 120);
      if (options.description?.trim()) updates.description = options.description.trim().slice(0, 500);
      if (options.location?.trim()) updates.brand_location = options.location.trim().slice(0, 120);
      if (options.specialties?.trim()) updates.brand_specialties = options.specialties.trim().slice(0, 240);
      if (options.primaryColor && /^#[0-9a-f]{6}$/i.test(options.primaryColor)) {
        updates.brand_primary_color = options.primaryColor;
      }
      if (options.accentColor && /^#[0-9a-f]{6}$/i.test(options.accentColor)) {
        updates.brand_accent_color = options.accentColor;
      }
      if (options.email?.trim()) updates.contact_email = options.email.trim().slice(0, 320);
      if (options.phone?.trim()) updates.contact_phone = options.phone.trim().slice(0, 40);
      if (options.website?.trim()) updates.website_url = options.website.trim().slice(0, 2048);

      if (Object.keys(updates).length > 0) {
        const { error: updateError } = await supabase
          .from("studios")
          .update(updates)
          .eq("id", data);
        if (updateError) {
          console.error("No se pudieron guardar los detalles iniciales del estudio.", updateError);
        }
      }
    }

    const createdStudio = { id: data, name: trimmedName, role: "owner" };
    const nextStudios = [...studios.filter((studio) => studio.id !== data), createdStudio];
    setStudios(nextStudios);
    setActiveStudioId(data);
    if (userId) {
      studioCache = {
        userId,
        username,
        accountType,
        studios: nextStudios,
        activeStudioId: data,
        expiresAt: Date.now() + STUDIO_CACHE_TTL_MS,
      };
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, data);
      const url = new URL(window.location.href);
      if (url.searchParams.has("welcome")) {
        url.searchParams.delete("welcome");
        window.history.replaceState(null, "", url.pathname + url.search + url.hash);
      }
    } catch (storageError) {
      console.error("No se pudo guardar el estudio seleccionado en el navegador.", storageError);
      setActiveStudioId(data);
    }
  }, [studios, userId, username, accountType]);

  const renameStudio = useCallback((id: string, name: string) => {
    const nextStudios = studios.map((studio) => studio.id === id ? { ...studio, name } : studio);
    setStudios(nextStudios);
    if (userId && studioCache?.userId === userId) {
      studioCache = { ...studioCache, studios: nextStudios };
    }
  }, [studios, userId]);

  const updateStudioBranding = useCallback((branding: StudioBranding) => {
    setStudioBranding(branding);
    setStudioBrandingError(null);
  }, []);

  const activeStudio = studios.find((studio) => studio.id === activeStudioId) ?? null;
  const value = useMemo(() => ({
    userId, username, accountType, studios, invitations, invitationsError, activeStudio, studioBranding, studioBrandingLoading, studioBrandingError, collaboratorSetupPending, completeCollaboratorSetup, loading, error, selectStudio, renameStudio, updateStudioBranding, createStudio, refresh, refreshInvitations, acceptInvitation,
  }), [userId, username, accountType, studios, invitations, invitationsError, activeStudio, studioBranding, studioBrandingLoading, studioBrandingError, collaboratorSetupPending, completeCollaboratorSetup, loading, error, selectStudio, renameStudio, updateStudioBranding, createStudio, refresh, refreshInvitations, acceptInvitation]);

  return <StudioContext.Provider value={value}>{children}</StudioContext.Provider>;
}

export function useStudio() {
  const context = useContext(StudioContext);
  if (!context) throw new Error("useStudio must be used within StudioProvider");
  return context;
}

export function StudioRequired() {
  const { activeStudio, accountType, loading, error, refresh, createStudio } = useStudio();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      await createStudio(name);
      setName("");
    } catch (createError) {
      setFormError(messageFrom(createError));
    } finally {
      setBusy(false);
    }
  }

  if (accountType === "collaborator" || activeStudio) return null;
  return <section className="studio-required" aria-live="polite">
    {loading ? <LoadingState label="Cargando tu estudio…" rows={3} /> : error ? <>
      <h2>No se pudo cargar tu estudio</h2><p>{error}</p>
      <button className="secondary-button" type="button" onClick={() => void refresh(true)}>Reintentar</button>
    </> : <>
      <p className="eyebrow">CONFIGURACIÓN INICIAL · PASO 1 DE 1</p>
      <h2>¿Cómo se llama tu estudio?</h2>
      <p>Este espacio privado reunirá tus personas, obras, contratos y eventos. Puedes invitar a tu equipo cuando quieras.</p>
      <form className="studio-create-form" onSubmit={(event) => void submit(event)}>
        <label htmlFor="studio-name">Nombre del estudio</label>
        <input id="studio-name" autoComplete="organization" required minLength={1} maxLength={120} value={name} onChange={(event) => setName(event.target.value)} placeholder="Ej. Estudio Norte" />
        <button className="primary-button" disabled={busy}>{busy ? "Creando…" : "Crear estudio y continuar"} <span aria-hidden="true">›</span></button>
      </form>
      {(formError || error) && <p className="form-error" role="alert">{formError ?? error}</p>}
    </>}
  </section>;
}
