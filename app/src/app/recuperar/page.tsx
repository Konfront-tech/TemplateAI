"use client";

import { useState } from "react";
import { MailCheck } from "lucide-react";
import {
  autenticacionConfigurada,
  pedirRecuperacion,
  traducirError,
} from "@/lib/auth";
import {
  AvisoError,
  AvisoSinConectar,
  BotonAuth,
  CampoAuth,
  EnlaceAuth,
  PantallaAuth,
} from "@/components/auth-ui";

export default function RecuperarPage() {
  const conectada = autenticacionConfigurada();

  const [correo, setCorreo] = useState("");
  const [error, setError] = useState("");
  const [enviado, setEnviado] = useState(false);
  const [cargando, setCargando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (cargando || !conectada) return;
    setError("");
    setCargando(true);
    try {
      await pedirRecuperacion(correo);
      setEnviado(true);
    } catch (err) {
      setError(traducirError(err));
    } finally {
      setCargando(false);
    }
  }

  if (enviado) {
    return (
      <PantallaAuth
        titulo="Revisa tu correo"
        descripcion={`Si ${correo} tiene una cuenta, ya va en camino un enlace para elegir una contraseña nueva.`}
        volver={{ href: "/login", texto: "Volver a iniciar sesión" }}
      >
        <div className="rounded-xl border border-border bg-bg p-6 text-center">
          <div className="mx-auto grid size-11 place-items-center rounded-full bg-ok-50 text-ok-700">
            <MailCheck className="size-5" />
          </div>
          <p className="mt-4 text-sm leading-relaxed text-muted">
            El enlace vence en una hora. Si no aparece en unos minutos, revisa
            la carpeta de correo no deseado.
          </p>
          <button
            onClick={() => setEnviado(false)}
            className="mt-4 text-sm font-medium text-brand-700 hover:underline"
          >
            Usar otro correo
          </button>
        </div>
      </PantallaAuth>
    );
  }

  return (
    <PantallaAuth
      titulo="Recuperar contraseña"
      descripcion="Escribe tu correo y te mandamos un enlace para elegir una nueva."
      volver={{ href: "/login", texto: "Volver a iniciar sesión" }}
    >
      {!conectada && <AvisoSinConectar />}

      <form onSubmit={enviar} className="space-y-5">
        <CampoAuth
          etiqueta="Correo"
          tipo="email"
          valor={correo}
          onChange={setCorreo}
          placeholder="nombre@empresa.com"
          autoComplete="email"
          autoFocus
          invalido={!!error}
        />
        <AvisoError>{error}</AvisoError>
        <BotonAuth cargando={cargando} disabled={!correo || !conectada}>
          Enviar enlace
        </BotonAuth>
      </form>

      <p className="mt-6 text-xs leading-relaxed text-muted">
        Por seguridad no decimos si un correo está dado de alta o no.
      </p>

      <div className="mt-6 text-sm text-muted">
        ¿Ya la recordaste? <EnlaceAuth href="/login">Inicia sesión</EnlaceAuth>
      </div>
    </PantallaAuth>
  );
}
