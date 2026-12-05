"use client";

import { useState } from "react";
import { useStudio } from "./studio-context";

export function CollaboratorInvitationList({ onAccepted }: Readonly<{ onAccepted?: () => void }>) {
  const { invitations, invitationsError, refreshInvitations, acceptInvitation } = useStudio();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function accept(id: string) {
    setBusyId(id);
    setError(null);
    try {
      await acceptInvitation(id);
      onAccepted?.();
    } catch (acceptError) {
      setError(acceptError instanceof Error ? acceptError.message : "No se pudo aceptar la invitación.");
    } finally {
      setBusyId(null);
    }
  }

  return <div className="collaborator-invitation-list">
    {invitationsError && <div className="dashboard-state" role="alert"><p>{invitationsError}</p><button className="secondary-button" type="button" onClick={() => void refreshInvitations().catch(() => undefined)}>Reintentar</button></div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    {invitations.map((invite) => <article className="collaborator-invitation-card" key={invite.id}>
      <div><b>{invite.studioName}</b><small>Te invitan como colaborador · Perfil: {invite.personName}</small></div>
      <button className="primary-button" type="button" disabled={busyId !== null} onClick={() => void accept(invite.id)}>
        {busyId === invite.id ? "Aceptando…" : "Aceptar invitación"}
      </button>
    </article>)}
    {invitations.length === 0 && <p className="personal-muted">No tienes invitaciones pendientes.</p>}
  </div>;
}
