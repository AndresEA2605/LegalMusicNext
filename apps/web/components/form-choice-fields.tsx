"use client";

import { useState } from "react";

const customOption = "__custom_value__";

type SelectOrCustomProps = {
  label: string;
  value: string;
  options: readonly string[];
  onChange: (value: string) => void;
};

export function SelectOrCustom({ label, value, options, onChange }: SelectOrCustomProps) {
  const [customSelected, setCustomSelected] = useState(Boolean(value && !options.includes(value)));
  const isCustom = customSelected || Boolean(value && !options.includes(value));

  return <label>
    {label}
    <select value={isCustom ? customOption : value} onChange={(event) => {
      if (event.target.value === customOption) {
        setCustomSelected(true);
        if (!isCustom) onChange("");
        return;
      }
      setCustomSelected(false);
      onChange(event.target.value);
    }}>
      <option value="">Selecciona una opción</option>
      {options.map((option) => <option value={option} key={option}>{option}</option>)}
      <option value={customOption}>Otro (escribir)</option>
    </select>
    {isCustom && <input
      aria-label={`${label}: especificar otro`}
      autoComplete="off"
      maxLength={120}
      placeholder={`Escribe ${label.toLowerCase()}`}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />}
  </label>;
}

type RoleChoicesProps = {
  label: string;
  value: string[];
  options: readonly string[];
  onChange: (value: string[]) => void;
};

export function RoleChoices({ label, value, options, onChange }: RoleChoicesProps) {
  const [customRole, setCustomRole] = useState("");
  const [showAllRoles, setShowAllRoles] = useState(false);
  const allOptions = [...new Set([...options, ...value])];
  const quickOptions = [...new Set([...value, ...options.slice(0, 8)])];
  const visibleOptions = showAllRoles ? allOptions : quickOptions;

  function addCustomRole() {
    const role = customRole.trim();
    if (!role || value.some((current) => current.toLocaleLowerCase() === role.toLocaleLowerCase())) return;
    onChange([...value, role]);
    setCustomRole("");
  }

  return <div className="role-choice-field">
    <span className="role-choice-label">{label}</span>
    <div className="role-choice-options" role="group" aria-label={label}>
      {visibleOptions.map((option) => {
        const selected = value.includes(option);
        return <button
          key={option}
          type="button"
          className={`role-choice ${selected ? "role-choice-selected" : ""}`}
          aria-pressed={selected}
          onClick={() => onChange(selected ? value.filter((role) => role !== option) : [...value, option])}
        >{selected ? "✓ " : "＋ "}{option}</button>;
      })}
    </div>
    {allOptions.length > quickOptions.length && <button className="role-choice-more" type="button" aria-expanded={showAllRoles} onClick={() => setShowAllRoles((current) => !current)}>{showAllRoles ? "Mostrar menos" : `Ver todos los roles (${allOptions.length})`}</button>}
    <div className="role-choice-add">
      <input
        aria-label={`Agregar un rol personalizado (${label.toLocaleLowerCase()})`}
        maxLength={80}
        placeholder="Agregar otro"
        value={customRole}
        onChange={(event) => setCustomRole(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            addCustomRole();
          }
        }}
      />
      <button className="secondary-button" type="button" disabled={!customRole.trim()} onClick={addCustomRole}>Agregar</button>
    </div>
  </div>;
}
