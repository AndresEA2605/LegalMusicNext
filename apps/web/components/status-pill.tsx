"use client";

import type { ReactNode } from "react";

const workStatuses: Record<string, string> = {
  borrador: "Borrador",
  en_proceso: "En proceso",
  lanzada: "Lanzada",
  archivada: "Archivada",
};

const contractStatuses: Record<string, string> = {
  borrador: "Borrador",
  firmado: "Firmado",
  en_ejecucion: "En ejecución",
  completado: "Completado",
  cancelado: "Cancelado",
};

const paymentStatuses: Record<string, string> = {
  pending: "Pendiente",
  paid: "Pagada",
  overdue: "Vencida",
};

export function workStatusLabel(status: string) {
  return workStatuses[status] ?? status;
}

export function contractStatusLabel(status: string) {
  return contractStatuses[status] ?? status;
}

export function paymentStatusLabel(status: string) {
  return paymentStatuses[status] ?? status;
}

/** Unified status badge; keeps `status-*` CSS classes so color semantics stay consistent. */
export function StatusPill({
  status,
  label,
  className = "status-pill",
}: Readonly<{ status: string; label?: string; className?: string }>) {
  return <span className={`${className} status-${status}`.trim()}>{label ?? contractStatusLabel(status)}</span>;
}

export function StatusDot({ status }: Readonly<{ status?: string | null }>) {
  if (!status) return null;
  return <i className={`status-dot status-${status}`} aria-hidden="true" />;
}

export type EmptyStateProps = {
  icon?: string;
  iconClassName?: string;
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
};

/** Shared empty-state card used when a collection has no records or no matches. */
export function EmptyState({ icon = "◇", iconClassName = "module-icon", eyebrow, title, description, action, className = "workflow-state" }: EmptyStateProps) {
  return (
    <div className={className}>
      <span className={iconClassName} aria-hidden="true">{icon}</span>
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h2>{title}</h2>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}
