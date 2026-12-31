export type CollaboratorContactRequestType = "obra" | "pago" | "contrato" | "evento" | "perfil" | "otro";

export type CollaboratorContactIntent = {
  studioId?: string;
  requestType: CollaboratorContactRequestType;
  initialMessage: string;
};

const openContactEvent = "legalmusic:open-collaborator-contact";

export function openCollaboratorContact(intent: CollaboratorContactIntent) {
  window.dispatchEvent(new CustomEvent<CollaboratorContactIntent>(openContactEvent, { detail: intent }));
}

export function listenForCollaboratorContact(listener: (intent: CollaboratorContactIntent) => void) {
  const handleOpen = (event: Event) => {
    listener((event as CustomEvent<CollaboratorContactIntent>).detail);
  };
  window.addEventListener(openContactEvent, handleOpen);
  return () => window.removeEventListener(openContactEvent, handleOpen);
}
