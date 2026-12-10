// Sesión en las rutas de la API — SOLO servidor.
//
// Las pantallas piden sesión, pero sin esto las rutas de datos (/api/...)
// respondían a cualquiera que conociera la dirección: la base de pacientes y
// las campañas con sus transcripciones. Cada ruta llama a `sinSesion()` al
// empezar; si regresa una respuesta, la ruta la devuelve tal cual (401).
//
// La pantalla manda el token de la sesión de Supabase en el encabezado
// `Authorization: Bearer …` (ver `fetchApi` en lib/api.ts). Aquí se le
// pregunta a Supabase si ese token es de un usuario válido.
//
// Excepción: /api/motor/tick no usa esto. La llama la base de datos (no una
// persona) y tiene su propia clave, MOTOR_SECRET.

import { createClient } from "@supabase/supabase-js";

// Tokens ya revisados, con su vencimiento. Evita preguntarle a Supabase en
// cada petición; un minuto es poco para que un token revocado siga sirviendo.
const revisados = new Map<string, number>();
const VIGENCIA_MS = 60_000;

function noAutorizado(): Response {
  return Response.json(
    { error: "Tu sesión terminó. Vuelve a iniciar sesión." },
    { status: 401 },
  );
}

// En producción, el acceso tiene que estar configurado (lib/auth.ts).
export const accesoSinConfigurar = () => process.env.NODE_ENV === "production";

function sinConfigurar(): Response {
  return Response.json(
    {
      error:
        "El acceso no está configurado: faltan NEXT_PUBLIC_SUPABASE_URL y NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY en el servidor (y volver a desplegar).",
    },
    { status: 503 },
  );
}

export async function sinSesion(req: Request): Promise<Response | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  // Sin las variables de Supabase no hay cómo revisar la sesión. En
  // desarrollo se deja pasar (para ver las pantallas sin base); en
  // producción se NIEGA: antes se abría todo, y como NEXT_PUBLIC_* se fija al
  // construir, un despliegue sin ellas dejaba la API abierta aunque la base
  // ya tuviera datos.
  if (!url || !key) return accesoSinConfigurar() ? sinConfigurar() : null;

  const token = (req.headers.get("authorization") ?? "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  if (!token) return noAutorizado();

  const vence = revisados.get(token);
  if (vence && vence > Date.now()) return null;

  const sb = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data.user) {
    revisados.delete(token);
    return noAutorizado();
  }

  if (revisados.size > 500) {
    const ahora = Date.now();
    for (const [t, v] of revisados) if (v <= ahora) revisados.delete(t);
  }
  revisados.set(token, Date.now() + VIGENCIA_MS);
  return null;
}
