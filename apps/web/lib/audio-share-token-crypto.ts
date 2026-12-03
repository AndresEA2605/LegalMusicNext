import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function encryptionKey() {
  const configuredKey = process.env.AUDIO_SHARE_ENCRYPTION_KEY ?? "";
  if (!/^[a-f0-9]{64}$/i.test(configuredKey)) {
    throw new Error("Configura AUDIO_SHARE_ENCRYPTION_KEY como una clave hexadecimal aleatoria de 64 caracteres.");
  }
  return Buffer.from(configuredKey, "hex");
}

export function encryptAudioShareToken(token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ciphertext].map((part) => part.toString("base64url")).join(".");
}

export function decryptAudioShareToken(value: string) {
  const [encodedIv, encodedTag, encodedCiphertext, extra] = value.split(".");
  if (!encodedIv || !encodedTag || !encodedCiphertext || extra !== undefined) {
    throw new Error("El enlace de escucha guardado tiene un formato cifrado inválido.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(encodedIv, "base64url"),
  );
  decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
  const token = Buffer.concat([
    decipher.update(Buffer.from(encodedCiphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
  return token;
}
