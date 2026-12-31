"use client";

import Link from "next/link";

import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "../lib/supabase/client";
import { useStudio } from "./studio-context";

const bucket = "studio-brand-assets";
const maxLogoSize = 3 * 1024 * 1024;
const allowedLogoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

type ProfileForm = {
  name: string;
  description: string;
  logoPath: string;
  coverPath: string;
  primaryColor: string;
  accentColor: string;
  tagline: string;
  specialties: string;
  location: string;
  email: string;
  phone: string;
  website: string;
  instagram: string;
  youtube: string;
  spotify: string;
};

const emptyProfile: ProfileForm = {
  name: "",
  description: "",
  logoPath: "",
  coverPath: "",
  primaryColor: "#2ea190",
  accentColor: "#ffffff",
  tagline: "",
  specialties: "",
  location: "",
  email: "",
  phone: "",
  website: "",
  instagram: "",
  youtube: "",
  spotify: "",
};

function messageFrom(error: unknown) {
  if (
    typeof error === "object"
    && error !== null
    && "code" in error
    && (error.code === "PGRST205" || error.code === "PGRST204")
  ) {
    return "Falta aplicar la migración del perfil de marca en Supabase. Aplica las migraciones pendientes y vuelve a intentarlo.";
  }
  return error instanceof Error ? error.message : "No se pudo guardar el perfil del estudio.";
}

export function StudioBrandProfile() {
  const searchParams = useSearchParams();
  const { activeStudio, accountType, renameStudio, studioBranding, studioBrandingLoading, studioBrandingError, updateStudioBranding } = useStudio();
  const canEdit = activeStudio?.role === "owner" || activeStudio?.role === "admin";
  const [form, setForm] = useState<ProfileForm>(emptyProfile);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mpToken, setMpToken] = useState("");
  const [mpConfigured, setMpConfigured] = useState(false);
  const [mpSaving, setMpSaving] = useState(false);
  const [mpNotice, setMpNotice] = useState<string | null>(null);
  const [mpError, setMpError] = useState<string | null>(null);

  useEffect(() => {
    if (studioBrandingLoading || !activeStudio || accountType === "collaborator") return;
    setError(studioBrandingError);
    setForm({
      name: activeStudio.name,
      description: studioBranding.description,
      logoPath: studioBranding.logoPath,
      coverPath: studioBranding.coverPath,
      primaryColor: studioBranding.primaryColor,
      accentColor: studioBranding.accentColor,
      tagline: studioBranding.tagline,
      specialties: studioBranding.specialties,
      location: studioBranding.location,
      email: studioBranding.email,
      phone: studioBranding.phone,
      website: studioBranding.website,
      instagram: studioBranding.instagram,
      youtube: studioBranding.youtube,
      spotify: studioBranding.spotify,
    });
    setLogoFile(null);
    setCoverFile(null);
  }, [activeStudio?.id, accountType, studioBranding, studioBrandingLoading, studioBrandingError]);

  useEffect(() => {
    const logoUrl = logoFile
      ? URL.createObjectURL(logoFile)
      : form.logoPath ? createClient().storage.from(bucket).getPublicUrl(form.logoPath).data.publicUrl : null;
    const coverUrl = coverFile
      ? URL.createObjectURL(coverFile)
      : form.coverPath ? createClient().storage.from(bucket).getPublicUrl(form.coverPath).data.publicUrl : null;
    setLogoPreview(logoUrl);
    setCoverPreview(coverUrl);
    return () => {
      if (logoFile && logoUrl) URL.revokeObjectURL(logoUrl);
      if (coverFile && coverUrl) URL.revokeObjectURL(coverUrl);
    };
  }, [form.logoPath, form.coverPath, logoFile, coverFile]);

  useEffect(() => {
    if (!activeStudio?.id || !canEdit) return;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/studio-integrations/mercadopago?studioId=${encodeURIComponent(activeStudio.id)}`, { cache: "no-store" });
        const data = await res.json().catch(() => ({}));
        if (!cancelled && res.ok) setMpConfigured(Boolean((data as any).configured));
      } catch { /* ignore */ }
    })();
    return () => { cancelled = true; };
  }, [activeStudio?.id, canEdit]);

  useEffect(() => {
    const mp = searchParams.get("mp");
    const msg = searchParams.get("msg");
    if (mp === "ok") { setMpNotice(msg || "Mercado Pago conectado."); setMpConfigured(true); }
    else if (mp === "error") { setMpError(msg || "No se pudo conectar Mercado Pago."); }
  }, [searchParams]);

  async function saveMpToken() {
    if (!activeStudio?.id) return;
    setMpSaving(true); setMpError(null); setMpNotice(null);
    try {
      const res = await fetch("/api/studio-integrations/mercadopago", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studioId: activeStudio.id, accessToken: mpToken.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as any).error || "No se pudo guardar la integración.");
      setMpConfigured(Boolean((data as any).configured));
      setMpToken("");
      setMpNotice((data as any).configured ? "Token de Mercado Pago guardado. Los links automáticos se cobrarán en esta cuenta." : "Integración de Mercado Pago eliminada.");
    } catch (e) {
      setMpError(e instanceof Error ? e.message : "No se pudo guardar la integración.");
    } finally {
      setMpSaving(false);
    }
  }

  async function removeMpToken() {
    if (!activeStudio?.id) return;
    setMpSaving(true); setMpError(null); setMpNotice(null);
    try {
      const res = await fetch("/api/studio-integrations/mercadopago", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ studioId: activeStudio.id, accessToken: "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error((data as any).error || "No se pudo eliminar la integración.");
      setMpConfigured(false);
      setMpToken("");
      setMpNotice("Integración de Mercado Pago eliminada.");
    } catch (e) {
      setMpError(e instanceof Error ? e.message : "No se pudo eliminar la integración.");
    } finally {
      setMpSaving(false);
    }
  }

  if (accountType === "collaborator" || !activeStudio) return null;

  function updateField<K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function chooseLogo(event: ChangeEvent<HTMLInputElement>) {
    chooseImage(event, setLogoFile);
  }

  function chooseCover(event: ChangeEvent<HTMLInputElement>) {
    chooseImage(event, setCoverFile);
  }

  function chooseImage(event: ChangeEvent<HTMLInputElement>, setFile: (file: File | null) => void) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    setError(null);
    setNotice(null);
    if (!file) return;
    if (!allowedLogoTypes.has(file.type)) {
      setError("La imagen debe ser JPG, PNG o WebP.");
      return;
    }
    if (file.size === 0 || file.size > maxLogoSize) {
      setError("La imagen debe pesar más de 0 y como máximo 3 MB.");
      return;
    }
    setFile(file);
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setError(null);
    setNotice(null);

    const supabase = createClient();
    const oldAssetPaths = [form.logoPath, form.coverPath].filter(Boolean);
    let newLogoPath: string | null = null;
    let newCoverPath: string | null = null;
    try {
      const uploadImage = async (file: File) => {
        const extension = file.type === "image/jpeg" ? "jpg" : file.type.slice("image/".length);
        const path = `${activeStudio.id}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage.from(bucket).upload(path, file, {
          contentType: file.type,
          upsert: false,
        });
        if (uploadError) throw uploadError;
        return path;
      };
      if (logoFile) newLogoPath = await uploadImage(logoFile);
      if (coverFile) newCoverPath = await uploadImage(coverFile);

      const nextLogoPath = newLogoPath ?? form.logoPath;
      const nextCoverPath = newCoverPath ?? form.coverPath;
      const { error: updateError } = await supabase.from("studios").update({
        name: form.name.trim(),
        description: form.description.trim(),
        brand_logo_path: nextLogoPath || null,
        brand_cover_path: nextCoverPath || null,
        brand_primary_color: form.primaryColor,
        brand_accent_color: form.accentColor,
        brand_tagline: form.tagline.trim(),
        brand_specialties: form.specialties.trim(),
        brand_location: form.location.trim(),
        contact_email: form.email.trim(),
        contact_phone: form.phone.trim(),
        website_url: form.website.trim(),
        instagram_url: form.instagram.trim(),
        youtube_url: form.youtube.trim(),
        spotify_url: form.spotify.trim(),
      }).eq("id", activeStudio.id).select("id").single();
      if (updateError) throw updateError;

      renameStudio(activeStudio.id, form.name.trim());
      const savedForm = { ...form, name: form.name.trim(), description: form.description.trim(), logoPath: nextLogoPath, coverPath: nextCoverPath };
      setForm(savedForm);
      updateStudioBranding({
        description: savedForm.description,
        logoPath: nextLogoPath,
        coverPath: nextCoverPath,
        primaryColor: form.primaryColor,
        accentColor: form.accentColor,
        tagline: form.tagline.trim(),
        specialties: form.specialties.trim(),
        location: form.location.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        website: form.website.trim(),
        instagram: form.instagram.trim(),
        youtube: form.youtube.trim(),
        spotify: form.spotify.trim(),
      });
      setLogoFile(null);
      setCoverFile(null);
      setNotice("Perfil del estudio guardado.");

      const newAssetPaths = [nextLogoPath, nextCoverPath].filter(Boolean);
      const pathsToRemove = oldAssetPaths.filter((path) => !newAssetPaths.includes(path));
      if (pathsToRemove.length > 0) {
        const { error: removeError } = await supabase.storage.from(bucket).remove(pathsToRemove);
        if (removeError) setNotice(`Perfil guardado, pero no se pudieron eliminar imágenes anteriores: ${removeError.message}`);
      }
    } catch (saveError) {
      const cleanupErrors: string[] = [];
      const uploadedPaths = [newLogoPath, newCoverPath].filter((path): path is string => path !== null);
      if (uploadedPaths.length > 0) {
        const { error: cleanupError } = await supabase.storage.from(bucket).remove(uploadedPaths);
        if (cleanupError) cleanupErrors.push(`No se pudieron limpiar las nuevas imágenes: ${cleanupError.message}`);
      }
      setError([messageFrom(saveError), ...cleanupErrors].join(" "));
    } finally {
      setSaving(false);
    }
  }

  const specialties = form.specialties.split(",").map((item) => item.trim()).filter(Boolean);

  return <div className="content studio-profile-content">
    <div className="welcome-row">
      <div><p className="eyebrow">ESTUDIO</p><h1>Tu perfil<span className="period">.</span></h1><p className="subheading">Identidad, marca y contacto.</p></div>
    </div>
    {studioBrandingLoading ? <section className="settings-section"><p className="personal-muted" role="status">Cargando perfil…</p></section> : error && !form.name
      ? <section className="settings-section"><div className="access-message" role="alert">{error}</div></section>
      : <>
        <div className="studio-profile-layout">
        <aside className="studio-profile-sidebar">
        <section className="studio-brand-preview" aria-label="Vista previa del perfil del estudio" style={{ borderColor: `color-mix(in srgb, ${form.primaryColor} 45%, var(--line))`, boxShadow: `0 0 0 2px color-mix(in srgb, ${form.primaryColor} 14%, transparent), 0 18px 40px color-mix(in srgb, ${form.primaryColor} 10%, transparent)` }}>
          <div className="studio-brand-cover" style={{ backgroundColor: "color-mix(in srgb, " + form.primaryColor + " 18%, #11181d)", borderBottom: `4px solid ${form.primaryColor}` }}>
            {coverPreview && <img src={coverPreview} alt="" />}
            <div className="studio-brand-cover-shade" />
            {canEdit && <div className="studio-cover-actions">
              <label className="secondary-button studio-logo-picker studio-cover-picker">Cambiar portada<input type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseCover} /></label>
              {(form.coverPath || coverFile) && <button className="secondary-button studio-cover-remove" type="button" onClick={() => { setCoverFile(null); updateField("coverPath", ""); }}>Quitar portada</button>}
            </div>}
          </div>
          <div className="studio-brand-preview-content">
            <div className="studio-brand-avatar" style={{ backgroundColor: "#1d2730", outlineColor: form.primaryColor }}>
              {logoPreview ? <img src={logoPreview} alt="Logo del estudio" /> : <span>{form.name.trim().slice(0, 2).toUpperCase() || "LM"}</span>}
            </div>
            <div className="studio-brand-heading">
              <p className="eyebrow">VISTA PREVIA</p>
              <h2 style={{ color: form.accentColor }}>{form.name || "Nombre del estudio"}</h2>
              {form.tagline && <p className="studio-brand-tagline">{form.tagline}</p>}
            </div>
            <div className="studio-brand-colors" aria-label="Colores de marca"><i style={{ backgroundColor: form.primaryColor }} /><i style={{ backgroundColor: form.accentColor }} /></div>
            {form.description && <p className="studio-brand-description">{form.description}</p>}
            {(form.location || specialties.length > 0) && <div className="studio-brand-meta">
              {form.location && <span>⌖ {form.location}</span>}
              {specialties.map((item) => <span className="studio-specialty-chip" key={item}>{item}</span>)}
            </div>}
            {(form.email || form.website || form.instagram || form.youtube || form.spotify) && <div className="studio-brand-links">
              {form.email && <span>✉ {form.email}</span>}
              {form.website && <span>↗ Sitio web</span>}
              {form.instagram && <span>◎ Instagram</span>}
              {form.youtube && <span>▶ YouTube</span>}
              {form.spotify && <span>♫ Spotify</span>}
            </div>}
          </div>
        </section>

        <nav className="studio-profile-jump-links" aria-label="Secciones del perfil">
          <a href="#profile-identity"><span>01</span> Identidad</a>
          <a href="#profile-colors"><span>02</span> Colores</a>
          <a href="#profile-contact"><span>03</span> Contacto</a>
        </nav>

        </aside>
        <div className="studio-profile-main">
        <form className="studio-profile-form" onSubmit={(event) => void saveProfile(event)}>
          <section className="settings-section studio-profile-section" id="profile-identity" aria-labelledby="studio-profile-title">
            <div className="settings-title"><span className="settings-icon" aria-hidden="true">✦</span><div><h2 id="studio-profile-title">Identidad</h2></div></div>
            <fieldset disabled={!canEdit || saving} className="studio-profile-fields">
              <div className="studio-profile-logo">
                <div className="studio-logo-preview" style={{ backgroundColor: "#1d2730" }}>
                  {logoPreview ? <img src={logoPreview} alt="Vista previa del logo del estudio" /> : <span>{form.name.trim().slice(0, 2).toUpperCase() || "LM"}</span>}
                </div>
                <div className="studio-logo-controls">
                  <label className="secondary-button studio-logo-picker">Subir logo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseLogo} /></label>
                  <small>JPG · PNG · WebP · 3 MB</small>
                  {(form.logoPath || logoFile) && <button className="text-button" type="button" onClick={() => { setLogoFile(null); updateField("logoPath", ""); }}>Quitar logo</button>}
                </div>
              </div>

              <label className="studio-profile-field">Nombre del estudio<input required minLength={1} maxLength={120} value={form.name} onChange={(event) => updateField("name", event.target.value)} /></label>
              <label className="studio-profile-field">Frase de marca<input maxLength={120} value={form.tagline} onChange={(event) => updateField("tagline", event.target.value)} placeholder="Una frase breve que te represente" /></label>
              <label className="studio-profile-field studio-profile-wide">Descripción<textarea maxLength={500} rows={4} value={form.description} onChange={(event) => updateField("description", event.target.value)} placeholder="Cuenta qué hace único a tu estudio." /></label>
              <label className="studio-profile-field">Especialidades<input maxLength={240} value={form.specialties} onChange={(event) => updateField("specialties", event.target.value)} placeholder="Producción, composición, publishing" /></label>
              <label className="studio-profile-field">Ciudad o ubicación<input maxLength={120} value={form.location} onChange={(event) => updateField("location", event.target.value)} placeholder="Ciudad, país" /></label>
            </fieldset>
          </section>

          <section className="settings-section studio-profile-section" id="profile-colors" aria-labelledby="studio-colors-title">
            <div className="settings-title"><span className="settings-icon" aria-hidden="true">●</span><div><h2 id="studio-colors-title">Colores de marca</h2><p className="subheading" style={{margin:0}}>Personaliza el acento y el color del nombre de tu estudio.</p></div></div>
            <fieldset disabled={!canEdit || saving} className="studio-profile-fields">
              <div className="studio-profile-colors">
                <label className="studio-profile-field">Color de marca<span className="studio-color-picker"><input aria-label="Selector de color principal" type="color" value={form.primaryColor} onChange={(event) => updateField("primaryColor", event.target.value)} /><input aria-label="Código hexadecimal del color principal" pattern="^#[0-9a-fA-F]{6}$" value={form.primaryColor} onChange={(event) => updateField("primaryColor", event.target.value)} /></span><small>Botones, acentos y detalles.</small></label>
                <label className="studio-profile-field">Color del nombre<span className="studio-color-picker"><input aria-label="Selector de color del nombre" type="color" value={form.accentColor} onChange={(event) => updateField("accentColor", event.target.value)} /><input aria-label="Código hexadecimal del color del nombre" pattern="^#[0-9a-fA-F]{6}$" value={form.accentColor} onChange={(event) => updateField("accentColor", event.target.value)} /></span><small>Color del nombre del estudio en el perfil.</small></label>
              </div>
            </fieldset>
          </section>

          <section className="settings-section studio-profile-section" id="profile-contact" aria-labelledby="studio-contact-title">
            <div className="settings-title"><span className="settings-icon" aria-hidden="true">↗</span><div><h2 id="studio-contact-title">Contacto y redes</h2></div></div>
            <fieldset disabled={!canEdit || saving} className="studio-profile-fields">
              <h3 className="studio-profile-subtitle">Contacto</h3>
              <div className="studio-profile-grid">
                <label className="studio-profile-field">Correo<input type="email" maxLength={320} autoComplete="email" value={form.email} onChange={(event) => updateField("email", event.target.value)} placeholder="hola@tustudio.com" /></label>
                <label className="studio-profile-field">Teléfono<input type="tel" maxLength={40} autoComplete="tel" value={form.phone} onChange={(event) => updateField("phone", event.target.value)} /></label>
                <label className="studio-profile-field studio-profile-wide">Sitio web<input type="url" maxLength={2048} autoComplete="url" value={form.website} onChange={(event) => updateField("website", event.target.value)} placeholder="https://tuestudio.com" /></label>
              </div>
              <h3 className="studio-profile-subtitle">Redes y plataformas</h3>
              <div className="studio-profile-grid">
                <label className="studio-profile-field">Instagram<input type="url" maxLength={2048} value={form.instagram} onChange={(event) => updateField("instagram", event.target.value)} placeholder="https://instagram.com/tuestudio" /></label>
                <label className="studio-profile-field">YouTube<input type="url" maxLength={2048} value={form.youtube} onChange={(event) => updateField("youtube", event.target.value)} placeholder="https://youtube.com/@tuestudio" /></label>
                <label className="studio-profile-field studio-profile-wide">Spotify<input type="url" maxLength={2048} value={form.spotify} onChange={(event) => updateField("spotify", event.target.value)} placeholder="https://open.spotify.com/..." /></label>
              </div>
            </fieldset>
          </section>

          {!canEdit && <p className="personal-muted">Solo las personas propietarias o administradoras pueden editar este perfil.</p>}
          {(error || studioBrandingError) && <p className="form-error" role="alert">{error ?? studioBrandingError}</p>}
          {notice && <p className="form-success" role="status">{notice}</p>}
          {canEdit && <button className="primary-button studio-profile-save" type="submit" disabled={saving || studioBrandingLoading}>{saving ? "Guardando…" : "Guardar perfil"}</button>}
        

        {canEdit && <section className="settings-section studio-profile-section" id="profile-integrations" aria-labelledby="studio-integrations-title" style={{marginTop: 16}}>
          <div className="settings-title"><span className="settings-icon" aria-hidden="true">💳</span><div><h2 id="studio-integrations-title">Integraciones de cobro</h2><p className="subheading" style={{margin: 0}}>Cada estudio recibe su dinero en su propia cuenta. Lo más fácil: usa links de cobro (Nequi/Mercado Pago) sin configuración técnica.</p></div></div>
          <div className="studio-profile-fields">
            <div className="inline-notice compact"><b>Opción fácil (recomendada):</b> no necesitas token ni API. En cada cuota pulsa <b>Nequi</b> o <b>Mercado Pago</b> y pega tu link de cobro creado en tu app. El dinero llega directo a tu cuenta. <Link href="/ayuda/cobros" target="_blank" rel="noreferrer">Ver guía paso a paso</Link></div>
            <div style={{display:"flex", gap:10, flexWrap:"wrap", alignItems:"center"}}>
              <a className="primary-button" href={`/api/studio-integrations/mercadopago/connect?studioId=${encodeURIComponent(activeStudio?.id ?? "")}`}>Conectar Mercado Pago (automático)</a>
              <span className="personal-muted">Conecta tu cuenta MP una sola vez para generar links automáticos.</span>
            </div>
            <label className="studio-profile-field studio-profile-wide">Access Token de Mercado Pago (opcional, avanzado)
              <input type="password" autoComplete="off" value={mpToken} onChange={(e) => setMpToken(e.target.value)} placeholder={mpConfigured ? "Token configurado — pega uno nuevo para reemplazar" : "Solo si quieres generar links automáticos (opcional)"} />
            </label>
            <p className="personal-muted">Estado automático MP: {mpConfigured ? "Configurado" : "No configurado (no es necesario si usas links manuales)"}.</p>
            {mpError && <p className="form-error" role="alert">{mpError}</p>}
            {mpNotice && <p className="form-success" role="status">{mpNotice}</p>}
            <div className="quick-action-group">
              <button className="primary-button" type="button" onClick={() => void saveMpToken()} disabled={mpSaving || !mpToken.trim()}>{mpSaving ? "Guardando..." : "Guardar token"}</button>
              {mpConfigured && <button className="secondary-button" type="button" onClick={() => void removeMpToken()} disabled={mpSaving}>Quitar integración</button>}
            </div>
          </div>
        </section>}
        </form>
        </div>
        </div>
      </>}
  </div>;
}
