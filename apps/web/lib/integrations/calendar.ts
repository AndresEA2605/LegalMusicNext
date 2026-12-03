export type CalendarEvent = {
  id: string;
  title: string;
  date: string;
  time?: string | null;
  venue?: string | null;
  description?: string | null;
};

export interface CalendarProvider {
  createEventFile(event: CalendarEvent): { fileName: string; content: string };
}

function escapeIcs(value: string) {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

function dateOnly(value: string) {
  const parsed = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new Error("La fecha del evento no es válida.");
  }
  return parsed;
}

function formatUtc(value: Date) {
  return value.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function formatLocalDateTime(date: string, time: string) {
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(time)) throw new Error("La hora del evento no es válida.");
  const parsed = new Date(`${date}T${time.length === 5 ? `${time}:00` : time}Z`);
  if (Number.isNaN(parsed.getTime())) throw new Error("La hora del evento no es válida.");
  return parsed;
}

export const icsCalendarProvider: CalendarProvider = {
  createEventFile(event) {
    const start = dateOnly(event.date);
    const timed = Boolean(event.time);
    const eventStart = timed ? formatLocalDateTime(event.date, event.time ?? "") : start;
    const eventEnd = new Date(eventStart);
    if (timed) eventEnd.setUTCHours(eventEnd.getUTCHours() + 1);
    else eventEnd.setUTCDate(eventEnd.getUTCDate() + 1);
    const description = [event.description, event.venue ? `Lugar: ${event.venue}` : ""]
      .filter(Boolean)
      .join("\n");
    const lines = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//LegalMusic//Calendar//ES",
      "CALSCALE:GREGORIAN",
      "BEGIN:VEVENT",
      `UID:${escapeIcs(event.id)}@legalmusic`,
      `DTSTAMP:${formatUtc(new Date())}`,
      ...(timed
        ? [`DTSTART:${formatUtc(eventStart).slice(0, 15)}`, `DTEND:${formatUtc(eventEnd).slice(0, 15)}`]
        : [`DTSTART;VALUE=DATE:${formatUtc(start).slice(0, 8)}`, `DTEND;VALUE=DATE:${formatUtc(eventEnd).slice(0, 8)}`]),
      `SUMMARY:${escapeIcs(event.title)}`,
      ...(event.venue ? [`LOCATION:${escapeIcs(event.venue)}`] : []),
      ...(description ? [`DESCRIPTION:${escapeIcs(description)}`] : []),
      "END:VEVENT",
      "END:VCALENDAR",
    ];
    return {
      fileName: `${event.title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "evento"}.ics`,
      content: `${lines.join("\r\n")}\r\n`,
    };
  },
};

export function downloadCalendarEvent(provider: CalendarProvider, event: CalendarEvent) {
  const file = provider.createEventFile(event);
  const blob = new Blob([file.content], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.fileName;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
