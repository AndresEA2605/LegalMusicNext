"use client";

import { useEffect, useState } from "react";
import { createClient } from "../lib/supabase/client";
import { useStudio } from "./studio-context";

type PersonOption = { id: string; display_name: string };

export function CollaboratorInvite() {
  const { activeStudio } = useStudio();
  const [people, setPeople] = useState<PersonOption[]>([]);
  const [personId, setPersonId] = useState("");
  const [username, setUsername] = useState("");
  const [loadingPeople, setLoadingPeople] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const canInvite = activeStudio?.role === "owner" || activeStudio?.role === "admin";

  useEffect(() => {
    let active = true;
    if (!activeStudio || !canInvite) {
      setPeople([]);
      return () => { active = false; };
    }

    setLoadingPeople(true);
    void (async () => {
      try {
        const { data, error: queryError } = await createClient()
          .from("people")
          .select("id, display_name")
          .eq("studio_id", activeStudio.id)
          .order("display_name", { ascending: true });
        if (!active) return;
        if (queryError) {
          setError(queryError.message);
          setPeople([]);
        } else {
          setPeople(data ?? []);
          setPersonId((current) => data?.some((person) => person.id === current) ? current : data?.[0]?.id ?? "");
        }
      } catch (queryError) {
        if (active) setError(queryError instanceof Error ? queryError.message : "No se pudieron cargar los contactos.");
      } finally {
        if (active) setLoadingPeople(false);
      }
    })();

    return () => { active = false; };
  }, [activeStudio?.id, canInvite]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeStudio || !personId) return;
    setSending(true);
    setError(null);
    setSuccess(null);
    try {
      const { error: inviteError } = await createClient().rpc("invite_studio_collaborator", {
        p_studio_id: activeStudio.id,
        p_username: username.trim().toLowerCase(),
        p_person_id: personId,
      });
      if (inviteError) throw inviteError;
      setSuccess(`Invitación creada para @${username.trim().toLowerCase()}. Su acceso se activará al iniciar sesión o revisar invitaciones; el acceso quedará vinculado al contacto seleccionado.`);
      setUsername("");
    } catch (inviteError) {
      setError(inviteError instanceof Error ? inviteError.message : "No se pudo enviar la invitación.");
    } finally {
      setSending(false);
    }
  }

  if (!canInvite) return null;

  return <section className="settings-section collaborator-invite" aria-labelledby="collaborator-invite-title">
    <div><h2 id="collaborator-invite-title">Equipo colaborador</h2><p>Invita una cuenta existente y vincúlala con su contacto para limitar el acceso a su participación.</p></div>
    <form className="collaborator-invite-form" onSubmit={(event) => void submit(event)}>
      <label>Nombre de usuario<input required minLength={3} maxLength={30} pattern="[a-zA-Z0-9][a-zA-Z0-9._\-]{2,29}" autoComplete="off" value={username} onChange={(event) => setUsername(event.target.value.toLowerCase())} placeholder="ej. maria.artista" /></label>
      <label>Contacto correspondiente<select required value={personId} disabled={loadingPeople || people.length === 0} onChange={(event) => setPersonId(event.target.value)}><option value="">{loadingPeople ? "Cargando contactos…" : people.length ? "Selecciona un contacto" : "Agrega primero una persona"}</option>{people.map((person) => <option value={person.id} key={person.id}>{person.display_name}</option>)}</select></label>
      <button className="primary-button" type="submit" disabled={sending || loadingPeople || !personId}>{sending ? "Enviando…" : "Invitar colaborador"} <span aria-hidden="true">›</span></button>
    </form>
    <p className="personal-muted">El usuario debe haber creado su cuenta antes. No se envía un correo con información privada; comparte con esa persona que revise su espacio de LegalMusic.</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    {success && <p className="access-message" role="status">{success}</p>}
  </section>;
}
