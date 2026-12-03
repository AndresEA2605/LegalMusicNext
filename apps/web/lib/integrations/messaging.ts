export type MessageRecipient = {
  phone: string;
  displayName: string;
};

export interface MessagingProvider {
  createMessageUrl(recipient: MessageRecipient, message: string): string;
}

function phoneDigits(phone: string) {
  const trimmed = phone.trim();
  if (!trimmed.startsWith("+") && !trimmed.startsWith("00")) {
    throw new Error("Escribe el teléfono con indicativo internacional, por ejemplo +573001234567.");
  }
  const digits = trimmed.replace(/\D/g, "");
  return digits.startsWith("00") ? digits.slice(2) : digits;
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
