"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { formatDate, formatMoney } from "../lib/formatting";
import { campaignReportCsvTemplate, parseCampaignReportCsv, type CampaignImportRow } from "../lib/campaign-report-csv";
import { parseCampaignReports, type CampaignReport } from "../lib/campaign-analytics-data";
import { useStudio } from "./studio-context";
import { LoadingState } from "./loading-state";

type Artist = { id: string; name: string };
type Participant = { person_id: string; work_id: string };
type Work = { id: string; title: string };
type YoutubeMetrics = { startDate: string; endDate: string; views: number; watchMinutes: number; subscribersGained: number; likes: number; shares: number };
type YoutubeConnection =
  | { connected: true; configured?: boolean; accountName: string; channelId: string; connectedAt: string; metrics: YoutubeMetrics }
  | { connected: false; configured?: boolean; reason?: "missing_config" | "migration_pending" };
type PersonalYoutubeArtist = { studioId: string; personId: string; studioName: string; artistName: string; connection: YoutubeConnection };

const platforms = [
  { name: "Spotify", description: "Spotify Web API no entrega las métricas privadas de Spotify for Artists.", status: "Importa un reporte CSV" },
  { name: "Instagram / Facebook", description: "Insights requiere cuenta profesional, app Meta y permisos aprobados.", status: "Requiere app y permisos Meta" },
  { name: "TikTok", description: "Las métricas requieren acceso aprobado a productos de TikTok for Business.", status: "Requiere acceso aprobado" },
  { name: "YouTube", description: "Conecta el canal para consultar métricas privadas de YouTube Analytics.", status: "Conectar canal" },
  { name: "Apple Music", description: "Apple Music for Artists no publica una API general para sus analíticas privadas.", status: "Importa un reporte CSV" },
  { name: "Otras plataformas", description: "Deezer, Amazon Music, SoundCloud y otras fuentes.", status: "Importa un reporte CSV" },
];

function numberLabel(value: number) {
  return new Intl.NumberFormat("es-CO", { maximumFractionDigits: 0 }).format(value);
}

function ArtistMetrics({ reports }: { reports: CampaignReport[] }) {
  const totals = reports.reduce((result, report) => ({
    reach: result.reach + report.reach,
    impressions: result.impressions + report.impressions,
    clicks: result.clicks + report.clicks,
    streams: result.streams + report.streams,
    saves: result.saves + report.saves,
  }), { reach: 0, impressions: 0, clicks: 0, streams: 0, saves: 0 });
  const investment = [...reports.reduce((result, report) => {
    result.set(report.currency, (result.get(report.currency) ?? 0) + report.spendMinor);
    return result;
  }, new Map<string, number>())];

  return <>
    <div className="artist-metric-grid">
      {[
        ["Alcance", totals.reach],
        ["Impresiones", totals.impressions],
        ["Clics", totals.clicks],
        ["Reproducciones", totals.streams],
        ["Guardados", totals.saves],
      ].map(([label, amount]) => <div key={label}><small>{label}</small><strong>{numberLabel(Number(amount))}</strong></div>)}
      {investment.length > 0 && <div><small>Inversión reportada</small><strong>{investment.map(([currency, amount]) => formatMoney(Number(amount), currency)).join(" · ")}</strong></div>}
    </div>
    {reports.length > 0 && <div className="artist-report-list">
      {reports.map((report) => <article className="artist-report-row" key={report.id}>
        <div><b>{report.campaignName}</b><small>{report.platform} · {formatDate(report.periodStart, true)} – {formatDate(report.periodEnd, true)}</small></div>
        <span>{numberLabel(report.streams)} reproducciones</span>
      </article>)}
    </div>}
  </>;
}

export function ArtistAnalytics() {
  const { activeStudio, accountType, userId } = useStudio();
  const isCollaborator = accountType === "collaborator";
  const canImportReports = Boolean(activeStudio && userId && ["owner", "admin", "production"].includes(activeStudio.role));
  const csvInput = useRef<HTMLInputElement>(null);
  const [artists, setArtists] = useState<Artist[]>([]);
  const [selectedArtistId, setSelectedArtistId] = useState("");
  const [reports, setReports] = useState<CampaignReport[]>([]);
  const [works, setWorks] = useState<Work[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [importRows, setImportRows] = useState<CampaignImportRow[]>([]);
  const [importFileName, setImportFileName] = useState("");
  const [importError, setImportError] = useState<string | null>(null);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [youtubeConnection, setYoutubeConnection] = useState<YoutubeConnection>({ connected: false });
  const [personalYoutubeArtists, setPersonalYoutubeArtists] = useState<PersonalYoutubeArtist[]>([]);
  const [youtubeLoading, setYoutubeLoading] = useState(false);
  const [youtubeBusy, setYoutubeBusy] = useState(false);
  const [youtubeError, setYoutubeError] = useState<string | null>(null);
  const [youtubeNotice, setYoutubeNotice] = useState<string | null>(null);
  const [youtubeRefresh, setYoutubeRefresh] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      if (isCollaborator) {
        const { data, error: queryError } = await supabase.rpc("get_personal_campaign_reports");
        if (queryError) throw queryError;
        const personalReports = parseCampaignReports(data);
        const workByPerson = new Map<string, Set<string>>();
        for (const work of personalReports) workByPerson.set(work.studioId, new Set([...(workByPerson.get(work.studioId) ?? []), work.workId]));
        setReports(personalReports);
        setArtists([{ id: "self", name: "Mis estadísticas" }]);
        setWorks([...new Map(personalReports.map((report) => [report.workId, { id: report.workId, title: report.workTitle }])).values()]);
        setParticipants(personalReports.map((report) => ({ person_id: "self", work_id: report.workId })));
        setSelectedArtistId("self");
        return;
      }

      if (!activeStudio) {
        setArtists([]);
        setReports([]);
        setWorks([]);
        setParticipants([]);
        return;
      }
      const [{ data: participantRows, error: participantError }, { data: workRows, error: workError }, { data: reportRows, error: reportError }] = await Promise.all([
        supabase.from("work_participants").select("person_id, work_id").eq("studio_id", activeStudio.id),
        supabase.from("works").select("id, title").eq("studio_id", activeStudio.id).order("title"),
        supabase.from("campaign_reports").select("id, studio_id, work_id, campaign_name, platform, period_start, period_end, reach, impressions, clicks, streams, saves, spend_minor, currency")
          .eq("studio_id", activeStudio.id).order("period_end", { ascending: false }).limit(500),
      ]);
      if (participantError) throw participantError;
      if (workError) throw workError;
      if (reportError) throw reportError;
      const nextParticipants = (participantRows ?? []) as Participant[];
      const personIds = [...new Set(nextParticipants.map((row) => row.person_id))];
      const [{ data: peopleRows, error: peopleError },] = personIds.length
        ? await Promise.all([supabase.from("people").select("id, display_name").eq("studio_id", activeStudio.id).in("id", personIds).order("display_name")])
        : [{ data: [], error: null }];
      if (peopleError) throw peopleError;
      const nextWorks = (workRows ?? []) as Work[];
      const workTitles = new Map(nextWorks.map((work) => [work.id, work.title]));
      const nextReports = parseCampaignReports((reportRows ?? []).map((row) => ({
        ...row,
        studio_name: activeStudio.name,
        work_title: workTitles.get(row.work_id),
      })));
      const nextArtists = (peopleRows ?? []).filter((person) => nextParticipants.some((participant) => participant.person_id === person.id))
        .map((person) => ({ id: person.id, name: person.display_name }));

      setParticipants(nextParticipants);
      setWorks(nextWorks);
      setReports(nextReports);
      setArtists(nextArtists);
      setSelectedArtistId((current) => nextArtists.some((artist) => artist.id === current) ? current : nextArtists[0]?.id ?? "");
    } catch (loadError) {
      setError(errorMessage(loadError, "No se pudieron cargar las estadísticas de artistas."));
    } finally {
      setLoading(false);
    }
  }, [activeStudio?.id, activeStudio?.name, isCollaborator]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const result = new URLSearchParams(window.location.search).get("youtube");
    if (result === "connected") setYoutubeNotice("Canal de YouTube conectado. Las métricas ya están disponibles.");
    if (result === "error") setYoutubeError("No se pudo completar la conexión. Revisa los permisos y vuelve a intentarlo.");
    if (result) window.history.replaceState({}, "", window.location.pathname);
  }, []);

  useEffect(() => {
    if (isCollaborator || !activeStudio || !selectedArtistId) {
      setYoutubeConnection({ connected: false });
      return;
    }
    const controller = new AbortController();
    setYoutubeLoading(true);
    setYoutubeError(null);
    const query = new URLSearchParams({ studioId: activeStudio.id, personId: selectedArtistId });
    fetch(`/api/artist-metrics/youtube?${query}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json() as YoutubeConnection & { error?: string };
        if (!response.ok) throw new Error(body.error ?? "No se pudieron consultar las métricas de YouTube.");
        setYoutubeConnection(body);
      })
      .catch((fetchError: unknown) => {
        if (!controller.signal.aborted) setYoutubeError(errorMessage(fetchError, "No se pudieron consultar las métricas de YouTube."));
      })
      .finally(() => { if (!controller.signal.aborted) setYoutubeLoading(false); });
    return () => controller.abort();
  }, [activeStudio?.id, isCollaborator, selectedArtistId, youtubeRefresh]);

  useEffect(() => {
    if (!isCollaborator) return;
    const controller = new AbortController();
    setYoutubeLoading(true);
    setYoutubeError(null);
    fetch("/api/artist-metrics/youtube/mine", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const body = await response.json() as { artists?: Omit<PersonalYoutubeArtist, "connection">[]; error?: string };
        if (!response.ok) throw new Error(body.error ?? "No se pudieron cargar tus perfiles.");
        const artists = await Promise.all((body.artists ?? []).map(async (artist) => {
          const query = new URLSearchParams({ studioId: artist.studioId, personId: artist.personId });
          const metricsResponse = await fetch(`/api/artist-metrics/youtube?${query}`, { cache: "no-store", signal: controller.signal });
          const connection = await metricsResponse.json() as YoutubeConnection & { error?: string };
          if (!metricsResponse.ok) throw new Error(connection.error ?? "No se pudieron consultar las métricas.");
          return { ...artist, connection };
        }));
        setPersonalYoutubeArtists(artists);
      })
      .catch((fetchError: unknown) => {
        if (!controller.signal.aborted) setYoutubeError(errorMessage(fetchError, "No se pudieron cargar tus métricas de YouTube."));
      })
      .finally(() => { if (!controller.signal.aborted) setYoutubeLoading(false); });
    return () => controller.abort();
  }, [isCollaborator, youtubeRefresh]);

  async function connectYoutube(studioId = activeStudio?.id, personId = selectedArtistId) {
    if (!studioId || !personId) return;
    setYoutubeBusy(true);
    setYoutubeError(null);
    setYoutubeNotice(null);
    try {
      const response = await fetch("/api/artist-metrics/youtube/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studioId, personId }),
      });
      const body = await response.json() as { url?: string; error?: string };
      if (!response.ok || !body.url) throw new Error(body.error ?? "No se pudo iniciar la conexión.");
      window.location.assign(body.url);
    } catch (connectError) {
      setYoutubeError(errorMessage(connectError, "No se pudo iniciar la conexión con YouTube."));
      setYoutubeBusy(false);
    }
  }

  async function disconnectYoutube(studioId = activeStudio?.id, personId = selectedArtistId) {
    if (!studioId || !personId) return;
    setYoutubeBusy(true);
    setYoutubeError(null);
    try {
      const query = new URLSearchParams({ studioId, personId });
      const response = await fetch(`/api/artist-metrics/youtube?${query}`, { method: "DELETE" });
      const body = await response.json() as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "No se pudo desconectar YouTube.");
      setYoutubeConnection({ connected: false });
      setPersonalYoutubeArtists((current) => current.map((artist) => artist.studioId === studioId && artist.personId === personId ? { ...artist, connection: { connected: false } } : artist));
      setYoutubeNotice("Canal de YouTube desconectado.");
    } catch (disconnectError) {
      setYoutubeError(errorMessage(disconnectError, "No se pudo desconectar YouTube."));
    } finally {
      setYoutubeBusy(false);
    }
  }

  async function selectImportFile(file: File | undefined) {
    setImportRows([]);
    setImportFileName("");
    setImportError(null);
    setImportNotice(null);
    if (!file) return;
    try {
      const parsed = parseCampaignReportCsv(await file.text(), works);
      setImportRows(parsed);
      setImportFileName(file.name);
    } catch (parseError) {
      setImportError(errorMessage(parseError, "No se pudo leer el archivo CSV."));
    }
  }

  async function importCampaignReports() {
    if (!activeStudio || !userId || !canImportReports || importRows.length === 0) return;
    setImporting(true);
    setImportError(null);
    setImportNotice(null);
    try {
      const { error: insertError } = await createClient().from("campaign_reports").insert(
        importRows.map((row) => ({ ...row, studio_id: activeStudio.id, created_by: userId })),
      );
      if (insertError) throw insertError;
      setImportNotice(`Se importaron ${importRows.length} ${importRows.length === 1 ? "reporte" : "reportes"}.`);
      setImportRows([]);
      setImportFileName("");
      if (csvInput.current) csvInput.current.value = "";
      await load();
    } catch (importFailure) {
      setImportError(errorMessage(importFailure, "No se pudieron importar los reportes."));
    } finally {
      setImporting(false);
    }
  }

  const selectedArtist = artists.find((artist) => artist.id === selectedArtistId);
  const selectedWorkIds = useMemo(() => new Set(
    participants.filter((participant) => participant.person_id === selectedArtistId).map((participant) => participant.work_id),
  ), [participants, selectedArtistId]);
  const selectedReports = reports.filter((report) => selectedWorkIds.has(report.workId));
  const artistWorks = works.filter((work) => selectedWorkIds.has(work.id));

  return <div className="content artist-analytics-page">
    <div className="welcome-row">
      <div><p className="eyebrow">{isCollaborator ? "TUS ESTADÍSTICAS" : "ANÁLISIS DEL ESTUDIO"}</p><h1>Métricas<span className="period">.</span></h1>
        <p className="subheading">{isCollaborator ? "Tus perfiles, plataformas y métricas privadas." : "Selecciona un artista para consultar las métricas de sus obras y conexiones."}</p></div>
      <button className="secondary-button" type="button" onClick={() => void load()} disabled={loading}>Actualizar métricas</button>
    </div>

    {error && <section className="dashboard-state" role="alert"><p>{error}</p><button className="secondary-button" type="button" onClick={() => void load()}>Reintentar</button></section>}
    {loading && <LoadingState label="Cargando métricas…" rows={3} />}
    {!loading && !error && !isCollaborator && artists.length === 0 && <section className="personal-empty">
      <span className="module-icon" aria-hidden="true">♫</span><h2>Aún no hay artistas con métricas</h2>
      <p>Asocia artistas a sus obras. Cuando conectemos sus plataformas, sus estadísticas aparecerán aquí.</p>
    </section>}
    {!loading && !error && artists.length > 0 && <div className={`artist-analytics-layout ${isCollaborator ? "artist-analytics-layout-personal" : ""}`}>
      {!isCollaborator && <aside className="artist-picker" aria-label="Artistas del estudio">
        <h2>Artistas del estudio</h2>
        {artists.map((artist) => <button key={artist.id} type="button" className={artist.id === selectedArtistId ? "selected" : ""} onClick={() => setSelectedArtistId(artist.id)}>{artist.name}<span>›</span></button>)}
      </aside>}
      <div className="artist-analytics-content">
        {selectedArtist && <section className="artist-metrics-card">
          <div className="section-heading"><div><h2>{selectedArtist.name}</h2><p>{artistWorks.length} {artistWorks.length === 1 ? "obra vinculada" : "obras vinculadas"} · {selectedReports.length} reportes disponibles</p></div></div>
          {selectedReports.length > 0
            ? <ArtistMetrics reports={selectedReports} />
            : <p className="personal-muted">Todavía no hay métricas conectadas para este artista.</p>}
        </section>}
        {isCollaborator && <section className="youtube-metrics-panel" aria-label="Tus métricas de YouTube">
          <div className="section-heading"><div><h2>YouTube Analytics</h2><p>Conecta tu canal para consultar las métricas reales de tus perfiles.</p></div></div>
          {youtubeLoading && <p className="personal-muted">Consultando tus canales…</p>}
          {youtubeError && <p className="form-error" role="alert">{youtubeError}</p>}
          {youtubeNotice && <p className="form-success" role="status">{youtubeNotice}</p>}
          {personalYoutubeArtists.map((artist) => <article className="youtube-personal-account" key={`${artist.studioId}:${artist.personId}`}>
            <div><b>{artist.artistName}</b><small>{artist.studioName}</small></div>
            {artist.connection.connected
              ? <button className="secondary-button" type="button" disabled={youtubeBusy} onClick={() => void disconnectYoutube(artist.studioId, artist.personId)}>Desconectar</button>
              : artist.connection.configured === false
                ? <span className="artist-connection-state">Requiere configuración</span>
                : <button className="primary-button" type="button" disabled={youtubeBusy || youtubeLoading} onClick={() => void connectYoutube(artist.studioId, artist.personId)}>Conectar YouTube</button>}
            {artist.connection.connected && <>
              <p className="youtube-channel-label">{artist.connection.accountName} - {artist.connection.metrics.startDate} a {artist.connection.metrics.endDate}</p>
              <div className="artist-metric-grid">{[["Vistas", artist.connection.metrics.views], ["Minutos vistos", artist.connection.metrics.watchMinutes], ["Suscriptores nuevos", artist.connection.metrics.subscribersGained], ["Me gusta", artist.connection.metrics.likes], ["Compartidos", artist.connection.metrics.shares]].map(([label, value]) => <div key={label}><small>{label}</small><strong>{numberLabel(Number(value))}</strong></div>)}</div>
            </>}
            {!artist.connection.connected && artist.connection.configured === false && (
              <p className="personal-muted">La integración OAuth de YouTube aún no está configurada en el servidor.</p>
            )}
          </article>)}
          {!youtubeLoading && personalYoutubeArtists.length === 0 && !youtubeError && <p className="personal-muted">No hay perfiles de artista vinculados a esta cuenta todavía.</p>}
        </section>}
        {!isCollaborator && selectedArtist && activeStudio && <section className="youtube-metrics-panel" aria-label="Métricas de YouTube">
          <div className="section-heading"><div><h2>YouTube Analytics</h2><p>Datos privados del canal conectado por el artista.</p></div>
            {youtubeConnection.connected
              ? canImportReports
                ? <button className="secondary-button" type="button" disabled={youtubeBusy} onClick={() => void disconnectYoutube()}>{youtubeBusy ? "Desconectando…" : "Desconectar"}</button>
                : <span className="artist-connection-state">Conectado</span>
              : youtubeConnection.configured === false
                ? <span className="artist-connection-state">{youtubeConnection.reason === "migration_pending" ? "Tabla pendiente" : "Requiere configuración"}</span>
              : canImportReports
                ? <button className="primary-button" type="button" disabled={youtubeBusy || youtubeLoading} onClick={() => void connectYoutube()}>{youtubeBusy ? "Conectando…" : "Conectar YouTube"}</button>
                : <span className="artist-connection-state">Solo roles de gestión pueden conectar</span>}
          </div>
          {youtubeLoading && <p className="personal-muted">Consultando datos del canal…</p>}
          {youtubeError && <p className="form-error" role="alert">{youtubeError}</p>}
          {youtubeNotice && <p className="form-success" role="status">{youtubeNotice}</p>}
          {youtubeConnection.connected && <>
            <p className="youtube-channel-label">{youtubeConnection.accountName} - {youtubeConnection.metrics.startDate} a {youtubeConnection.metrics.endDate}</p>
            <div className="artist-metric-grid">
              {[["Vistas", youtubeConnection.metrics.views], ["Minutos vistos", youtubeConnection.metrics.watchMinutes], ["Suscriptores nuevos", youtubeConnection.metrics.subscribersGained], ["Me gusta", youtubeConnection.metrics.likes], ["Compartidos", youtubeConnection.metrics.shares]].map(([label, value]) => <div key={label}><small>{label}</small><strong>{numberLabel(Number(value))}</strong></div>)}
            </div>
          </>}
          {!youtubeConnection.connected && !youtubeLoading && !youtubeError && (
            youtubeConnection.configured === false
              ? <p className="personal-muted">{youtubeConnection.reason === "migration_pending"
                ? "Falta aplicar la migración artist_platform_connections en Supabase para guardar conexiones de YouTube."
                : "Configura GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, YOUTUBE_ANALYTICS_REDIRECT_URI y ARTIST_METRICS_ENCRYPTION_KEY en el servidor para habilitar esta conexión."}</p>
              : <p className="personal-muted">Conecta el canal del artista para consultar sus datos reales de los últimos 28 días.</p>
          )}
        </section>}
        <section className="artist-connections-card">
          <div className="section-heading"><div><h2>Conexiones de plataformas</h2><p>Disponibilidad de métricas oficiales y alternativas de importación.</p></div></div>
          <div className="artist-platform-list">{platforms.map((platform) => {
            const youtubeUnconfigured = isCollaborator
              ? personalYoutubeArtists.some((artist) => artist.connection.configured === false)
              : !youtubeConnection.connected && youtubeConnection.configured === false;
            const status = platform.name === "YouTube" && youtubeUnconfigured
              ? "Requiere configuración del servidor"
              : platform.status;
            return <article key={platform.name}>
              <div><b>{platform.name}</b><small>{platform.description}</small></div>
              <span className="artist-connection-state">{status}</span>
            </article>;
          })}</div>
          <p className="campaign-data-note">YouTube Analytics consulta métricas reales tras autorizar el canal. Las demás plataformas requieren credenciales y permisos propios; puedes importar sus reportes mientras tanto.</p>
          {canImportReports && <div className="campaign-import">
            <div><h3>Importar reportes de plataformas</h3><p>Sube un CSV con las métricas exportadas. Las filas se vinculan a las obras por su título exacto.</p></div>
            <a className="secondary-button" href={`data:text/csv;charset=utf-8,${encodeURIComponent(campaignReportCsvTemplate)}`} download="legalmusic-reportes-metricas.csv">Descargar plantilla CSV</a>
            <label className="campaign-import-file">Seleccionar CSV
              <input ref={csvInput} type="file" accept=".csv,text/csv" onChange={(event) => void selectImportFile(event.target.files?.[0])} />
            </label>
            {importFileName && <p className="campaign-import-summary">{importFileName} · {importRows.length} {importRows.length === 1 ? "reporte listo" : "reportes listos"}</p>}
            {importRows.length > 0 && <button className="primary-button" type="button" disabled={importing} onClick={() => void importCampaignReports()}>{importing ? "Importando…" : `Importar ${importRows.length} reportes`}</button>}
            {importError && <p className="form-error" role="alert">{importError}</p>}
            {importNotice && <p className="form-success" role="status">{importNotice}</p>}
            <small className="campaign-import-help">CSV máximo 2 MB y 500 filas. Columnas requeridas: work_title, platform, campaign_name, period_start y period_end. Las métricas sin valor quedan en 0.</small>
          </div>}
        </section>
      </div>
    </div>}
  </div>;
}
