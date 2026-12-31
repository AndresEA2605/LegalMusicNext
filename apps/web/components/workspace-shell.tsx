"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { roleLabels, type StudioRole } from "@legalmusic/domain/access";
import { StudioProvider, useStudio } from "./studio-context";
import { CatalogAudioPlayerProvider } from "./catalog-audio-player";
import { PersonalDashboard } from "./personal-dashboard";
import { LoadingState } from "./loading-state";
import { SpaceSetupWizard } from "./space-setup-wizard";
import { useTheme } from "./theme-provider";
import { createClient } from "../lib/supabase/client";
import { CollaboratorInvitationList } from "./collaborator-invitations";
import { CollaboratorContactButton } from "./collaborator-contact-button";

const navigation = [
  { href: "/", icon: "⌂", label: "Inicio", hint: "Resumen del estudio", keywords: "panel dashboard resumen" },
  { href: "/works", icon: "♫", label: "Obras", hint: "Catálogo y porcentajes", keywords: "canciones música splits participaciones isrc iswc" },
  { href: "/contracts", icon: "▤", label: "Contratos", hint: "Acuerdos y cobros", keywords: "acuerdos pagos cobrar cuotas documentos" },
  { href: "/events", icon: "▦", label: "Eventos", hint: "Agenda y riders", keywords: "conciertos shows presentaciones técnico" },
  { href: "/calendar", icon: "◷", label: "Calendario", hint: "Vista mensual", keywords: "fechas agenda vencimientos" },
  { href: "/people", icon: "◉", label: "Artistas", hint: "Contactos y equipo", keywords: "personas contactos músicos equipo proveedores" },
  { href: "/artists", icon: "✦", label: "Métricas", hint: "Campañas y reportes", keywords: "analítica analytics rendimiento reportes" },
];

const personalOnlyPaths = new Set(["/my-works", "/my-contracts", "/my-payments", "/my-events", "/my-profile"]);
const collaboratorAllowedPaths = new Set([...personalOnlyPaths, "/options", "/artists", "/calendar"]);

function LegalMusicMark() {
  return <span className="brand-mark" aria-hidden="true">
    <svg viewBox="0 0 24 24" focusable="false">
      <path d="M14.5 4.5v11.2a3.4 3.4 0 1 1-2-3V7.1l7-1.7v8.2a3.4 3.4 0 1 1-2-3V4.9l-3 .8Z" />
      <path d="M5 7.5v9M8 5.5v13" />
    </svg>
  </span>;
}

function SearchIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="10.8" cy="10.8" r="6.3" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="m15.5 15.5 4.2 4.2" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.8" /></svg>;
}

const roleSummaries: Record<StudioRole, string> = {
  owner: "Acceso total: estudio, equipo, finanzas, catálogo y eventos.",
  admin: "Administración completa de estudio, equipo y módulos.",
  production: "Gestión de artistas, obras, contratos, eventos y riders.",
  finance: "Gestión de pagos, cuentas por pagar y documentos.",
  technical: "Edición de riders técnicos y consulta de agenda.",
  viewer: "Solo lectura en los módulos del estudio.",
};

function friendlyRole(role: string | undefined): string {
  if (!role) return "Espacio de trabajo";
  return (roleLabels as Record<string, string>)[role] ?? role;
}

function srgbChannelLuminance(channel255: number): number {
  const c = channel255 / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relativeLuminance(hex: string): number {
  const red = srgbChannelLuminance(Number.parseInt(hex.slice(1, 3), 16));
  const green = srgbChannelLuminance(Number.parseInt(hex.slice(3, 5), 16));
  const blue = srgbChannelLuminance(Number.parseInt(hex.slice(5, 7), 16));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(lumA: number, lumB: number): number {
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function WorkspaceShell({ children }: Readonly<{ children: React.ReactNode }>) {
  return <StudioProvider><CatalogAudioPlayerProvider><WorkspaceChrome>{children}</WorkspaceChrome></CatalogAudioPlayerProvider></StudioProvider>;
}

function WorkspaceChrome({ children }: Readonly<{ children: React.ReactNode }>) {
  const pathname = usePathname();
  const router = useRouter();
  const { resolved } = useTheme();
  const { studios, activeStudio, selectStudio, accountType, username, studioBranding, loading, error, refresh, spaceSetupPending, invitations } = useStudio();
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [quickNavigationOpen, setQuickNavigationOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [invitationsOpen, setInvitationsOpen] = useState(false);
  const guideRef = useRef<HTMLDivElement | null>(null);
  const invitationsRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const isCollaborator = accountType === "collaborator";
  const navItems = isCollaborator
      ? [
      { href: "/", icon: "⌂", label: "Inicio", hint: "Resumen de tu actividad", keywords: "panel dashboard estudios" },
      { href: "/my-works", icon: "♫", label: "Mis obras", hint: "Roles y porcentajes", keywords: "canciones participaciones catálogo" },
      { href: "/my-contracts", icon: "▤", label: "Mis contratos", hint: "Acuerdos asociados", keywords: "contratos acuerdos" },
      { href: "/my-payments", icon: "◷", label: "Mis pagos", hint: "Pendientes y recibidos", keywords: "pagos cobros vencimientos" },
      { href: "/my-events", icon: "▦", label: "Mis eventos", hint: "Fechas vinculadas", keywords: "eventos agenda conciertos" },
      { href: "/artists", icon: "✦", label: "Métricas", hint: "Rendimiento de tus obras", keywords: "analítica analytics reportes" },
      { href: "/calendar", icon: "◷", label: "Calendario", hint: "Fechas asignadas", keywords: "agenda eventos" },
    ]
    : navigation;
  const destinations = navItems;
  const current = navItems.find((item) => item.href === pathname);
  const activeLabel = pathname === "/options" ? "Opciones" : pathname === "/profile" ? "Perfil del estudio" : pathname === "/" ? "Inicio" : current?.label ?? (pathname === "/my-profile" ? "Mi perfil" : "Inicio");
  const matches = destinations.filter((item) => `${item.label} ${item.hint} ${item.keywords}`.toLowerCase().includes(search.trim().toLowerCase()));
  const studioLogoUrl = useMemo(
    () => studioBranding.logoPath
      ? createClient().storage.from("studio-brand-assets").getPublicUrl(studioBranding.logoPath).data.publicUrl
      : null,
    [studioBranding.logoPath],
  );
  const activeRole = activeStudio?.role as StudioRole | undefined;

  useEffect(() => {
    if (isCollaborator && pathname !== "/" && !collaboratorAllowedPaths.has(pathname)) router.replace("/");
    if (!isCollaborator && personalOnlyPaths.has(pathname)) router.replace("/");
  }, [isCollaborator, pathname, router]);

  useEffect(() => {
    const root = document.documentElement.style;
    const defaultPrimary = resolved === "light" ? "#2a9a89" : "#2ea190";
    const legacyDefaults = new Set(["#d8ff45", "#cef93c", "#b5ea1d"]);
    const rawPrimary = studioBranding.primaryColor.toLowerCase();
    const primary = /^#[0-9a-f]{6}$/i.test(studioBranding.primaryColor) && !legacyDefaults.has(rawPrimary)
      ? studioBranding.primaryColor
      : defaultPrimary;
    const accent = /^#[0-9a-f]{6}$/i.test(studioBranding.accentColor) && studioBranding.accentColor.toLowerCase() !== "#191d18"
      ? studioBranding.accentColor
      : "#1b695e";
    const luminance = relativeLuminance(primary);
    const darkInk = "#081614";
    const contrastWithDark = contrastRatio(luminance, relativeLuminance(darkInk));
    const contrastWithWhite = contrastRatio(luminance, 1);
    const inkColor = contrastWithDark >= contrastWithWhite ? darkInk : "#ffffff";
    root.setProperty("--lime", primary);
    root.setProperty("--lime-deep", `color-mix(in srgb, ${primary} 72%, #0b2621)`);
    if (resolved === "light") {
      root.setProperty("--lime-soft", luminance > 0.36
        ? `color-mix(in srgb, ${primary} 66%, #0d2b26)`
        : primary);
    } else {
      root.setProperty("--lime-soft", luminance > 0.52
        ? `color-mix(in srgb, ${primary} 80%, white)`
        : `color-mix(in srgb, ${primary} 64%, white)`);
    }
    root.setProperty("--ink", inkColor);
    root.setProperty("--accent-surface", resolved === "light"
      ? `color-mix(in srgb, ${primary} 15%, transparent)`
      : `color-mix(in srgb, ${primary} 18%, transparent)`);
    root.setProperty("--studio-accent", accent);
  }, [studioBranding.primaryColor, studioBranding.accentColor, resolved]);

  useEffect(() => {
    setMobileMenuOpen(false);
    setQuickNavigationOpen(false);
    setSearchOpen(false);
    setGuideOpen(false);
    setInvitationsOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!searchOpen) return;
    const frame = window.requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [searchOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen && !quickNavigationOpen && !guideOpen && !invitationsOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (guideOpen) {
          setGuideOpen(false);
          guideRef.current?.querySelector("button")?.focus();
        }
        if (invitationsOpen) {
          setInvitationsOpen(false);
          invitationsRef.current?.querySelector("button")?.focus();
        }
        setMobileMenuOpen(false);
        setQuickNavigationOpen(false);
      }
    };
    const closeOnOutsideClick = (event: MouseEvent) => {
      if (guideOpen && guideRef.current && !guideRef.current.contains(event.target as Node)) {
        setGuideOpen(false);
      }
      if (invitationsOpen && invitationsRef.current && !invitationsRef.current.contains(event.target as Node)) setInvitationsOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    window.addEventListener("mousedown", closeOnOutsideClick);
    return () => {
      window.removeEventListener("keydown", closeOnEscape);
      window.removeEventListener("mousedown", closeOnOutsideClick);
    };
  }, [mobileMenuOpen, quickNavigationOpen, guideOpen, invitationsOpen]);

  const submitSearch = () => {
    const destination = matches[0];
    if (destination) {
      router.push(destination.href);
      setSearch("");
      setSearchOpen(false);
    }
  };

  async function signOutFromError() {
    await createClient().auth.signOut({ scope: "local" }).catch(() => undefined);
    try { window.localStorage.removeItem("legalmusic-active-studio-v1"); } catch { /* ignore */ }
    window.location.assign("/access");
  }

  if (loading) {
    return (
      <main className="auth-stage setup-stage">
        <div className="setup-wizard-card">
          <LoadingState label="Cargando tu espacio…" rows={4} />
        </div>
      </main>
    );
  }

  if (error && !activeStudio && !(isCollaborator && studios.length > 0)) {
    return (
      <main className="auth-stage setup-stage">
        <section className="auth-single-card" role="alert">
          <h1>No se pudo cargar tu espacio</h1>
          <p className="auth-subtitle">{error}</p>
          <div className="setup-error-actions">
            <button className="primary-button" type="button" onClick={() => void refresh(true)}>
              Reintentar
            </button>
            <button className="secondary-button" type="button" onClick={() => void signOutFromError()}>
              Cerrar sesión
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (spaceSetupPending) {
    return <SpaceSetupWizard />;
  }

  return (
    <>
      <a className="skip-link" href="#main-content">Saltar al contenido principal</a>
      <div className="workspace">
      <aside className={`sidebar ${isCollaborator ? "sidebar-collaborator" : ""}`}>
        <Link className="brand" href="/" aria-label="LegalMusic, inicio"><LegalMusicMark /><span>legal<span className="brand-light">music</span></span></Link>
        <p className="nav-label">{isCollaborator ? "TU ESPACIO" : "ESTUDIO"}</p>
        <nav className="side-navigation" aria-label="Navegación principal">
          {navItems.map((item) => <Link className={`nav-item ${pathname === item.href ? "active" : ""}`} href={item.href} key={item.href} aria-current={pathname === item.href ? "page" : undefined} title={item.hint}><span className="nav-icon" aria-hidden="true">{item.icon}</span><span className="nav-copy">{item.label}</span></Link>)}
        </nav>
        <div className="sidebar-bottom">
          {isCollaborator
            ? <Link className={`workspace-switch ${pathname === "/my-profile" ? "workspace-switch-active" : ""}`} href="/my-profile" aria-label="Abrir mi perfil artístico"><span className="avatar">{username?.slice(0, 2).toUpperCase() ?? "YO"}</span><span className="workspace-switch-copy"><b>{username ? `@${username}` : "Mi cuenta"}</b><small>Mi perfil artístico</small></span><span className="workspace-profile-arrow" aria-hidden="true">↗</span></Link>
            : <>
              <Link className={`workspace-switch ${pathname === "/profile" ? "workspace-switch-active" : ""}`} href="/profile" aria-label="Abrir perfil del estudio">
                <span className="avatar studio-switch-avatar">{studioLogoUrl ? <img src={studioLogoUrl} alt="" /> : activeStudio?.name.slice(0, 2).toUpperCase() ?? "LM"}</span>
                <span className="workspace-switch-copy"><b>{activeStudio?.name ?? "Sin estudio"}</b><small>{friendlyRole(activeStudio?.role)} · Perfil</small></span>
                <span className="workspace-profile-arrow" aria-hidden="true">↗</span>
              </Link>
              {studios.length > 1 && <select className="workspace-studio-select" aria-label="Cambiar de estudio" value={activeStudio?.id ?? ""} onChange={(event) => selectStudio(event.target.value)}>{studios.map((studio) => <option key={studio.id} value={studio.id}>{studio.name}</option>)}</select>}
            </>}
        </div>
      </aside>

      <section className="main-area">
        <header className="topbar">
          <Link className="mobile-brand" href="/" aria-label="LegalMusic, inicio"><LegalMusicMark /></Link>
          <div className="topbar-title">
            <span className="breadcrumbs-prefix">{isCollaborator ? "Portal personal" : (activeStudio?.name ?? "Mi estudio")}</span>
            <strong className="topbar-page-title">{activeLabel}</strong>
          </div>
          <div className="top-actions">
            <button className="icon-button mobile-menu-toggle" type="button" aria-label={mobileMenuOpen ? "Cerrar menú" : "Abrir menú"} aria-expanded={mobileMenuOpen} aria-controls="mobile-navigation-panel" onClick={() => { setSearchOpen(false); setQuickNavigationOpen(false); setMobileMenuOpen((open) => !open); }}><span aria-hidden="true">{mobileMenuOpen ? "×" : "☰"}</span><small>Menú</small></button>
            <div className={`search-wrap ${searchOpen ? "search-is-open" : ""}`}>
              <button className="icon-button search-trigger" type="button" aria-label={searchOpen ? "Cerrar búsqueda" : "Buscar secciones"} aria-expanded={searchOpen} onClick={() => { setMobileMenuOpen(false); setQuickNavigationOpen(false); setSearchOpen((open) => !open); }}><SearchIcon /></button>
              <div className={`search-box ${searchOpen ? "search-box-mobile-open" : ""}`} role="search"><SearchIcon /><input ref={searchInputRef} aria-label="Buscar secciones" placeholder="Buscar sección…" value={search} onChange={(event) => setSearch(event.target.value)} onFocus={() => setSearchOpen(true)} onKeyDown={(event) => { if (event.key === "Enter") submitSearch(); if (event.key === "Escape") { setSearchOpen(false); setSearch(""); } if (event.key === "ArrowDown") { event.preventDefault(); event.currentTarget.closest(".search-wrap")?.querySelector<HTMLAnchorElement>(".search-results a")?.focus(); } }} /></div>
              {searchOpen && search.length > 0 && <div className="search-results" aria-label="Secciones"><span className="search-hint">IR A</span>{matches.length ? matches.map((item) => <Link href={item.href} key={item.href} onClick={() => { setSearch(""); setSearchOpen(false); }}><span aria-hidden="true">{item.icon}</span><span><b>{item.label}</b><small className="search-item-hint">{item.hint}</small></span><small>{String.fromCharCode(8599)}</small></Link>) : <p>No hay secciones con ese nombre.</p>}</div>}
            </div>
              {isCollaborator
              ? <>
                <CollaboratorContactButton />
                <div className="topbar-guide-wrap collaborator-notifications" ref={invitationsRef}>
                  <button className="icon-button notification-button" type="button" aria-label={`Invitaciones a estudios${invitations.length ? `: ${invitations.length} pendientes` : ""}`} aria-expanded={invitationsOpen} title="Invitaciones a estudios" onClick={() => { setGuideOpen(false); setInvitationsOpen((open) => !open); }}>
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.8" /></svg>{invitations.length > 0 && <span className="notification-count">{invitations.length > 9 ? "9+" : invitations.length}</span>}
                  </button>
                  {invitationsOpen && <div className="topbar-guide-popover collaborator-invitations-popover" role="dialog" aria-label="Invitaciones a estudios">
                    <p className="eyebrow">NOTIFICACIONES</p><b>Invitaciones a estudios</b>
                    <CollaboratorInvitationList />
                    <Link className="invitation-profile-link" href="/my-profile#requests" onClick={() => setInvitationsOpen(false)}>Ver solicitudes de mi perfil <span>↗</span></Link>
                  </div>}
                </div>
              </>
              : <div className="topbar-guide-wrap" ref={guideRef}>
                <button className="icon-button notification-button" aria-label="Ayuda y permisos del estudio" aria-haspopup="dialog" aria-expanded={guideOpen} title="Guía rápida y tu rol" type="button" onClick={() => setGuideOpen((open) => !open)}>?</button>
                {guideOpen && <div className="topbar-guide-popover" role="dialog" aria-label="Guía rápida del estudio">
                  <p className="eyebrow">TU ESPACIO ACTUAL</p>
                  <b>{activeStudio?.name ?? "Sin estudio"}</b>
                  <span className="guide-role-pill">{friendlyRole(activeStudio?.role)}</span>
                  <p>{activeRole && roleSummaries[activeRole] ? roleSummaries[activeRole] : "Selecciona o crea un estudio para comenzar a operar."}</p>
                  <div className="topbar-guide-links">
                    <Link href="/people" onClick={() => setGuideOpen(false)}>1. Artistas y contactos <span>↗</span></Link>
                    <Link href="/works" onClick={() => setGuideOpen(false)}>2. Obras y porcentajes <span>↗</span></Link>
                    <Link href="/contracts" onClick={() => setGuideOpen(false)}>3. Contratos y cobros <span>↗</span></Link>
                    <Link href="/options" onClick={() => setGuideOpen(false)}>Apariencia y equipo <span>↗</span></Link>
                  </div>
                </div>}
              </div>}
            <Link className="avatar user-avatar settings-shortcut" href="/options" aria-label="Opciones" title="Opciones y apariencia">⚙</Link>
          </div>
        </header>
        {mobileMenuOpen && <div className="mobile-menu-layer">
          <button className="mobile-menu-backdrop" type="button" aria-label="Cerrar menú" onClick={() => setMobileMenuOpen(false)} />
          <section className="mobile-menu-panel" id="mobile-navigation-panel" aria-label="Menú principal">
            <div className="mobile-menu-heading"><div><p className="eyebrow">LEGALMUSIC</p><h2>¿A dónde vamos?</h2></div><button className="icon-button" type="button" aria-label="Cerrar menú" onClick={() => setMobileMenuOpen(false)}>×</button></div>
            {isCollaborator ? <Link className="mobile-studio-profile-link" href="/my-profile" onClick={() => setMobileMenuOpen(false)}>
              <span className="avatar">{username?.slice(0, 2).toUpperCase() ?? "YO"}</span><span><b>{username ? `@${username}` : "Mi perfil"}</b><small>Personaliza tu perfil artístico</small></span><span aria-hidden="true">↗</span>
            </Link> : <>
              <Link className="mobile-studio-profile-link" href="/profile" onClick={() => setMobileMenuOpen(false)}>
                <span className="avatar studio-switch-avatar">{studioLogoUrl ? <img src={studioLogoUrl} alt="" /> : activeStudio?.name.slice(0, 2).toUpperCase() ?? "LM"}</span>
                <span><b>{activeStudio?.name ?? "Perfil del estudio"}</b><small>{friendlyRole(activeStudio?.role)} · Ver perfil</small></span><span aria-hidden="true">↗</span>
              </Link>
              {studios.length > 1 && (
                <label className="mobile-studio-switcher">
                  <span>Cambiar de estudio</span>
                  <select
                    className="workspace-studio-select"
                    aria-label="Cambiar de estudio"
                    value={activeStudio?.id ?? ""}
                    onChange={(event) => {
                      selectStudio(event.target.value);
                      setMobileMenuOpen(false);
                    }}
                  >
                    {studios.map((studio) => <option key={studio.id} value={studio.id}>{studio.name}</option>)}
                  </select>
                </label>
              )}
            </>}
            <nav className="mobile-menu-grid" aria-label="Secciones">
              {navItems.map((item) => <Link className={`mobile-menu-item ${pathname === item.href ? "active" : ""}`} href={item.href} key={item.href} aria-current={pathname === item.href ? "page" : undefined} onClick={() => setMobileMenuOpen(false)}>
                <span className="mobile-menu-icon" aria-hidden="true">{item.icon}</span><span className="mobile-menu-copy">{item.label}</span><small className="mobile-menu-arrow" aria-hidden="true">↗</small>
              </Link>)}
              <Link className={`mobile-menu-item ${pathname === "/options" ? "active" : ""}`} href="/options" aria-current={pathname === "/options" ? "page" : undefined} onClick={() => setMobileMenuOpen(false)}>
                <span className="mobile-menu-icon" aria-hidden="true">⚙</span><span className="mobile-menu-copy">Opciones</span><small className="mobile-menu-arrow" aria-hidden="true">↗</small>
              </Link>
            </nav>
          </section>
        </div>}
        <div className={`mobile-quick-nav ${quickNavigationOpen ? "is-open" : ""}`}>
          <nav className="mobile-quick-nav-list" id="mobile-quick-nav-list" aria-label="Accesos rápidos" hidden={!quickNavigationOpen}>
            {navItems.map((item) => <Link className={`mobile-quick-nav-link ${pathname === item.href ? "active" : ""}`} href={item.href} key={item.href} aria-current={pathname === item.href ? "page" : undefined} onClick={() => setQuickNavigationOpen(false)}>
              <span>{item.label}</span><span className="mobile-quick-nav-icon" aria-hidden="true">{item.icon}</span>
            </Link>)}
          </nav>
          <button
            className="mobile-quick-nav-toggle"
            type="button"
            aria-label={quickNavigationOpen ? "Cerrar accesos rápidos" : "Abrir accesos rápidos"}
            aria-expanded={quickNavigationOpen}
            aria-controls="mobile-quick-nav-list"
            onClick={() => { setMobileMenuOpen(false); setSearchOpen(false); setQuickNavigationOpen((open) => !open); }}
          >
            <span aria-hidden="true">{quickNavigationOpen ? "×" : "+"}</span>
          </button>
        </div>
        <main id="main-content" className="workspace-main-content" tabIndex={-1}>
          {isCollaborator
            ? pathname === "/" ? <PersonalDashboard /> : collaboratorAllowedPaths.has(pathname) ? children : <PersonalDashboard />
            : children}
        </main>
      </section>
    </div>
    </>
  );
}
