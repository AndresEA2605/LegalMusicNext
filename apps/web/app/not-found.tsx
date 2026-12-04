import Link from "next/link";

export default function NotFound() {
  return (
    <div className="content module-content">
      <div className="welcome-row">
        <div>
          <p className="eyebrow">RUTA NO ENCONTRADA</p>
          <h1>Página no disponible<span className="period">.</span></h1>
          <p className="subheading">La dirección que intentaste abrir no existe o fue movida.</p>
        </div>
      </div>
      <section className="dashboard-state">
        <p>Puedes volver al inicio para continuar trabajando en tu estudio.</p>
        <Link className="primary-button" href="/">Volver al inicio <span aria-hidden="true">↗</span></Link>
      </section>
    </div>
  );
}
