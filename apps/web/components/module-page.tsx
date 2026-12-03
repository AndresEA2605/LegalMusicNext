import Link from "next/link";

type ModulePageProps = { title: string; description: string; icon: string };

export function ModulePage({ title, description, icon }: ModulePageProps) {
  return <div className="content module-content"><div className="welcome-row"><div><p className="eyebrow">MI ESTUDIO</p><h1>{title}<span className="period">.</span></h1><p className="subheading">{description}</p></div></div><section className="module-empty"><span className="module-icon" aria-hidden="true">{icon}</span><h2>Tu espacio de {title.toLowerCase()}</h2><p>Esta sección está lista para organizar la información de tu estudio.</p><Link className="text-link" href="/">Volver al inicio <span>↗</span></Link></section></div>;
}
