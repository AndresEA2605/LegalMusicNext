"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { formatDate, formatMoney } from "../lib/formatting";
import { parseCampaignReports, type CampaignReport } from "../lib/campaign-analytics-data";
import { useStudio } from "./studio-context";
import { LoadingState } from "./loading-state";

type Artist = { id: string; name: string };
type Participant = { person_id: string; work_id: string };
type Work = { id: string; title: string };

const platforms = [
  { name: "Spotify", description: "Spotify for Artists: audiencia, reproducciones y lanzamientos." },
  { name: "Instagram / Facebook", description: "Meta Insights para alcance, interacción y campañas." },
  { name: "TikTok", description: "Estadísticas de videos y campañas musicales." },
  { name: "YouTube", description: "YouTube Analytics para vistas, audiencia e ingresos." },
  { name: "Apple Music", description: "Apple Music for Artists: escuchas, Shazam y audiencia." },
  { name: "Otras plataformas", description: "Deezer, Amazon Music, SoundCloud y otras fuentes." },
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
  const { activeStudio, accountType } = useStudio();
  const isCollaborator = accountType === "collaborator";
  const [artists, setArtists] = useState<Artist[]>([]);
  const [selectedArtistId, setSelectedArtistId] = useState("");
  const [reports, setReports] = useState<CampaignReport[]>([]);
  const [works, setWorks] = useState<Work[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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
    {!loading && !error && artists.length > 0 && <div className="artist-analytics-layout">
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
        <section className="artist-connections-card">
          <div className="section-heading"><div><h2>Conexiones de plataformas</h2><p>Conecta cada cuenta oficial para sincronizar las estadísticas disponibles.</p></div></div>
          <div className="artist-platform-list">{platforms.map((platform) => <article key={platform.name}>
            <div><b>{platform.name}</b><small>{platform.description}</small></div>
            <span className="artist-connection-state">Integración pendiente</span>
          </article>)}</div>
          <p className="campaign-data-note">Estas conexiones aún no están activas. Cada proveedor exige una integración OAuth/API propia, credenciales de desarrollador y permisos de acceso a estadísticas. No hay sincronización automática disponible todavía.</p>
        </section>
      </div>
    </div>}
  </div>;
}
