"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { useStudio } from "./studio-context";
import { LoadingState } from "./loading-state";

type ArtistCard = {
  id: string;
  name: string;
  artistName: string;
  tagline: string;
  bio: string;
  city: string;
  countryCode: string;
  genres: string[];
  roles: string[];
  links: { label: string; url: string }[];
  documents: { name: string; url: string }[];
  color: string;
  avatarUrl: string;
  coverUrl: string;
};
type RequestRow = {
  id: string;
  user_id: string;
  request_type: string;
  message: string;
  status: string;
  response: string;
  created_at: string;
};
type PersonLabel = { id: string; display_name: string };
const requestLabels: Record<string, string> = {
  obra: "Obra o créditos",
  pago: "Pago o regalías",
  contrato: "Contrato",
  evento: "Evento",
  perfil: "Datos de perfil",
  otro: "Otro",
};
const statuses = [
  ["open", "Recibida"],
  ["in_progress", "En revisión"],
  ["resolved", "Resuelta"],
  ["closed", "Cerrada"],
];

function validLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export function CollaboratorStudioPanel() {
  const { activeStudio } = useStudio();
  const canManage = activeStudio?.role === "owner" || activeStudio?.role === "admin";
  const [artists, setArtists] = useState<ArtistCard[]>([]);
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [people, setPeople] = useState<Map<string, string>>(new Map());
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [statusesById, setStatusesById] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!activeStudio || !canManage) {
      setArtists([]);
      setRequests([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      const { data: memberships, error: membershipError } = await supabase.from("studio_memberships")
        .select("user_id, person_id").eq("studio_id", activeStudio.id).eq("role", "collaborator").eq("status", "active");
      if (membershipError) throw membershipError;

      const memberRows = memberships ?? [];
      const userIds = [...new Set(memberRows.map((row) => row.user_id))];
      const personIds = [...new Set(memberRows.map((row) => row.person_id).filter((id): id is string => Boolean(id)))];
      const [{ data: profileRows, error: profilesError }, { data: requestRows, error: requestsError }, { data: personRows, error: peopleError }] = await Promise.all([
        userIds.length
          ? supabase.from("collaborator_profiles").select("user_id, artist_name, tagline, bio, city, country_code, genres, roles, links, primary_color, avatar_path, cover_path").in("user_id", userIds)
          : Promise.resolve({ data: [], error: null }),
        supabase.from("collaborator_requests").select("id, user_id, request_type, message, status, response, created_at").eq("studio_id", activeStudio.id).order("created_at", { ascending: false }).limit(100),
        personIds.length
          ? supabase.from("people").select("id, display_name").eq("studio_id", activeStudio.id).in("id", personIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (profilesError) throw profilesError;
      if (requestsError) throw requestsError;
      if (peopleError) throw peopleError;

      const nextPeople = new Map((personRows as PersonLabel[] | null ?? []).map((person) => [person.id, person.display_name]));
      const personByUser = new Map(memberRows.filter((row) => row.person_id).map((row) => [row.user_id, nextPeople.get(row.person_id) ?? "Artista"]));
      const profiles = profileRows ?? [];
      const documentLists = await Promise.all(profiles.map((row) =>
        supabase.storage.from("collaborator-files").list(`${row.user_id}/documents`, { limit: 50, sortBy: { column: "created_at", order: "desc" } }),
      ));
      const failedDocumentList = documentLists.find((result) => result.error);
      if (failedDocumentList?.error) throw failedDocumentList.error;
      const documentPathsByArtist = profiles.map((row, index) => (documentLists[index].data ?? [])
        .filter((document) => document.id && document.name !== ".emptyFolderPlaceholder")
        .map((document) => ({
          name: document.name,
          path: `${row.user_id}/documents/${document.name}`,
        })));
      const signedPaths = profiles.flatMap((row, index) => [
        row.avatar_path,
        row.cover_path,
        ...documentPathsByArtist[index].map((document) => document.path),
      ].filter((path): path is string => Boolean(path)));
      const signedResult = signedPaths.length
        ? await supabase.storage.from("collaborator-files").createSignedUrls(signedPaths, 3600)
        : { data: [], error: null };
      if (signedResult.error) throw signedResult.error;
      const signedUrls = signedResult.data ?? [];
      let signedIndex = 0;
      const nextArtists = profiles.map((row, index) => {
        const avatarUrl = row.avatar_path ? signedUrls[signedIndex++]?.signedUrl ?? "" : "";
        const coverUrl = row.cover_path ? signedUrls[signedIndex++]?.signedUrl ?? "" : "";
        const documents = documentPathsByArtist[index].map((document) => ({
          name: document.name.replace(/^[0-9a-f-]{36}-/i, ""),
          url: signedUrls[signedIndex++]?.signedUrl ?? "",
        }));
        const links = Array.isArray(row.links) ? row.links.flatMap((link: unknown) => {
          if (typeof link !== "object" || link === null || Array.isArray(link)) return [];
          const item = link as Record<string, unknown>;
          return typeof item.label === "string" && typeof item.url === "string" && validLink(item.url) ? [{ label: item.label, url: item.url }] : [];
        }) : [];
        return {
          id: row.user_id,
          name: personByUser.get(row.user_id) ?? "Artista",
          artistName: row.artist_name ?? "",
          tagline: row.tagline ?? "",
          bio: row.bio ?? "",
          city: row.city ?? "",
          countryCode: row.country_code ?? "",
          genres: Array.isArray(row.genres) ? row.genres : [],
          roles: Array.isArray(row.roles) ? row.roles : [],
          links,
          documents,
          color: /^#[0-9a-f]{6}$/i.test(row.primary_color ?? "") ? row.primary_color : "#d8ff45",
          avatarUrl,
          coverUrl,
        };
      });
      const nextRequests = (requestRows ?? []) as RequestRow[];
      setPeople(nextPeople);
      setArtists(nextArtists);
      setRequests(nextRequests);
      setResponses(Object.fromEntries(nextRequests.map((request) => [request.id, request.response])));
      setStatusesById(Object.fromEntries(nextRequests.map((request) => [request.id, request.status])));
    } catch (loadError) {
      setError(errorMessage(loadError, "No se pudieron cargar los perfiles y solicitudes."));
    } finally {
      setLoading(false);
    }
  }, [activeStudio?.id, canManage]);

  useEffect(() => { void load(); }, [load]);

  async function saveRequest(request: RequestRow) {
    setSavingId(request.id);
    setError(null);
    setNotice(null);
    try {
      const { error: updateError } = await createClient().from("collaborator_requests").update({
        status: statusesById[request.id] ?? request.status,
        response: (responses[request.id] ?? "").trim(),
      }).eq("id", request.id);
      if (updateError) throw updateError;
      setRequests((current) => current.map((item) => item.id === request.id ? {
        ...item,
        status: statusesById[request.id] ?? request.status,
        response: (responses[request.id] ?? "").trim(),
      } : item));
      setNotice("Respuesta guardada y visible para el artista.");
    } catch (saveError) {
      setError(errorMessage(saveError, "No se pudo actualizar la solicitud."));
    } finally {
      setSavingId("");
    }
  }

  if (!canManage) return null;

  return <section className="studio-collaborator-panel">
    <div className="section-heading"><div><p className="eyebrow">EQUIPO</p><h2>Perfiles y solicitudes</h2><p>Conoce a tus colaboradores y responde sus consultas.</p></div><button className="secondary-button" type="button" onClick={() => void load()} disabled={loading}>Actualizar</button></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="access-message" role="status">{notice}</p>}
    {loading && <LoadingState label="Cargando equipo colaborador…" rows={2} />}

    {!loading && <div className="studio-artist-profile-grid">
      {artists.length === 0 ? <p className="personal-muted">Los perfiles se mostrarán cuando tus colaboradores los personalicen.</p> : artists.map((artist) => <article className="studio-artist-profile" key={artist.id}>
        <div className="studio-artist-cover" style={{ backgroundColor: artist.color, backgroundImage: artist.coverUrl ? `linear-gradient(90deg, rgba(0,0,0,.4), transparent), url("${artist.coverUrl}")` : undefined }} />
        <div className="studio-artist-profile-body">
          <div className="studio-artist-avatar" style={{ borderColor: artist.color }}>{artist.avatarUrl ? <img src={artist.avatarUrl} alt="" /> : <span>{artist.name.slice(0, 2).toUpperCase()}</span>}</div>
          <h3>{artist.artistName || artist.name}</h3>
          {artist.tagline && <p className="studio-artist-tagline">{artist.tagline}</p>}
          {(artist.city || artist.countryCode) && <small>{[artist.city, artist.countryCode].filter(Boolean).join(" · ")}</small>}
          {artist.bio && <p className="studio-artist-bio">{artist.bio}</p>}
          {(artist.roles.length > 0 || artist.genres.length > 0) && <div className="studio-artist-tags">{[...artist.roles, ...artist.genres].map((tag) => <span key={tag}>{tag}</span>)}</div>}
          {artist.links.length > 0 && <div className="studio-artist-links">{artist.links.map((link) => <a href={link.url} key={`${link.label}-${link.url}`} target="_blank" rel="noreferrer">{link.label} ↗</a>)}</div>}
          {artist.documents.length > 0 && <div className="studio-artist-documents"><b>Documentos</b>{artist.documents.map((document) => <a href={document.url} key={document.url} target="_blank" rel="noreferrer">{document.name} ↗</a>)}</div>}
        </div>
      </article>)}
    </div>}

    <div className="studio-request-inbox">
      <div className="section-heading"><div><h3>Bandeja de solicitudes</h3><p>Las respuestas aparecen en el perfil del artista.</p></div></div>
      {!loading && requests.length === 0 ? <p className="personal-muted">No hay solicitudes pendientes.</p> : requests.map((request) => <article className="studio-request-card" key={request.id}>
        <div className="studio-request-header"><div><b>{people.get(request.user_id) ?? "Colaborador"}</b><small>{requestLabels[request.request_type] ?? "Consulta"} · {new Date(request.created_at).toLocaleDateString("es-CO")}</small></div>
          <select aria-label="Estado de solicitud" value={statusesById[request.id] ?? request.status} onChange={(event) => setStatusesById((current) => ({ ...current, [request.id]: event.target.value }))}>{statuses.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select>
        </div>
        <p>{request.message}</p>
        <label>Respuesta<textarea maxLength={2000} rows={2} value={responses[request.id] ?? ""} onChange={(event) => setResponses((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="Escribe una respuesta para el artista." /></label>
        <button className="primary-button" type="button" disabled={savingId === request.id} onClick={() => void saveRequest(request)}>{savingId === request.id ? "Guardando…" : "Guardar respuesta"} <span aria-hidden="true">›</span></button>
      </article>)}
    </div>
  </section>;
}
