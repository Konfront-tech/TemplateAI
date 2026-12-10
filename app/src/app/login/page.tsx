"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  autenticacionConfigurada,
  iniciarSesion,
  traducirError,
} from "@/lib/auth";
import {
  AvisoError,
  AvisoExito,
  AvisoSinConectar,
  BotonAuth,
  CampoAuth,
  EnlaceAuth,
  PantallaAuth,
} from "@/components/auth-ui";

function Formulario() {
  const router = useRouter();
  const params = useSearchParams();
  // A dónde iba antes de que le pidiéramos la sesión.
  const destino = params.get("volver") || "/dashboard";
  // Llega así después de crear o cambiar su contraseña.
  const recienCambiada = params.get("nueva") === "1";
  const conectada = autenticacionConfigurada();

  const [correo, setCorreo] = useState("");
  const [contrasena, setContrasena] = useState("");
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (cargando || !conectada) return;
    setError("");
    setCargando(true);
    try {
      await iniciarSesion(correo, contrasena);
      router.replace(destino);
    } catch (err) {
      setError(traducirError(err));
      setCargando(false);
    }
  }

  return (
    <PantallaAuth
      titulo="Inicia sesión"
    >
      {!conectada && <AvisoSinConectar />}
      {recienCambiada && !error && (
        <div className="mb-5">
          <AvisoExito>
            Tu contraseña quedó lista. Entra con ella.
          </AvisoExito>
        </div>
      )}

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
        <CampoAuth
          etiqueta="Contraseña"
          tipo="password"
          valor={contrasena}
          onChange={setContrasena}
          autoComplete="current-password"
          invalido={!!error}
          accion={
            <EnlaceAuth href="/recuperar" discreto>
              ¿La olvidaste?
            </EnlaceAuth>
          }
        />
        <AvisoError>{error}</AvisoError>
        <BotonAuth
          cargando={cargando}
          disabled={!correo || !contrasena || !conectada}
        >
          Entrar
        </BotonAuth>
      </form>
    </PantallaAuth>
  );
}

// El formulario lee la dirección a la que iba la persona, y eso obliga a
// esperar al navegador. Sin este esqueleto la pantalla sale en blanco ese
// instante: se ve como si la página estuviera rota.
function Esqueleto() {
  return (
    <PantallaAuth titulo="Inicia sesión">
      <div className="space-y-5">
        <div className="h-[70px] animate-pulse rounded-lg bg-black/[0.03]" />
        <div className="h-[70px] animate-pulse rounded-lg bg-black/[0.03]" />
        <div className="h-11 animate-pulse rounded-lg bg-black/[0.05]" />
      </div>
    </PantallaAuth>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<Esqueleto />}>
      <Formulario />
    </Suspense>
  );
}
