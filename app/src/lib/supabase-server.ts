// Cliente de Supabase — SOLO servidor (route handlers). Usa la llave secreta
// (SUPABASE_SECRET_KEY), así que bypassa RLS. Nunca importar desde componentes de cliente.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

let cliente: SupabaseClient | null = null;

// Tiempo máximo de una consulta a la base. Sin esto, con Supabase saturado
// (27-nov-2026) cada petición se quedaba esperando para siempre y la app se
// veía en blanco sin ningún error. Solo aplica a las consultas de datos
// (/rest/v1/): subir una grabación al almacén puede tardar más y es legítimo.
const TIEMPO_MAXIMO_MS = 20_000;

const fetchConTiempo: typeof fetch = (entrada, init) => {
  const url = typeof entrada === "string" ? entrada : entrada instanceof URL ? entrada.href : entrada.url;
  if (init?.signal || !url.includes("/rest/v1/")) return fetch(entrada, init);
  return fetch(entrada, { ...init, signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS) }).catch((e) => {
    // La librería de Supabase reintenta 3 veces los errores de red, pero no
    // una petición cancelada (AbortError). El corte por tiempo llega como
    // "TimeoutError" y se reintentaba: ~67 s en vez de 20 (prueba integral,
    // 01-dic-2026). Se presenta como cancelación para que no se reintente.
    if (e instanceof Error && e.name === "TimeoutError") {
      const corte = new Error(`La base de datos no respondió en ${TIEMPO_MAXIMO_MS / 1000} s`);
      corte.name = "AbortError";
      throw corte;
    }
    throw e;
  });
};

export function supabaseServer(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) return null;
  if (!cliente) {
    cliente = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: fetchConTiempo },
    });
  }
  return cliente;
}

export const supabaseConfigurado = () =>
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SECRET_KEY;
