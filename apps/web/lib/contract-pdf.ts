import { jsPDF } from "jspdf";

export type ContractPdfData = {
  title: string;
  contractType: string;
  personName: string | null;
  amountMinor: number;
  currency: string;
  startDate: string | null;
  endDate: string | null;
  status: string;
  description: string | null;
  paymentFrequency: string | null;
  payments: { concept: string; amountMinor: number; currency: string; dueDate: string; status: string }[];
};

function printable(value: string) {
  return value.replace(/[^\x20-\x7E\u00A0-\u00FF]/g, " ").trim();
}

function money(amountMinor: number, currency: string) {
  return new Intl.NumberFormat("es-CO", { style: "currency", currency, maximumFractionDigits: 2 })
    .format(amountMinor / 100);
}

export function createContractPdf(data: ContractPdfData) {
  const document = new jsPDF({ unit: "mm", format: "a4" });
  const pageWidth = document.internal.pageSize.getWidth();
  const pageHeight = document.internal.pageSize.getHeight();
  const margin = 18;
  const contentWidth = pageWidth - margin * 2;
  let y = 24;

  const ensureSpace = (height: number) => {
    if (y + height > pageHeight - margin) {
      document.addPage();
      y = margin;
    }
  };
  const line = (label: string, value: string) => {
    const text = document.splitTextToSize(`${label}: ${printable(value || "Sin definir")}`, contentWidth);
    ensureSpace(text.length * 6 + 4);
    document.setFont("helvetica", "bold");
    document.text(`${printable(label)}:`, margin, y);
    document.setFont("helvetica", "normal");
    document.text(document.splitTextToSize(printable(value || "Sin definir"), contentWidth - 37), margin + 37, y);
    y += Math.max(6, text.length * 6) + 2;
  };

  document.setFont("helvetica", "bold");
  document.setFontSize(19);
  document.text("LEGALMUSIC", margin, y);
  document.setFontSize(9);
  document.setTextColor(103, 113, 94);
  document.text("RESUMEN DEL CONTRATO", margin, y + 7);
  y += 20;
  document.setDrawColor(196, 233, 51);
  document.setLineWidth(1.2);
  document.line(margin, y, pageWidth - margin, y);
  y += 9;
  document.setTextColor(23, 27, 20);
  document.setFontSize(14);
  document.setFont("helvetica", "bold");
  document.text(document.splitTextToSize(printable(data.title), contentWidth), margin, y);
  y += 12;

  document.setFontSize(10);
  line("Tipo", data.contractType);
  line("Contraparte", data.personName ?? "Sin persona vinculada");
  line("Estado", data.status);
  line("Valor total", money(data.amountMinor, data.currency));
  line("Vigencia", `${data.startDate ?? "Sin fecha de inicio"}${data.endDate ? ` a ${data.endDate}` : ""}`);
  line("Plan de pago", data.paymentFrequency ?? "Sin plan definido");

  if (data.description) {
    ensureSpace(14);
    y += 2;
    document.setFont("helvetica", "bold");
    document.text("Alcance y descripcion", margin, y);
    y += 6;
    document.setFont("helvetica", "normal");
    const description = document.splitTextToSize(printable(data.description), contentWidth);
    ensureSpace(description.length * 5 + 6);
    document.text(description, margin, y);
    y += description.length * 5 + 7;
  }

  if (data.payments.length) {
    ensureSpace(20);
    document.setFont("helvetica", "bold");
    document.text("Calendario de pagos", margin, y);
    y += 7;
    document.setFontSize(8);
    document.setFillColor(232, 236, 223);
    document.rect(margin, y - 4, contentWidth, 8, "F");
    document.text("Fecha", margin + 2, y + 1);
    document.text("Concepto", margin + 30, y + 1);
    document.text("Valor", margin + 112, y + 1);
    document.text("Estado", margin + 155, y + 1);
    y += 8;
    for (const payment of data.payments) {
      const concept = document.splitTextToSize(printable(payment.concept), 75);
      ensureSpace(Math.max(8, concept.length * 4) + 2);
      document.setFont("helvetica", "normal");
      document.text(printable(payment.dueDate), margin + 2, y);
      document.text(concept, margin + 30, y);
      document.text(money(payment.amountMinor, payment.currency), margin + 112, y);
      document.text(printable(payment.status), margin + 155, y);
      y += Math.max(7, concept.length * 4) + 2;
    }
  }

  document.setFontSize(8);
  document.setTextColor(103, 113, 94);
  document.text("Documento informativo generado desde LegalMusic.", margin, pageHeight - 10);
  const safeTitle = printable(data.title).normalize("NFKD").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "contrato";
  return { blob: document.output("blob"), fileName: `${safeTitle}.pdf` };
}
