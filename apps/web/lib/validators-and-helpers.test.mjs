import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function loadTsModule(url) {
  const source = await readFile(url, "utf8");
  const javascript = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);
}

const { escapeHtml, safeHttpUrl } = await loadTsModule(new URL("./html-text.ts", import.meta.url));
const { signMercadoPagoState, mercadoPagoStateMatches } = await loadTsModule(
  new URL("./mercadopago-state.ts", import.meta.url),
);
const { whatsappProvider } = await loadTsModule(new URL("./integrations/messaging.ts", import.meta.url));
const { icsCalendarProvider } = await loadTsModule(new URL("./integrations/calendar.ts", import.meta.url));
const { can, studioRoles } = await loadTsModule(new URL("../../../packages/domain/src/access.ts", import.meta.url));

test("escapeHtml escapes HTML meta-characters and safeHttpUrl allows only http/https", () => {
  assert.equal(
    escapeHtml("<script>\"test\" & 'x'</script>"),
    "&lt;script&gt;&quot;test&quot; &amp; &#39;x&#39;&lt;/script&gt;",
  );
  assert.equal(safeHttpUrl("https://mpago.la/abc?x=1"), "https://mpago.la/abc?x=1");
  assert.equal(safeHttpUrl("javascript:alert(1)"), "");
  assert.equal(safeHttpUrl("data:text/html,<script>"), "");
  assert.equal(safeHttpUrl("not a url"), "");
});

test("signMercadoPagoState and mercadoPagoStateMatches verify HMAC signatures safely", () => {
  const secret = "a".repeat(64);
  const payload = "11111111-1111-4111-8111-111111111111.0123456789abcdef0123456789abcdef";
  const sig = signMercadoPagoState(payload, secret);
  assert.equal(sig, createHmac("sha256", secret).update(payload).digest("hex"));
  assert.equal(mercadoPagoStateMatches(payload, sig, secret), true);
  assert.equal(mercadoPagoStateMatches(payload, "0".repeat(64), secret), false);
  assert.equal(mercadoPagoStateMatches(payload, "short", secret), false);
});

test("whatsappProvider formats international phone links and rejects invalid numbers or empty text", () => {
  const url = whatsappProvider.createMessageUrl({ phone: "+57 300 123 4567", displayName: "Ana" }, "Hola Ana");
  assert.equal(url, "https://wa.me/573001234567?text=Hola%20Ana");
  assert.throws(
    () => whatsappProvider.createMessageUrl({ phone: "3001234567", displayName: "Ana" }, "Hola"),
    /indicativo/i,
  );
  assert.throws(
    () => whatsappProvider.createMessageUrl({ phone: "+573001234567", displayName: "Ana" }, "   "),
    /mensaje/i,
  );
});

test("icsCalendarProvider generates valid all-day and timed VCALENDAR output with escaped fields", () => {
  const allDay = icsCalendarProvider.createEventFile({
    id: "evt-1",
    title: "Festival, Sur; Día 1",
    date: "2027-03-15",
    venue: "Teatro Central",
  });
  assert.equal(allDay.fileName, "festival-sur-dia-1.ics");
  assert.match(allDay.content, /DTSTART;VALUE=DATE:20270315/);
  assert.match(allDay.content, /DTEND;VALUE=DATE:20270316/);
  assert.match(allDay.content, /SUMMARY:Festival\\, Sur\\; Día 1/);

  const timed = icsCalendarProvider.createEventFile({
    id: "evt-2",
    title: "Show",
    date: "2027-03-15",
    time: "20:30",
  });
  assert.match(timed.content, /DTSTART:20270315T203000/);
  assert.match(timed.content, /DTEND:20270315T213000/);
  assert.throws(() => icsCalendarProvider.createEventFile({ id: "e", title: "Bad", date: "2027-02-30" }), /fecha/i);
});

test("studioRoles access matrix separates management, finance, technical, production, and viewer capabilities", () => {
  assert.deepEqual(studioRoles, ["owner", "admin", "production", "finance", "technical", "viewer"]);
  assert.equal(can("owner", "manage_studio"), true);
  assert.equal(can("admin", "manage_team"), true);
  assert.equal(can("production", "edit_catalog"), true);
  assert.equal(can("production", "manage_finances"), false);
  assert.equal(can("finance", "manage_finances"), true);
  assert.equal(can("finance", "edit_catalog"), false);
  assert.equal(can("technical", "manage_riders"), true);
  assert.equal(can("technical", "manage_events"), false);
  assert.equal(can("viewer", "read"), true);
  assert.equal(can("viewer", "manage_riders"), false);
});
