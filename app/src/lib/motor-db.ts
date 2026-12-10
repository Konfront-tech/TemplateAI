// Acceso a las tablas del motor en Supabase — SOLO servidor.
//
// Aquí vive la traducción entre las filas de la base (snake_case, columnas
// sueltas) y los tipos de dominio que usa la interfaz. La regla es que la
// interfaz no sepa que existe Supabase: recibe `Campana` y `Paciente`.

import { supabaseServer } from "./supabase-server";
import { fechaLimiteISO } from "./retell-vars";
import { clasificarLlamada } from "./retell-calls";
import { RESULTADO_ENTREGA_LABEL } from "./types";
import type {
  Campana,
  LlamadaManual,
  LlamadaMotor,
  EstadoCampana,
  EventoCampana,
  EstadoLlamada,
  EstadoSeguimiento,
  MotivoNoConfirmada,
  NotaSeguimiento,
  Paciente,
  PacienteMaestro,
  ResultadoEntrega,
  TipoCampana,
} from "./types";
import { ALMACENAMIENTO } from "@/config/almacenamiento";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Fila = Record<string, any>;

// Toda escritura se revisa. Una escritura que falla en silencio es peor que
// una que truena: la app dice que guardó y el dato no está en ningún lado.
function revisar(error: { message: string } | null, que: string) {
  if (error) throw new Error(`${que}: ${error.message}`);
}

// --- traducción fila -> dominio -------------------------------------

const texto = (v: unknown) => (v == null ? "" : String(v));

function aNota(f: Fila): NotaSeguimiento {
  return {
    id: f.id,
    fecha: f.creado_en,
    autor: f.autor,
    texto: f.texto,
    automatica: !!f.automatica,
  };
}

function aPaciente(f: Fila, notas: Fila[] = []): Paciente {
  return {
    id: f.id,
    crmId: texto(f.crm_id),
    nombre: texto(f.nombre),
    telefonoPrincipal: texto(f.telefono_principal),
    telefono2: texto(f.telefono_2),
    telefono3: texto(f.telefono_3),
    variables: (f.variables ?? {}) as Record<string, string>,
    fechaLimite: f.fecha_limite ?? null,
    // "marcando" es un estado interno del motor (ya lo apartó, todavía no
    // crea la llamada). Para la interfaz es lo mismo que "en curso".
    estadoLlamada: (f.estado === "marcando"
      ? "en_curso"
      : f.estado) as EstadoLlamada,
    resultadoEntrega: f.resultado_entrega as ResultadoEntrega,
    intentos: f.intento_actual ?? 0,
    ultimoIntento: f.ultimo_intento ?? null,
    proximoIntento: f.proximo_intento_en ?? null,
    requiereReintento: !!f.requiere_reintento,
    motivoNoConfirmada: (f.motivo_no_confirmada ??
      null) as MotivoNoConfirmada | null,
    palabraClave: f.palabra_clave ?? null,
    notas: f.notas ?? null,
    estadoSeguimiento: f.estado_seguimiento as EstadoSeguimiento,
    seguimiento: notas.map(aNota),
    duracionSegundos: f.duracion_segundos ?? null,
    transcripcion: f.transcripcion ?? null,
    idLlamada: f.call_id ?? null,
  };
}

function aCampana(f: Fila, pacientes: Paciente[]): Campana {
  return {
    id: f.id,
    nombre: f.nombre,
    tipo: (f.tipo ?? "entrega") as TipoCampana,
    descripcion: f.descripcion ?? "",
    creadaPor: f.creada_por ?? "",
    creadaEn: f.creada_en,
    estado: f.estado as EstadoCampana,
    archivoOrigen: f.archivo_origen ?? "",
    columnas: (f.columnas ?? []) as string[],
    historial: (Array.isArray(f.historial) ? f.historial : []) as EventoCampana[],
    pacientes,
  };
}

// --- crear -----------------------------------------------------------

export interface PacienteNuevo {
  crmId: string;
  nombre: string;
  telefonoPrincipal: string;
  telefono2: string;
  telefono3: string;
  variables: Record<string, string>;
}

export interface CampanaNueva {
  nombre: string;
  tipo: TipoCampana;
  descripcion: string;
  creadaPor: string;
  archivoOrigen: string;
  columnas: string[];
  lanzar: boolean;
  pacientes: PacienteNuevo[];
}

// Crea la campaña y sus pacientes. Devuelve la campaña ya con los ids que
// generó la base, que son los que usa el motor de aquí en adelante.
export async function crearCampana(input: CampanaNueva): Promise<Campana> {
  const sb = supabaseServer();
  if (!sb) throw new Error("Supabase no está configurado.");

  const ahora = new Date().toISOString();
  // Siempre nace en borrador: el motor solo mira campañas "en espera" o "en
  // progreso". Si naciera "en espera" y despertara antes de que se guarden los
  // pacientes (con 700 tarda segundos), la vería vacía y la marcaría
  // "completada": nadie recibiría su llamada. Se activa al final.
  const estado: EstadoCampana = "borrador";

  const { data: campana, error: e1 } = await sb
    .from("campanas")
    .insert({
      nombre: input.nombre,
      tipo: input.tipo,
      descripcion: input.descripcion,
      creada_por: input.creadaPor,
      estado,
      archivo_origen: input.archivoOrigen,
      columnas: input.columnas,
    })
    .select()
    .single();
  if (e1 || !campana) {
    throw new Error(`No se pudo crear la campaña: ${e1?.message ?? "sin fila"}`);
  }

  const filas = input.pacientes.map((p) => ({
    campana_id: campana.id,
    crm_id: p.crmId,
    nombre: p.nombre,
    telefono_principal: p.telefonoPrincipal,
    telefono_2: p.telefono2 || null,
    telefono_3: p.telefono3 || null,
    variables: p.variables,
    fecha_limite: fechaLimiteISO(p.variables, input.tipo),
    // Si la campaña se lanza, todos entran a la fila listos para el
    // primer intento; el motor decide a quién le toca y cuándo.
    proximo_intento_en: input.lanzar ? ahora : null,
  }));

  const { data: pacientes, error: e2 } = await sb
    .from("campana_contactos")
    .insert(filas)
    .select();
  if (e2) {
    // Sin pacientes la campaña no sirve: se deshace para no dejar basura.
    await sb.from("campanas").delete().eq("id", campana.id);
    throw new Error(`No se pudieron guardar los pacientes: ${e2.message}`);
  }

  if (!input.lanzar) {
    return aCampana(campana, (pacientes ?? []).map((f) => aPaciente(f)));
  }

  // Ya con todos sus pacientes guardados, entra a la cola. `lanzada_en` es
  // el lugar en la cola: la que se lanzó primero, marca primero.
  const { data: activa, error: e3 } = await sb
    .from("campanas")
    .update({ estado: "en_espera", lanzada_en: new Date().toISOString() })
    .eq("id", campana.id)
    .eq("estado", "borrador")
    .select()
    .single();
  if (e3 || !activa) {
    await sb.from("campanas").delete().eq("id", campana.id);
    throw new Error(`No se pudo activar la campaña: ${e3?.message ?? "sin fila"}`);
  }
  return aCampana(activa, (pacientes ?? []).map((f) => aPaciente(f)));
}

// --- leer ------------------------------------------------------------

// Las columnas de un paciente de campaña que usa la interfaz. La
// transcripción (~1.3 KB por paciente) no viaja en las listas: solo la usa la
// descarga a Excel, que la pide aparte (`conTranscripcion`).
const COLUMNAS_PACIENTE =
  "id, campana_id, crm_id, nombre, telefono_principal, telefono_2, telefono_3, " +
  "variables, fecha_limite, estado, intento_actual, proximo_intento_en, call_id, " +
  "resultado_entrega, motivo_no_confirmada, palabra_clave, duracion_segundos, " +
  "estado_seguimiento, notas, creado_en, actualizado_en, " +
  "ultimo_intento, requiere_reintento";
const columnasPaciente = (conTranscripcion = false) =>
  conTranscripcion ? `${COLUMNAS_PACIENTE}, transcripcion` : COLUMNAS_PACIENTE;

type Consulta = (desde: number, hasta: number) => PromiseLike<{
  data: unknown[] | null;
  error: { message: string } | null;
}>;

// Lee TODAS las filas de una consulta, en páginas de 1,000: Supabase no
// entrega más por petición y cortaba en silencio (27-nov-2026: Mérida mostraba
// 10 de 59 pacientes). La consulta debe venir ordenada por algo único para que
// las páginas no se encimen. Si una página falla, truena: una lista a medias
// sin aviso es peor que un error.
async function todasLasFilas(consulta: Consulta, que: string): Promise<Fila[]> {
  const out: Fila[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await consulta(desde, desde + 999);
    revisar(error, `No se pudo leer ${que}`);
    out.push(...((data ?? []) as Fila[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

// Cuándo cambió por última vez lo que ya se le mandó a la pantalla. El
// refresco pide solo lo posterior (ver cambiosDesde). Se mide con el reloj de
// la base, no con el del servidor.
export interface Marca {
  pacientes: string | null;
  notas: string | null;
}

const maximo = (filas: Fila[], col: string): string | null =>
  filas.reduce<string | null>((m, f) => (f[col] && (!m || f[col] > m) ? f[col] : m), null);

export async function listarCampanas(
  opciones: { conTranscripcion?: boolean } = {},
): Promise<{ campanas: Campana[]; marca: Marca }> {
  const sb = supabaseServer();
  if (!sb) return { campanas: [], marca: { pacientes: null, notas: null } };

  const { data: campanas, error } = await sb
    .from("campanas")
    .select("*")
    .order("creada_en", { ascending: false });
  // Antes un error aquí devolvía una lista vacía: la pantalla decía "crea la
  // primera campaña" cuando en realidad la base no contestaba.
  revisar(error, "No se pudieron leer las campañas");
  if (!campanas?.length) return { campanas: [], marca: { pacientes: null, notas: null } };

  const ids = new Set(campanas.map((c) => c.id));
  const pacientes = (
    await todasLasFilas(
      (desde, hasta) =>
        sb
          .from("campana_contactos")
          .select(columnasPaciente(opciones.conTranscripcion))
          .order("creado_en", { ascending: true })
          .order("id", { ascending: true })
          .range(desde, hasta),
      "los pacientes de las campañas",
    )
  ).filter((p) => ids.has(p.campana_id));

  const porCampana = new Map<string, Fila[]>();
  for (const p of pacientes) {
    const lista = porCampana.get(p.campana_id) ?? [];
    lista.push(p);
    porCampana.set(p.campana_id, lista);
  }

  // Las notas se leen de una sola vez para no hacer una consulta por
  // paciente (con 300 pacientes serían 300 viajes a la base).
  const notasPorPaciente = await leerNotas(pacientes.map((p) => p.id));
  const todasLasNotas = [...notasPorPaciente.values()].flat();

  return {
    campanas: campanas.map((c) =>
      aCampana(
        c,
        (porCampana.get(c.id) ?? []).map((p) =>
          aPaciente(p, notasPorPaciente.get(p.id) ?? []),
        ),
      ),
    ),
    marca: {
      pacientes: maximo(pacientes, "actualizado_en"),
      notas: maximo(todasLasNotas, "creado_en"),
    },
  };
}

export async function leerCampana(
  id: string,
  opciones: { conTranscripcion?: boolean } = {},
): Promise<Campana | null> {
  const sb = supabaseServer();
  if (!sb) return null;

  const { data: campana, error } = await sb
    .from("campanas")
    .select("*")
    .eq("id", id)
    .maybeSingle();
  revisar(error, "No se pudo leer la campaña");
  if (!campana) return null;

  // Por páginas: una campaña de más de 1,000 pacientes salía cortada.
  const pacientes = await todasLasFilas(
    (desde, hasta) =>
      sb
        .from("campana_contactos")
        .select(columnasPaciente(opciones.conTranscripcion))
        .eq("campana_id", id)
        .order("creado_en", { ascending: true })
        .order("id", { ascending: true })
        .range(desde, hasta),
    "los pacientes de la campaña",
  );

  const notas = await leerNotas(pacientes.map((p) => p.id));
  return aCampana(
    campana,
    pacientes.map((p) => aPaciente(p, notas.get(p.id) ?? [])),
  );
}

// El refresco de las pantallas. En lugar de volver a mandar todas las
// campañas con todos sus pacientes (~6 MB y creciendo con cada campaña), manda:
// - las campañas sin pacientes (pocas filas y pequeñas), para ver estados,
//   campañas nuevas y borradas;
// - solo los pacientes que cambiaron desde la última marca, o que recibieron
//   una nota nueva, con sus notas.
// La base actualiza `actualizado_en` sola en cada cambio de un paciente. Se
// relee un margen de 10 s antes de la marca porque una escritura puede
// confirmarse un instante después de tomar su hora; repetir filas no hace daño.
const MARGEN_MS = 10_000;
const conMargen = (iso: string) => new Date(new Date(iso).getTime() - MARGEN_MS).toISOString();

export async function cambiosDesde(marca: Marca): Promise<{
  campanas: Campana[];
  pacientes: Record<string, Paciente[]>;
  marca: Marca;
}> {
  const sb = supabaseServer();
  if (!sb) return { campanas: [], pacientes: {}, marca };

  // Sin marca (no debería pasar) se toma la última hora: nunca todo.
  const respaldo = new Date(Date.now() - 60 * 60_000).toISOString();
  const desdePacientes = conMargen(marca.pacientes ?? respaldo);
  const desdeNotas = conMargen(marca.notas ?? respaldo);

  const [{ data: campanas, error }, cambiados, notasNuevas] = await Promise.all([
    sb.from("campanas").select("*").order("creada_en", { ascending: false }),
    todasLasFilas(
      (desde, hasta) =>
        sb
          .from("campana_contactos")
          .select(COLUMNAS_PACIENTE)
          .gt("actualizado_en", desdePacientes)
          .order("actualizado_en", { ascending: true })
          .order("id", { ascending: true })
          .range(desde, hasta),
      "los pacientes que cambiaron",
    ),
    todasLasFilas(
      (desde, hasta) =>
        sb
          .from("notas_seguimiento")
          .select("id, campana_contacto_id, creado_en")
          .gt("creado_en", desdeNotas)
          .order("creado_en", { ascending: true })
          .order("id", { ascending: true })
          .range(desde, hasta),
      "las notas nuevas",
    ),
  ]);
  revisar(error, "No se pudieron leer las campañas");

  // Pacientes con nota nueva que no cambiaron por otra cosa.
  const yaVienen = new Set(cambiados.map((p) => p.id));
  const faltan = [...new Set(notasNuevas.map((n) => n.campana_contacto_id))].filter(
    (id) => !yaVienen.has(id),
  );
  const conNota = faltan.length
    ? await filasPorLotes("campana_contactos", "id", faltan, COLUMNAS_PACIENTE)
    : [];
  const filas = [...cambiados, ...conNota];

  const notas = await leerNotas(filas.map((p) => p.id));
  const pacientes: Record<string, Paciente[]> = {};
  for (const f of filas) {
    (pacientes[f.campana_id] ??= []).push(aPaciente(f, notas.get(f.id) ?? []));
  }

  return {
    campanas: (campanas ?? []).map((c) => aCampana(c, [])),
    pacientes,
    marca: {
      pacientes: maximo(cambiados, "actualizado_en") ?? marca.pacientes,
      notas: maximo(notasNuevas, "creado_en") ?? marca.notas,
    },
  };
}

// Lee filas por una lista de valores (`in`). La lista viaja en la dirección de
// la petición: con unos cientos de IDs mide decenas de miles de caracteres y
// Supabase contesta 400. Por eso se pide en tandas. Si una tanda falla se avisa
// en el log: antes el error se ignoraba y el historial salía sin transcripción
// ni grabación sin que nadie se enterara.
const TANDA = 100;
async function filasPorLotes(
  tabla: string,
  columna: string,
  valores: string[],
  columnas = "*",
): Promise<Fila[]> {
  const sb = supabaseServer();
  const unicos = [...new Set(valores.filter(Boolean))];
  const out: Fila[] = [];
  if (!sb) return out;
  for (let i = 0; i < unicos.length; i += TANDA) {
    const { data, error } = await sb
      .from(tabla)
      .select(columnas)
      .in(columna, unicos.slice(i, i + TANDA));
    revisar(error, `No se pudo leer ${tabla}`);
    out.push(...((data ?? []) as unknown as Fila[]));
  }
  return out;
}

async function leerNotas(
  pacienteIds: string[],
): Promise<Map<string, Fila[]>> {
  const out = new Map<string, Fila[]>();
  const sb = supabaseServer();
  if (!sb || pacienteIds.length === 0) return out;

  const data = (await filasPorLotes("notas_seguimiento", "campana_contacto_id", pacienteIds)).sort(
    (a, b) => String(a.creado_en).localeCompare(String(b.creado_en)),
  );

  for (const n of data) {
    const lista = out.get(n.campana_contacto_id) ?? [];
    lista.push(n);
    out.set(n.campana_contacto_id, lista);
  }
  return out;
}

// --- escribir --------------------------------------------------------

export async function eliminarCampana(id: string): Promise<void> {
  const sb = supabaseServer();
  if (!sb) return;
  // Los pacientes, sus notas y sus intentos se van en cascada.
  const { error } = await sb.from("campanas").delete().eq("id", id);
  revisar(error, "No se pudo eliminar la campaña");
}

// --- pausar, reanudar y cancelar ------------------------------------------

export type AccionCampana = "pausar" | "reanudar" | "cancelar";

// De qué estado se puede hacer cada acción, y a cuál pasa la campaña.
const TRANSICIONES: Record<AccionCampana, { desde: EstadoCampana[]; a: EstadoCampana }> = {
  pausar: { desde: ["en_espera", "en_progreso"], a: "pausada" },
  reanudar: { desde: ["pausada"], a: "en_espera" },
  cancelar: { desde: ["pausada"], a: "cancelada" },
};

export interface ResultadoAccion {
  ok: boolean;
  error?: string;
  estado?: EstadoCampana;
  cancelados?: number;
}

// Pausar: el motor deja de tomar pacientes de la campaña (tomar_pendientes
// solo toma de campañas en espera o en progreso). Las llamadas en curso no se
// tocan: terminan y su resultado se guarda.
// Reanudar: vuelve a la cola; el motor la retoma en el siguiente pulso.
// Cancelar (solo pausada): los pacientes que esperaban turno o reintento
// quedan "cancelado" y ya no se les marca. Lo que ya terminó no se toca. Una
// llamada que siga en curso cierra normalmente; si le tocaba reintento, el
// motor la deja "cancelado" (ver cerrarTerminadas).
export async function cambiarEstadoCampana(
  id: string,
  accion: AccionCampana,
  quien: string,
): Promise<ResultadoAccion> {
  const sb = supabaseServer();
  if (!sb) return { ok: false, error: "Supabase no está configurado." };
  const t = TRANSICIONES[accion];
  if (!t) return { ok: false, error: "Acción desconocida." };

  const { data: c } = await sb.from("campanas").select("*").eq("id", id).single();
  if (!c) return { ok: false, error: "La campaña no existe." };
  if (!t.desde.includes(c.estado)) {
    return {
      ok: false,
      estado: c.estado,
      error:
        accion === "cancelar"
          ? "Solo se puede cancelar una campaña pausada."
          : `No se puede ${accion} una campaña ${c.estado}.`,
    };
  }

  // El cambio solo aplica si nadie la movió mientras tanto (por ejemplo, el
  // motor la pasó de "en espera" a "en progreso"): se condiciona a los
  // estados de origen, no a uno solo.
  const { data: cambiada, error } = await sb
    .from("campanas")
    .update({ estado: t.a })
    .eq("id", id)
    .in("estado", t.desde)
    .select("id");
  if (error) return { ok: false, error: error.message };
  if (!cambiada?.length) return { ok: false, error: "La campaña cambió de estado; vuelve a intentarlo." };

  let cancelados = 0;
  if (accion === "cancelar") {
    const fecha = new Date().toLocaleString("es-MX", { timeZone: "America/Mexico_City" });
    const { data: filas, error: e2 } = await sb
      .from("campana_contactos")
      .update({
        estado: "cancelado",
        proximo_intento_en: null,
        notas: `Campaña cancelada${quien ? ` por ${quien}` : ""} el ${fecha}: no se le llamó.`,
      })
      .eq("campana_id", id)
      .eq("estado", "pendiente")
      .select("id");
    if (e2) {
      // La campaña ya quedó cancelada y no se le llama a nadie más; el motor
      // termina de cancelar a los pendientes en el siguiente pulso.
      return {
        ok: false,
        estado: "cancelada",
        error: "La campaña quedó cancelada, pero no se pudieron marcar todos los pacientes. Se terminan de cancelar solos en un minuto.",
      };
    }
    cancelados = filas?.length ?? 0;
  }

  // Bitácora. Si la columna no existe todavía, el cambio ya se hizo igual.
  const historial = [
    ...(Array.isArray(c.historial) ? c.historial : []),
    { accion, quien, fecha: new Date().toISOString() },
  ];
  await sb.from("campanas").update({ historial }).eq("id", id);

  return { ok: true, estado: t.a, cancelados };
}

// Cambios del motor o de la interfaz sobre un paciente. Se reciben en
// términos del dominio y se traducen a columnas.
export interface CambiosPaciente {
  estadoLlamada?: EstadoLlamada | "marcando";
  resultadoEntrega?: ResultadoEntrega;
  motivoNoConfirmada?: string | null;
  palabraClave?: string | null;
  duracionSegundos?: number | null;
  transcripcion?: string | null;
  notas?: string | null;
  estadoSeguimiento?: EstadoSeguimiento;
  requiereReintento?: boolean;
  intentos?: number;
  ultimoIntento?: string | null;
  callId?: string | null;
  proximoIntentoEn?: string | null;
  telefonoProximo?: string;
}

const COLUMNAS: Record<keyof CambiosPaciente, string> = {
  estadoLlamada: "estado",
  resultadoEntrega: "resultado_entrega",
  motivoNoConfirmada: "motivo_no_confirmada",
  palabraClave: "palabra_clave",
  duracionSegundos: "duracion_segundos",
  transcripcion: "transcripcion",
  notas: "notas",
  estadoSeguimiento: "estado_seguimiento",
  requiereReintento: "requiere_reintento",
  intentos: "intento_actual",
  ultimoIntento: "ultimo_intento",
  callId: "call_id",
  proximoIntentoEn: "proximo_intento_en",
  telefonoProximo: "telefono_proximo",
};

function aColumnas(cambios: CambiosPaciente): Fila {
  const fila: Fila = {};
  for (const [k, v] of Object.entries(cambios)) {
    if (v === undefined) continue;
    const col = COLUMNAS[k as keyof CambiosPaciente];
    if (col) fila[col] = v;
  }
  return fila;
}

// Quien está al teléfono (el motor ya lo apartó, o la llamada sigue) no se
// puede cambiar a mano: el resultado de esa llamada se perdería, porque el
// motor solo cierra a quienes siguen "en curso".
const AL_TELEFONO = "(marcando,en_curso)";

export class PacienteEnLlamada extends Error {
  constructor(msg = "Tiene una llamada en curso. Espera a que termine.") {
    super(msg);
  }
}

// Igual que actualizarPaciente, pero solo si el paciente NO está al teléfono.
// La condición va dentro del mismo UPDATE, así que no hay ventana entre
// revisar y cambiar. Regresa los ids que no se pudieron cambiar.
export async function actualizarPacientesSiLibres(
  pacienteIds: string[],
  cambios: CambiosPaciente,
): Promise<string[]> {
  const sb = supabaseServer();
  if (!sb) return [];
  const fila = aColumnas(cambios);
  if (Object.keys(fila).length === 0) return [];
  const rechazados: string[] = [];
  for (const id of pacienteIds) {
    const { data, error } = await sb
      .from("campana_contactos")
      .update(fila)
      .eq("id", id)
      .not("estado", "in", AL_TELEFONO)
      .select("id");
    revisar(error, "No se pudo actualizar al paciente");
    if (!data?.length) rechazados.push(id);
  }
  return rechazados;
}

export async function actualizarPaciente(
  pacienteId: string,
  cambios: CambiosPaciente,
): Promise<void> {
  const sb = supabaseServer();
  if (!sb) return;
  const fila = aColumnas(cambios);
  if (Object.keys(fila).length === 0) return;
  const { error } = await sb
    .from("campana_contactos")
    .update(fila)
    .eq("id", pacienteId);
  revisar(error, "No se pudo actualizar al paciente");
}

export async function agregarNota(
  pacienteId: string,
  autor: string,
  texto: string,
  automatica = false,
): Promise<NotaSeguimiento | null> {
  const sb = supabaseServer();
  if (!sb || !texto.trim()) return null;
  const { data, error } = await sb
    .from("notas_seguimiento")
    .insert({
      campana_contacto_id: pacienteId,
      autor: autor.trim() || "Agente JIVI",
      texto: texto.trim(),
      automatica,
    })
    .select()
    .single();
  revisar(error, "No se pudo guardar la nota");
  return data ? aNota(data) : null;
}

// Registra un intento en el histórico. Nunca debe tumbar una llamada: si
// falla el registro, la llamada ya se hizo y eso importa más.
export async function registrarIntento(datos: {
  campanaPacienteId: string;
  campanaId: string;
  crmId: string;
  intento: number;
  numero: string;
  ejecutadoEn?: string | null; // cuándo se marcó; sin él, la base pone la hora actual
  callId?: string | null;
  estado?: string | null;
  disconnectionReason?: string | null;
  error?: string | null;
  // El resultado de ESTA llamada (no el del paciente, que cambia después).
  resultado?: string | null;
  motivoNoConfirmada?: string | null;
  palabraClave?: string | null;
}): Promise<void> {
  const sb = supabaseServer();
  if (!sb) return;
  try {
    const fila = {
      campana_contacto_id: datos.campanaPacienteId,
      campana_id: datos.campanaId,
      crm_id: datos.crmId,
      intento: datos.intento,
      numero: datos.numero,
      ...(datos.ejecutadoEn ? { ejecutado_en: datos.ejecutadoEn } : {}),
      call_id: datos.callId ?? null,
      estado: datos.estado ?? null,
      disconnection_reason: datos.disconnectionReason ?? null,
      error: datos.error ?? null,
    };
    const resultado = {
      resultado: datos.resultado ?? null,
      motivo_no_confirmada: datos.motivoNoConfirmada ?? null,
      palabra_clave: datos.palabraClave ?? null,
    };
    const { error } = await sb.from("intentos_llamada").insert({ ...fila, ...resultado });
    // Esa llamada ya estaba registrada: otro servidor la cerró al mismo tiempo
    // (pasa unos minutos en cada despliegue, con dos servidores vivos). El
    // índice único ux_intentos_llamada_call_id lo impide; no es un error.
    if (error?.code === "23505") return;
    if (error) console.error("No se pudo registrar el intento:", error.message);
  } catch (e) {
    // El histórico no vale una llamada perdida, pero que quede rastro.
    console.error("No se pudo registrar el intento:", e);
  }
}

// --- base de pacientes (maestro, por ID del CRM) ---------------------

export async function listarPacientesMaestro(): Promise<
  Record<string, PacienteMaestro>
> {
  const sb = supabaseServer();
  const out: Record<string, PacienteMaestro> = {};
  if (!sb) return out;
  // Supabase entrega como máximo 1,000 filas por consulta: se pide por
  // páginas para que la base pueda crecer sin que falten pacientes.
  const data: Fila[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data: pagina, error } = await sb
      .from("contactos")
      .select("*")
      .order("crm_id")
      .range(desde, desde + 999);
    revisar(error, "No se pudieron leer los pacientes");
    data.push(...(pagina ?? []));
    if (!pagina || pagina.length < 1000) break;
  }
  for (const f of data) {
    out[f.crm_id] = {
      crmId: f.crm_id,
      nombreCompleto: f.nombre_completo ?? "",
      telefonoPrincipal: f.telefono_principal ?? "",
      telefono2: f.telefono_2 ?? "",
      telefono3: f.telefono_3 ?? "",
      datos: (f.datos ?? {}) as Record<string, string>,
    };
  }
  return out;
}

// Da de alta pacientes. Quien llama ya revisó que no sean duplicados
// (lib/pacientes-alta.ts); aquí solo se guardan.
export interface DatosMaestro {
  telefonoPrincipal?: string;
  telefono2?: string;
  telefono3?: string;
  // Los campos de config/contactos.ts, por clave.
  datos?: Record<string, string>;
}

const COLUMNAS_TELEFONO = {
  telefonoPrincipal: "telefono_principal",
  telefono2: "telefono_2",
  telefono3: "telefono_3",
} as const;

// Solo los campos que vienen; un texto vacío se guarda como "sin dato". Los
// campos del contacto reemplazan a `datos` completo (sin los vacíos).
function filaMaestro(d: DatosMaestro): Fila {
  const fila: Fila = {};
  for (const [k, col] of Object.entries(COLUMNAS_TELEFONO)) {
    const v = d[k as keyof typeof COLUMNAS_TELEFONO];
    if (v !== undefined) fila[col] = v.trim() || null;
  }
  if (d.datos !== undefined)
    fila.datos = Object.fromEntries(Object.entries(d.datos).filter(([, v]) => String(v ?? "").trim()));
  return fila;
}

export async function crearPacientesMaestro(
  pacientes: ({ crmId: string; nombre: string } & DatosMaestro)[],
): Promise<void> {
  const sb = supabaseServer();
  if (!sb) throw new Error("Supabase no está configurado.");
  if (pacientes.length === 0) return;
  const { error } = await sb.from("contactos").insert(
    pacientes.map(({ crmId, nombre, ...datos }) => ({
      crm_id: crmId.trim(),
      nombre_completo: nombre.trim(),
      ...filaMaestro(datos),
    })),
  );
  revisar(error, "No se pudieron crear los pacientes");
}

// Corrige los datos de un paciente. El ID no se cambia: es su identidad.
export async function editarPacienteMaestro(
  crmId: string,
  cambios: { nombre?: string } & DatosMaestro,
): Promise<void> {
  const sb = supabaseServer();
  if (!sb) throw new Error("Supabase no está configurado.");
  const { nombre, ...datos } = cambios;
  const fila: Fila = { actualizado_en: new Date().toISOString(), ...filaMaestro(datos) };
  if (nombre !== undefined) fila.nombre_completo = nombre.trim();
  const { error } = await sb.from("contactos").update(fila).eq("crm_id", crmId);
  revisar(error, "No se pudo actualizar al paciente");
}

export async function eliminarPacienteMaestro(crmId: string): Promise<void> {
  const sb = supabaseServer();
  if (!sb) throw new Error("Supabase no está configurado.");
  const { error } = await sb.from("contactos").delete().eq("crm_id", crmId);
  revisar(error, "No se pudo eliminar al paciente");
}

// Al lanzar una campaña ya NO se crean contactos: tienen que existir antes.
// Lo que sí se hace es guardar de vuelta en el contacto los datos que trae el
// archivo de la campaña (teléfonos y campos de config/contactos.ts), porque
// son lo más reciente. Solo los válidos: quien llama ya los pasó por
// datosParaPaciente(), así que aquí nunca llega un "NA". Los campos se suman
// a los que ya tenía (fusionar_contacto); no se borra ninguno.
// Devuelve a cuántos contactos se les actualizó algo.
export async function actualizarDatosMaestro(
  cambios: { crmId: string; datos: DatosMaestro }[],
): Promise<number> {
  const sb = supabaseServer();
  if (!sb) return 0;
  let actualizados = 0;
  for (const { crmId, datos } of cambios) {
    const telefonos: Record<string, string> = {};
    for (const [k, col] of Object.entries(COLUMNAS_TELEFONO)) {
      const v = datos[k as keyof typeof COLUMNAS_TELEFONO];
      if (v) telefonos[col] = v;
    }
    const campos = datos.datos ?? {};
    if (Object.keys(telefonos).length === 0 && Object.keys(campos).length === 0) continue;
    const { error } = await sb.rpc("fusionar_contacto", {
      p_crm_id: crmId,
      p_telefonos: telefonos,
      p_datos: campos,
    });
    // No vale tumbar la campaña por esto: la campaña ya está creada.
    if (error) console.error("No se pudo actualizar al paciente:", error.message);
    else actualizados++;
  }
  return actualizados;
}

// --- historial de llamadas -------------------------------------------

// Las llamadas del motor salen de `intentos_llamada` (qué intento, a qué
// teléfono) cruzado con `retell_calls` (duración, grabación, transcripción),
// que es donde el webhook deja el detalle.
// Solo las columnas que usan el historial y clasificarLlamada(). Con "*" cada fila traía
// el aviso completo de Retell (raw_payload, ~17 KB) y la transcripción por
// turnos (~6 KB): ~41 MB por carga, repetida cada 8 s mientras había campañas
// activas. Eso saturaba Supabase y la app se quedaba en blanco (27 nov 2026).
const COLUMNAS_HISTORIAL =
  "call_id, call_status, end_timestamp, duration_ms, disconnection_reason, " +
  "recording_url, transcript, custom_analysis_data, collected_dynamic_variables";

// El historial de UN paciente, para su ficha: todas sus llamadas, sin tope.
// Antes la app cargaba las últimas 2,000 llamadas de todos y la ficha filtraba;
// al pasar de 2,000 (27-nov-2026) las fichas dejaron de mostrar las llamadas
// anteriores al 20 de noviembre. Dentro de una campaña es el historial de ESE
// paciente de la campaña; en la vista global, el de todas sus campañas (mismo
// ID de CRM).
export async function historialDePaciente(
  filtro: { pacienteId: string } | { crmId: string },
): Promise<{ llamadasMotor: LlamadaMotor[]; llamadasManuales: LlamadaManual[] }> {
  const sb = supabaseServer();
  if (!sb) return { llamadasMotor: [], llamadasManuales: [] };

  let crmId: string;
  let campanaId: string | null = null;
  if ("pacienteId" in filtro) {
    const { data: p, error } = await sb
      .from("campana_contactos")
      .select("id, campana_id, crm_id")
      .eq("id", filtro.pacienteId)
      .maybeSingle();
    revisar(error, "No se pudo leer al paciente");
    if (!p) return { llamadasMotor: [], llamadasManuales: [] };
    crmId = p.crm_id;
    campanaId = p.campana_id;
  } else {
    crmId = filtro.crmId;
  }

  const [intentos, manuales] = await Promise.all([
    todasLasFilas(
      (desde, hasta) => {
        const q = sb.from("intentos_llamada").select("*");
        return ("pacienteId" in filtro
          ? q.eq("campana_contacto_id", filtro.pacienteId)
          : q.eq("crm_id", crmId)
        )
          .order("ejecutado_en", { ascending: false })
          .order("id", { ascending: true })
          .range(desde, hasta);
      },
      "el historial de llamadas",
    ),
    todasLasFilas(
      (desde, hasta) => {
        const q = sb.from("llamadas_manuales").select("*").eq("crm_id", crmId);
        return (campanaId ? q.eq("campana_id", campanaId) : q)
          .order("fecha", { ascending: false })
          .order("id", { ascending: true })
          .range(desde, hasta);
      },
      "las llamadas manuales",
    ),
  ]);

  const pacienteDe = (l: Fila): string | null =>
    "pacienteId" in filtro && l.campana_id === campanaId ? filtro.pacienteId : null;

  return {
    llamadasMotor: await armarLlamadasMotor(intentos),
    llamadasManuales: manuales.map((l) => aLlamadaManual(l, pacienteDe(l))),
  };
}

async function armarLlamadasMotor(intentos: Fila[]): Promise<LlamadaMotor[]> {
  const sb = supabaseServer();
  if (!sb || !intentos.length) return [];

  const [{ data: campanas }, detalles] = await Promise.all([
    sb.from("campanas").select("id, nombre, tipo"),
    (async () => {
      const ids = intentos.map((i) => i.call_id).filter(Boolean);
      return filasPorLotes("retell_calls", "call_id", ids, COLUMNAS_HISTORIAL);
    })(),
  ]);

  const nombreCampana = new Map((campanas ?? []).map((c) => [c.id, c.nombre]));
  const tipoCampana = new Map((campanas ?? []).map((c) => [c.id, c.tipo ?? "entrega"]));
  const detalle = new Map(detalles.map((d) => [d.call_id, d]));

  // El resultado de cada llamada se guarda al cerrarla. Si no está, se
  // recalcula con la misma regla del motor, a partir de lo que guardó Retell. Antes se usaba el
  // resultado actual del paciente: si después hubo una llamada manual
  // "confirmada", todas sus llamadas se veían confirmadas.
  const resultadoDe = (i: Fila, d: Fila | undefined) => {
    if (i.resultado != null) {
      return { resultado: i.resultado, motivo: i.motivo_no_confirmada ?? null, palabra: i.palabra_clave ?? null };
    }
    if (d && i.estado === "completada") {
      const r = clasificarLlamada(d, tipoCampana.get(i.campana_id));
      return { resultado: r.resultado, motivo: r.motivo, palabra: r.palabraClave };
    }
    return { resultado: "sin_definir", motivo: null, palabra: null };
  };

  return intentos.map((i): LlamadaMotor => {
    const d = i.call_id ? detalle.get(i.call_id) : undefined;
    const r = resultadoDe(i, d);
    return {
      id: i.id,
      campanaId: i.campana_id,
      campanaNombre: nombreCampana.get(i.campana_id) ?? "",
      pacienteId: i.campana_contacto_id,
      crmId: i.crm_id ?? "",
      telefono: i.numero ?? "",
      intento: i.intento ?? 1,
      fecha: i.ejecutado_en,
      estadoLlamada: (i.estado ?? "fallida") as EstadoLlamada,
      resultado: r.resultado as ResultadoEntrega,
      motivoNoConfirmada: r.motivo as MotivoNoConfirmada | null,
      palabraClave: r.palabra,
      duracionSegundos: d?.duration_ms != null ? Math.round(d.duration_ms / 1000) : null,
      // Lo que config/almacenamiento.ts no guarda no se muestra, aunque la
      // limpieza todavía no lo haya quitado de retell_calls.
      grabacionUrl: ALMACENAMIENTO.grabacion ? (d?.recording_url ?? null) : null,
      transcripcion: ALMACENAMIENTO.transcripcion ? (d?.transcript ?? null) : null,
      idLlamadaExterno: i.call_id ?? null,
      detalle: i.disconnection_reason ?? i.error ?? null,
    };
  });
}

// --- llamadas registradas a mano por las agentes ---------------------

export async function listarLlamadasManuales(): Promise<LlamadaManual[]> {
  const sb = supabaseServer();
  if (!sb) return [];

  // Todas, por páginas (antes solo las últimas 2,000).
  const data = await todasLasFilas(
    (desde, hasta) =>
      sb
        .from("llamadas_manuales")
        .select("*")
        .order("fecha", { ascending: false })
        .order("id", { ascending: true })
        .range(desde, hasta),
    "las llamadas manuales",
  );
  if (!data.length) return [];

  // La tabla guarda crm_id y campana_id. Como el ID del CRM es único dentro
  // de una campaña, ese par identifica al paciente sin columna extra.
  // Por páginas: pasando de 1,000 pacientes, los de las campañas nuevas se
  // quedaban fuera y sus llamadas manuales perdían el vínculo.
  const pacientes = await todasLasFilas(
    (desde, hasta) =>
      sb
        .from("campana_contactos")
        .select("id, campana_id, crm_id")
        .order("id", { ascending: true })
        .range(desde, hasta),
    "los pacientes de las llamadas manuales",
  );
  const porPar = new Map(
    pacientes.map((p) => [`${p.campana_id}|${p.crm_id}`, p.id]),
  );

  return data.map((l) => aLlamadaManual(l, porPar.get(`${l.campana_id}|${l.crm_id}`) ?? null));
}

function aLlamadaManual(l: Fila, pacienteId: string | null): LlamadaManual {
  return {
    id: l.id,
    crmId: l.crm_id ?? "",
    campanaId: l.campana_id ?? null,
    pacienteId,
    agente: l.agente ?? "",
    fecha: l.fecha,
    telefono: l.telefono ?? "",
    resultado: (l.resultado ?? "sin_definir") as ResultadoEntrega,
    motivoNoConfirmada: (l.motivo_no_confirmada ?? null) as MotivoNoConfirmada | null,
    palabraClave: l.palabra_clave ?? null,
    duracionSegundos: l.duracion_segundos ?? null,
    grabacionUrl: null,
    notas: l.notas ?? "",
  };
}

export async function registrarLlamadaManual(input: {
  campanaId: string | null;
  crmId: string;
  agente: string;
  telefono: string;
  resultado: ResultadoEntrega;
  motivoNoConfirmada: MotivoNoConfirmada | null;
  palabraClave: string | null;
  duracionSegundos: number | null;
  notas: string;
}): Promise<{ aplicado: boolean }> {
  const sb = supabaseServer();
  if (!sb) return { aplicado: false };

  // El paciente de esa campaña (el ID del CRM es único dentro de ella).
  let pacienteId: string | null = null;
  if (input.campanaId) {
    const { data: ps } = await sb
      .from("campana_contactos")
      .select("id, estado")
      .eq("campana_id", input.campanaId)
      .eq("crm_id", input.crmId)
      .limit(2);
    if (ps?.length === 1) {
      pacienteId = ps[0].id;
      // Alguien al teléfono con la IA: no se registra otra llamada encima.
      // Se rechaza ANTES de guardar nada.
      if (ps[0].estado === "marcando" || ps[0].estado === "en_curso") {
        throw new PacienteEnLlamada(
          "El paciente tiene una llamada en curso. Espera a que termine para registrar la tuya.",
        );
      }
    }
  }

  // La fecha de la llamada la pone la base (una sola hora para todos).
  const { data: llamada, error } = await sb
    .from("llamadas_manuales")
    .insert({
      crm_id: input.crmId,
      campana_id: input.campanaId,
      agente: input.agente.trim() || "Agente JIVI",
      telefono: input.telefono,
      resultado: input.resultado,
      motivo_no_confirmada: input.motivoNoConfirmada,
      palabra_clave: input.palabraClave,
      duracion_segundos: input.duracionSegundos,
      notas: input.notas.trim(),
    })
    .select("fecha")
    .single();
  revisar(error, "No se pudo registrar la llamada");
  if (!pacienteId || !llamada) return { aplicado: false };

  // La llamada también resuelve al paciente en la campaña, pero SOLO si es
  // más reciente que lo último que se le hizo. Dos agentes que registran a la
  // vez ya no se pisan: gana la llamada con la fecha mayor, sin importar cuál
  // petición llegó primero. Cada UPDATE es una sola instrucción, así que la
  // comparación y el cambio no se pueden separar.
  const cambios = aColumnas({
    estadoLlamada: "completada",
    resultadoEntrega: input.resultado,
    motivoNoConfirmada: input.motivoNoConfirmada,
    palabraClave: input.palabraClave,
    ultimoIntento: llamada.fecha,
    proximoIntentoEn: null,
    notas: input.notas.trim() || undefined,
  });
  const base = () =>
    sb
      .from("campana_contactos")
      .update(cambios)
      .eq("id", pacienteId)
      .not("estado", "in", AL_TELEFONO)
      .select("id");
  let r = await base().is("ultimo_intento", null);
  revisar(r.error, "No se pudo actualizar al paciente");
  if (!r.data?.length) {
    r = await base().lte("ultimo_intento", llamada.fecha);
    revisar(r.error, "No se pudo actualizar al paciente");
  }
  const aplicado = !!r.data?.length;
  if (aplicado) {
    await agregarNota(
      pacienteId,
      input.agente,
      `Llamada registrada por el agente · Resultado: ${RESULTADO_ENTREGA_LABEL[input.resultado]}`,
      true,
    );
  }
  return { aplicado };
}

// ¿Todos estos pacientes son de esta campaña? Las rutas reciben la campaña en
// la dirección y los pacientes en el cuerpo: sin esta revisión, un paciente
// de otra campaña (p. ej. una cancelada) se podría reactivar o anotar.
export async function sonDeLaCampana(
  campanaId: string,
  pacienteIds: string[],
): Promise<boolean> {
  const unicos = new Set(pacienteIds.filter(Boolean));
  if (unicos.size === 0) return false;
  const filas = await filasPorLotes("campana_contactos", "id", [...unicos], "id, campana_id");
  return filas.length === unicos.size && filas.every((f) => f.campana_id === campanaId);
}

// --- volver a llamar --------------------------------------------------

// Regresa pacientes a la fila para que el motor los vuelva a marcar.
// Se reinicia el contador de intentos: es una decisión humana de volver a
// intentar, no la continuación de la ronda automática.
export async function reencolarPacientes(
  campanaId: string,
  pacienteIds: string[],
): Promise<void> {
  const sb = supabaseServer();
  if (!sb || pacienteIds.length === 0) return;

  // Una campaña cancelada no se revive: lo pendiente se canceló a propósito.
  const { data: c } = await sb.from("campanas").select("estado").eq("id", campanaId).single();
  if (c?.estado === "cancelada") {
    throw new Error("La campaña está cancelada: no se puede volver a llamar.");
  }

  const { error } = await sb
    .from("campana_contactos")
    .update({
      estado: "pendiente",
      resultado_entrega: "sin_definir",
      motivo_no_confirmada: null,
      palabra_clave: null,
      requiere_reintento: false,
      intento_actual: 0,
      telefono_proximo: "principal",
      call_id: null,
      proximo_intento_en: new Date().toISOString(),
    })
    .in("id", pacienteIds)
    .eq("campana_id", campanaId) // solo los de esta campaña
    // A quien está marcando o al teléfono no se le toca: se le volvería a
    // marcar con la llamada todavía abierta y se perdería su resultado.
    .in("estado", ["pendiente", "completada", "sin_respuesta", "fallida"]);
  revisar(error, "No se pudo reencolar a los pacientes");

  // La campaña vuelve a la cola para que el motor la considere.
  await sb
    .from("campanas")
    .update({ estado: "en_espera" })
    .eq("id", campanaId)
    .eq("estado", "completada");
}
