"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { parsePersonalDashboard } from "../lib/personal-dashboard-data";
import { useStudio } from "./studio-context";
import { LoadingState } from "./loading-state";
import { CollaboratorRequestThread } from "./collaborator-request-thread";
import { collaboratorRequestTypes } from "./collaborator-contact-button";

type ArtistLink = { label: string; url: string };
type ArtistProfile = {
  artist_name: string;
  tagline: string;
  bio: string;
  city: string;
  country_code: string;
  genres: string[];
  roles: string[];
  links: ArtistLink[];
  primary_color: string;
  avatar_path: string;
  cover_path: string;
};
type ArtistRequest = {
  id: string;
  studio_id: string;
  request_type: string;
  message: string;
  status: string;
  response: string;
  created_at: string;
};
type ArtistDocument = { name: string; path: string; created_at: string; url: string };

const emptyProfile: ArtistProfile = {
  artist_name: "",
  tagline: "",
  bio: "",
  city: "",
  country_code: "",
  genres: [],
  roles: [],
  links: [],
  primary_color: "#2ea190",
  avatar_path: "",
  cover_path: "",
};
const countryOptions = [
  ["AR", "Argentina"], ["BO", "Bolivia"], ["BR", "Brasil"], ["CA", "Canadá"],
  ["CL", "Chile"], ["CO", "Colombia"], ["CR", "Costa Rica"], ["EC", "Ecuador"],
  ["ES", "España"], ["US", "Estados Unidos"], ["GT", "Guatemala"], ["MX", "México"],
  ["PA", "Panamá"], ["PE", "Perú"], ["UY", "Uruguay"], ["VE", "Venezuela"],
];
const requestStatuses: Record<string, string> = {
  open: "Recibida",
  in_progress: "En revisión",
  resolved: "Resuelta",
  closed: "Cerrada",
};

function listText(value: string) {
  return value.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 20);
}

function profileFromRow(value: Record<string, unknown> | null): ArtistProfile {
  if (!value) return emptyProfile;
  const links = Array.isArray(value.links) ? value.links.flatMap((link) => {
    if (typeof link !== "object" || link === null || Array.isArray(link)) return [];
    const item = link as Record<string, unknown>;
    return typeof item.label === "string" && typeof item.url === "string" ? [{ label: item.label, url: item.url }] : [];
  }) : [];
  return {
    artist_name: typeof value.artist_name === "string" ? value.artist_name : "",
    tagline: typeof value.tagline === "string" ? value.tagline : "",
    bio: typeof value.bio === "string" ? value.bio : "",
    city: typeof value.city === "string" ? value.city : "",
    country_code: typeof value.country_code === "string" ? value.country_code : "",
    genres: Array.isArray(value.genres) ? value.genres.filter((item): item is string => typeof item === "string") : [],
    roles: Array.isArray(value.roles) ? value.roles.filter((item): item is string => typeof item === "string") : [],
    links,
    primary_color: typeof value.primary_color === "string" ? value.primary_color : emptyProfile.primary_color,
    avatar_path: typeof value.avatar_path === "string" ? value.avatar_path : "",
    cover_path: typeof value.cover_path === "string" ? value.cover_path : "",
  };
}

export function CollaboratorProfile() {
  const { userId, username } = useStudio();
  const [profile, setProfile] = useState<ArtistProfile>(emptyProfile);
  const [studios, setStudios] = useState<{ studioId: string; studioName: string }[]>([]);
  const [requests, setRequests] = useState<ArtistRequest[]>([]);
  const [documents, setDocuments] = useState<ArtistDocument[]>([]);
  const [avatarUrl, setAvatarUrl] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [requestStudioFilter, setRequestStudioFilter] = useState("");

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      const [{ data: profileRow, error: profileError }, { data: dashboard, error: dashboardError }, { data: requestRows, error: requestError }, { data: documentRows, error: documentError }] = await Promise.all([
        supabase.from("collaborator_profiles")
          .select("artist_name, tagline, bio, city, country_code, genres, roles, links, primary_color, avatar_path, cover_path")
          .eq("user_id", userId).maybeSingle(),
        supabase.rpc("get_personal_dashboard"),
        supabase.from("collaborator_requests").select("id, studio_id, request_type, message, status, response, created_at").eq("user_id", userId).order("created_at", { ascending: false }).limit(50),
        supabase.storage.from("collaborator-files").list(`${userId}/documents`, { limit: 50, sortBy: { column: "created_at", order: "desc" } }),
      ]);
      if (profileError) throw profileError;
      if (dashboardError) throw dashboardError;
      if (requestError) throw requestError;
      if (documentError) throw documentError;

      const nextProfile = profileFromRow(profileRow as Record<string, unknown> | null);
      setProfile(nextProfile);
      const parsedDashboard = parsePersonalDashboard(dashboard);
      setStudios(parsedDashboard.studios.map(({ studioId, studioName }) => ({ studioId, studioName })));
      setRequests((requestRows ?? []) as ArtistRequest[]);

      const documentFiles = (documentRows ?? []).filter((document) => document.id && document.name !== ".emptyFolderPlaceholder");
      const documentPaths = documentFiles.map((document) => `${userId}/documents/${document.name}`);
      const signedPaths = [nextProfile.avatar_path, nextProfile.cover_path, ...documentPaths].filter((path): path is string => Boolean(path));
      const signedResult = signedPaths.length
        ? await supabase.storage.from("collaborator-files").createSignedUrls(signedPaths, 3600)
        : { data: [], error: null };
      if (signedResult.error) throw signedResult.error;
      const signedUrls = signedResult.data ?? [];
      let signedIndex = 0;
      const nextAvatarUrl = nextProfile.avatar_path ? signedUrls[signedIndex++]?.signedUrl ?? "" : "";
      const nextCoverUrl = nextProfile.cover_path ? signedUrls[signedIndex++]?.signedUrl ?? "" : "";
      const nextDocuments = documentFiles.map((document, index) => ({
        name: document.name,
        path: documentPaths[index],
        created_at: document.created_at ?? "",
        url: signedUrls[signedIndex + index]?.signedUrl ?? "",
      }));
      setAvatarUrl(nextAvatarUrl);
      setCoverUrl(nextCoverUrl);
      setDocuments(nextDocuments);
    } catch (loadError) {
      setError(errorMessage(loadError, "No se pudo cargar tu perfil y espacio artístico."));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => { void load(); }, [load]);

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const links = profile.links.map((link) => {
        const url = new URL(link.url.trim());
        if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("Los enlaces deben comenzar con https:// o http://.");
        return { label: link.label.trim(), url: url.toString() };
      }).filter((link) => link.label && link.url);
      if (links.length > 12) throw new Error("Puedes guardar hasta 12 enlaces.");
      const { error: saveError } = await createClient().from("collaborator_profiles").upsert({
        ...profile,
        user_id: userId,
        artist_name: profile.artist_name.trim(),
        tagline: profile.tagline.trim(),
        bio: profile.bio.trim(),
        city: profile.city.trim(),
        country_code: profile.country_code.trim().toUpperCase() || null,
        genres: listText(profile.genres.join(",")),
        roles: listText(profile.roles.join(",")),
        links,
      });
      if (saveError) throw saveError;
      setProfile((current) => ({ ...current, links }));
      setDirty(false);
      setNotice("Perfil guardado. Solo lo ven los estudios vinculados a tu cuenta.");
    } catch (saveError) {
      setError(errorMessage(saveError, "No se pudo guardar el perfil."));
    } finally {
      setSaving(false);
    }
  }

  async function uploadProfileImage(file: File | undefined, field: "avatar_path" | "cover_path") {
    if (!file || !userId) return;
    setError(null);
    setNotice(null);
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8 * 1024 * 1024) {
      setError("Usa una imagen JPG, PNG o WebP de máximo 8 MB.");
      return;
    }
    setUploading(true);
    try {
      const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = `${userId}/profile/${field === "avatar_path" ? "avatar" : "cover"}-${crypto.randomUUID()}.${extension}`;
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage.from("collaborator-files").upload(path, file, { contentType: file.type, upsert: false });
      if (uploadError) throw uploadError;
      const { data, error: urlError } = await supabase.storage.from("collaborator-files").createSignedUrl(path, 3600);
      if (urlError) throw urlError;
      setProfile((current) => ({ ...current, [field]: path }));
      setDirty(true);
      if (field === "avatar_path") setAvatarUrl(data.signedUrl);
      else setCoverUrl(data.signedUrl);
      setNotice("Imagen cargada. Guarda el perfil para aplicar los cambios.");
    } catch (uploadError) {
      setError(errorMessage(uploadError, "No se pudo cargar la imagen."));
    } finally {
      setUploading(false);
    }
  }

  async function uploadDocument(file: File | undefined) {
    if (!file || !userId) return;
    setError(null);
    setNotice(null);
    if (!["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) {
      setError("Sube un PDF o imagen de máximo 10 MB.");
      return;
    }
    setUploading(true);
    try {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(-100);
      const path = `${userId}/documents/${crypto.randomUUID()}-${safeName}`;
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage.from("collaborator-files").upload(path, file, { contentType: file.type, upsert: false });
      if (uploadError) throw uploadError;
      const { data: signedFile, error: signedUrlError } = await supabase.storage.from("collaborator-files").createSignedUrl(path, 3600);
      if (signedUrlError) throw signedUrlError;
      setDocuments((current) => [{ name: path.split("/").pop() ?? safeName, path, created_at: new Date().toISOString(), url: signedFile.signedUrl }, ...current]);
      setNotice("Archivo privado cargado.");
    } catch (uploadError) {
      setError(errorMessage(uploadError, "No se pudo cargar el archivo."));
    } finally {
      setUploading(false);
    }
  }

  async function deleteDocument(document: ArtistDocument) {
    setError(null);
    setNotice(null);
    try {
      const { error: deleteError } = await createClient().storage.from("collaborator-files").remove([document.path]);
      if (deleteError) throw deleteError;
      setDocuments((current) => current.filter((item) => item.path !== document.path));
      setNotice("Archivo eliminado.");
    } catch (deleteError) {
      setError(errorMessage(deleteError, "No se pudo eliminar el archivo."));
    }
  }

  const completenessChecks = [
    Boolean(profile.artist_name.trim()),
    Boolean(profile.bio.trim()),
    Boolean(profile.avatar_path),
    profile.roles.length > 0 || profile.genres.length > 0,
    profile.links.some((link) => link.label && link.url),
  ];
  const completenessCount = completenessChecks.filter(Boolean).length;
  const filteredRequests = requestStudioFilter
    ? requests.filter((request) => request.studio_id === requestStudioFilter)
    : requests;

  if (loading) return <div className="content"><LoadingState label="Cargando perfil artístico…" rows={4} /></div>;

  return <div className="content collaborator-profile-page">
    <div className="welcome-row">
      <div><p className="eyebrow">TU ESPACIO ARTÍSTICO</p><h1>Mi perfil<span className="period">.</span></h1><p className="subheading">Personaliza tu presencia pública para tus estudios, documentos privados e historial de conversaciones.</p></div>
      <div className="artist-heading-actions">
        <span className="artist-visibility-badge"><span aria-hidden="true">◉</span> {completenessCount}/5 completo</span>
        <button className="primary-button" type="submit" form="artist-profile-form" disabled={saving || uploading}>
          {saving ? "Guardando…" : dirty ? "Guardar cambios *" : "Guardar cambios"}
        </button>
      </div>
    </div>

    <nav className="studio-profile-jump-links" aria-label="Secciones de mi perfil">
      <a href="#identity"><b>1. Identidad</b><span>Portada, bio y enlaces</span></a>
      <a href="#documents"><b>2. Documentos</b><span>{documents.length} {documents.length === 1 ? "archivo" : "archivos"}</span></a>
      <a href="#requests"><b>3. Conversaciones</b><span>{requests.length} {requests.length === 1 ? "hilo" : "hilos"}</span></a>
    </nav>

    {error && <section className="dashboard-state" role="alert"><p>{error}</p><button className="secondary-button" type="button" onClick={() => void load()}>Reintentar</button></section>}
    {notice && <p className="access-message" role="status">{notice}</p>}

    <section className="personal-section artist-profile-card" id="identity">
      <div className="section-heading"><div><h2>Identidad artística</h2><p>Tu información profesional visible únicamente para los estudios donde participas.</p></div></div>
      <form id="artist-profile-form" className="editor-form artist-profile-form" onChange={() => setDirty(true)} onSubmit={(event) => void saveProfile(event)}>
        <div className="artist-profile-hero">
          <div className="artist-cover-preview" style={{ backgroundImage: coverUrl ? `linear-gradient(180deg, rgba(0,0,0,.10), rgba(0,0,0,.45)), url("${coverUrl}")` : `linear-gradient(135deg, color-mix(in srgb, ${profile.primary_color} 28%, #0f1418), color-mix(in srgb, ${profile.primary_color} 10%, var(--surface)))` }}>
            {!coverUrl && <div className="artist-cover-empty">
              <span className="artist-cover-empty-icon" aria-hidden="true">▧</span>
              <b>Personaliza tu portada</b>
              <small>Usa una imagen horizontal (JPG, PNG o WebP, máx. 8 MB)</small>
              <label className="artist-cover-picker">Subir portada<input aria-label="Subir imagen de portada" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void uploadProfileImage(event.target.files?.[0], "cover_path")} /></label>
            </div>}
            {coverUrl && <div className="artist-image-actions"><label className="artist-cover-picker">Cambiar portada<input aria-label="Cambiar imagen de portada" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void uploadProfileImage(event.target.files?.[0], "cover_path")} /></label><button className="artist-cover-picker" type="button" onClick={() => { setProfile({ ...profile, cover_path: "" }); setCoverUrl(""); }}>Quitar</button></div>}
          </div>
          <div className="artist-identity-row">
            <div className="artist-avatar-preview" style={{ borderColor: profile.primary_color, boxShadow: `0 0 0 4px color-mix(in srgb, ${profile.primary_color} 18%, transparent)` }}>{avatarUrl ? <img src={avatarUrl} alt="Foto de perfil" /> : <span>{(profile.artist_name || username || "AR").slice(0, 2).toUpperCase()}</span>}</div>
            <div className="artist-identity-actions">
              <div className="artist-identity-copy">
                <b>{profile.artist_name || username || "Tu perfil artístico"}</b>
                <small>Foto, color y portada se ven en tu espacio y en los estudios.</small>
              </div>
              <div className="artist-identity-buttons">
                <label className="artist-avatar-picker secondary-button">Cambiar foto<input aria-label="Subir foto de perfil" type="file" accept="image/png,image/jpeg,image/webp" onChange={(event) => void uploadProfileImage(event.target.files?.[0], "avatar_path")} /></label>
                {profile.avatar_path && <button className="text-button" type="button" onClick={() => { setProfile({ ...profile, avatar_path: "" }); setAvatarUrl(""); }}>Quitar foto</button>}
                <label className="artist-color-picker">Color<input type="color" value={profile.primary_color} onChange={(event) => setProfile({ ...profile, primary_color: event.target.value })} /></label>
              </div>
              <div className="artist-color-presets" aria-label="Colores sugeridos">
                {["#2ea190","#6c8cff","#f59e0b","#ef4444","#10b981","#e879f9"].map((color) => (
                  <button key={color} type="button" className={`artist-color-preset ${profile.primary_color.toLowerCase()===color ? "active" : ""}`} style={{ background: color }} aria-label={`Usar color ${color}`} onClick={() => setProfile({ ...profile, primary_color: color })} />
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="studio-profile-grid">
          <label>Nombre artístico<input maxLength={120} value={profile.artist_name} onChange={(event) => setProfile({ ...profile, artist_name: event.target.value })} placeholder={username ? `@${username}` : "Tu nombre artístico"} /></label>
          <label className="artist-tagline-field">Frase o especialidad<input maxLength={180} value={profile.tagline} onChange={(event) => setProfile({ ...profile, tagline: event.target.value })} placeholder="Ej. Cantautora y productora" /></label>
          <label>Ciudad<input maxLength={120} value={profile.city} onChange={(event) => setProfile({ ...profile, city: event.target.value })} placeholder="Ciudad" /></label>
          <label>País<select value={profile.country_code} onChange={(event) => setProfile({ ...profile, country_code: event.target.value })}><option value="">Selecciona un país</option>{countryOptions.map(([code, name]) => <option value={code} key={code}>{name}</option>)}</select></label>
          <label className="studio-profile-wide">Biografía<textarea maxLength={2000} rows={4} value={profile.bio} onChange={(event) => setProfile({ ...profile, bio: event.target.value })} placeholder="Cuéntales quién eres y qué haces." /></label>
          <label>Géneros<input value={profile.genres.join(", ")} onChange={(event) => setProfile({ ...profile, genres: listText(event.target.value) })} placeholder="Pop, urbano, jazz" /></label>
          <label>Roles<input value={profile.roles.join(", ")} onChange={(event) => setProfile({ ...profile, roles: listText(event.target.value) })} placeholder="Artista, compositor/a" /></label>
          <label className="studio-profile-wide">Enlaces profesionales
            <textarea rows={4} value={profile.links.map((link) => `${link.label} | ${link.url}`).join("\n")} onChange={(event) => setProfile({ ...profile, links: event.target.value.split("\n").slice(0, 12).map((line) => {
              const [label, ...urlParts] = line.split("|");
              return { label: label?.trim() ?? "", url: urlParts.join("|").trim() };
            }) })} placeholder={"Spotify | https://open.spotify.com/artist/...\nInstagram | https://instagram.com/..."} />
            <small>Un enlace por línea: nombre | URL. Se aceptan hasta 12.</small>
          </label>
        </div>
      </form>
      {profile.links.filter((link) => link.label && link.url).length > 0 && <div className="artist-profile-links" aria-label="Vista previa de enlaces">{profile.links.filter((link) => link.label && /^https?:\/\//i.test(link.url)).map((link) => <a href={link.url} key={`${link.label}-${link.url}`} target="_blank" rel="noreferrer">{link.label} ↗</a>)}</div>}
    </section>

    <section className="personal-section" id="documents">
      <div className="section-heading"><div><h2>Mis documentos</h2><p>Archivos privados para compartir con los estudios vinculados.</p></div><label className="secondary-button artist-document-picker">Subir archivo<input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" disabled={uploading} onChange={(event) => void uploadDocument(event.target.files?.[0])} /></label></div>
      {documents.length === 0 ? <p className="personal-muted">Aún no has subido archivos.</p> : <div className="personal-list">{documents.map((document) => <article className="personal-item" key={document.path}><div><b>{document.name.replace(/^[0-9a-f-]{36}-/i, "") || document.name}</b><small>Acceso privado · {document.created_at ? new Date(document.created_at).toLocaleDateString("es-CO") : "Documento"}</small></div><div className="artist-document-actions"><a className="secondary-button" href={document.url} target="_blank" rel="noreferrer">Abrir</a><button className="danger-button" type="button" onClick={() => void deleteDocument(document)}>Eliminar</button></div></article>)}</div>}
    </section>

    <section className="personal-section" id="requests">
      <div className="section-heading">
        <div><h2>Mis conversaciones</h2><p>Solicitudes enviadas, reportes de pago y mensajes con tus estudios.</p></div>
        {studios.length > 1 && (
          <label className="filter-label">
            <span>Estudio</span>
            <select value={requestStudioFilter} onChange={(event) => setRequestStudioFilter(event.target.value)}>
              <option value="">Todos ({requests.length})</option>
              {studios.map((studio) => <option key={studio.studioId} value={studio.studioId}>{studio.studioName}</option>)}
            </select>
          </label>
        )}
      </div>
      {filteredRequests.length === 0
        ? <p className="personal-muted">{studios.length ? "Aún no tienes consultas en esta vista. Usa el botón de mensajes en la barra superior para iniciar una conversación." : "Cuando aceptes una invitación a un estudio, podrás iniciar una conversación desde la barra superior."}</p>
        : <div className="artist-request-list">{filteredRequests.map((request) => <article className="artist-request-card" key={request.id}>
        <div className="artist-request-heading"><b>{collaboratorRequestTypes.find(([value]) => value === request.request_type)?.[1] ?? "Solicitud"}</b><span className={`artist-request-status artist-request-${request.status}`}>{requestStatuses[request.status] ?? request.status}</span></div>
        <p>{request.message}</p><small>{studios.find((studio) => studio.studioId === request.studio_id)?.studioName ?? "Estudio"} · {new Date(request.created_at).toLocaleDateString("es-CO")}</small>
        {userId && <CollaboratorRequestThread requestId={request.id} initialMessage={request.message} legacyResponse={request.response} currentUserId={userId} viewer="artist" />}
      </article>)}</div>}
    </section>
  </div>;
}
