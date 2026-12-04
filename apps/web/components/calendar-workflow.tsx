"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { parsePersonalDashboard } from "../lib/personal-dashboard-data";
import { useStudio } from "./studio-context";
import { LoadingState } from "./loading-state";

type CalendarEvent = {
  id: string;
  name: string;
  eventDate: string;
  showTime: string | null;
  soundcheckTime: string | null;
  venue: string | null;
  status: string;
  studioName: string | null;
};

const weekdayNames = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function monthDays(month: Date) {
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1);
  const gridStart = new Date(firstDay.getFullYear(), firstDay.getMonth(), -firstDay.getDay() + 1);
  return Array.from({ length: 42 }, (_, index) => new Date(
    gridStart.getFullYear(),
    gridStart.getMonth(),
    gridStart.getDate() + index,
  ));
}

function timeLabel(value: string | null) {
  return value ? value.slice(0, 5) : null;
}

function eventTimes(event: CalendarEvent) {
  const times: { label: string; time: string }[] = [];
  const soundcheck = timeLabel(event.soundcheckTime);
  const show = timeLabel(event.showTime);
  if (soundcheck) times.push({ label: "Prueba", time: soundcheck });
  if (show) times.push({ label: "Show", time: show });
  return times;
}

function statusLabel(status: string) {
  if (status === "completed") return "Realizado";
  if (status === "cancelled") return "Cancelado";
  if (status === "draft") return "Borrador";
  return "Programado";
}

export function CalendarWorkflow() {
  const { activeStudio, accountType } = useStudio();
  const isCollaborator = accountType === "collaborator";
  const [viewMonth, setViewMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selectedDate, setSelectedDate] = useState(() => dateKey(new Date()));
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);
  const personalEvents = useRef<CalendarEvent[] | null>(null);

  const days = useMemo(() => monthDays(viewMonth), [viewMonth]);
  const rangeStart = dateKey(days[0]);
  const rangeEnd = dateKey(days[days.length - 1]);
  const loadEvents = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      if (isCollaborator) {
        if (!personalEvents.current) {
          const { data, error: queryError } = await supabase.rpc("get_personal_dashboard");
          if (queryError) throw queryError;
          const personal = parsePersonalDashboard(data);
          personalEvents.current = personal.events.map((event, index) => ({
            id: `${event.studioName}:${event.eventDate}:${event.name}:${index}`,
            name: event.name,
            eventDate: event.eventDate,
            showTime: event.showTime,
            soundcheckTime: null,
            venue: event.venue,
            status: "scheduled",
            studioName: event.studioName,
          }));
        }
        if (request !== requestId.current) return;
        setEvents(personalEvents.current
          .filter((event) => event.eventDate >= rangeStart && event.eventDate <= rangeEnd));
        return;
      }

      if (!activeStudio) {
        if (request !== requestId.current) return;
        setEvents([]);
        return;
      }
      const pageSize = 500;
      let offset = 0;
      let rows: {
        id: string;
        name: string;
        venue: string | null;
        event_date: string;
        soundcheck_time: string | null;
        show_time: string | null;
        status: string;
      }[] = [];
      while (true) {
        const { data, error: queryError } = await supabase.from("events")
          .select("id, name, venue, event_date, soundcheck_time, show_time, status")
          .eq("studio_id", activeStudio.id)
          .gte("event_date", rangeStart)
          .lte("event_date", rangeEnd)
          .order("event_date")
          .order("show_time", { ascending: true, nullsFirst: false })
          .range(offset, offset + pageSize - 1);
        if (queryError) throw queryError;
        rows = rows.concat(data ?? []);
        if ((data ?? []).length < pageSize) break;
        offset += pageSize;
      }
      if (request !== requestId.current) return;
      setEvents(rows.map((event) => ({
        id: event.id,
        name: event.name,
        eventDate: event.event_date,
        showTime: event.show_time,
        soundcheckTime: event.soundcheck_time,
        venue: event.venue,
        status: event.status,
        studioName: null,
      })));
    } catch (loadError) {
      if (request !== requestId.current) return;
      setError(errorMessage(loadError, "No se pudieron cargar los eventos del calendario."));
      setEvents([]);
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [activeStudio?.id, isCollaborator, rangeEnd, rangeStart]);

  useEffect(() => {
    void loadEvents();
    return () => { requestId.current += 1; };
  }, [loadEvents]);

  const eventsByDate = useMemo(() => {
    const grouped = new Map<string, CalendarEvent[]>();
    for (const event of events) grouped.set(event.eventDate, [...(grouped.get(event.eventDate) ?? []), event]);
    return grouped;
  }, [events]);
  const selectedEvents = eventsByDate.get(selectedDate) ?? [];
  const rawMonthLabel = new Intl.DateTimeFormat("es-CO", { month: "long", year: "numeric" }).format(viewMonth);
  const monthLabel = rawMonthLabel.charAt(0).toUpperCase() + rawMonthLabel.slice(1);
  const selectedDateLabel = new Intl.DateTimeFormat("es-CO", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).format(new Date(`${selectedDate}T12:00:00`));
  const today = dateKey(new Date());

  function changeMonth(offset: number) {
    const nextMonth = new Date(viewMonth.getFullYear(), viewMonth.getMonth() + offset, 1);
    setViewMonth(nextMonth);
    setSelectedDate(dateKey(nextMonth));
  }

  function goToToday() {
    const now = new Date();
    setViewMonth(new Date(now.getFullYear(), now.getMonth(), 1));
    setSelectedDate(dateKey(now));
  }

  return <div className="content calendar-page">
    <div className="welcome-row">
      <div><p className="eyebrow">AGENDA DEL ESTUDIO</p><h1>Calendario<span className="period">.</span></h1>
        <p className="subheading">Eventos, horarios y fechas importantes en un solo lugar.</p></div>
      <Link className="secondary-button calendar-manage-link" href="/events">Gestionar eventos ↗</Link>
    </div>

    {error && <section className="dashboard-state" role="alert"><p>{error}</p><button className="secondary-button" type="button" onClick={() => void loadEvents()}>Reintentar</button></section>}
    {loading && <LoadingState label="Cargando calendario…" rows={4} />}
    {!loading && !error && <div className="calendar-layout">
      <section className="calendar-month-card" aria-label="Calendario mensual">
        <div className="calendar-toolbar">
          <div className="calendar-month-title"><h2>{monthLabel}</h2><span>{events.length} {events.length === 1 ? "evento" : "eventos"}</span></div>
          <div className="calendar-controls">
            <button type="button" className="secondary-button calendar-today" onClick={goToToday}>Hoy</button>
            <button type="button" className="calendar-arrow" aria-label="Mes anterior" onClick={() => changeMonth(-1)}>‹</button>
            <button type="button" className="calendar-arrow" aria-label="Mes siguiente" onClick={() => changeMonth(1)}>›</button>
          </div>
        </div>
        <div className="calendar-grid" role="grid" aria-label={monthLabel}>
          {weekdayNames.map((day) => <div className="calendar-weekday" role="columnheader" key={day}>{day}</div>)}
          {days.map((day) => {
            const key = dateKey(day);
            const dayEvents = eventsByDate.get(key) ?? [];
            const inMonth = day.getMonth() === viewMonth.getMonth();
            return <button
              type="button"
              role="gridcell"
              aria-pressed={key === selectedDate}
              aria-label={`${new Intl.DateTimeFormat("es-CO", { dateStyle: "full" }).format(day)}${dayEvents.length ? `, ${dayEvents.length} ${dayEvents.length === 1 ? "evento" : "eventos"}` : ""}`}
              className={`calendar-day${inMonth ? "" : " calendar-day-outside"}${key === today ? " calendar-day-today" : ""}${key === selectedDate ? " calendar-day-selected" : ""}`}
              key={key}
              onClick={() => {
                if (!inMonth) setViewMonth(new Date(day.getFullYear(), day.getMonth(), 1));
                setSelectedDate(key);
              }}
            >
              <span className="calendar-day-number">{day.getDate()}</span>
              <span className="calendar-day-markers">
                {dayEvents.slice(0, 2).map((event) => <span className={`calendar-marker calendar-marker-${event.status}`} key={event.id}>
                  {eventTimes(event)[0]?.time && <time>{eventTimes(event)[0].time}</time>}
                  <span>{event.name}</span>
                </span>)}
                {dayEvents.length > 2 && <span className="calendar-more">+{dayEvents.length - 2} más</span>}
              </span>
              {dayEvents.length > 0 && <span className="calendar-mobile-dots" aria-hidden="true">{dayEvents.length > 3 ? "•••" : "•".repeat(dayEvents.length)}</span>}
            </button>;
          })}
        </div>
        <div className="calendar-legend" aria-label="Leyenda">
          <span><i className="calendar-legend-dot" /> Programado</span>
          <span><i className="calendar-legend-dot calendar-legend-draft" /> Borrador</span>
          <span><i className="calendar-legend-dot calendar-legend-cancelled" /> Cancelado</span>
        </div>
      </section>

      <aside className="calendar-day-panel" aria-live="polite">
        <p className="eyebrow">AGENDA DEL DÍA</p>
        <h2>{selectedDateLabel.charAt(0).toUpperCase() + selectedDateLabel.slice(1)}</h2>
        {selectedEvents.length === 0
          ? <div className="calendar-empty-day"><span aria-hidden="true">◷</span><p>No tienes eventos para este día.</p><Link href="/events">Agregar o revisar eventos ↗</Link></div>
          : <ul className="calendar-event-list">{selectedEvents.map((event) => <li className={`calendar-event-detail calendar-marker-${event.status}`} key={event.id}>
            <div className="calendar-event-detail-heading"><b>{event.name}</b><span>{statusLabel(event.status)}</span></div>
            {event.studioName && <small>{event.studioName}</small>}
            {eventTimes(event).length > 0
              ? <div className="calendar-event-times">{eventTimes(event).map((item) => <span key={item.label}><b>{item.time}</b> {item.label}</span>)}
                {!isCollaborator && event.showTime && <span className="calendar-event-timezone">Hora local</span>}</div>
              : <small>Hora por confirmar</small>}
            {event.venue && <small className="calendar-event-venue">⌖ {event.venue}</small>}
          </li>)}</ul>}
        {selectedEvents.length > 0 && <Link className="calendar-all-events" href="/events">Ver todos los eventos ↗</Link>}
      </aside>
    </div>}
  </div>;
}
