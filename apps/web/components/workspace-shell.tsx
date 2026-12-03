"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { StudioProvider, StudioRequired, useStudio } from "./studio-context";
import { PersonalDashboard } from "./personal-dashboard";
import { LoadingState } from "./loading-state";

const navigation = [
  { href: "/", icon: "⌂", label: "Inicio" },
  { href: "/works", icon: "♫", label: "Obras" },
  { href: "/contracts", icon: "▤", label: "Contratos" },
  { href: "/events", icon: "▦", label: "Eventos" },
  { href: "/calendar", icon: "◷", label: "Calendario" },
  { href: "/people", icon: "◉", label: "Artistas" },
  { href: "/artists", icon: "♫", label: "Métricas" },
];

export function WorkspaceShell({ children }: Readonly<{ children: React.ReactNode }>) {
  return <StudioProvider><WorkspaceChrome>{children}</WorkspaceChrome></StudioProvider>;
}

function WorkspaceChrome({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const router = useRouter();
  const { studios, activeStudio, selectStudio, accountType, username, loading } = useStudio();
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isCollaborator = accountType === "collaborator";
  const navItems = isCollaborator
    ? [{ href: "/", icon: "◉", label: "Mi trabajo" }, { href: "/artists", icon: "♫", label: "Métricas" }, { href: "/calendar", icon: "◷", label: "Calendario" }]
    : navigation;
  const destinations = navItems;
  const current = navItems.find((item) => item.href === pathname);
  const activeLabel = pathname === "/options" ? "Opciones" : current?.label ?? "Inicio";
  const matches = destinations.filter((item) => item.label.toLowerCase().includes(search.trim().toLowerCase()));

  useEffect(() => {
    if (isCollaborator && pathname !== "/" && pathname !== "/options" && pathname !== "/artists" && pathname !== "/calendar") router.replace("/");
  }, [isCollaborator, pathname, router]);

  useEffect(() => {
    setMobileMenuOpen(false);
    setSearchOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileMenuOpen]);

  const submitSearch = () => {
    const destination = matches[0];
    if (destination) {
      router.push(destination.href);
      setSearch("");
      setSearchOpen(false);
    }
  };

  return (
    <main className="workspace">
      <aside className="sidebar">
        <Link className="brand" href="/" aria-label="LegalMusic, inicio"><span className="brand-mark">L</span><span>legal<span className="brand-light">music</span></span></Link>
        <p className="nav-label">ESTUDIO</p>
        <nav className="side-navigation" aria-label="Navegación principal">
          {navItems.map((item) => <Link className={`nav-item ${pathname === item.href ? "active" : ""}`} href={item.href} key={item.href} aria-current={pathname === item.href ? "page" : undefined}><span aria-hidden="true">{item.icon}</span>{item.label}</Link>)}
        </nav>
        <div className="sidebar-bottom"><label className="workspace-switch"><span className="avatar">{isCollaborator ? (username?.slice(0, 2).toUpperCase() ?? "YO") : "LM"}</span><span className="workspace-switch-copy"><b>{isCollaborator ? username ? `@${username}` : "Mi cuenta" : activeStudio?.name ?? "Sin estudio"}</b><small>{isCollaborator ? "Colaborador" : activeStudio?.role ?? "Espacio de trabajo"}</small></span>{!isCollaborator && studios.length > 1 && <select aria-label="Cambiar de estudio" value={activeStudio?.id ?? ""} onChange={(event) => selectStudio(event.target.value)}>{studios.map((studio) => <option key={studio.id} value={studio.id}>{studio.name}</option>)}</select>}</label></div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <Link className="mobile-brand" href="/" aria-label="LegalMusic, inicio"><span className="brand-mark">L</span></Link>
          <div className="breadcrumbs"><span className="breadcrumbs-prefix">Mi estudio <span>/</span> </span>{activeLabel}</div>
          <div className="top-actions"><button className="icon-button mobile-menu-toggle" type="button" aria-label={mobileMenuOpen ? "Cerrar menú" : "Abrir menú"} aria-expanded={mobileMenuOpen} aria-controls="mobile-navigation-panel" onClick={() => { setSearchOpen(false); setMobileMenuOpen((open) => !open); }}><span aria-hidden="true">{mobileMenuOpen ? "×" : "☰"}</span><small>Menú</small></button><div className="search-wrap"><div className="search-box" role="search"><span aria-hidden="true">⌕</span><input aria-label="Buscar secciones" placeholder="Buscar secciones" value={search} onChange={(event) => setSearch(event.target.value)} onFocus={() => setSearchOpen(true)} onKeyDown={(event) => { if (event.key === "Enter") submitSearch(); if (event.key === "Escape") setSearchOpen(false); }} /></div>{searchOpen && search.length > 0 && <div className="search-results" role="listbox" aria-label="Secciones"><span className="search-hint">IR A</span>{matches.length ? matches.map((item) => <Link href={item.href} key={item.href} role="option" onClick={() => { setSearch(""); setSearchOpen(false); }}><span aria-hidden="true">{item.icon}</span>{item.label}<small>↗</small></Link>) : <p>No se encontraron secciones.</p>}</div>}</div><button className="icon-button notification-button" aria-label="Notificaciones" type="button">♧</button><Link className="avatar user-avatar settings-shortcut" href="/options" aria-label="Opciones" title="Opciones">⚙</Link></div>
        </header>
        {mobileMenuOpen && <div className="mobile-menu-layer">
          <button className="mobile-menu-backdrop" type="button" aria-label="Cerrar menú" onClick={() => setMobileMenuOpen(false)} />
          <section className="mobile-menu-panel" id="mobile-navigation-panel" aria-label="Menú principal">
            <div className="mobile-menu-heading"><div><p className="eyebrow">LEGALMUSIC</p><h2>¿A dónde vamos?</h2></div><button className="icon-button" type="button" aria-label="Cerrar menú" onClick={() => setMobileMenuOpen(false)}>×</button></div>
            <nav className="mobile-menu-grid" aria-label="Secciones">
              {navItems.map((item) => <Link className={`mobile-menu-item ${pathname === item.href ? "active" : ""}`} href={item.href} key={item.href} aria-current={pathname === item.href ? "page" : undefined} onClick={() => setMobileMenuOpen(false)}>
                <span className="mobile-menu-icon" aria-hidden="true">{item.icon}</span><span>{item.label}</span><small aria-hidden="true">↗</small>
              </Link>)}
            </nav>
          </section>
        </div>}
        {loading ? <LoadingState label="Cargando tu espacio…" rows={4} /> : isCollaborator
          ? pathname === "/options" || pathname === "/artists" || pathname === "/calendar" ? children : <PersonalDashboard />
          : <><StudioRequired />{activeStudio && children}</>}
      </section>
    </main>
  );
}
