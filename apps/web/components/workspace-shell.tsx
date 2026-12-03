"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { StudioProvider, StudioRequired, useStudio } from "./studio-context";
import { PersonalDashboard } from "./personal-dashboard";
import { LoadingState } from "./loading-state";
import { createClient } from "../lib/supabase/client";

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
  const { studios, activeStudio, selectStudio, accountType, username, studioBranding, loading } = useStudio();
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const isCollaborator = accountType === "collaborator";
  const navItems = isCollaborator
    ? [{ href: "/", icon: "◉", label: "Mi trabajo" }, { href: "/my-profile", icon: "◎", label: "Mi perfil" }, { href: "/artists", icon: "♫", label: "Métricas" }, { href: "/calendar", icon: "◷", label: "Calendario" }]
    : navigation;
  const destinations = navItems;
  const current = navItems.find((item) => item.href === pathname);
  const activeLabel = pathname === "/options" ? "Opciones" : pathname === "/profile" ? "Perfil del estudio" : current?.label ?? (pathname === "/my-profile" ? "Mi perfil" : "Inicio");
  const matches = destinations.filter((item) => item.label.toLowerCase().includes(search.trim().toLowerCase()));
  const studioLogoUrl = useMemo(
    () => studioBranding.logoPath
      ? createClient().storage.from("studio-brand-assets").getPublicUrl(studioBranding.logoPath).data.publicUrl
      : null,
    [studioBranding.logoPath],
  );

  useEffect(() => {
    if (isCollaborator && pathname !== "/" && pathname !== "/options" && pathname !== "/artists" && pathname !== "/calendar" && pathname !== "/my-profile") router.replace("/");
    if (!isCollaborator && pathname === "/my-profile") router.replace("/");
  }, [isCollaborator, pathname, router]);

  useEffect(() => {
    const root = document.documentElement.style;
    const primary = /^#[0-9a-f]{6}$/i.test(studioBranding.primaryColor) ? studioBranding.primaryColor : "#d8ff45";
    const accent = /^#[0-9a-f]{6}$/i.test(studioBranding.accentColor) ? studioBranding.accentColor : "#191d18";
    const red = Number.parseInt(primary.slice(1, 3), 16) / 255;
    const green = Number.parseInt(primary.slice(3, 5), 16) / 255;
    const blue = Number.parseInt(primary.slice(5, 7), 16) / 255;
    const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    root.setProperty("--lime", primary);
    root.setProperty("--lime-soft", luminance > 0.55
      ? `color-mix(in srgb, ${primary} 72%, white)`
      : `color-mix(in srgb, ${primary} 28%, var(--text))`);
    root.setProperty("--ink", luminance > 0.55 ? "#171b14" : "#f8faef");
    root.setProperty("--accent-surface", `color-mix(in srgb, ${primary} 14%, transparent)`);
    root.setProperty("--studio-accent", accent);
  }, [studioBranding.primaryColor, studioBranding.accentColor]);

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
        <p className="nav-label">{isCollaborator ? "TU ESPACIO" : "ESTUDIO"}</p>
        <nav className="side-navigation" aria-label="Navegación principal">
          {navItems.map((item) => <Link className={`nav-item ${pathname === item.href ? "active" : ""}`} href={item.href} key={item.href} aria-current={pathname === item.href ? "page" : undefined}><span aria-hidden="true">{item.icon}</span>{item.label}</Link>)}
        </nav>
        <div className="sidebar-bottom">
          {isCollaborator
            ? <Link className={`workspace-switch ${pathname === "/my-profile" ? "workspace-switch-active" : ""}`} href="/my-profile" aria-label="Abrir mi perfil artístico"><span className="avatar">{username?.slice(0, 2).toUpperCase() ?? "YO"}</span><span className="workspace-switch-copy"><b>{username ? `@${username}` : "Mi cuenta"}</b><small>Mi perfil artístico</small></span><span className="workspace-profile-arrow" aria-hidden="true">↗</span></Link>
            : <>
              <Link className={`workspace-switch ${pathname === "/profile" ? "workspace-switch-active" : ""}`} href="/profile" aria-label="Abrir perfil del estudio">
                <span className="avatar studio-switch-avatar">{studioLogoUrl ? <img src={studioLogoUrl} alt="" /> : activeStudio?.name.slice(0, 2).toUpperCase() ?? "LM"}</span>
                <span className="workspace-switch-copy"><b>{activeStudio?.name ?? "Sin estudio"}</b><small>{activeStudio?.role ?? "Espacio de trabajo"} · Perfil</small></span>
                <span className="workspace-profile-arrow" aria-hidden="true">↗</span>
              </Link>
              {studios.length > 1 && <select className="workspace-studio-select" aria-label="Cambiar de estudio" value={activeStudio?.id ?? ""} onChange={(event) => selectStudio(event.target.value)}>{studios.map((studio) => <option key={studio.id} value={studio.id}>{studio.name}</option>)}</select>}
            </>}
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <Link className="mobile-brand" href="/" aria-label="LegalMusic, inicio"><span className="brand-mark">L</span></Link>
          <div className="breadcrumbs"><span className="breadcrumbs-prefix">Mi estudio <span>/</span> </span>{activeLabel}</div>
          <div className="top-actions"><button className="icon-button mobile-menu-toggle" type="button" aria-label={mobileMenuOpen ? "Cerrar menú" : "Abrir menú"} aria-expanded={mobileMenuOpen} aria-controls="mobile-navigation-panel" onClick={() => { setSearchOpen(false); setMobileMenuOpen((open) => !open); }}><span aria-hidden="true">{mobileMenuOpen ? "×" : "☰"}</span><small>Menú</small></button><div className="search-wrap"><div className="search-box" role="search"><span aria-hidden="true">⌕</span><input aria-label="Buscar secciones" placeholder="Buscar secciones" value={search} onChange={(event) => setSearch(event.target.value)} onFocus={() => setSearchOpen(true)} onKeyDown={(event) => { if (event.key === "Enter") submitSearch(); if (event.key === "Escape") setSearchOpen(false); }} /></div>{searchOpen && search.length > 0 && <div className="search-results" role="listbox" aria-label="Secciones"><span className="search-hint">IR A</span>{matches.length ? matches.map((item) => <Link href={item.href} key={item.href} role="option" onClick={() => { setSearch(""); setSearchOpen(false); }}><span aria-hidden="true">{item.icon}</span>{item.label}<small>↗</small></Link>) : <p>No se encontraron secciones.</p>}</div>}</div>{isCollaborator ? <Link className="icon-button notification-button" href="/my-profile#requests" aria-label="Solicitudes y avisos">♧</Link> : <button className="icon-button notification-button" aria-label="Notificaciones" type="button">♧</button>}<Link className="avatar user-avatar settings-shortcut" href="/options" aria-label="Opciones" title="Opciones">⚙</Link></div>
        </header>
        {mobileMenuOpen && <div className="mobile-menu-layer">
          <button className="mobile-menu-backdrop" type="button" aria-label="Cerrar menú" onClick={() => setMobileMenuOpen(false)} />
          <section className="mobile-menu-panel" id="mobile-navigation-panel" aria-label="Menú principal">
            <div className="mobile-menu-heading"><div><p className="eyebrow">LEGALMUSIC</p><h2>¿A dónde vamos?</h2></div><button className="icon-button" type="button" aria-label="Cerrar menú" onClick={() => setMobileMenuOpen(false)}>×</button></div>
            {isCollaborator ? <Link className="mobile-studio-profile-link" href="/my-profile" onClick={() => setMobileMenuOpen(false)}>
              <span className="avatar">{username?.slice(0, 2).toUpperCase() ?? "YO"}</span><span><b>{username ? `@${username}` : "Mi perfil"}</b><small>Personaliza tu perfil artístico</small></span><span aria-hidden="true">↗</span>
            </Link> : <Link className="mobile-studio-profile-link" href="/profile" onClick={() => setMobileMenuOpen(false)}>
              <span className="avatar studio-switch-avatar">{studioLogoUrl ? <img src={studioLogoUrl} alt="" /> : activeStudio?.name.slice(0, 2).toUpperCase() ?? "LM"}</span>
              <span><b>{activeStudio?.name ?? "Perfil del estudio"}</b><small>Ver y personalizar perfil</small></span><span aria-hidden="true">↗</span>
            </Link>}
            <nav className="mobile-menu-grid" aria-label="Secciones">
              {navItems.map((item) => <Link className={`mobile-menu-item ${pathname === item.href ? "active" : ""}`} href={item.href} key={item.href} aria-current={pathname === item.href ? "page" : undefined} onClick={() => setMobileMenuOpen(false)}>
                <span className="mobile-menu-icon" aria-hidden="true">{item.icon}</span><span>{item.label}</span><small aria-hidden="true">↗</small>
              </Link>)}
            </nav>
          </section>
        </div>}
        {loading ? <LoadingState label="Cargando tu espacio…" rows={4} /> : isCollaborator
          ? pathname === "/options" || pathname === "/artists" || pathname === "/calendar" || pathname === "/my-profile" ? children : <PersonalDashboard />
          : <><StudioRequired />{activeStudio && children}</>}
      </section>
    </main>
  );
}
