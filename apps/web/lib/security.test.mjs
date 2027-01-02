import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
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

const { MemoryRateLimitStore } = await loadTsModule("./security/rate-limit-store.ts");
const {
  isUuid,
  validateUsernameLoginInput,
  validateAudioShareLinkInput,
  validateAdminAccountStatusBody,
  validateAdminMembershipBody,
  validateAdminStudioNameBody,
  validateMercadoPagoTokenBody,
  verifyMercadoPagoWebhookSignature,
  parseMercadoPagoWebhookInput,
} = await loadTsModule("./security/validators.ts");

test("MemoryRateLimitStore enforces limits per key and resets after window", async () => {
  const store = new MemoryRateLimitStore();
  const t0 = 1_700_000_000_000;

  assert.equal((await store.consume("ip:1.2.3.4", 2, 1000, t0)).allowed, true);
  const second = await store.consume("ip:1.2.3.4", 2, 1000, t0 + 100);
  assert.equal(second.allowed, true);
  assert.equal(second.remaining, 0);

  const blocked = await store.consume("ip:1.2.3.4", 2, 1000, t0 + 200);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);

  assert.equal((await store.consume("ip:9.9.9.9", 2, 1000, t0 + 200)).allowed, true);
  assert.equal((await store.consume("ip:1.2.3.4", 2, 1000, t0 + 1001)).allowed, true);
});

test("validateUsernameLoginInput normalizes valid credentials and rejects malformed ones", () => {
  assert.deepEqual(validateUsernameLoginInput({ username: "  Artista.Uno  ", password: "secret" }), {
    ok: true,
    username: "artista.uno",
    password: "secret",
  });
  assert.equal(validateUsernameLoginInput({ username: "ab", password: "secret" }).ok, false);
  assert.equal(validateUsernameLoginInput({ username: "user@mail.com", password: "secret" }).ok, false);
  assert.equal(validateUsernameLoginInput({ username: "artista", password: "" }).ok, false);
  assert.equal(validateUsernameLoginInput(null).ok, false);
});

test("UUID and payload validators reject invalid inputs", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  assert.equal(isUuid(id), true);
  assert.equal(isUuid("not-a-uuid"), false);

  assert.equal(validateAudioShareLinkInput({ studioId: id, workId: id }).ok, true);
  assert.equal(validateAudioShareLinkInput({ studioId: id, workId: "bad" }).ok, false);

  assert.equal(validateAdminAccountStatusBody({ status: "suspended" }).ok, true);
  assert.equal(validateAdminAccountStatusBody({ status: "deleted" }).ok, false);

  assert.deepEqual(validateAdminMembershipBody({ role: "finance" }), {
    ok: true,
    updates: { role: "finance" },
  });
  assert.equal(validateAdminMembershipBody({ role: "superadmin" }).ok, false);
  assert.equal(validateAdminMembershipBody({}).ok, false);

  assert.equal(validateAdminStudioNameBody({ name: "  Estudio Sur  " }).ok, true);
  assert.equal(validateAdminStudioNameBody({ name: "   " }).ok, false);

  assert.equal(validateMercadoPagoTokenBody({ studioId: id, accessToken: "APP_USR-12345678901234567890" }).ok, true);
  assert.equal(validateMercadoPagoTokenBody({ studioId: id, accessToken: "" }).ok, true);
  assert.equal(validateMercadoPagoTokenBody({ studioId: id, accessToken: "short" }).ok, false);
});

test("verifyMercadoPagoWebhookSignature fails closed when secret is absent and verifies valid HMAC", () => {
  const secret = "webhook_secret_key_for_tests";
  const dataId = "987654321";
  const requestId = "req-abc-123";
  const ts = "1700000000";
  const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
  const v1 = createHmac("sha256", secret).update(manifest).digest("hex");

  assert.equal(
    verifyMercadoPagoWebhookSignature({
      secret: undefined,
      xSignature: `ts=${ts},v1=${v1}`,
      xRequestId: requestId,
      dataId,
    }),
    "unconfigured",
  );
  assert.equal(
    verifyMercadoPagoWebhookSignature({
      secret,
      xSignature: `ts=${ts},v1=${v1}`,
      xRequestId: requestId,
      dataId,
    }),
    "valid",
  );
  assert.equal(
    verifyMercadoPagoWebhookSignature({
      secret,
      xSignature: `ts=${ts},v1=${"0".repeat(64)}`,
      xRequestId: requestId,
      dataId,
    }),
    "invalid",
  );
  assert.equal(
    verifyMercadoPagoWebhookSignature({
      secret,
      xSignature: `ts=${ts},v1=${v1}`,
      xRequestId: requestId,
      dataId: "987654322",
    }),
    "invalid",
  );
});

test("parseMercadoPagoWebhookInput parses body and query formats safely", () => {
  assert.deepEqual(
    parseMercadoPagoWebhookInput(
      { id: 12345, type: "payment", user_id: 99, data: { id: "555666" } },
      new URLSearchParams(),
    ),
    {
      kind: "payment",
      paymentId: "555666",
      externalEventId: "event:12345",
      notifiedUserId: "99",
    },
  );

  assert.deepEqual(parseMercadoPagoWebhookInput({}, new URLSearchParams("topic=payment&id=777888")), {
    kind: "payment",
    paymentId: "777888",
    externalEventId: "payment:777888:notify",
    notifiedUserId: "",
  });

  assert.equal(
    parseMercadoPagoWebhookInput({ type: "merchant_order", data: { id: "1" } }, new URLSearchParams()).kind,
    "ignore",
  );
  assert.equal(
    parseMercadoPagoWebhookInput({ type: "payment", data: { id: "../etc/passwd" } }, new URLSearchParams()).kind,
    "invalid",
  );
});
