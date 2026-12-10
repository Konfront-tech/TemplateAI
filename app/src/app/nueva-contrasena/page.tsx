"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, X } from "lucide-react";
import {
  autenticacionConfigurada,
  cambiarContrasena,
  cerrarSesion,
  traducirError,
  useUsuario,
  MINIMO_CONTRASENA,
  requisitosContrasena,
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


function Requisito({ ok, children }: { ok: boolean; children: string }) {
  return (
    <li
      className={
        "flex items-center gap-2 text-xs " +
        (ok ? "text-ok-700" : "text-muted")
      }
    >
      {ok ? (
        <Check className="size-3.5 shrink-0" />
      ) : (
        <X className="size-3.5 shrink-0 opacity-40" />
      )}
      {children}
    </li>
  );
}

function Pantalla() {
  const router = useRouter();
  // Quien llega invitado nunca ha tenido contraseña; quien llega por
  // recuperación la está cambiando. El texto tiene que decir cuál es.
  const esInvitacion = useSearchParams().get("origen") === "invite";
  const conectada = autenticacionConfigurada();
  // El enlace del correo trae una sesión temporal en la URL y el cliente la
  // levanta solo. Si no hay sesión, el enlace venció o alguien entró directo.
  const { usuario, cargando: cargandoSesion } = useUsuario();

  const [contrasena, setContrasena] = useState("");
  const [repetir, setRepetir] = useState("");
  const [error, setError] = useState("");
  const [listo, setListo] = useState(false);
  const [cargando, setCargando] = useState(false);

  const req = requisitosContrasena(contrasena);
  const coinciden = repetir.length > 0 && contrasena === repetir;
  const distintas = repetir.length > 0 && !coinciden;

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (cargando || !req.ok || !coinciden) return;
    setError("");
    setCargando(true);
    try {
      await cambiarContrasena(contrasena);
      setListo(true);
      // La sesión del enlace del correo es temporal. Se cierra y se pide
      // entrar con la contraseña nueva: así queda claro que funciona, y
      // nadie se queda dentro por un enlace que ya se usó.
      await cerrarSesion();
      setTimeout(() => router.replace("/login?nueva=1"), 2200);
    } catch (err) {
      setError(traducirError(err));
      setCargando(false);
    }
  }

  const formulario = (
    <form onSubmit={enviar} className="space-y-5">
      <CampoAuth
        etiqueta="Nueva contraseña"
        tipo="password"
        valor={contrasena}
        onChange={setContrasena}
        autoComplete="new-password"
        autoFocus
      />

      <ul className="space-y-1.5">
        <Requisito ok={req.largo}>{`Al menos ${MINIMO_CONTRASENA} caracteres`}</Requisito>
        <Requisito ok={req.numero}>Al menos un número</Requisito>
        <Requisito ok={req.simbolo}>Al menos un símbolo (¡ # * …)</Requisito>
        <Requisito ok={coinciden}>Las dos contraseñas coinciden</Requisito>
      </ul>

      <CampoAuth
        etiqueta="Repítela"
        tipo="password"
        valor={repetir}
        onChange={setRepetir}
        autoComplete="new-password"
        invalido={distintas}
      />
      <AvisoError>{error}</AvisoError>
      <BotonAuth
        cargando={cargando}
        disabled={!req.ok || !coinciden || !conectada}
      >
        Guardar contraseña
      </BotonAuth>
    </form>
  );

  // Sin el acceso conectado no hay sesión que validar: se muestra el diseño.
  if (!conectada) {
    return (
      <PantallaAuth
        titulo={esInvitacion ? "Crea tu contraseña" : "Elige tu nueva contraseña"}
        descripcion="Será la que uses de ahora en adelante para entrar."
      >
        <AvisoSinConectar />
        {formulario}
      </PantallaAuth>
    );
  }

  if (cargandoSesion) {
    return (
      <PantallaAuth titulo="Un momento" descripcion="Validando el enlace…">
        <div className="space-y-3">
          <div className="h-11 animate-pulse rounded-lg bg-black/[0.04]" />
          <div className="h-11 animate-pulse rounded-lg bg-black/[0.04]" />
        </div>
      </PantallaAuth>
    );
  }

  if (!usuario) {
    return (
      <PantallaAuth
        titulo="El enlace ya no sirve"
        descripcion="Pudo haber vencido o ya haberse usado una vez."
        volver={{ href: "/login", texto: "Ir a iniciar sesión" }}
      >
        <div className="rounded-xl border border-border bg-bg p-6">
          <p className="text-sm leading-relaxed text-muted">
            Los enlaces vencen una hora después de enviarse y solo funcionan
            una vez. Pide uno nuevo y úsalo en cuanto llegue.
          </p>
          <div className="mt-4">
            <EnlaceAuth href="/recuperar">Pedir un enlace nuevo</EnlaceAuth>
          </div>
        </div>
      </PantallaAuth>
    );
  }

  return (
    <PantallaAuth
      titulo={esInvitacion ? "Crea tu contraseña" : "Elige tu nueva contraseña"}
      descripcion={
        esInvitacion
          ? `Te damos la bienvenida. Elige la contraseña con la que vas a entrar a ${usuario.email}.`
          : `Para la cuenta ${usuario.email}. Será la que uses de ahora en adelante.`
      }
    >
      {listo ? (
        <AvisoExito>
          {esInvitacion
            ? "Tu cuenta quedó activa. Ahora entra con tu contraseña nueva…"
            : "Contraseña actualizada. Vuelve a entrar con la nueva…"}
        </AvisoExito>
      ) : (
        formulario
      )}
    </PantallaAuth>
  );
}

export default function NuevaContrasenaPage() {
  return (
    <Suspense>
      <Pantalla />
    </Suspense>
  );
}
