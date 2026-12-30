"use client";

import { useCallback, useEffect, useState } from "react";
import { roleLabels, type StudioRole } from "@legalmusic/domain/access";
import { createClient } from "../lib/supabase/client";
import { useStudio } from "./studio-context";
import { LoadingState } from "./loading-state";
import { useConfirmDialog } from "./accessible-modal";

type TeamMember = {
  id: string;
  user_id: string;
  email: string | null;
  role: string;
  status: string;
  person_name: string | null;
  created_at: string;
};

const assignableRoles: { value: Exclude<StudioRole, "owner">; hint: string }[] = [
  { value: "admin", hint: "Gestiona estudio, equipo, finanzas y todos los módulos." },
  { value: "production", hint: "Catálogo, artistas, contratos, eventos y riders." },
  { value: "finance", hint: "Cobros, pagos, cuentas por pagar y documentos." },
  { value: "technical", hint: "Riders técnicos y consulta de agenda." },
  { value: "viewer", hint: "Solo lectura de los módulos del estudio." },
];

const roleHints: Record<string, string> = Object.fromEntries(
  assignableRoles.map((role) => [role.value, role.hint]),
);
roleHints.owner = "Control total del estudio. Solo puede existir uno.";

function parseTeam(value: unknown): TeamMember[] {
  if (typeof value !== "object" || value === null || !Array.isArray((value as { members?: unknown }).members)) {
    throw new Error("Supabase devolvió el equipo con formato inválido.");
  }
  return (value as { members: TeamMember[] }).members;
}

function initials(member: TeamMember) {
  const source = member.person_name || member.email || "?";
  return source.trim().slice(0, 2).toUpperCase();
}

export function TeamManagement() {
  const { activeStudio, userId } = useStudio();
  const { requestConfirm, confirmDialog } = useConfirmDialog();
  const canManageTeam = Boolean(activeStudio && (activeStudio.role === "owner" || activeStudio.role === "admin"));
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Exclude<StudioRole, "owner">>("production");
  const [inviting, setInviting] = useState(false);
  const [workingId, setWorkingId] = useState<string | null>(null);

  const loadTeam = useCallback(async () => {
    if (!activeStudio || !canManageTeam) {
      setMembers([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data, error: queryError } = await createClient().rpc("get_studio_team", {
        p_studio_id: activeStudio.id,
      });
      if (queryError) throw queryError;
      setMembers(parseTeam(data));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "No se pudo cargar el equipo.");
      setMembers([]);
    } finally {
      setLoading(false);
    }
  }, [activeStudio?.id, canManageTeam]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  async function invite(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeStudio) return;
    setInviting(true);
    setError(null);
    setNotice(null);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      const { error: inviteError } = await createClient().rpc("add_studio_member", {
        p_studio_id: activeStudio.id,
        p_email: normalizedEmail,
        p_role: role,
      });
      if (inviteError) throw inviteError;
      setNotice(`${normalizedEmail} ahora forma parte del equipo como ${roleLabels[role]}. Verá el estudio al iniciar sesión.`);
      setEmail("");
      await loadTeam();
    } catch (inviteError) {
      setError(inviteError instanceof Error ? inviteError.message : "No se pudo agregar a la persona.");
    } finally {
      setInviting(false);
    }
  }

  async function changeRole(member: TeamMember, nextRole: string) {
    if (!activeStudio) return;
    setWorkingId(member.id);
    setError(null);
    setNotice(null);
    try {
      const { error: updateError } = await createClient().rpc("update_studio_member_role", {
        p_studio_id: activeStudio.id,
        p_membership_id: member.id,
        p_role: nextRole,
      });
      if (updateError) throw updateError;
      setNotice(`Rol actualizado a ${roleLabels[nextRole as StudioRole] ?? nextRole}.`);
      await loadTeam();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "No se pudo cambiar el rol.");
    } finally {
      setWorkingId(null);
    }
  }

  async function remove(member: TeamMember) {
    if (!activeStudio) return;
    const label = member.person_name || member.email || "esta persona";
    const confirmed = await requestConfirm({
      title: "Quitar del equipo",
      description: `¿Quitar a ${label} del estudio? Perderá el acceso de inmediato.`,
      confirmLabel: "Quitar acceso",
      tone: "danger",
    });
    if (!confirmed) return;
    setWorkingId(member.id);
    setError(null);
    setNotice(null);
    try {
      const { error: removeError } = await createClient().rpc("remove_studio_member", {
        p_studio_id: activeStudio.id,
        p_membership_id: member.id,
      });
      if (removeError) throw removeError;
      setNotice(`${label} ya no tiene acceso al estudio.`);
      await loadTeam();
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "No se pudo quitar a la persona.");
    } finally {
      setWorkingId(null);
    }
  }

  if (!canManageTeam) return null;

  return <section className="settings-section team-management" id="team" aria-labelledby="team-title">
    <div className="team-heading">
      <div className="settings-title">
        <span className="settings-icon" aria-hidden="true">◎</span>
        <div>
          <h2 id="team-title">Equipo y roles</h2>
          <p>Administra quién entra al estudio y qué puede hacer. Los permisos se aplican de inmediato.</p>
        </div>
      </div>
      <span className="team-count">{members.length} {members.length === 1 ? "persona" : "personas"}</span>
    </div>

    <form className="team-invite-form" onSubmit={(event) => void invite(event)}>
      <label>Correo de la cuenta<input required type="email" autoComplete="off" maxLength={320} placeholder="nombre@correo.com" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <label>Rol<select value={role} onChange={(event) => setRole(event.target.value as Exclude<StudioRole, "owner">)}>{assignableRoles.map((option) => <option key={option.value} value={option.value}>{roleLabels[option.value]}</option>)}</select></label>
      <button className="primary-button" type="submit" disabled={inviting}>{inviting ? "Agregando…" : "Agregar al equipo"}</button>
    </form>
    <p className="team-invite-hint">La persona debe tener una cuenta de estudio creada con ese correo. Si aún no la tiene, pídele que se registre primero.</p>

    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="form-success" role="status">{notice}</p>}

    {loading ? <LoadingState label="Cargando el equipo…" rows={3} />
      : <div className="team-list">
        {members.map((member) => {
          const isOwner = member.role === "owner";
          const isSelf = member.user_id === userId;
          const locked = isOwner || isSelf;
          return <article className="team-member" key={member.id}>
            <span className="team-avatar" aria-hidden="true">{initials(member)}</span>
            <div className="team-member-copy">
              <b>{member.person_name || member.email || "Cuenta de estudio"}</b>
              <small>{member.email ?? "Sin correo visible"}{isSelf ? " · Tú" : ""}</small>
              <span className="team-member-hint">{roleHints[member.role] ?? "Acceso al estudio."}</span>
            </div>
            <span className={`team-role-pill role-${member.role}`}>{roleLabels[member.role as StudioRole] ?? member.role}</span>
            {locked
              ? <span className="team-locked" title={isOwner ? "El propietario no se puede modificar" : "No puedes cambiar tu propio acceso"}>{isOwner ? "Propietario" : "Tu cuenta"}</span>
              : <div className="team-member-actions">
                <select aria-label={`Rol de ${member.email ?? "miembro"}`} value={member.role} disabled={workingId === member.id} onChange={(event) => void changeRole(member, event.target.value)}>
                  {assignableRoles.map((option) => <option key={option.value} value={option.value}>{roleLabels[option.value]}</option>)}
                </select>
                <button className="danger-button" type="button" disabled={workingId === member.id} onClick={() => void remove(member)}>{workingId === member.id ? "…" : "Quitar"}</button>
              </div>}
          </article>;
        })}
      </div>}

    <details className="team-permissions">
      <summary>Qué puede hacer cada rol</summary>
      <ul>
        {assignableRoles.map((option) => <li key={option.value}><b>{roleLabels[option.value]}</b><span>{option.hint}</span></li>)}
      </ul>
    </details>
    {confirmDialog}
  </section>;
}
