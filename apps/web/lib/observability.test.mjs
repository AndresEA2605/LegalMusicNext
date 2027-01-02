import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

async function loadTsModule(relativePath) {
  const source = await readFile(new URL(relativePath, import.meta.url), "utf8");
  const javascript = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`);
}

const { formatStructuredLog, redactLogContext } = await loadTsModule("./observability/logger.ts");

// Replace relative logger import in error-capture.ts for standalone node:test evaluation
const errorCaptureSource = (
  await readFile(new URL("./observability/error-capture.ts", import.meta.url), "utf8")
).replace(
  'import { logServerEvent, redactLogContext } from "./logger";',
  "const logServerEvent = () => {}; const redactLogContext = (v) => v;",
);
const errorCaptureJs = ts.transpileModule(errorCaptureSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { parseSentryDsn } = await import(
  `data:text/javascript;base64,${Buffer.from(errorCaptureJs).toString("base64")}`
);

test("redactLogContext strips secrets, tokens, emails, and phones", () => {
  const clean = redactLogContext({
    studioId: "11111111-1111-4111-8111-111111111111",
    access_token: "APP_USR-secret",
    userEmail: "artist@example.com",
    phone: "+573001234567",
    nested: { authorization: "Bearer xyz", count: 3 },
  });

  assert.equal(clean.studioId, "11111111-1111-4111-8111-111111111111");
  assert.equal(clean.access_token, "[REDACTED]");
  assert.equal(clean.userEmail, "[REDACTED]");
  assert.equal(clean.phone, "[REDACTED]");
  assert.deepEqual(clean.nested, { authorization: "[REDACTED]", count: 3 });
});

test("formatStructuredLog produces clean structured payload without sensitive metadata", () => {
  const entry = formatStructuredLog({
    level: "warn",
    route: "/api/webhooks/mercadopago",
    action: "signature_rejected",
    studioId: "aaaa-1111",
    statusCode: 401,
    meta: { xSignature: "ts=123,v1=abc", paymentId: "999" },
  });

  assert.equal(entry.level, "warn");
  assert.equal(entry.route, "/api/webhooks/mercadopago");
  assert.equal(entry.action, "signature_rejected");
  assert.equal(entry.studioId, "aaaa-1111");
  assert.equal(entry.statusCode, 401);
  assert.deepEqual(entry.meta, { xSignature: "[REDACTED]", paymentId: "999" });
});

test("parseSentryDsn parses valid DSNs and returns null when unset or invalid", () => {
  assert.equal(parseSentryDsn(undefined), null);
  assert.equal(parseSentryDsn(""), null);
  assert.equal(parseSentryDsn("not-a-dsn"), null);
  assert.deepEqual(parseSentryDsn("https://abc123@o123.ingest.sentry.io/456789"), {
    endpointUrl: "https://o123.ingest.sentry.io/api/456789/store/",
    publicKey: "abc123",
    projectId: "456789",
  });
});
