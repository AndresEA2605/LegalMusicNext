import { createHmac, timingSafeEqual } from "node:crypto";

export function mercadoPagoStateSecret(): string | null {
  const secret = process.env.MERCADOPAGO_STATE_SECRET?.trim()
    || process.env.AUDIO_SHARE_ENCRYPTION_KEY?.trim()
    || "";
  return secret.length >= 32 ? secret : null;
}

export function signMercadoPagoState(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("hex");
}

export function mercadoPagoStateMatches(value: string, signature: string, secret: string): boolean {
  const expected = signMercadoPagoState(value, secret);
  const left = Buffer.from(expected);
  const right = Buffer.from(signature);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}
