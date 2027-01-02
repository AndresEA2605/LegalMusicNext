"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { errorMessage } from "../lib/error-message";
import { formatMoney } from "../lib/formatting";
import { parsePersonalDashboard, parsePersonalEvents } from "../lib/personal-dashboard-data";
import { useStudio } from "./studio-context";
import { LoadingState } from "./loading-state";

type CalendarItemKind = "event" | "receivable" | "payable" | "release" | "task";
type CalendarFilter = "all" | "events" | "finance" | "releases";

type CalendarItem = {
  id: string;
  kind: CalendarItemKind;
  title: string;
  date: string;
  showTime: string | null;
  soundcheckTime: string | null;
  venue: string | null;
  status: string;
  studioName: string | null;
  subtitle: string | null;
  amountLabel: string | null;
  href: string;
};

const weekdayNames = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

function dateKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function monthDays(month: Date) {
  const firstDay = new Date(month.getFullYear(), month.getMonth(), 1);
  const gridStart = new Date(firstDay.getFullYear(), firstDay.getMonth(), -firstDay.getDay() + 1);
  return Array.from(
    { length: 42 },
    (_, index) => new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + index),
  );
}

function timeLabel(value: string | null) {
  return value ? value.slice(0, 5) : null;
}

function eventTimes(item: CalendarItem) {
  const times: { label: string; time: string }[] = [];
  const show = timeLabel(item.showTime);
  const soundcheck = timeLabel(item.soundcheckTime);
  if (show) times.push({ label: "Show", time: show });
  if (soundcheck) times.push({ label: "Prueba", time: soundcheck });
  return times;
}

function kindShortLabel(kind: CalendarItemKind) {
  if (kind === "receivable") return "Cobro";
  if (kind === "payable") return "Pago";
  if (kind === "release") return "Estreno";
  if (kind === "task") return "Tarea";
  return "Evento";
}

function statusLabel(item: CalendarItem) {
  if (item.kind === "receivable") {
    if (item.status === "paid") return "Pagada";
    if (item.status === "overdue") return "Vencida";
    return "Por cobrar";
  }
  if (item.kind === "payable") {
    if (item.status === "paid") return "Pagada";
    if (item.status === "overdue") return "Vencida";
    return "Por pagar";
  }
  if (item.kind === "release") return "Lanzamiento";
  if (item.kind === "task") {
    if (item.status === "in_progress") return "En curso";
    if (item.status === "blocked") return "Bloqueada";
    return "Pendiente";
  }
  if (item.status === "completed") return "Realizado";
  if (item.status === "cancelled") return "Cancelado";
  if (item.status === "draft") return "Borrador";
  return "Programado";
}

function markerToneClass(item: CalendarItem) {
  if (item.kind === "event") return `calendar-marker-${item.status}`;
  if (item.kind === "receivable")
    return item.status === "overdue" ? "calendar-marker-cancelled" : "calendar-marker-finance";
  if (item.kind === "payable")
    return item.status === "overdue" ? "calendar-marker-cancelled" : "calendar-marker-payable";
  if (item.kind === "release") return "calendar-marker-release";
  return item.status === "blocked" ? "calendar-marker-cancelled" : "calendar-marker-draft";
}

export function CalendarWorkflow() {
  const { activeStudio, accountType } = useStudio();
  const isCollaborator = accountType === "collaborator";
  const [viewMonth, setViewMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [selectedDate, setSelectedDate] = useState(() => dateKey(new Date()));
  const [filter, setFilter] = useState<CalendarFilter>("all");
  const [items, setItems] = useState<CalendarItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const days = useMemo(() => monthDays(viewMonth), [viewMonth]);
  const rangeStart = dateKey(days[0]);
  const rangeEnd = dateKey(days[days.length - 1]);
  const today = dateKey(new Date());

  const loadCalendar = useCallback(async () => {
    const request = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const supabase = createClient();
      if (isCollaborator) {
        const [dashboardRes, eventsRes] = await Promise.all([
          supabase.rpc("get_personal_dashboard"),
          supabase.rpc("get_personal_events"),
        ]);
        if (dashboardRes.error) throw dashboardRes.error;
        if (eventsRes.error) throw eventsRes.error;
        const personal = parsePersonalDashboard(dashboardRes.data);
        const personalEvents = parsePersonalEvents(eventsRes.data);
        const mapped: CalendarItem[] = [
          ...personalEvents
            .filter((event) => event.eventDate >= rangeStart && event.eventDate <= rangeEnd)
            .map((event) => {
              const contactInfo = event.contact
                ? `Contacto: ${event.contact.displayName}${event.contact.phone ? ` (${event.contact.phone})` : ""}`
                : event.studioContact.phone
                  ? `Estudio: ${event.studioContact.phone}`
                  : null;
              return {
                id: `ev-${event.studioId}:${event.id}`,
                kind: "event" as const,
                title: event.name,
                date: event.eventDate,
                showTime: event.showTime,
                soundcheckTime: event.soundcheckTime,
                venue: event.venue,
                status: event.status,
                studioName: event.studioName,
                subtitle: contactInfo,
                amountLabel: null,
                href: "/my-events",
              };
            }),
          ...personal.payments
            .filter((payment) => payment.dueDate >= rangeStart && payment.dueDate <= rangeEnd)
            .map((payment, index) => ({
              id: `pay-${payment.studioName}:${payment.dueDate}:${payment.concept}:${index}`,
              kind: "receivable" as const,
              title: `${payment.concept} (${payment.contractTitle})`,
              date: payment.dueDate,
              showTime: null,
              soundcheckTime: null,
              venue: null,
              status: payment.status,
              studioName: payment.studioName,
              subtitle: "Pago asociado",
              amountLabel: formatMoney(payment.amountMinor, payment.currency),
              href: "/my-payments",
            })),
        ];
        if (request !== requestId.current) return;
        setItems(mapped);
        return;
      }

      if (!activeStudio) {
        if (request !== requestId.current) return;
        setItems([]);
        return;
      }

      const [eventsRes, paymentsRes, payablesRes, worksRes, tasksRes] = await Promise.all([
        supabase
          .from("events")
          .select("id, name, venue, event_date, soundcheck_time, show_time, status")
          .eq("studio_id", activeStudio.id)
          .gte("event_date", rangeStart)
          .lte("event_date", rangeEnd)
          .order("event_date")
          .order("show_time", { ascending: true, nullsFirst: false })
          .limit(500),
        supabase
          .from("payments")
          .select("id, concept, amount_minor, currency, due_date, status, contracts(title)")
          .eq("studio_id", activeStudio.id)
          .in("status", ["pending", "overdue"])
          .gte("due_date", rangeStart)
          .lte("due_date", rangeEnd)
          .order("due_date")
          .limit(300),
        supabase
          .from("accounts_payable")
          .select("id, payee, concept, amount_minor, currency, due_date, status")
          .eq("studio_id", activeStudio.id)
          .eq("status", "pending")
          .gte("due_date", rangeStart)
          .lte("due_date", rangeEnd)
          .order("due_date")
          .limit(300),
        supabase
          .from("works")
          .select("id, title, release_date, work_type, status")
          .eq("studio_id", activeStudio.id)
          .not("release_date", "is", null)
          .gte("release_date", rangeStart)
          .lte("release_date", rangeEnd)
          .order("release_date")
          .limit(200),
        supabase
          .from("work_prelaunch_tasks")
          .select("id, work_id, title, due_date, status, responsible, works(title)")
          .eq("studio_id", activeStudio.id)
          .in("status", ["pending", "in_progress", "blocked"])
          .not("due_date", "is", null)
          .gte("due_date", rangeStart)
          .lte("due_date", rangeEnd)
          .order("due_date")
          .limit(300),
      ]);

      if (eventsRes.error) throw eventsRes.error;
      if (request !== requestId.current) return;

      const combined: CalendarItem[] = (eventsRes.data ?? []).map((event) => ({
        id: `ev-${event.id}`,
        kind: "event",
        title: event.name,
        date: event.event_date,
        showTime: event.show_time,
        soundcheckTime: event.soundcheck_time,
        venue: event.venue,
        status: event.status,
        studioName: null,
        subtitle: null,
        amountLabel: null,
        href: "/events",
      }));

      if (!paymentsRes.error && paymentsRes.data) {
        for (const payment of paymentsRes.data) {
          const contractRel = Array.isArray(payment.contracts) ? payment.contracts[0] : payment.contracts;
          const isOverdue = payment.status === "overdue" || payment.due_date < today;
          combined.push({
            id: `rec-${payment.id}`,
            kind: "receivable",
            title: payment.concept,
            date: payment.due_date,
            showTime: null,
            soundcheckTime: null,
            venue: null,
            status: isOverdue ? "overdue" : "pending",
            studioName: null,
            subtitle: contractRel?.title ? `Contrato: ${contractRel.title}` : "Cuota por cobrar",
            amountLabel: formatMoney(Number(payment.amount_minor), payment.currency),
            href: "/contracts",
          });
        }
      }

      if (!payablesRes.error && payablesRes.data) {
        for (const payable of payablesRes.data) {
          const isOverdue = payable.due_date < today;
          combined.push({
            id: `pay-${payable.id}`,
            kind: "payable",
            title: `${payable.payee} · ${payable.concept}`,
            date: payable.due_date,
            showTime: null,
            soundcheckTime: null,
            venue: null,
            status: isOverdue ? "overdue" : "pending",
            studioName: null,
            subtitle: "Cuenta por pagar",
            amountLabel: formatMoney(Number(payable.amount_minor), payable.currency),
            href: "/",
          });
        }
      }

      if (!worksRes.error && worksRes.data) {
        for (const work of worksRes.data) {
          if (!work.release_date) continue;
          combined.push({
            id: `rel-${work.id}`,
            kind: "release",
            title: work.title,
            date: work.release_date,
            showTime: null,
            soundcheckTime: null,
            venue: null,
            status: work.status,
            studioName: null,
            subtitle: work.work_type ? `Lanzamiento · ${work.work_type}` : "Fecha de lanzamiento",
            amountLabel: null,
            href: `/prelaunch/${work.id}`,
          });
        }
      }

      if (!tasksRes.error && tasksRes.data) {
        for (const task of tasksRes.data) {
          if (!task.due_date) continue;
          const workRel = Array.isArray(task.works) ? task.works[0] : task.works;
          combined.push({
            id: `task-${task.id}`,
            kind: "task",
            title: task.title,
            date: task.due_date,
            showTime: null,
            soundcheckTime: null,
            venue: null,
            status: task.status,
            studioName: null,
            subtitle:
              [workRel?.title ? `Obra: ${workRel.title}` : null, task.responsible ? `Resp.: ${task.responsible}` : null]
                .filter(Boolean)
                .join(" · ") || "Tarea de lanzamiento",
            amountLabel: null,
            href: `/prelaunch/${task.work_id}`,
          });
        }
      }

      setItems(combined);
    } catch (loadError) {
      if (request !== requestId.current) return;
      setError(errorMessage(loadError, "No se pudieron cargar los eventos del calendario."));
      setItems([]);
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, [activeStudio?.id, isCollaborator, rangeEnd, rangeStart, today]);

  useEffect(() => {
    void loadCalendar();
    return () => {
      requestId.current += 1;
    };
  }, [loadCalendar]);

  const filteredItems = useMemo(
    () =>
      items.filter((item) => {
        if (filter === "events") return item.kind === "event";
        if (filter === "finance") return item.kind === "receivable" || item.kind === "payable";
        if (filter === "releases") return item.kind === "release" || item.kind === "task";
        return true;
      }),
    [items, filter],
  );

  const itemsByDate = useMemo(() => {
    const grouped = new Map<string, CalendarItem[]>();
    for (const item of filteredItems) {
      grouped.set(item.date, [...(grouped.get(item.date) ?? []), item]);
    }
    return grouped;
  }, [filteredItems]);

  const selectedItems = itemsByDate.get(selectedDate) ?? [];
  const rawMonthLabel = new Intl.DateTimeFormat("es-CO", { month: "long", year: "numeric" }).format(viewMonth);
  const monthLabel = rawMonthLabel.charAt(0).toUpperCase() + rawMonthLabel.slice(1);
  const selectedDateLabel = new Intl.DateTimeFormat("es-CO", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(`${selectedDate}T12:00:00`));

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

  return (
    <div className="content calendar-page">
      <div className="welcome-row">
        <div>
          <p className="eyebrow">AGENDA DEL ESTUDIO</p>
          <h1>
            Calendario<span className="period">.</span>
          </h1>
          <p className="subheading">Eventos, vencimientos de cobros/pagos, lanzamientos y tareas en un solo lugar.</p>
        </div>
        <Link className="secondary-button calendar-manage-link" href={isCollaborator ? "/my-events" : "/events"}>
          Gestionar eventos ↗
        </Link>
      </div>

      {error && (
        <section className="dashboard-state" role="alert">
          <p>{error}</p>
          <button className="secondary-button" type="button" onClick={() => void loadCalendar()}>
            Reintentar
          </button>
        </section>
      )}
      {loading && <LoadingState label="Cargando calendario…" rows={4} />}
      {!loading && !error && (
        <div className="calendar-layout">
          <section className="calendar-month-card" aria-label="Calendario mensual">
            <div className="calendar-toolbar">
              <div className="calendar-month-title">
                <h2>{monthLabel}</h2>
                <span>
                  {filteredItems.length} {filteredItems.length === 1 ? "actividad" : "actividades"}
                </span>
              </div>
              <div className="calendar-filter-pills" role="group" aria-label="Filtrar calendario">
                {(
                  [
                    ["all", "Todo"],
                    ["events", "Eventos"],
                    ["finance", "Cobros y pagos"],
                    ...(!isCollaborator ? ([["releases", "Lanzamientos"]] as const) : []),
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    className={`calendar-filter-pill ${filter === value ? "is-active" : ""}`}
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="calendar-controls">
                <button type="button" className="secondary-button calendar-today" onClick={goToToday}>
                  Hoy
                </button>
                <button
                  type="button"
                  className="calendar-arrow"
                  aria-label="Mes anterior"
                  onClick={() => changeMonth(-1)}
                >
                  ‹
                </button>
                <button
                  type="button"
                  className="calendar-arrow"
                  aria-label="Mes siguiente"
                  onClick={() => changeMonth(1)}
                >
                  ›
                </button>
              </div>
            </div>
            <div className="calendar-grid" role="grid" aria-label={monthLabel}>
              {weekdayNames.map((day) => (
                <div className="calendar-weekday" role="columnheader" key={day}>
                  {day}
                </div>
              ))}
              {days.map((day) => {
                const key = dateKey(day);
                const dayItems = itemsByDate.get(key) ?? [];
                const inMonth = day.getMonth() === viewMonth.getMonth();
                return (
                  <button
                    type="button"
                    role="gridcell"
                    aria-selected={key === selectedDate}
                    aria-label={`${new Intl.DateTimeFormat("es-CO", { dateStyle: "full" }).format(day)}${dayItems.length ? `, ${dayItems.length} ${dayItems.length === 1 ? "actividad" : "actividades"}` : ""}`}
                    className={`calendar-day${inMonth ? "" : " calendar-day-outside"}${key === today ? " calendar-day-today" : ""}${key === selectedDate ? " calendar-day-selected" : ""}`}
                    key={key}
                    onClick={() => {
                      if (!inMonth) setViewMonth(new Date(day.getFullYear(), day.getMonth(), 1));
                      setSelectedDate(key);
                    }}
                  >
                    <span className="calendar-day-number">{day.getDate()}</span>
                    <span className="calendar-day-markers">
                      {dayItems.slice(0, 3).map((item) => {
                        const primaryTime = eventTimes(item)[0]?.time ?? null;
                        const metaText = primaryTime
                          ? `${primaryTime} · ${kindShortLabel(item.kind)}`
                          : kindShortLabel(item.kind);
                        const tooltip = [metaText, item.title, item.amountLabel, item.venue]
                          .filter(Boolean)
                          .join(" — ");
                        return (
                          <span className={`calendar-marker ${markerToneClass(item)}`} key={item.id} title={tooltip}>
                            <span className="calendar-marker-meta">{metaText}</span>
                            <span className="calendar-marker-title">{item.title}</span>
                          </span>
                        );
                      })}
                      {dayItems.length > 3 && <span className="calendar-more">+{dayItems.length - 3} más</span>}
                    </span>
                    {dayItems.length > 0 && (
                      <span className="calendar-mobile-dots" aria-hidden="true">
                        {dayItems.length > 3 ? "•••" : "•".repeat(dayItems.length)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <div className="calendar-legend" aria-label="Leyenda">
              <span>
                <i className="calendar-legend-dot" /> Evento
              </span>
              <span>
                <i className="calendar-legend-dot calendar-legend-finance" /> Cobro / Pago
              </span>
              <span>
                <i className="calendar-legend-dot calendar-legend-release" /> Estreno
              </span>
              <span>
                <i className="calendar-legend-dot calendar-legend-draft" /> Borrador / Tarea
              </span>
              <span>
                <i className="calendar-legend-dot calendar-legend-cancelled" /> Vencido / Cancelado
              </span>
            </div>
          </section>

          <aside className="calendar-day-panel" aria-live="polite">
            <p className="eyebrow">AGENDA DEL DÍA</p>
            <h2>{selectedDateLabel.charAt(0).toUpperCase() + selectedDateLabel.slice(1)}</h2>
            {selectedItems.length === 0 ? (
              <div className="calendar-empty-day">
                <span aria-hidden="true">◷</span>
                <p>No tienes actividades para este día.</p>
                <Link href={isCollaborator ? "/my-events" : "/events"}>Agregar o revisar eventos ↗</Link>
              </div>
            ) : (
              <ul className="calendar-event-list">
                {selectedItems.map((item) => (
                  <li className={`calendar-event-detail ${markerToneClass(item)}`} key={item.id}>
                    <div className="calendar-event-detail-heading">
                      <b>{item.title}</b>
                      <span>{statusLabel(item)}</span>
                    </div>
                    <small className="calendar-event-kind">
                      {kindShortLabel(item.kind)}
                      {item.studioName ? ` · ${item.studioName}` : ""}
                    </small>
                    {item.subtitle && <small>{item.subtitle}</small>}
                    {item.amountLabel && <strong className="calendar-event-amount">{item.amountLabel}</strong>}
                    {item.kind === "event" &&
                      (eventTimes(item).length > 0 ? (
                        <div className="calendar-event-times">
                          {eventTimes(item).map((entry) => (
                            <span key={entry.label}>
                              <b>{entry.time}</b> {entry.label}
                            </span>
                          ))}
                          {!isCollaborator && item.showTime && (
                            <span className="calendar-event-timezone">Hora local</span>
                          )}
                        </div>
                      ) : (
                        <small>Hora por confirmar</small>
                      ))}
                    {item.venue && <small className="calendar-event-venue">⌖ {item.venue}</small>}
                    <Link className="calendar-detail-link" href={item.href}>
                      Abrir en {kindShortLabel(item.kind).toLowerCase()} ↗
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {selectedItems.length > 0 && (
              <Link className="calendar-all-events" href={isCollaborator ? "/my-events" : "/events"}>
                Ver todos los eventos ↗
              </Link>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
