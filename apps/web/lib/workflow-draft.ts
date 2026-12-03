"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type WorkflowDraftOptions<T> = {
  key: string | null;
  value: T;
  restore: (value: T) => void;
  reset: () => void;
  isValid: (value: unknown) => value is T;
  isEmpty: (value: T) => boolean;
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isString(value: unknown): value is string {
  return typeof value === "string";
}

export function useWorkflowDraft<T>({ key, value, restore, reset, isValid, isEmpty }: WorkflowDraftOptions<T>) {
  const restoreRef = useRef(restore);
  const resetRef = useRef(reset);
  const validateRef = useRef(isValid);
  const emptyRef = useRef(isEmpty);
  const valueRef = useRef(value);
  const lastSavedValue = useRef("");
  const [readyKey, setReadyKey] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const serializedValue = JSON.stringify(value);

  restoreRef.current = restore;
  resetRef.current = reset;
  validateRef.current = isValid;
  emptyRef.current = isEmpty;
  valueRef.current = value;

  useEffect(() => {
    setReadyKey(null);
    if (!key) return;

    resetRef.current();
    try {
      const saved = window.sessionStorage.getItem(key);
      if (!saved) {
        lastSavedValue.current = "";
        setWarning(null);
      } else {
        const parsed: unknown = JSON.parse(saved);
        if (!isRecord(parsed) || parsed.version !== 1 || !validateRef.current(parsed.value)) {
          window.sessionStorage.removeItem(key);
          lastSavedValue.current = "";
          setWarning("Se descartó un borrador temporal incompatible. Puedes empezar uno nuevo.");
        } else {
          restoreRef.current(parsed.value);
          lastSavedValue.current = JSON.stringify(parsed.value);
          setWarning(null);
        }
      }
    } catch {
      setWarning("No se pudo recuperar el borrador temporal. Puedes continuar con los datos de esta pantalla.");
    }

    setReadyKey(key);
  }, [key]);

  useEffect(() => {
    if (!key || readyKey !== key) return;

    if (emptyRef.current(value)) {
      try {
        window.sessionStorage.removeItem(key);
        lastSavedValue.current = "";
      } catch {
        setWarning("No se pudo limpiar el borrador temporal de esta pestaña.");
      }
      return;
    }

    if (serializedValue === lastSavedValue.current) return;
    try {
      window.sessionStorage.setItem(key, JSON.stringify({ version: 1, value }));
      lastSavedValue.current = serializedValue;
      setWarning(null);
    } catch {
      setWarning("El navegador no pudo guardar el borrador temporal. Mantén esta pestaña abierta para conservarlo.");
    }
  }, [key, readyKey, serializedValue, value]);

  const clear = useCallback(() => {
    if (!key) return;
    try {
      window.sessionStorage.removeItem(key);
      lastSavedValue.current = JSON.stringify(valueRef.current);
      setWarning(null);
    } catch {
      setWarning("No se pudo limpiar el borrador temporal de esta pestaña.");
    }
  }, [key]);

  return { warning, clear };
}
