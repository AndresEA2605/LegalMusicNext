import { LoadingState } from "../components/loading-state";

export default function Loading() {
  return <div className="content module-content route-loading">
    <LoadingState label="Preparando la sección…" rows={5} />
  </div>;
}
