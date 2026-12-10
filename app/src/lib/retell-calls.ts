// Decide qué pasó en cada llamada, leyendo la fila que dejó el webhook en
// `retell_calls` — SOLO servidor.
//
// Tres capas:
//   1. Retell extrae: el análisis post-llamada que define el agente de cada
//      flujo (custom_analysis_data).
//   2. Las reglas del flujo: `clasificar` de cada flujo (lib/flujos/), que
//      lee el análisis y, si hace falta, la transcripción.
//   3. El contrato (`Clasificacion`, lib/flujos/tipos.ts), que aquí se
//      convierte en el resultado que guardan el motor y las pantallas.
// Lo que es igual en cualquier llamada (en curso, no se conectó, buzón) se
// resuelve aquí antes de llamar al flujo.

import { ALMACENAMIENTO } from "@/config/almacenamiento";
import { supabaseServer } from "./supabase-server";
import { leerConfig, leerLlamada } from "./retell-server";
import { flujoDe } from "./flujos";
import { BUZON } from "./flujos/transcripcion";
import type { Clasificacion, DatoIncorrecto, Row } from "./flujos/tipos";
import { MOTIVO_NO_CONFIRMADA_OPCIONES } from "./types";

export interface ResultadoLlamada {
  terminada: boolean;
  estado: "en_curso" | "completada" | "sin_respuesta" | "fallida";
  resultado: "confirmada" | "no_confirmada" | "requiere_humano" | "sin_definir";
  motivo: string | null;
  // Por qué requiere a una persona (se guarda en `palabra_clave`).
  palabraClave: string | null;
  // Si se le vuelve a llamar. Va aparte del estado a propósito: hay casos
  // que son "no confirmada" y aun así merecen otro intento, porque no
  // llegamos a hablar con quien tenía que contestar.
  reintentar: boolean;
  duracionSegundos: number | null;
  transcripcion: string | null;
  detalle: string | null; // explicación para la nota del contacto
  // Si pasa a seguimiento humano. Si no viene, lo decide el resultado.
  seguimiento?: boolean;
  datoIncorrecto?: DatoIncorrecto;
}

// --- motivos de telefonía ---------------------------------------------

const NO_CONTESTO = new Set([
  "dial_busy",
  "dial_no_answer",
  "dial_failed",
  "voicemail_reached",
  "machine_detected",
  "no_answer",
  "user_declined",
  "registered_call_timeout",
]);

const esFallaTecnica = (r: string) =>
  r.startsWith("error") ||
  r === "dial_failed" ||
  r === "user_declined" ||
  r === "telephony_provider_permission_denied" ||
  r === "no_valid_payment";

const MOTIVOS_TELEFONIA: Record<string, string> = {
  user_declined:
    "La operadora rechazó la llamada al instante (no timbró). Revisar el número saliente o el troncal.",
  dial_busy: "El teléfono estaba ocupado.",
  dial_no_answer: "No contestaron.",
  no_answer: "No contestaron.",
  dial_failed: "No se pudo marcar al número.",
  voicemail_reached: "Entró al buzón de voz.",
  machine_detected: "Contestó una grabadora.",
  registered_call_timeout: "Se agotó el tiempo de espera.",
  telephony_provider_permission_denied: "El proveedor de telefonía rechazó la llamada.",
  no_valid_payment: "Problema de saldo con el proveedor de telefonía.",
};

function explicarTelefonia(razon: string): string | null {
  if (!razon) return null;
  if (MOTIVOS_TELEFONIA[razon]) return MOTIVOS_TELEFONIA[razon];
  if (razon.startsWith("error")) return `Error de la llamada (${razon}).`;
  return `La llamada no se conectó (${razon}).`;
}

// --- del contrato al resultado ------------------------------------------

type Fin = { duracionSegundos: number | null; transcripcion: string | null; terminada: true };

const MOTIVOS = new Set<string>(MOTIVO_NO_CONFIRMADA_OPCIONES);

function sinContacto(fin: Fin, detalle: string, estado: "sin_respuesta" | "fallida" = "sin_respuesta", reintentar = true): ResultadoLlamada {
  return { ...fin, estado, resultado: "sin_definir", motivo: null, palabraClave: null, reintentar, detalle };
}

// Convierte la Clasificacion del flujo en lo que guarda el motor, con los
// valores por omisión del contrato.
function aResultado(c: Clasificacion, fin: Fin): ResultadoLlamada {
  const base = { ...fin, estado: "completada" as const, palabraClave: null, seguimiento: c.seguimiento };
  switch (c.resultado) {
    case "sin_contacto":
      return sinContacto(fin, c.detalle ?? "Contestaron pero no hubo conversación.", "sin_respuesta", c.reintentar ?? true);
    case "requiere_humano":
      return {
        ...base,
        resultado: "requiere_humano",
        motivo: null,
        palabraClave: c.porque ?? null,
        reintentar: c.reintentar ?? false,
        detalle: c.detalle ?? "Requiere que una persona lo atienda.",
      };
    case "confirmada":
      return { ...base, resultado: "confirmada", motivo: null, reintentar: false, detalle: c.detalle ?? null };
    case "no_confirmada": {
      if (c.datoIncorrecto) {
        const d = c.datoIncorrecto;
        // Ese teléfono no se vuelve a marcar: el motor lo descarta y prueba otro.
        return {
          ...base,
          resultado: "no_confirmada",
          motivo: d.tipo,
          reintentar: false,
          detalle:
            c.detalle ??
            (d.tipo === "numero_equivocado"
              ? `Dijo que el número está equivocado: «${d.frase}». Ese teléfono no se vuelve a marcar.`
              : `No entiende de qué se le habla: «${d.frase}». Ese teléfono no se vuelve a marcar.`),
          datoIncorrecto: d,
        };
      }
      const motivo = c.motivo && MOTIVOS.has(c.motivo) ? c.motivo : "otro";
      const detalle =
        c.detalle ??
        (c.fechaReprogramada ? `Pidió otra fecha u horario: «${c.fechaReprogramada}».` : null);
      return { ...base, resultado: "no_confirmada", motivo, reintentar: c.reintentar ?? false, detalle };
    }
  }
}

// --- la clasificación --------------------------------------------------

// `tipo` es el tipo de campaña: elige el flujo que clasifica.
export function clasificarLlamada(r: Row, tipo?: string): ResultadoLlamada {
  const dur = r.duration_ms != null ? Math.round(r.duration_ms / 1000) : null;
  const terminada =
    !!r.end_timestamp || ["ended", "error", "not_connected"].includes(String(r.call_status ?? ""));
  // La transcripción se usa para clasificar siempre, pero solo se guarda en
  // el contacto si config/almacenamiento.ts lo dice.
  const base = {
    duracionSegundos: dur,
    transcripcion: ALMACENAMIENTO.transcripcion ? (r.transcript ?? null) : null,
  };

  if (!terminada) {
    return {
      ...base,
      terminada: false,
      estado: "en_curso",
      resultado: "sin_definir",
      motivo: null,
      palabraClave: null,
      reintentar: false,
      detalle: null,
    };
  }

  const fin: Fin = { ...base, terminada: true };
  const razon = String(r.disconnection_reason ?? "");
  const transcript = String(r.transcript ?? "");

  // Nunca se conectó: no contestó, ocupado, rechazo, falla de telefonía.
  if (String(r.call_status ?? "") === "not_connected" || NO_CONTESTO.has(razon)) {
    return sinContacto(
      fin,
      explicarTelefonia(razon) ?? "No se conectó la llamada.",
      esFallaTecnica(razon) ? "fallida" : "sin_respuesta",
    );
  }

  // Contestó una grabadora.
  if (BUZON.test(transcript)) return sinContacto(fin, "Entró al buzón de voz; no hubo contacto.");

  const clasificacion = flujoDe(tipo).clasificar({
    transcript,
    analisis: r.custom_analysis_data ?? {},
    variables: r.collected_dynamic_variables ?? {},
    duracionSegundos: dur,
    fila: r,
  });
  return aResultado(clasificacion, fin);
}

// `tipos`: call_id -> tipo de campaña.
export async function leerResultados(
  callIds: string[],
  tipos: Map<string, string> = new Map(),
  // Si se pasa, aquí se anotan las llamadas que ya colgaron pero cuyo
  // análisis todavía no está: no vienen en el resultado.
  esperando?: string[],
): Promise<Map<string, ResultadoLlamada>> {
  const out = new Map<string, ResultadoLlamada>();
  const sb = supabaseServer();
  if (!sb || callIds.length === 0) return out;

  // Solo las columnas que usa la clasificación: raw_payload pesa ~17 KB por
  // llamada y no hace falta aquí.
  const { data } = await sb
    .from("retell_calls")
    .select(
      "call_id, call_status, end_timestamp, duration_ms, disconnection_reason, transcript, " +
        "custom_analysis_data, collected_dynamic_variables",
    )
    .in("call_id", callIds);

  for (const r of (data ?? []) as Row[]) {
    // Todavía no hay análisis: se espera al siguiente pulso antes de cerrar.
    if (!(await completarAnalisis(r))) {
      esperando?.push(r.call_id);
      continue;
    }
    out.set(r.call_id, clasificarLlamada(r, tipos.get(r.call_id)));
  }
  return out;
}

// --- el análisis que a veces no llega ----------------------------------
//
// Al colgar, Retell manda dos avisos casi juntos: "call_ended" y, un par de
// segundos después, "call_analyzed" (con el análisis). El motor despierta con
// el primero y puede leer la fila ANTES de que llegue el análisis.
//
// Por eso, si una llamada que sí se contestó no trae análisis, se le pide
// directo a Retell. Si Retell todavía no lo tiene, no se cierra: se vuelve a
// revisar en el siguiente pulso. Pasado el tope, se cierra con lo que haya.

const ESPERA_ANALISIS_MS = 3 * 60 * 1000;

// true = la fila ya se puede clasificar. false = hay que esperar.
async function completarAnalisis(r: Row): Promise<boolean> {
  const conectada =
    !!r.end_timestamp && String(r.call_status ?? "") !== "not_connected" && Number(r.duration_ms ?? 0) > 0;
  if (!conectada || r.custom_analysis_data) return true;

  const cfg = leerConfig();
  if (!cfg) return true;

  let analisis: Row | null = null;
  try {
    const llamada = await leerLlamada(cfg.apiKey, r.call_id);
    analisis = (llamada?.call_analysis as Row | undefined) ?? null;
    if (!r.transcript && llamada?.transcript) r.transcript = llamada.transcript;
  } catch {
    // Sin red hacia Retell: se trata como "todavía no hay análisis".
  }

  if (analisis) {
    r.custom_analysis_data = analisis.custom_analysis_data ?? {};
    return true;
  }

  const colgo = new Date(r.end_timestamp).getTime();
  return !Number.isFinite(colgo) || Date.now() - colgo > ESPERA_ANALISIS_MS;
}
