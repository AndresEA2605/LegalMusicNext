import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./audio-share-token.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { createAudioShareToken, hashAudioShareToken, isAudioShareToken } = await import(
  `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`
);

test("creates unique unguessable tokens in the accepted URL-safe format", () => {
  const first = createAudioShareToken();
  const second = createAudioShareToken();

  assert.equal(first.length, 43);
  assert.match(first, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(first, second);
  assert.equal(isAudioShareToken(first), true);
});

test("rejects malformed or undersized share tokens", () => {
  assert.equal(isAudioShareToken(""), false);
  assert.equal(isAudioShareToken("short"), false);
  assert.equal(isAudioShareToken("a".repeat(42)), false);
  assert.equal(isAudioShareToken("a".repeat(44)), false);
  assert.equal(isAudioShareToken("a".repeat(42) + "!"), false);
});

test("stores only a SHA-256 digest of the share token", async () => {
  const token = "a".repeat(43);
  const digest = await hashAudioShareToken(token);

  assert.equal(digest.length, 64);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.notEqual(digest, token);
  assert.equal(await hashAudioShareToken(token), digest);
});
