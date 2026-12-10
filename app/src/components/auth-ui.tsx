"use client";

// Las pantallas de acceso. Son la puerta del sistema: no llevan menú ni
// encabezado. A diferencia del panel —que es una herramienta de trabajo y
// debe desaparecer— aquí sí toca la identidad del programa.

import { useId, useState } from "react";
import Link from "next/link";
import { TriangleAlert, CheckCircle2, Eye, EyeOff, ArrowLeft } from "lucide-react";

// Los logotipos oficiales van en `public/`. Si el archivo no está, no se
// pinta nada: vale más un hueco limpio que un ícono de imagen rota.
function Logo({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [falla, setFalla] = useState(false);
  if (falla) return null;
  return (
    <img src={src} alt={alt} className={className} onError={() => setFalla(true)} />
  );
}

export function MarcaJivi({
  oscuro = false,
  grande = false,
}: {
  oscuro?: boolean;
  grande?: boolean;
}) {
  return (
    <div className="flex items-baseline gap-2">
      <span
        className={
          (grande ? "text-5xl" : "text-xl") +
          " font-semibold tracking-tight " +
          (oscuro ? "text-white" : "text-bayer-azul-osc")
        }
      >
        Jivi
      </span>
      <span
        className={
          (grande ? "text-lg" : "text-xs") +
          " " +
          (oscuro ? "text-white/50" : "text-muted")
        }
      >
        ®
      </span>
    </div>
  );
}

export function PantallaAuth({
  titulo,
  descripcion,
  children,
  pie,
  volver,
}: {
  titulo: string;
  descripcion?: string;
  children: React.ReactNode;
  pie?: React.ReactNode;
  volver?: { href: string; texto: string };
}) {
  return (
    <div className="flex min-h-screen bg-surface">
      {/* --- Formulario --- */}
      <div className="flex w-full flex-col lg:w-[46%]">
        {/* En celular no hay panel de marca, así que la identidad entra por
            una franja delgada con el degradado de Bayer. */}
        <div
          className="h-1.5 w-full lg:hidden"
          style={{
            background:
              "linear-gradient(90deg, var(--color-bayer-verde) 0%, var(--color-bayer-azul) 100%)",
          }}
        />

        <div className="flex flex-1 flex-col px-6 py-8 sm:px-10 lg:px-14 xl:px-20">
          <div className="flex items-center justify-between">
            <div>
              <MarcaJivi />
              <p className="mt-0.5 text-xs text-muted">Panel de campañas</p>
            </div>
            <Logo
              src="/bayer.png"
              alt="Bayer"
              className="h-12 w-auto lg:hidden"
            />
          </div>

          <div className="flex flex-1 items-center py-12">
            <div className="w-full max-w-[380px]">
              {volver && (
                <Link
                  href={volver.href}
                  className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-fg"
                >
                  <ArrowLeft className="size-4" />
                  {volver.texto}
                </Link>
              )}

              <h1 className="text-[28px] leading-tight font-semibold tracking-tight text-fg">
                {titulo}
              </h1>
              {descripcion && (
                <p className="mt-2.5 text-sm leading-relaxed text-muted">
                  {descripcion}
                </p>
              )}

              <div className="mt-8">{children}</div>

              {pie && <div className="mt-6 text-sm">{pie}</div>}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4">
            <p className="text-xs text-muted">Konfront · Bayer</p>
            <p className="text-xs text-muted">Acceso restringido</p>
          </div>
        </div>
      </div>

      {/* --- Panel de marca: solo donde sobra el ancho --- */}
      <div
        className="relative hidden overflow-hidden lg:flex lg:w-[54%]"
        style={{ backgroundColor: "var(--color-bayer-azul-osc)" }}
      >
        {/* Degradado de la marca: azul arriba, verde abajo. Sin formas
            encima del texto: cada cosa tiene su franja. */}
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(177deg, #7cc624 0%, #34a06a 22%, #0d84a8 48%, #0a5f8a 72%, #10384f 100%)",
          }}
        />
        {/* Un respiro de luz arriba a la derecha para que el verde no quede
            plano. */}
        <div
          aria-hidden
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(45rem 30rem at 95% -5%, rgba(255,255,255,0.22), transparent 60%)",
          }}
        />

        <div className="relative flex w-full flex-col justify-between py-14 xl:py-16">
          <div className="px-14 xl:px-16">
            <Logo src="/bayer.png" alt="Bayer" className="h-20 w-auto xl:h-24" />
          </div>

          <div className="px-14 xl:px-16">
            <MarcaJivi oscuro grande />
            <p className="mt-4 max-w-sm text-base leading-relaxed text-white/70">
              Programa de soporte a pacientes · Confirmación de entregas
            </p>
            <div
              className="mt-8 h-1 w-24 rounded-full"
              style={{
                background:
                  "linear-gradient(90deg, var(--color-bayer-verde), var(--color-bayer-azul))",
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export function CampoAuth({
  etiqueta,
  tipo = "text",
  valor,
  onChange,
  placeholder,
  autoComplete,
  autoFocus,
  ayuda,
  accion,
  invalido,
}: {
  etiqueta: string;
  tipo?: string;
  valor: string;
  onChange: (v: string) => void;
  placeholder?: string;
  autoComplete?: string;
  autoFocus?: boolean;
  ayuda?: string;
  /** Enlace a la derecha de la etiqueta, por ejemplo "¿La olvidaste?". */
  accion?: React.ReactNode;
  invalido?: boolean;
}) {
  const id = useId();
  const [verContrasena, setVerContrasena] = useState(false);
  const esContrasena = tipo === "password";

  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-fg">
          {etiqueta}
        </label>
        {accion}
      </div>
      <div className="relative">
        <input
          id={id}
          type={esContrasena && verContrasena ? "text" : tipo}
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          autoFocus={autoFocus}
          aria-invalid={invalido || undefined}
          className={
            "h-11 w-full rounded-lg border bg-surface px-3.5 text-sm text-fg outline-none transition-all placeholder:text-muted/60 focus:ring-4 " +
            (esContrasena ? "pr-11 " : "") +
            (invalido
              ? "border-bad-500 focus:border-bad-500 focus:ring-bad-500/10"
              : "border-border focus:border-bayer-azul focus:ring-bayer-azul/12")
          }
        />
        {esContrasena && (
          <button
            type="button"
            onClick={() => setVerContrasena((v) => !v)}
            aria-label={
              verContrasena ? "Ocultar contraseña" : "Mostrar contraseña"
            }
            className="absolute top-1/2 right-2 -translate-y-1/2 rounded-md p-1.5 text-muted transition-colors hover:bg-black/[0.04] hover:text-fg"
          >
            {verContrasena ? (
              <EyeOff className="size-4" />
            ) : (
              <Eye className="size-4" />
            )}
          </button>
        )}
      </div>
      {ayuda && <p className="mt-1.5 text-xs text-muted">{ayuda}</p>}
    </div>
  );
}

export function AvisoError({ children }: { children?: React.ReactNode }) {
  if (!children) return null;
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-bad-500/20 bg-bad-50 px-3 py-2.5 text-sm text-bad-700"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function AvisoExito({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-lg border border-ok-500/20 bg-ok-50 px-3 py-2.5 text-sm text-ok-700">
      <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </p>
  );
}

export function BotonAuth({
  children,
  cargando,
  disabled,
}: {
  children: React.ReactNode;
  cargando?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="submit"
      disabled={disabled || cargando}
      className="h-11 w-full rounded-lg bg-bayer-azul-osc text-sm font-medium text-white transition-colors hover:bg-bayer-azul focus:ring-4 focus:ring-bayer-azul/25 focus:outline-none disabled:cursor-not-allowed disabled:opacity-40"
    >
      {cargando ? "Un momento…" : children}
    </button>
  );
}

export function EnlaceAuth({
  href,
  children,
  discreto,
}: {
  href: string;
  children: React.ReactNode;
  discreto?: boolean;
}) {
  return (
    <Link
      href={href}
      className={
        discreto
          ? "text-xs font-medium text-muted transition-colors hover:text-bayer-azul"
          : "font-medium text-bayer-azul hover:underline"
      }
    >
      {children}
    </Link>
  );
}

// Mientras la autenticación no esté conectada, las pantallas se ven pero no
// funcionan. Se dice aquí en vez de esconder el diseño detrás de un error.
export function AvisoSinConectar() {
  return (
    <p className="mb-6 rounded-lg border border-warn-500/20 bg-warn-50 px-3 py-2.5 text-xs leading-relaxed text-warn-700">
      El acceso todavía no está conectado, así que esta pantalla es solo
      visual. Se activa al definir <code>NEXT_PUBLIC_SUPABASE_URL</code> y{" "}
      <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>.
    </p>
  );
}
