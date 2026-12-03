"use client";

import { CollaboratorProfile } from "../../components/collaborator-profile";
import { useStudio } from "../../components/studio-context";

export default function MyProfilePage() {
  const { accountType } = useStudio();
  return accountType === "collaborator" ? <CollaboratorProfile /> : null;
}
