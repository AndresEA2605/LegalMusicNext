import type { AccountType, StudioMembership } from "../components/studio-context";

export type WorkspaceSnapshot = {
  userId: string;
  username: string | null;
  accountType: AccountType;
  studios: StudioMembership[];
};

type JsonRecord = Record<string, unknown>;

function object(value: unknown): JsonRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Supabase devolvió el espacio de trabajo con formato inválido.");
  }
  return value as JsonRecord;
}

function text(value: unknown, label: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`El espacio de trabajo contiene ${label} inválido.`);
  }
  return value;
}

function nullableText(value: unknown, label: string): string | null {
  if (value === null) return null;
  return text(value, label);
}

export function parseWorkspaceSnapshot(value: unknown): WorkspaceSnapshot {
  const root = object(value);
  if (root.account_type !== "studio_manager" && root.account_type !== "collaborator") {
    throw new Error("El espacio de trabajo contiene un tipo de cuenta inválido.");
  }
  if (!Array.isArray(root.studios)) throw new Error("El espacio de trabajo no contiene una lista de estudios válida.");

  const studios = root.studios.map((entry): StudioMembership => {
    const studio = object(entry);
    return {
      id: text(studio.id, "identificador de estudio"),
      name: text(studio.name, "nombre de estudio"),
      role: text(studio.role, "rol"),
    };
  });
  const username = nullableText(root.username, "nombre de usuario");
  if (root.account_type === "collaborator" && !username) {
    throw new Error("La cuenta colaboradora no tiene un nombre de usuario.");
  }

  return {
    userId: text(root.user_id, "identificador de usuario"),
    username,
    accountType: root.account_type,
    studios,
  };
}
