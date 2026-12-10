"use client";

// Sesión de usuario contra Supabase Auth.
//
// Si faltan las variables públicas, la autenticación queda APAGADA y la app
// se comporta como antes. Es a propósito: permite construir e ir probando
// las pantallas sin dejar a nadie fuera de la aplicación a medio camino.

import { useEffect, useState } from "react";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";

let cliente: SupabaseClient | null = null;

export function autenticacionConfigurada(): boolean {
  return (
    !!process.env.NEXT_PUBLIC_SUPABASE_URL &&
    !!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  );
}

export function supabaseBrowser(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  if (!cliente) {
    cliente = createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        // Necesario para el enlace del correo de recuperación: la sesión
        // temporal viene en la URL.
        detectSessionInUrl: true,
      },
    });
  }
  return cliente;
}

// --- traducción de errores -------------------------------------------
// Supabase responde en inglés y con jerga. Quien usa esto es una agente,
// no una desarrolladora.

const ERRORES: [RegExp, string][] = [
  [/invalid login credentials/i, "Correo o contraseña incorrectos."],
  [/email not confirmed/i, "Falta confirmar tu correo. Revisa tu bandeja."],
  [
    /user not found/i,
    "No encontramos una cuenta con ese correo.",
  ],
  [
    /password should be at least/i,
    "La contraseña debe tener al menos 8 caracteres.",
  ],
  [
    /new password should be different/i,
    "La contraseña nueva tiene que ser distinta de la anterior.",
  ],
  [
    /email rate limit|over_email_send_rate_limit|too many requests/i,
    "Demasiados intentos seguidos. Espera un minuto y vuelve a intentar.",
  ],
  [
    /token has expired|invalid.*token|expired/i,
    "El enlace ya venció. Pide uno nuevo desde «Olvidé mi contraseña».",
  ],
  [/failed to fetch|network/i, "No hay conexión con el servidor."],
];

export function traducirError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e ?? "");
  for (const [patron, texto] of ERRORES) if (patron.test(msg)) return texto;
  return msg || "Algo salió mal. Vuelve a intentar.";
}

// --- la sesión --------------------------------------------------------

export interface EstadoSesion {
  usuario: User | null;
  cargando: boolean;
  /** false = la autenticación no está configurada; la app queda abierta. */
  activa: boolean;
}

export function useUsuario(): EstadoSesion {
  const activa = autenticacionConfigurada();
  const [usuario, setUsuario] = useState<User | null>(null);
  const [cargando, setCargando] = useState(activa);

  useEffect(() => {
    const sb = supabaseBrowser();
    if (!sb) return;

    sb.auth.getSession().then(({ data }) => {
      setUsuario(data.session?.user ?? null);
      setCargando(false);
    });

    const { data } = sb.auth.onAuthStateChange((_evento, sesion) => {
      setUsuario(sesion?.user ?? null);
      setCargando(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  return { usuario, cargando, activa };
}

// Cómo se llama quien está usando la app, para firmar las notas.
export function nombreDe(usuario: User | null): string {
  if (!usuario) return "";
  const meta = usuario.user_metadata ?? {};
  return (
    (meta.nombre as string) ||
    (meta.full_name as string) ||
    (meta.name as string) ||
    usuario.email?.split("@")[0] ||
    ""
  );
}

// --- acciones ---------------------------------------------------------

// La regla de una contraseña nueva (al cambiarla y al restablecerla): al
// menos 8 caracteres, con al menos un número y al menos un símbolo (¡ # * …:
// cualquier cosa que no sea letra, número ni espacio).
export const MINIMO_CONTRASENA = 8;
export function requisitosContrasena(c: string) {
  const largo = c.length >= MINIMO_CONTRASENA;
  const numero = /\d/.test(c);
  const simbolo = /[^\p{L}\p{N}\s]/u.test(c);
  return { largo, numero, simbolo, ok: largo && numero && simbolo };
}

export async function iniciarSesion(correo: string, contrasena: string) {
  const sb = supabaseBrowser();
  if (!sb) throw new Error("La autenticación no está configurada.");
  const { error } = await sb.auth.signInWithPassword({
    email: correo.trim(),
    password: contrasena,
  });
  if (error) throw error;
}

export async function cerrarSesion() {
  await supabaseBrowser()?.auth.signOut();
}

export async function pedirRecuperacion(correo: string) {
  const sb = supabaseBrowser();
  if (!sb) throw new Error("La autenticación no está configurada.");
  const { error } = await sb.auth.resetPasswordForEmail(correo.trim(), {
    redirectTo: `${window.location.origin}/nueva-contrasena`,
  });
  if (error) throw error;
}

// Cambio desde dentro de la aplicación, con la sesión ya iniciada.
// Supabase no pide la contraseña actual para cambiarla; se pide igual y se
// verifica a mano. Si no, alguien que encuentre la sesión abierta en una
// computadora prestada podría cambiarla y dejar fuera a su dueña.
export async function cambiarContrasenaConActual(
  actual: string,
  nueva: string,
) {
  const sb = supabaseBrowser();
  if (!sb) throw new Error("La autenticación no está configurada.");

  const { data } = await sb.auth.getSession();
  const correo = data.session?.user.email;
  if (!correo) throw new Error("La sesión expiró. Vuelve a iniciar sesión.");

  const { error: errorActual } = await sb.auth.signInWithPassword({
    email: correo,
    password: actual,
  });
  if (errorActual) throw new Error("La contraseña actual no es correcta.");

  const { error } = await sb.auth.updateUser({ password: nueva });
  if (error) throw error;
}

export async function cambiarContrasena(contrasena: string) {
  const sb = supabaseBrowser();
  if (!sb) throw new Error("La autenticación no está configurada.");
  const { error } = await sb.auth.updateUser({ password: contrasena });
  if (error) throw error;
}
