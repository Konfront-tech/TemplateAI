// Lo que ve en vivo quien pidió la demo: en qué va su llamada y lo que se ha
// dicho. La landing lo consulta cada 0.7 s mientras dura.
//
// Pública, pero solo entrega UNA llamada: la de la campaña cuyo id le devolvió
// POST /api/demo a ese navegador (un uuid que no se puede adivinar). Solo
// campañas de tipo "demo" de la última hora; nada más de la base.
//
// La transcripción va llegando turno por turno: Retell manda el aviso
// transcript_updated a la función retell-webhook, que la guarda en
// retell_calls.transcript (el agente debe tener ese evento encendido).

import { supabaseConfigurado, supabaseServer } from "@/lib/supabase-server";
import { TIPOS_DEMO } from "@/lib/demo";

export const dynamic = "force-dynamic";

export type FaseDemo = "marcando" | "en_llamada" | "reintento" | "analizando" | "terminada" | "sin_respuesta";
export type LineaDemo = { quien: "kai" | "tu"; texto: string };

// Lo que sacó Retell de la llamada (análisis post-llamada del agente,
// retell/agente-demo.json). Llega unos segundos después de colgar.
export type DatosDemo = {
  resultado: string | null; // confirmada | no_confirmada | requiere_humano
  siguientePaso: string | null; // contactar | volver_a_llamar | ninguno
  dia: string | null; // "jueves 17 de diciembre"
  hora: string | null; // "por la mañana", "a las 10"
  interes: string | null; // qué le gustaría resolver
  motivo: string | null; // id de MOTIVOS (config/flujo.ts)
  motivoDetalle: string | null; // por qué no, en sus palabras
  porQuePersona: string | null; // si pidió hablar con alguien
};

const CAMPOS: Record<keyof DatosDemo, string> = {
  resultado: "resultado",
  siguientePaso: "siguiente_paso",
  dia: "dia_contacto",
  hora: "hora_contacto",
  interes: "interes",
  motivo: "motivo",
  motivoDetalle: "motivo_detalle",
  porQuePersona: "requiere_humano_motivo",
};

function datosDe(analisis: Record<string, unknown> | null): DatosDemo | null {
  if (!analisis || typeof analisis !== "object") return null;
  const out = {} as DatosDemo;
  for (const [clave, campo] of Object.entries(CAMPOS) as [keyof DatosDemo, string][]) {
    const v = analisis[campo];
    out[clave] = typeof v === "string" && v.trim() ? v.trim() : null;
  }
  if (analisis.requiere_humano === true && !out.resultado) out.resultado = "requiere_humano";
  return out;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// "Agent: Hola…\nUser: Sí…" → líneas por turno.
function lineas(transcript: string | null): LineaDemo[] {
  const salida: LineaDemo[] = [];
  for (const crudo of (transcript ?? "").split("\n")) {
    const renglon = crudo.trim();
    if (!renglon) continue;
    const m = /^(Agent|User)\s*:\s*(.*)$/i.exec(renglon);
    if (m) salida.push({ quien: m[1].toLowerCase() === "agent" ? "kai" : "tu", texto: m[2] });
    else if (salida.length) salida[salida.length - 1].texto += " " + renglon;
  }
  return salida.filter((l) => l.texto.trim());
}

export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!UUID.test(id) || !supabaseConfigurado()) return Response.json({ error: "No encontrada." }, { status: 404 });
  const sb = supabaseServer()!;

  const haceUnaHora = new Date(Date.now() - 3_600_000).toISOString();
  const { data: campana } = await sb
    .from("campanas")
    .select("id")
    .eq("id", id)
    .in("tipo", TIPOS_DEMO)
    .gte("creada_en", haceUnaHora)
    .maybeSingle();
  if (!campana) return Response.json({ error: "No encontrada." }, { status: 404 });

  const { data: contacto } = await sb
    .from("campana_contactos")
    .select("estado, intento_actual, proximo_intento_en, call_id, resultado_entrega")
    .eq("campana_id", id)
    .maybeSingle();
  if (!contacto) return Response.json({ error: "No encontrada." }, { status: 404 });

  let llamada: {
    call_status: string | null;
    transcript: string | null;
    end_timestamp: string | null;
    custom_analysis_data: Record<string, unknown> | null;
  } | null = null;
  if (contacto.call_id) {
    const { data } = await sb
      .from("retell_calls")
      .select("call_status, transcript, end_timestamp, custom_analysis_data")
      .eq("call_id", contacto.call_id)
      .maybeSingle();
    llamada = data;
  }

  const colgada = !!llamada?.end_timestamp || llamada?.call_status === "ended";
  const enLinea = !colgada && (llamada?.call_status === "ongoing" || contacto.estado === "en_curso");
  const fase: FaseDemo =
    contacto.estado === "completada"
      ? "terminada"
      : contacto.estado === "sin_respuesta" || contacto.estado === "fallida" || contacto.estado === "cancelado"
        ? "sin_respuesta"
        : enLinea
          ? "en_llamada"
          : colgada && contacto.estado !== "pendiente"
            ? "analizando"
          : contacto.estado === "pendiente" && contacto.intento_actual > 0
            ? "reintento"
            : "marcando";

  return Response.json(
    {
      fase,
      lineas: lineas(llamada?.transcript ?? null),
      resultado: fase === "terminada" ? contacto.resultado_entrega : null,
      // Los datos se mandan en cuanto llegan, aunque el motor no haya cerrado.
      datos: colgada ? datosDe(llamada?.custom_analysis_data ?? null) : null,
      proximoIntento: fase === "reintento" ? contacto.proximo_intento_en : null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
