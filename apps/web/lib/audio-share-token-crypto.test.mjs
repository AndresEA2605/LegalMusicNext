import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./audio-share-token-crypto.ts", import.meta.url), "utf8");
const javascript = ts.transpileModule(source.replace('import "server-only";', ""), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const { encryptAudioShareToken, decryptAudioShareToken } = await import(
  `data:text/javascript;base64,${Buffer.from(javascript).toString("base64")}`
);

test("encrypts share tokens so only server-side key holders can recover them", () => {
  const originalKey = process.env.AUDIO_SHARE_ENCRYPTION_KEY;
  process.env.AUDIO_SHARE_ENCRYPTION_KEY = "a".repeat(64);
  try {
    const token = "b".repeat(43);
    const encrypted = encryptAudioShareToken(token);
    assert.notEqual(encrypted, token);
    assert.equal(decryptAudioShareToken(encrypted), token);
    assert.notEqual(encryptAudioShareToken(token), encrypted);
  } finally {
    if (originalKey === undefined) delete process.env.AUDIO_SHARE_ENCRYPTION_KEY;
    else process.env.AUDIO_SHARE_ENCRYPTION_KEY = originalKey;
  }
});

test("fails explicitly for a missing key or tampered ciphertext", () => {
  const originalKey = process.env.AUDIO_SHARE_ENCRYPTION_KEY;
  delete process.env.AUDIO_SHARE_ENCRYPTION_KEY;
  assert.throws(() => encryptAudioShareToken("b".repeat(43)), /AUDIO_SHARE_ENCRYPTION_KEY/);

  process.env.AUDIO_SHARE_ENCRYPTION_KEY = "a".repeat(64);
  try {
    const encrypted = encryptAudioShareToken("b".repeat(43));
    const [iv, tag, ciphertext] = encrypted.split(".");
    const alteredTag = `${tag[0] === "A" ? "B" : "A"}${tag.slice(1)}`;
    assert.throws(() => decryptAudioShareToken(`${iv}.${alteredTag}.${ciphertext}`));
  } finally {
    if (originalKey === undefined) delete process.env.AUDIO_SHARE_ENCRYPTION_KEY;
    else process.env.AUDIO_SHARE_ENCRYPTION_KEY = originalKey;
  }
});
