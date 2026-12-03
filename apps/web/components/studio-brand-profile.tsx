"use client";

import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { createClient } from "../lib/supabase/client";
import { useStudio } from "./studio-context";

const bucket = "studio-brand-assets";
const maxLogoSize = 3 * 1024 * 1024;
const allowedLogoTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

type ProfileForm = {
  name: string;
  description: string;
  logoPath: string;
  primaryColor: string;
  accentColor: string;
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
  primaryColor: "#d8ff45",
  accentColor: "#191d18",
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
  const { activeStudio, accountType, renameStudio } = useStudio();
  const canEdit = activeStudio?.role === "owner" || activeStudio?.role === "admin";
  const [form, setForm] = useState<ProfileForm>(emptyProfile);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!activeStudio || accountType === "collaborator") {
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const { data, error: loadError } = await createClient()
          .from("studios")
          .select("name, description, brand_logo_path, brand_primary_color, brand_accent_color, contact_email, contact_phone, website_url, instagram_url, youtube_url, spotify_url")
          .eq("id", activeStudio.id)
          .single();
        if (loadError) throw loadError;
        if (!data) throw new Error("Supabase no devolvió el perfil del estudio.");
        if (cancelled) return;
        setForm({
          name: data.name,
          description: data.description,
          logoPath: data.brand_logo_path ?? "",
          primaryColor: data.brand_primary_color,
          accentColor: data.brand_accent_color,
          email: data.contact_email,
          phone: data.contact_phone,
          website: data.website_url,
          instagram: data.instagram_url,
          youtube: data.youtube_url,
          spotify: data.spotify_url,
        });
        setLogoFile(null);
      } catch (loadError) {
        if (!cancelled) setError(messageFrom(loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeStudio?.id, accountType]);

  useEffect(() => {
    if (logoFile) {
      const objectUrl = URL.createObjectURL(logoFile);
      setLogoPreview(objectUrl);
      return () => URL.revokeObjectURL(objectUrl);
    }
    if (!form.logoPath) {
      setLogoPreview(null);
      return;
    }
    setLogoPreview(createClient().storage.from(bucket).getPublicUrl(form.logoPath).data.publicUrl);
  }, [form.logoPath, logoFile]);

  if (accountType === "collaborator" || !activeStudio) return null;

  function updateField<K extends keyof ProfileForm>(key: K, value: ProfileForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function chooseLogo(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    event.target.value = "";
    setError(null);
    setNotice(null);
    if (!file) return;
    if (!allowedLogoTypes.has(file.type)) {
      setError("El logo debe ser una imagen JPG, PNG o WebP.");
      return;
    }
    if (file.size === 0 || file.size > maxLogoSize) {
      setError("El logo debe pesar más de 0 y como máximo 3 MB.");
      return;
    }
    setLogoFile(file);
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setError(null);
    setNotice(null);

    const supabase = createClient();
    const oldLogoPath = form.logoPath;
    let newLogoPath: string | null = null;
    try {
      if (logoFile) {
        const extension = logoFile.type === "image/jpeg" ? "jpg" : logoFile.type.slice("image/".length);
        newLogoPath = `${activeStudio.id}/${crypto.randomUUID()}.${extension}`;
        const { error: uploadError } = await supabase.storage.from(bucket).upload(newLogoPath, logoFile, {
          contentType: logoFile.type,
          upsert: false,
        });
        if (uploadError) throw uploadError;
      }

      const nextLogoPath = newLogoPath ?? form.logoPath;
      const { error: updateError } = await supabase.from("studios").update({
        name: form.name.trim(),
        description: form.description.trim(),
        brand_logo_path: nextLogoPath || null,
        brand_primary_color: form.primaryColor,
        brand_accent_color: form.accentColor,
        contact_email: form.email.trim(),
        contact_phone: form.phone.trim(),
        website_url: form.website.trim(),
        instagram_url: form.instagram.trim(),
        youtube_url: form.youtube.trim(),
        spotify_url: form.spotify.trim(),
      }).eq("id", activeStudio.id).select("id").single();
      if (updateError) throw updateError;

      renameStudio(activeStudio.id, form.name.trim());
      setForm((current) => ({ ...current, name: current.name.trim(), logoPath: nextLogoPath }));
      setLogoFile(null);
      setNotice("Perfil del estudio guardado.");

      if (oldLogoPath && oldLogoPath !== nextLogoPath) {
        const { error: removeError } = await supabase.storage.from(bucket).remove([oldLogoPath]);
        if (removeError) setNotice(`Perfil guardado, pero no se pudo eliminar el logo anterior: ${removeError.message}`);
      }
    } catch (saveError) {
      const cleanupErrors: string[] = [];
      if (newLogoPath) {
        const { error: cleanupError } = await supabase.storage.from(bucket).remove([newLogoPath]);
        if (cleanupError) cleanupErrors.push(`No se pudo limpiar el nuevo logo: ${cleanupError.message}`);
      }
      setError([messageFrom(saveError), ...cleanupErrors].join(" "));
    } finally {
      setSaving(false);
    }
  }

  return <section className="settings-section studio-profile-section" aria-labelledby="studio-profile-title">
    <div className="settings-title">
      <span className="settings-icon" aria-hidden="true">✦</span>
      <div><h2 id="studio-profile-title">Perfil del estudio</h2><p>Personaliza la identidad y los datos de contacto de tu estudio.</p></div>
    </div>
    {loading ? <p className="personal-muted" role="status">Cargando perfil…</p> : error && !form.name ? <div className="access-message" role="alert">{error}</div> : <form className="studio-profile-form" onSubmit={(event) => void saveProfile(event)}>
      <fieldset disabled={!canEdit || saving} className="studio-profile-fields">
        <div className="studio-profile-logo">
          <div className="studio-logo-preview" style={{ backgroundColor: form.accentColor }}>
            {logoPreview ? <img src={logoPreview} alt="Vista previa del logo del estudio" /> : <span>{form.name.trim().slice(0, 2).toUpperCase() || "LM"}</span>}
          </div>
          <div className="studio-logo-controls">
            <label className="secondary-button studio-logo-picker">Subir logo<input type="file" accept="image/jpeg,image/png,image/webp" onChange={chooseLogo} /></label>
            <small>JPG, PNG o WebP · máximo 3 MB</small>
            {(form.logoPath || logoFile) && <button className="text-button" type="button" onClick={() => { setLogoFile(null); updateField("logoPath", ""); }}>Quitar logo</button>}
          </div>
        </div>

        <label className="studio-profile-field">Nombre del estudio<input required minLength={1} maxLength={120} value={form.name} onChange={(event) => updateField("name", event.target.value)} /></label>
        <label className="studio-profile-field studio-profile-wide">Descripción<textarea maxLength={500} rows={3} value={form.description} onChange={(event) => updateField("description", event.target.value)} placeholder="Cuéntale al mundo qué hace especial a tu estudio." /><small>{form.description.length}/500 caracteres</small></label>

        <div className="studio-profile-colors">
          <label className="studio-profile-field">Color principal<span className="studio-color-picker"><input aria-label="Selector de color principal" type="color" value={form.primaryColor} onChange={(event) => updateField("primaryColor", event.target.value)} /><input aria-label="Código hexadecimal del color principal" pattern="^#[0-9a-fA-F]{6}$" value={form.primaryColor} onChange={(event) => updateField("primaryColor", event.target.value)} /></span></label>
          <label className="studio-profile-field">Color secundario<span className="studio-color-picker"><input aria-label="Selector de color secundario" type="color" value={form.accentColor} onChange={(event) => updateField("accentColor", event.target.value)} /><input aria-label="Código hexadecimal del color secundario" pattern="^#[0-9a-fA-F]{6}$" value={form.accentColor} onChange={(event) => updateField("accentColor", event.target.value)} /></span></label>
        </div>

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
      {!canEdit && <p className="personal-muted">Solo las personas propietarias o administradoras pueden editar este perfil.</p>}
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="form-success" role="status">{notice}</p>}
      {canEdit && <button className="primary-button studio-profile-save" type="submit" disabled={saving || loading}>{saving ? "Guardando…" : "Guardar perfil"}</button>}
    </form>}
  </section>;
}
