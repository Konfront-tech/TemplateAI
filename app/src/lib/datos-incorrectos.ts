// Teléfonos incorrectos — SOLO servidor.
//
// Cuando una persona dice que el número está equivocado, o no entiende de qué
// se le habla (dos o más veces), el teléfono se anota en `telefonos_incorrectos`.
// De ahí:
//   · dentro de esa campaña el motor no vuelve a marcar ese teléfono y sigue
//     con los otros del paciente; una campaña nueva sí puede llamarle (la marca
//     vale solo para esa gestión);
//   · la pantalla "Datos incorrectos" lo lista hasta que alguien lo corrija o
//     diga que el teléfono sí es correcto.

import { supabaseServer } from "./supabase-server";
import { e164 } from "./retell-server";

export type TipoDatoIncorrecto = "numero_equivocado" | "no_reconoce";

export interface TelefonoIncorrecto {
  id: string;
  crm_id: string;
  telefono: string;
  tipo: TipoDatoIncorrecto;
  frase: string | null;
  campana_id: string | null;
  call_id: string | null;
  detectado_en: string;
  resuelto_en: string | null;
  resuelto_por: string | null;
  resolucion: "corregido" | "es_correcto" | null;
}

// Anota el teléfono. true = quedó guardado; false = sin base configurada.
export async function registrarTelefonoIncorrecto(d: {
  crmId: string;
  telefono: string;
  tipo: TipoDatoIncorrecto;
  frase: string;
  campanaId: string | null;
  callId: string | null;
}): Promise<boolean> {
  const sb = supabaseServer();
  if (!sb) return false;
  const { error } = await sb.from("telefonos_incorrectos").insert({
    crm_id: d.crmId,
    telefono: e164(d.telefono),
    tipo: d.tipo,
    frase: d.frase.slice(0, 500),
    campana_id: d.campanaId,
    call_id: d.callId,
  });
  if (!error) return true;
  // 23505: ya estaba anotado y sin resolver — sirve igual.
  if (error.code === "23505") return true;
  throw new Error(`No se pudo anotar el teléfono incorrecto: ${error.message}`);
}

// Teléfonos descartados DENTRO de cada campaña: campana_contactos.id → {E.164}.
// Salen de los intentos de esa misma gestión que terminaron en número
// equivocado / no reconoce, así que una campaña nueva empieza limpia aunque el
// teléfono siga marcado en "Datos incorrectos" por una campaña anterior.
export async function telefonosDescartados(
  campanaPacienteIds: string[],
): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>();
  const sb = supabaseServer();
  if (!sb || campanaPacienteIds.length === 0) return out;
  const { data, error } = await sb
    .from("intentos_llamada")
    .select("campana_contacto_id, numero")
    .in("campana_contacto_id", [...new Set(campanaPacienteIds)])
    .in("motivo_no_confirmada", ["numero_equivocado", "no_reconoce"]);
  if (error) return out;
  for (const f of data ?? []) {
    if (!f.numero) continue;
    if (!out.has(f.campana_contacto_id)) out.set(f.campana_contacto_id, new Set());
    out.get(f.campana_contacto_id)!.add(e164(f.numero));
  }
  return out;
}

// La lista de la pantalla "Datos incorrectos".
export async function listarIncorrectos(
  incluirResueltos = false,
): Promise<{ filas: TelefonoIncorrecto[] }> {
  const sb = supabaseServer();
  if (!sb) return { filas: [] };
  // Por páginas: Supabase no entrega más de 1,000 filas por petición y antes
  // la lista se cortaba ahí sin avisar.
  const filas: TelefonoIncorrecto[] = [];
  for (let desde = 0; ; desde += 1000) {
    let q = sb
      .from("telefonos_incorrectos")
      .select("*")
      .order("detectado_en", { ascending: false })
      .order("id", { ascending: true })
      .range(desde, desde + 999);
    if (!incluirResueltos) q = q.is("resuelto_en", null);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    filas.push(...((data ?? []) as TelefonoIncorrecto[]));
    if (!data || data.length < 1000) break;
  }
  return { filas };
}

// Alguien corrigió el teléfono, o confirmó que el teléfono sí es correcto
// (la persona estaba confundida): deja de estar descartado.
export async function resolverIncorrecto(
  id: string,
  resolucion: "corregido" | "es_correcto",
  quien: string,
): Promise<void> {
  const sb = supabaseServer();
  if (!sb) return;
  const { error } = await sb
    .from("telefonos_incorrectos")
    .update({ resuelto_en: new Date().toISOString(), resuelto_por: quien, resolucion })
    .eq("id", id)
    .is("resuelto_en", null);
  if (error) throw new Error(error.message);
}
