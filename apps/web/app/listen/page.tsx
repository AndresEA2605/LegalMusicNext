import type { Metadata } from "next";
import { SharedAudioPreview } from "../../components/shared-audio-preview";

export const metadata: Metadata = {
  title: "Vista previa de audio | LegalMusic",
  description: "Escucha una vista previa de audio compartida.",
  robots: { index: false, follow: false, noarchive: true },
};

export default function SharedAudioPage() {
  return <SharedAudioPreview />;
}
