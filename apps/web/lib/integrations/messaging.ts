export type MessageRecipient = {
  phone: string;
  displayName: string;
};

export interface MessagingProvider {
  createMessageUrl(recipient: MessageRecipient, message: string): string;
}

function phoneDigits(phone: string) {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, "");
  const normalized = digits.startsWith("00") ? digits.slice(2) : digits;
  if (normalized.length < 8 || normalized.length > 15) {
    if (!trimmed.startsWith("+") && !trimmed.startsWith("00")) {
      throw new Error("Escribe el teléfono con indicativo internacional, por ejemplo +573001234567.");
    }
    throw new Error("El teléfono debe incluir el indicativo internacional para abrir WhatsApp.");
  }
  // Accept digits-only numbers that already include country code (common in stored data).
  if (!trimmed.startsWith("+") && !trimmed.startsWith("00") && normalized.length < 11) {
    throw new Error("Escribe el teléfono con indicativo internacional, por ejemplo +573001234567.");
  }
  return normalized;
}

export const whatsappProvider: MessagingProvider = {
  createMessageUrl(recipient, message) {
    const phone = phoneDigits(recipient.phone);
    if (phone.length < 8 || phone.length > 15) {
      throw new Error("El teléfono debe incluir el indicativo internacional para abrir WhatsApp.");
    }
    if (!message.trim()) throw new Error("Escribe un mensaje antes de continuar.");
    return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
  },
};
