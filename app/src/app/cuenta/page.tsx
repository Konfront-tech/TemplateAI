"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, KeyRound, LogOut, X } from "lucide-react";
import {
  autenticacionConfigurada,
  cambiarContrasenaConActual,
  cerrarSesion,
  nombreDe,
  traducirError,
  useUsuario,
  MINIMO_CONTRASENA,
  requisitosContrasena,
} from "@/lib/auth";
import { Button, Card, PageHeader } from "@/components/ui";
import { AvisoError, AvisoExito, CampoAuth } from "@/components/auth-ui";


function Requisito({ ok, children }: { ok: boolean; children: string }) {
  return (
    <li
      className={
        "flex items-center gap-2 text-xs " + (ok ? "text-ok-700" : "text-muted")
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

export default function CuentaPage() {
  const router = useRouter();
  const conectada = autenticacionConfigurada();
  const { usuario, cargando: cargandoSesion } = useUsuario();

  const [actual, setActual] = useState("");
  const [nueva, setNueva] = useState("");
  const [repetir, setRepetir] = useState("");
  const [error, setError] = useState("");
  const [listo, setListo] = useState(false);
  const [guardando, setGuardando] = useState(false);

  const req = requisitosContrasena(nueva);
  const coinciden = repetir.length > 0 && nueva === repetir;
  const esDistinta = nueva.length > 0 && nueva !== actual;
  const puedeGuardar = !!actual && req.ok && coinciden && esDistinta;

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    if (guardando || !puedeGuardar) return;
    setError("");
    setListo(false);
    setGuardando(true);
    try {
      await cambiarContrasenaConActual(actual, nueva);
      setListo(true);
      setActual("");
      setNueva("");
      setRepetir("");
    } catch (err) {
      setError(traducirError(err));
    } finally {
      setGuardando(false);
    }
  }

  if (!conectada) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Mi cuenta"
          description="Tus datos de acceso al panel."
        />
        <Card className="p-6 text-sm text-muted">
          El inicio de sesión todavía no está conectado, así que no hay una
          cuenta que administrar.
        </Card>
      </div>
    );
  }

  if (cargandoSesion || !usuario) {
    return <div className="h-64 animate-pulse rounded-xl border border-border" />;
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Mi cuenta" description="Tus datos de acceso al panel." />

      <Card className="p-5">
        <dl className="grid gap-4 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-muted">Nombre</dt>
            <dd className="mt-0.5 font-medium text-fg">{nombreDe(usuario)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted">Correo</dt>
            <dd className="mt-0.5 font-medium text-fg">{usuario.email}</dd>
          </div>
        </dl>
        <p className="mt-4 border-t border-border pt-4 text-xs text-muted">
          El correo no se puede cambiar desde aquí. Si necesitas otro, pídelo a
          quien administra el programa.
        </p>
      </Card>

      <Card className="p-5">
        <p className="flex items-center gap-2 text-sm font-semibold text-fg">
          <KeyRound className="size-4 text-muted" />
          Cambiar contraseña
        </p>
        <p className="mt-1 text-sm text-muted">
          Pedimos la actual para confirmar que eres tú quien está frente a la
          computadora.
        </p>

        <form onSubmit={guardar} className="mt-5 max-w-sm space-y-5">
          <CampoAuth
            etiqueta="Contraseña actual"
            tipo="password"
            valor={actual}
            onChange={setActual}
            autoComplete="current-password"
            invalido={!!error}
          />
          <CampoAuth
            etiqueta="Nueva contraseña"
            tipo="password"
            valor={nueva}
            onChange={setNueva}
            autoComplete="new-password"
          />

          <ul className="space-y-1.5">
            <Requisito ok={req.largo}>{`Al menos ${MINIMO_CONTRASENA} caracteres`}</Requisito>
            <Requisito ok={req.numero}>Al menos un número</Requisito>
            <Requisito ok={req.simbolo}>Al menos un símbolo (¡ # * …)</Requisito>
            <Requisito ok={esDistinta}>Distinta de la actual</Requisito>
            <Requisito ok={coinciden}>Las dos contraseñas coinciden</Requisito>
          </ul>

          <CampoAuth
            etiqueta="Repite la nueva"
            tipo="password"
            valor={repetir}
            onChange={setRepetir}
            autoComplete="new-password"
            invalido={repetir.length > 0 && !coinciden}
          />

          <AvisoError>{error}</AvisoError>
          {listo && <AvisoExito>Tu contraseña quedó actualizada.</AvisoExito>}

          <Button variant="primary" disabled={!puedeGuardar || guardando}>
            {guardando ? "Guardando…" : "Guardar contraseña"}
          </Button>
        </form>
      </Card>

      <Card className="p-5">
        <p className="text-sm font-semibold text-fg">Cerrar sesión</p>
        <p className="mt-1 text-sm text-muted">
          Ciérrala siempre que uses una computadora compartida.
        </p>
        <div className="mt-4">
          <Button
            variant="secondary"
            onClick={async () => {
              await cerrarSesion();
              router.replace("/login");
            }}
          >
            <LogOut className="size-4" />
            Cerrar sesión
          </Button>
        </div>
      </Card>
    </div>
  );
}
