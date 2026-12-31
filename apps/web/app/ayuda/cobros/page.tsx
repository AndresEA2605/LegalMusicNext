"use client";

import Link from "next/link";

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="help-step">
      <span className="help-step-num">{n}</span>
      <div>
        <b>{title}</b>
        <div className="help-step-body">{children}</div>
      </div>
    </li>
  );
}

export default function CobrosHelpPage() {
  return (
    <div className="content module-content">
      <div className="welcome-row">
        <div>
          <p className="eyebrow">AYUDA</p>
          <h1>Cómo cobrar fácil<span className="period">.</span></h1>
          <p className="subheading">Cada estudio o persona recibe el dinero en su propia cuenta. No necesitas API ni configuración técnica.</p>
        </div>
        <div className="welcome-actions">
          <Link className="secondary-button" href="/contracts">Ir a Contratos</Link>
        </div>
      </div>

      <section className="workflow-panel" style={{ display: "grid", gap: 20 }}>
        <div className="inline-notice compact"><b>Importante:</b> el dinero siempre llega a la cuenta de quien crea el link (tu cuenta Nequi o tu cuenta Mercado Pago). La plataforma no recibe el pago.</div>

        <div>
          <p className="eyebrow">OPCIÓN 1 (RECOMENDADA)</p>
          <h2 style={{ margin: "4px 0 0" }}>Cobrar por Nequi</h2>
          <ol className="help-steps">
            <Step n={1} title="Crea tu link/cobro en Nequi">Abre la app Nequi → entra a <b>Cobrar</b> / <b>Pide plata</b> y genera un link o QR para el valor que necesitas (o comparte tu número/llave si lo prefieres).</Step>
            <Step n={2} title="Copia el link">Copia el enlace de cobro que Nequi te da.</Step>
            <Step n={3} title="Pégalo en la cuota">En LegalMusic ve a <b>Contratos</b> → abre el contrato → en la cuota pulsa <b>Nequi</b> → pega el link y guarda.</Step>
            <Step n={4} title="Envíalo al cliente">Usa <b>Copiar link</b>, <b>WhatsApp</b> o <b>Enviar correo</b>. Cuando te paguen, marca la cuota como <b>Pagada</b>.</Step>
          </ol>
        </div>

        <div>
          <p className="eyebrow">OPCIÓN 2</p>
          <h2 style={{ margin: "4px 0 0" }}>Cobrar por Mercado Pago</h2>
          <ol className="help-steps">
            <Step n={1} title="Crea un link de pago en Mercado Pago">Entra a tu cuenta Mercado Pago (app o web) → <b>Cobrar</b> → <b>Link de pago</b> → indica el valor y crea el link.</Step>
            <Step n={2} title="Copia el link">Copia el link de pago generado.</Step>
            <Step n={3} title="Pégalo en la cuota">En LegalMusic ve a <b>Contratos</b> → abre el contrato → en la cuota pulsa <b>Mercado Pago</b> → pega el link y guarda.</Step>
            <Step n={4} title="Envíalo al cliente">Usa <b>Copiar link</b>, <b>WhatsApp</b> o <b>Enviar correo</b>. Cuando te paguen, marca la cuota como <b>Pagada</b>.</Step>
          </ol>
        </div>

        <div>
          <p className="eyebrow">CONSEJOS</p>
          <h2 style={{ margin: "4px 0 0" }}>Buenas prácticas</h2>
          <ul className="help-steps" style={{ listStyle: "none", paddingLeft: 0 }}>
            <Step n={1} title="Un link por cuota">Crea un link por el valor exacto de la cuota para evitar confusiones.</Step>
            <Step n={2} title="Cada quien su cuenta">Cada persona/estudio debe usar su propia cuenta Nequi o Mercado Pago.</Step>
            <Step n={3} title="Confirma el pago">Cuando veas el dinero en tu cuenta, marca la cuota como <b>Pagada</b> en LegalMusic para llevar el estado de cuenta al día.</Step>
          </ul>
        </div>

        <div>
          <p className="eyebrow">AUTOMÁTICO (OPCIONAL)</p>
          <h2 style={{ margin: "4px 0 0" }}>Conectar Mercado Pago</h2>
          <ol className="help-steps">
            <Step n={1} title="Conecta tu cuenta">Ve a <b>Perfil del estudio → Integraciones de cobro</b> y pulsa <b>Conectar Mercado Pago</b>. Inicia sesión en Mercado Pago y autoriza.</Step>
            <Step n={2} title="Genera links automáticos">En cada cuota pulsa <b>Mercado Pago</b>: la app genera el link de cobro automáticamente para tu cuenta.</Step>
            <Step n={3} title="Pago confirmado">Cuando el cliente paga, el estado de la cuota se actualiza automáticamente (webhook).</Step>
          </ol>
          <p className="personal-muted" style={{ marginTop: 10 }}>Si no quieres conectar nada, usa el método manual (Nequi o link MP): es igual de válido.</p>
        </div>
      </section>
    </div>
  );
}
