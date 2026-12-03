"use client";

import { useState } from "react";
import { ContractDocuments } from "./contract-documents";

export function ContractDocumentsPanel() {
  const [open, setOpen] = useState(false);

  return <>
    <button className="secondary-button document-panel-toggle" type="button" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
      {open ? "Ocultar documentos" : "Administrar documentos privados"} <span aria-hidden="true">{open ? "⌃" : "⌄"}</span>
    </button>
    {open && <ContractDocuments />}
  </>;
}
