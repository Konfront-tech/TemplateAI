"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Megaphone,
  Users,
  PhoneOff,
  LogOut,
  TriangleAlert,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { cerrarSesion, nombreDe, useUsuario } from "@/lib/auth";
import { useDatosJivi, useJivi } from "@/lib/store";

// Los correos de invitación y de recuperación regresan a la aplicación con
// un token en la dirección, y caen en la página de inicio. Quien llega así
// todavía no tiene contraseña —o la olvidó—, así que hay que llevarlo a
// ponerla, no al panel.
function tokenDeCorreo(): "invite" | "recovery" | null {
  if (typeof window === "undefined") return null;
  const hash = window.location.hash;
  if (!hash.includes("access_token")) return null;
  if (hash.includes("type=invite")) return "invite";
  if (hash.includes("type=recovery")) return "recovery";
  return null;
}

const NAV: {
  href: string;
  label: string;
  icon: typeof Megaphone;
}[] = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/campanas", label: "Campañas", icon: Megaphone },
  { href: "/pacientes", label: "Pacientes", icon: Users },
  { href: "/datos-incorrectos", label: "Datos incorrectos", icon: PhoneOff },
];

// Las pantallas de acceso se dibujan solas, sin menú.
const RUTAS_PUBLICAS = ["/login", "/recuperar", "/nueva-contrasena"];

// Trae los datos (campañas y base de pacientes) en cuanto hay sesión, sin
// importar en qué pantalla se abra la app. Antes solo los pedían las
// pantallas de Campañas: al refrescar en Pacientes o en el Dashboard todo
// se veía vacío aunque estuviera en la base.
function CargarDatos() {
  useDatosJivi();
  return null;
}

// Aviso arriba de todas las pantallas cuando la base no contesta. Antes la
// app se quedaba en gris (o decía "no hay campañas") sin explicar nada
// (27-nov-2026). Mientras hay error reintenta solo cada 15 s.
function AvisoConexion() {
  const error = useJivi((s) => s.error);
  const cargado = useJivi((s) => s.cargado);
  const ocupado = useJivi((s) => s.cargando || s.sincronizando);

  useEffect(() => {
    if (!error) return;
    const iv = window.setInterval(() => {
      if (!document.hidden) void useJivi.getState().sincronizar();
    }, 15_000);
    return () => window.clearInterval(iv);
  }, [error]);

  if (!error) return null;
  return (
    <div
      role="alert"
      className="no-print mb-5 flex items-start gap-3 rounded-xl border border-warn-700/25 bg-warn-50 px-4 py-3 text-sm text-warn-700"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="font-medium">
          {cargado
            ? "No se pudo actualizar: lo que ves puede no estar al día."
            : "No se pudieron cargar los datos."}
        </p>
        <p className="mt-0.5 text-xs">{error}</p>
      </div>
      <button
        onClick={() => void useJivi.getState().sincronizar()}
        disabled={ocupado}
        className="shrink-0 rounded-lg border border-warn-700/25 bg-surface px-3 py-1 text-xs font-medium hover:bg-black/[0.03] disabled:opacity-50"
      >
        {ocupado ? "Reintentando…" : "Reintentar"}
      </button>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { usuario, cargando, activa } = useUsuario();

  const esPublica = RUTAS_PUBLICAS.some((r) => pathname.startsWith(r));

  // Se lee en el primer render, antes de que el cliente de sesión consuma
  // el token y limpie la dirección.
  const [tokenCorreo, setTokenCorreo] = useState(tokenDeCorreo);
  useEffect(() => {
    if (!tokenCorreo) return;

    // Ya llegó a una pantalla de acceso: o a poner su contraseña, o porque
    // decidió irse a iniciar sesión. En los dos casos el token deja de
    // mandar. Sin esto, cualquier intento de salir de ahí rebotaba de
    // vuelta, porque el token sigue pegado en la dirección.
    if (esPublica) {
      setTokenCorreo(null);
      // Se borra de la barra de direcciones para que recargar la página
      // tampoco lo reviva. El cliente de sesión ya lo leyó.
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
      return;
    }

    router.replace(`/nueva-contrasena?origen=${tokenCorreo}`);
  }, [tokenCorreo, esPublica, router]);

  // Sin sesión no se entra. Se recuerda a dónde iba para llevarlo ahí
  // después de que inicie sesión.
  useEffect(() => {
    if (!activa || cargando || esPublica || usuario) return;
    const volver = encodeURIComponent(pathname);
    router.replace(`/login?volver=${volver}`);
  }, [activa, cargando, esPublica, usuario, pathname, router]);

  if (esPublica) return <>{children}</>;

  if (tokenCorreo) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-pulse rounded-lg bg-black/[0.06]" />
      </div>
    );
  }

  // En producción sin las variables de acceso no se muestra el panel: se
  // abriría a cualquiera (lib/sesion-servidor.ts niega también la API).
  if (!activa && process.env.NODE_ENV === "production") {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md text-center">
          <p className="text-base font-semibold text-fg">El acceso todavía no está configurado</p>
          <p className="mt-2 text-sm text-muted">
            Faltan NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY en el servidor. Se
            agregan y se vuelve a desplegar (se fijan al construir).
          </p>
        </div>
      </div>
    );
  }

  // Mientras se resuelve la sesión no se pinta nada: evita el parpadeo de
  // ver el panel un instante antes de que te saque.
  if (activa && (cargando || !usuario)) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-pulse rounded-lg bg-black/[0.06]" />
      </div>
    );
  }

  return (
    <div className="flex min-h-full">
      <CargarDatos />
      <aside className="no-print sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-border bg-surface md:flex">
        <div className="px-5 py-5">
          <div className="flex items-baseline gap-1.5">
            <span className="text-xl font-semibold tracking-tight text-brand-700">
              Jivi
            </span>
            <span className="text-xs text-muted">®</span>
          </div>
          <p className="text-xs text-muted">Panel de campañas</p>
          <div
            className="mt-2.5 h-1 w-14 rounded-full"
            style={{
              background:
                "linear-gradient(90deg, var(--color-bayer-verde), var(--color-bayer-azul))",
            }}
          />
        </div>

        <nav className="flex flex-1 flex-col gap-0.5 px-3 py-2">
          {NAV.map((item) => {
            const active =
              item.href === "/campanas"
                ? pathname.startsWith("/campanas")
                : pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-brand-50 text-brand-700"
                    : "text-muted hover:bg-black/[0.03] hover:text-fg",
                )}
              >
                <Icon className="size-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-border px-4 py-3">
          {usuario ? (
            <div className="flex items-center justify-between gap-2">
              <Link
                href="/cuenta"
                className="min-w-0 rounded-lg px-1 py-0.5 leading-tight transition-colors hover:bg-black/[0.03]"
                title="Mi cuenta"
              >
                <p className="truncate text-xs font-medium text-fg">
                  {nombreDe(usuario)}
                </p>
                <p className="truncate text-[11px] text-muted">
                  {usuario.email}
                </p>
              </Link>
              <button
                onClick={async () => {
                  await cerrarSesion();
                  router.replace("/login");
                }}
                title="Cerrar sesión"
                aria-label="Cerrar sesión"
                className="rounded-lg p-1.5 text-muted hover:bg-black/[0.04] hover:text-fg"
              >
                <LogOut className="size-4" />
              </button>
            </div>
          ) : (
            <div className="leading-tight">
              <p className="text-xs text-muted">Konfront · Bayer</p>
              <p className="text-xs text-muted">Proyecto JIVI</p>
            </div>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-10 flex h-14 items-center justify-between border-b border-border bg-surface/80 px-5 backdrop-blur md:hidden">
          <span className="flex items-baseline gap-1">
            <span className="text-base font-semibold tracking-tight text-brand-700">
              Jivi
            </span>
            <span className="text-[10px] text-muted">®</span>
          </span>
          {usuario && (
            <button
              onClick={async () => {
                await cerrarSesion();
                router.replace("/login");
              }}
              aria-label="Cerrar sesión"
              className="rounded-lg p-1.5 text-muted hover:text-fg"
            >
              <LogOut className="size-4" />
            </button>
          )}
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-6 md:px-8 md:py-8">
          <AvisoConexion />
          {children}
        </main>
      </div>
    </div>
  );
}
