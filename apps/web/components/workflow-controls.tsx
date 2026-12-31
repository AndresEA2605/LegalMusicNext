"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { quickCreateTargets } from "../lib/quick-create";

export type ToolbarFilter = {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  ariaLabel?: string;
};

export type ToolbarView = {
  value: string;
  options: readonly { value: string; icon: string; label: string }[];
  onChange: (value: string) => void;
  ariaLabel?: string;
};

type WorkflowToolbarProps = {
  search: string;
  onSearchChange: (value: string) => void;
  searchLabel: string;
  searchPlaceholder?: string;
  filters?: readonly ToolbarFilter[];
  view?: ToolbarView;
  clearFilters?: () => void;
  clearLabel?: string;
  count?: ReactNode;
  className?: string;
  children?: ReactNode;
};

/** Shared search + filters + view toggle + result count used across catalog screens. */
export function WorkflowToolbar({
  search,
  onSearchChange,
  searchLabel,
  searchPlaceholder = "Buscar…",
  filters = [],
  view,
  clearFilters,
  clearLabel = "Limpiar filtros",
  count,
  className = "",
  children,
}: WorkflowToolbarProps) {
  return (
    <div className={`workflow-toolbar ${className}`.trim()}>
      <label className="workflow-search">
        <span aria-hidden="true">⌕</span>
        <input
          aria-label={searchLabel}
          placeholder={searchPlaceholder}
          value={search}
          onChange={(event) => onSearchChange(event.target.value)}
        />
      </label>
      {filters.map((filter) => (
        <label className="filter-label" key={filter.label}>
          <span>{filter.label}</span>
          <select
            aria-label={filter.ariaLabel ?? filter.label}
            value={filter.value}
            onChange={(event) => filter.onChange(event.target.value)}
          >
            {filter.options.map((option) => (
              <option value={option.value} key={option.value}>{option.label}</option>
            ))}
          </select>
        </label>
      ))}
      {clearFilters && (
        <button className="text-button roster-clear" type="button" onClick={clearFilters}>
          {clearLabel}
        </button>
      )}
      {view && (
        <div className="roster-view-toggle" role="group" aria-label={view.ariaLabel ?? "Modo de visualización"}>
          {view.options.map((option) => (
            <button
              type="button"
              key={option.value}
              className={view.value === option.value ? "active" : ""}
              aria-pressed={view.value === option.value}
              title={option.label}
              aria-label={option.label}
              onClick={() => view.onChange(option.value)}
            >
              {option.icon}
            </button>
          ))}
        </div>
      )}
      {count !== undefined && <span className="result-count" aria-live="polite">{count}</span>}
      {children}
    </div>
  );
}

export function InlineNotice({
  tone = "error",
  children,
}: Readonly<{ tone?: "error" | "success" | "hint"; children: ReactNode }>) {
  if (!children) return null;
  const className = tone === "success" ? "form-success" : tone === "hint" ? "inline-hint" : "form-error";
  return <p className={className} role={tone === "hint" ? undefined : tone === "success" ? "status" : "alert"}>{children}</p>;
}

type WizardFooterProps = {
  step: number;
  totalSteps: number;
  busy?: boolean;
  onBack: () => void;
  onSaveDraft?: () => void;
  onNext?: () => void;
  submitLabel: string;
  editing?: boolean;
  backLabel?: string;
  nextLabel?: string;
  saveDraftLabel?: string;
  isSubmit?: boolean;
  nextIsSubmit?: boolean;
  className?: string;
};

/** Consistent navigation footer for guided creation wizards. */
export function WizardFooter({
  step,
  totalSteps,
  busy = false,
  onBack,
  onSaveDraft,
  onNext,
  submitLabel,
  editing = false,
  backLabel = "Atrás",
  nextLabel = "Continuar",
  saveDraftLabel = "Guardar borrador y salir",
  isSubmit = true,
  nextIsSubmit = false,
  className = "editor-footer wizard-footer",
}: WizardFooterProps) {
  const isLast = step >= totalSteps - 1;
  return (
    <div className={className}>
      {step > 0 && (
        <button className="secondary-button" type="button" disabled={busy} onClick={onBack}>
          {backLabel}
        </button>
      )}
      {onSaveDraft && (
        <button className="secondary-button" type="button" disabled={busy} onClick={onSaveDraft}>
          {saveDraftLabel}
        </button>
      )}
      {isLast ? (
        <button className="primary-button" type={isSubmit ? "submit" : "button"} disabled={busy} onClick={isSubmit ? undefined : onNext}>
          {busy ? "Guardando…" : submitLabel} <span aria-hidden="true">›</span>
        </button>
      ) : (
        <button className="primary-button" type={nextIsSubmit ? "submit" : "button"} disabled={busy} onClick={nextIsSubmit ? undefined : onNext}>
          {nextLabel} <span aria-hidden="true">›</span>
        </button>
      )}
    </div>
  );
}

export type ChoiceOption<T extends string> = {
  value: T;
  label: string;
  hint?: string;
  icon?: string;
};

type ChoiceCardsProps<T extends string> = {
  label?: string;
  options: readonly ChoiceOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  className?: string;
  groupClassName?: string;
  selectedClassName?: string;
};

/** Reusable interactive choice grid for contract types, payment plans and quick actions. */
export function ChoiceCards<T extends string>({
  label,
  options,
  value,
  onChange,
  className = "role-choice-field",
  groupClassName = "role-choice-options",
  selectedClassName = "role-choice-selected",
}: ChoiceCardsProps<T>) {
  return (
    <div className={className}>
      {label && <span className="role-choice-label">{label}</span>}
      <div className={groupClassName} role="radiogroup" aria-label={label ?? "Opciones"}>
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`${selectedClassName}${selected ? " is-selected" : ""}`.trim()}
              onClick={() => onChange(option.value)}
            >
              <span aria-hidden="true">{selected ? "✓" : "＋"}</span>
              {option.icon && <span aria-hidden="true">{option.icon}</span>}
              <b>{option.label}</b>
              {option.hint && <small>{option.hint}</small>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export type FilterPillOption<T extends string> = {
  value: T;
  label: string;
  count?: number | null;
};

type FilterPillsProps<T extends string> = {
  options: readonly FilterPillOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  caption?: string;
  className?: string;
  buttonClassName?: string;
};

/** Reusable filter chip row shared by catalog, artist and event screens. */
export function FilterPills<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  caption,
  className = "works-segment-group",
  buttonClassName = "works-filter-pill",
}: FilterPillsProps<T>) {
  return (
    <div className={className} role="group" aria-label={ariaLabel}>
      {caption && <span className="works-filter-caption">{caption}</span>}
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className={`${buttonClassName}${value === option.value ? " is-active" : ""}`}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.count !== undefined && option.count !== null && <span>{option.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** Global topbar launcher that jumps straight into each module's fast path. */
export function QuickCreateMenu({ collaborator = false }: Readonly<{ collaborator?: boolean }>) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const targets = collaborator ? [quickCreateTargets[1]] : quickCreateTargets;

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onPointerDown);
    };
  }, [open]);

  return (
    <div className="quick-create-wrap" ref={wrapRef}>
      <button
        className="primary-button quick-create-trigger"
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((current) => !current)}
      >
        <span aria-hidden="true">＋</span> Crear
      </button>
      {open && (
        <div className="quick-create-popover" role="menu" aria-label="Creación rápida">
          <p className="eyebrow">CREACIÓN RÁPIDA</p>
          {targets.map((target) => (
            <Link
              key={target.kind}
              href={target.href}
              role="menuitem"
              className="quick-create-option"
              onClick={() => setOpen(false)}
            >
              <span className="quick-create-icon" aria-hidden="true">{target.icon}</span>
              <span><b>{target.label}</b><small>{target.hint}</small></span>
              <span aria-hidden="true">›</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
