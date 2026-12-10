// Retención de llamadas — SOLO servidor.
//
// A los N años (hoy 10) de que ocurrió una llamada se borra su CONTENIDO:
//   · el audio (archivo del almacén propio y los enlaces a él);
//   · la transcripción (retell_calls, la copia de la ficha del paciente y la
//     que viaja dentro de raw_payload).
// Se conservan los datos que no son contenido (resultado, motivo, duración,
// hora): sirven para las métricas y no permiten oír ni leer la conversación.
//
// REGLA IMPORTANTE: esto y lib/almacenamiento.ts (que quita al cerrar la
// llamada lo que config/almacenamiento.ts dice que no se guarda) son lo
// ÚNICO que borra audio o transcripciones. Eliminar una campaña, un contacto
// o una llamada desde el panel NO las borra: quedan hasta cumplir los años de
// retención. No agregar borrados en otro lugar.
//
// Se configura en config/almacenamiento.ts: `retencionAnios` (null = apagada)
// y `borrarEnRetell` (además borra la copia que guarda Retell; probar antes
// qué elimina). Para probarla sin borrar nada: GRABACIONES_BORRADO_SIMULADO=1
// solo lista lo que borraría.

import { ALMACENAMIENTO } from "@/config/almacenamiento";
import { supabaseServer } from "./supabase-server";
import { ALMACEN, rutasDe } from "./grabaciones";
import { sinContenido } from "./almacenamiento";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Fila = Record<string, any>;

export function aniosRetencion(): number | null {
  const n = ALMACENAMIENTO.retencionAnios;
  return n != null && Number.isFinite(n) && n > 0 ? n : null;
}

export interface ResultadoRetencion {
  simulado: boolean;
  anios: number | null;
  revisadas: number;
  borradas: number;
  detalle: string[];
}

// Cuántas llamadas se procesan por vuelta: así una limpieza grande no atrasa
// el pulso. Lo que falte se hace en la siguiente vuelta.
const POR_VUELTA = 100;

async function borrarEnRetell(callId: string): Promise<string | null> {
  const apiKey = process.env.RETELL_API_KEY;
  if (!apiKey) return "falta RETELL_API_KEY";
  const r = await fetch(`https://api.retellai.com/v2/delete-call/${encodeURIComponent(callId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  // 404: ya no estaba. Está bien.
  return r.ok || r.status === 404 ? null : `Retell respondió ${r.status}`;
}

export async function aplicarRetencion(
  opciones: { ahora?: Date; anios?: number; simular?: boolean; enRetell?: boolean } = {},
): Promise<ResultadoRetencion> {
  const anios = opciones.anios ?? aniosRetencion();
  const simular = opciones.simular ?? process.env.GRABACIONES_BORRADO_SIMULADO === "1";
  const enRetell = opciones.enRetell ?? ALMACENAMIENTO.borrarEnRetell;
  const res: ResultadoRetencion = { simulado: simular, anios: anios ?? null, revisadas: 0, borradas: 0, detalle: [] };
  const sb = supabaseServer();
  if (!sb || anios == null) return res;

  const corte = new Date(opciones.ahora ?? Date.now());
  corte.setUTCFullYear(corte.getUTCFullYear() - anios);

  const { data, error } = await sb
    .from("retell_calls")
    .select("call_id, start_timestamp, created_at, recording_url, raw_payload")
    .is("contenido_borrado_en", null)
    .lt("start_timestamp", corte.toISOString())
    .order("start_timestamp", { ascending: true })
    .limit(POR_VUELTA);
  if (error) {
    res.detalle.push(`No se pudo consultar: ${error.message}`);
    return res;
  }

  for (const f of (data ?? []) as Fila[]) {
    res.revisadas++;
    // MP3 o WAV: se borra la que exista.
    const ruta = rutasDe(f);
    if (simular) {
      res.detalle.push(`[simulado] borraría ${f.call_id} (${String(f.start_timestamp).slice(0, 10)})`);
      continue;
    }
    try {
      // 1. el audio del almacén propio
      const { error: eAlm } = await sb.storage.from(ALMACEN).remove(ruta);
      if (eAlm && !/not found|no such/i.test(eAlm.message)) throw new Error(`almacén: ${eAlm.message}`);
      // 2. la copia de Retell (si se pidió)
      if (enRetell) {
        const e = await borrarEnRetell(f.call_id);
        if (e) throw new Error(e);
      }
      // 3. las transcripciones y los enlaces
      const { error: eFila } = await sb
        .from("retell_calls")
        .update({
          transcript: null,
          recording_url: null,
          raw_payload: sinContenido(f.raw_payload),
          contenido_borrado_en: new Date().toISOString(),
        })
        .eq("call_id", f.call_id);
      if (eFila) throw new Error(`retell_calls: ${eFila.message}`);
      // 4. la copia que guarda la ficha del paciente en la campaña
      const { error: eCp } = await sb
        .from("campana_contactos")
        .update({ transcripcion: null })
        .eq("call_id", f.call_id);
      if (eCp) throw new Error(`campana_contactos: ${eCp.message}`);
      res.borradas++;
      res.detalle.push(`borrada ${f.call_id}`);
    } catch (e) {
      res.detalle.push(`${f.call_id}: no se pudo borrar (${e instanceof Error ? e.message : e})`);
    }
  }
  return res;
}

// La llama el motor en cada pulso; trabaja a lo más una vez por hora (y,
// mientras queden pendientes, en cada vuelta). Nunca atrasa las llamadas.
let ultimaVuelta = 0;
let corriendo = false;
let quedan = false;

export function retencionEnSegundoPlano(): void {
  if (corriendo || aniosRetencion() == null) return;
  if (!quedan && Date.now() - ultimaVuelta < 60 * 60_000) return;
  corriendo = true;
  ultimaVuelta = Date.now();
  void aplicarRetencion()
    .then((r) => {
      quedan = r.revisadas >= POR_VUELTA;
      if (r.borradas || r.simulado || r.detalle.some((d) => /no se pudo|Falta/.test(d))) {
        console.log(`[retención] ${r.simulado ? "(simulado) " : ""}borradas ${r.borradas} de ${r.revisadas} revisadas (>${r.anios} años)`);
        for (const d of r.detalle.slice(0, 20)) console.log(`[retención]   ${d}`);
      }
    })
    .catch((e) => console.error("[retención] error:", e instanceof Error ? e.message : e))
    .finally(() => {
      corriendo = false;
    });
}
