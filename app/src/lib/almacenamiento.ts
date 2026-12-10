// Quita de la base lo que config/almacenamiento.ts dice que no se guarda —
// SOLO servidor.
//
// La función retell-webhook guarda todo lo que manda Retell (no lee la
// configuración de la app). Si el cliente no guarda la transcripción o la
// grabación, aquí se quitan de `retell_calls` (columna y aviso completo) en
// cuanto la llamada se cerró: el motor ya la clasificó con la transcripción.
// Que no se guarden en la ficha del contacto ni se muestren lo resuelven
// lib/retell-calls.ts, lib/grabaciones.ts y lib/motor-db.ts.
//
// Solo toca llamadas recientes (VENTANA_DIAS): apagar una opción no borra el
// historial que ya existía. Para eso está la retención (lib/retencion.ts).

import { ALMACENAMIENTO } from "@/config/almacenamiento";
import { supabaseServer } from "./supabase-server";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Fila = Record<string, any>;

// Cuánto después de colgar se quita: da tiempo a que llegue el análisis
// (hasta 3 minutos, lib/retell-calls.ts) y a que el motor cierre el intento.
const MINUTOS_TRAS_COLGAR = 30;
const VENTANA_DIAS = 2;
const POR_VUELTA = 200;
const MINUTOS_ENTRE_VUELTAS = 10;

const TEXTO = /transcript|public_log/i;
const AUDIO = /recording/i;

// Quita de un JSON (el aviso completo de Retell) el contenido indicado:
// `texto` = transcripciones y bitácora; `audio` = enlaces a la grabación.
export function sinContenido(
  payload: unknown,
  quitar: { texto: boolean; audio: boolean } = { texto: true, audio: true },
): unknown {
  if (!payload || typeof payload !== "object") return payload;
  const out: Fila = Array.isArray(payload) ? [] : {};
  for (const [k, v] of Object.entries(payload as Fila)) {
    if ((quitar.texto && TEXTO.test(k)) || (quitar.audio && AUDIO.test(k))) continue;
    out[k] = v && typeof v === "object" ? sinContenido(v, quitar) : v;
  }
  return out;
}

export const guardaTodo = () => ALMACENAMIENTO.grabacion && ALMACENAMIENTO.transcripcion;

export async function limpiarLoQueNoSeGuarda(
  ahora = new Date(),
): Promise<{ revisadas: number; limpiadas: number; errores: string[] }> {
  const res = { revisadas: 0, limpiadas: 0, errores: [] as string[] };
  const sb = supabaseServer();
  if (!sb || guardaTodo()) return res;
  const texto = !ALMACENAMIENTO.transcripcion;
  const audio = !ALMACENAMIENTO.grabacion;

  const hasta = new Date(ahora.getTime() - MINUTOS_TRAS_COLGAR * 60_000).toISOString();
  const desde = new Date(ahora.getTime() - VENTANA_DIAS * 86_400_000).toISOString();
  const condiciones = [texto && "transcript.not.is.null", audio && "recording_url.not.is.null"].filter(Boolean);
  const { data, error } = await sb
    .from("retell_calls")
    .select("call_id, raw_payload")
    .or(condiciones.join(","))
    .lt("end_timestamp", hasta)
    .gte("end_timestamp", desde)
    .limit(POR_VUELTA);
  if (error) {
    res.errores.push(`No se pudo consultar: ${error.message}`);
    return res;
  }
  const filas = (data ?? []) as Fila[];
  if (filas.length === 0) return res;

  // Las que el motor todavía no cierra se dejan para la siguiente vuelta: su
  // clasificación puede necesitar la transcripción.
  const { data: abiertas } = await sb
    .from("campana_contactos")
    .select("call_id")
    .in("call_id", filas.map((f) => f.call_id))
    .in("estado", ["marcando", "en_curso"]);
  const enCurso = new Set((abiertas ?? []).map((f: Fila) => f.call_id));

  for (const f of filas) {
    if (enCurso.has(f.call_id)) continue;
    res.revisadas++;
    const cambios: Fila = { raw_payload: sinContenido(f.raw_payload, { texto, audio }) };
    if (texto) cambios.transcript = null;
    if (audio) cambios.recording_url = null;
    const { error: e } = await sb.from("retell_calls").update(cambios).eq("call_id", f.call_id);
    if (e) res.errores.push(`${f.call_id}: ${e.message}`);
    else res.limpiadas++;
  }
  return res;
}

// La llama el motor en cada pulso; trabaja a lo más cada 10 minutos y nunca
// atrasa las llamadas. No hace nada si se guarda todo.
let ultimaVuelta = 0;
let corriendo = false;

export function limpiezaEnSegundoPlano(): void {
  if (corriendo || guardaTodo()) return;
  if (Date.now() - ultimaVuelta < MINUTOS_ENTRE_VUELTAS * 60_000) return;
  corriendo = true;
  ultimaVuelta = Date.now();
  void limpiarLoQueNoSeGuarda()
    .then((r) => {
      if (r.limpiadas || r.errores.length) {
        console.log(`[almacenamiento] quitado lo que no se guarda de ${r.limpiadas} llamada(s)`);
        for (const e of r.errores.slice(0, 20)) console.log(`[almacenamiento]   ${e}`);
      }
    })
    .catch((e) => console.error("[almacenamiento] error:", e instanceof Error ? e.message : e))
    .finally(() => {
      corriendo = false;
    });
}
