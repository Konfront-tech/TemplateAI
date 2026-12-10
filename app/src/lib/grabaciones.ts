// Copia propia de las grabaciones — SOLO servidor.
//
// Retell guarda el audio de cada llamada en SU almacenamiento y nos da un
// enlace (`retell_calls.recording_url`). Si Retell lo borra, cambia de plan o
// se cancela la cuenta, la grabación se pierde. Por eso cada grabación se
// copia a un almacén privado de Supabase Storage (`grabaciones`), y la
// interfaz abre la copia, no el enlace de Retell.
//
// Dónde queda cada archivo: `AAAA/MM/<call_id>.mp3` (desde 30-nov-2026; las
// anteriores, y las que no se pudieron convertir, `AAAA/MM/<call_id>.wav`),
// con el año y el mes en que empezó la llamada. El nombre sale de la llamada misma, así que no hace
// falta ninguna columna que diga "ya se copió": basta ver si el archivo
// existe. Las carpetas por mes sirven después para la política de retención
// (borrar lo que tenga más de N años es borrar carpetas completas).
//
// El almacén es privado: nadie baja un archivo con solo conocer su ruta. La
// app entrega enlaces firmados que vencen en minutos, y solo a quien tiene
// sesión (ver app/api/grabaciones/[callId]/route.ts).

// Si config/almacenamiento.ts dice que no se guardan grabaciones, aquí no se
// copia ni se entrega nada.

import { ALMACENAMIENTO } from "@/config/almacenamiento";
import { supabaseServer } from "./supabase-server";
import { wavAMp3 } from "./audio-mp3";

export const ALMACEN = "grabaciones";

// Cuánto dura el enlace firmado que se le entrega al navegador.
const SEGUNDOS_ENLACE = 300;

// Hasta qué antigüedad se buscan grabaciones sin copiar. Las llamadas se
// copian minutos después de colgar; la ventana solo existe para no revisar
// la tabla completa en cada vuelta.
const DIAS_VENTANA = 90;

/* eslint-disable @typescript-eslint/no-explicit-any */
type Fila = Record<string, any>;

const COLUMNAS = "call_id, recording_url, start_timestamp, created_at";

function carpetaDe(f: Fila): string {
  const d = new Date(f.start_timestamp ?? f.created_at ?? Date.now());
  const fecha = Number.isNaN(d.getTime()) ? new Date() : d;
  const mes = String(fecha.getUTCMonth() + 1).padStart(2, "0");
  return `${fecha.getUTCFullYear()}/${mes}`;
}

export type Formato = "mp3" | "wav";

export function rutaDe(f: Fila, formato: Formato = "mp3"): string {
  return `${carpetaDe(f)}/${f.call_id}.${formato}`;
}

// Las dos rutas posibles de una grabación: primero MP3, después WAV.
export function rutasDe(f: Fila): string[] {
  return [rutaDe(f, "mp3"), rutaDe(f, "wav")];
}

// --- el almacén ------------------------------------------------------

let almacenListo = false;

async function asegurarAlmacen(): Promise<void> {
  if (almacenListo) return;
  const sb = supabaseServer();
  if (!sb) throw new Error("Supabase no está configurado.");
  const { error } = await sb.storage.createBucket(ALMACEN, { public: false });
  // Que ya exista no es un error: es lo normal después de la primera vez.
  if (error && !/exist/i.test(error.message)) {
    throw new Error(`No se pudo crear el almacén de grabaciones: ${error.message}`);
  }
  almacenListo = true;
}

// --- copiar una grabación ---------------------------------------------

// Baja el audio de Retell, lo convierte a MP3 (verificado) y lo sube al
// almacén. Si la conversión falla, sube el WAV tal cual: nunca se deja de
// guardar una grabación por la conversión. Regresa cuánto pesa.
export async function copiarGrabacion(
  f: Fila,
): Promise<{ bytes: number; aviso?: string }> {
  const sb = supabaseServer();
  if (!sb) throw new Error("Supabase no está configurado.");
  if (!f.recording_url) throw new Error("La llamada no tiene grabación.");
  await asegurarAlmacen();

  const res = await fetch(f.recording_url);
  if (!res.ok) throw new Error(`Retell respondió ${res.status} al pedir el audio.`);
  const audio = new Uint8Array(await res.arrayBuffer());
  if (audio.byteLength === 0) throw new Error("El audio llegó vacío.");

  let archivo: Uint8Array = audio;
  let formato: Formato = "wav";
  let aviso: string | undefined;
  try {
    archivo = (await wavAMp3(audio)).mp3;
    formato = "mp3";
  } catch (e) {
    aviso = `no se convirtió a MP3, se guardó el WAV: ${e instanceof Error ? e.message : e}`;
    console.error(`[grabaciones] ${f.call_id}: ${aviso}`);
  }

  const ruta = rutaDe(f, formato);
  const { error } = await sb.storage.from(ALMACEN).upload(ruta, archivo, {
    contentType: formato === "mp3" ? "audio/mpeg" : "audio/wav",
    // Volver a copiar la misma llamada reemplaza el archivo, no lo duplica.
    upsert: true,
  });
  if (error) throw new Error(`No se pudo guardar el audio: ${error.message}`);
  copiadas.add(f.call_id);
  return { bytes: archivo.byteLength, aviso };
}

// --- el enlace que abre la interfaz -----------------------------------

function nombreDeArchivo(f: Fila, nombre: string, formato: Formato): string {
  const base = nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);
  const dia = String(f.start_timestamp ?? f.created_at ?? "").slice(0, 10);
  return `grabacion_${base || f.call_id}${dia ? `_${dia}` : ""}.${formato}`;
}

export interface EnlaceGrabacion {
  url: string;
  // Falso si no se pudo usar la copia y se entrega el enlace de Retell.
  propia: boolean;
}

// El enlace para escuchar o descargar una grabación. Si la copia todavía no
// existe (la llamada acaba de colgar, o es anterior a este mecanismo), se
// copia en ese momento. Solo si eso falla se entrega el enlace de Retell.
export async function enlaceGrabacion(
  callId: string,
  nombre = "",
): Promise<EnlaceGrabacion | null> {
  const sb = supabaseServer();
  if (!sb || !ALMACENAMIENTO.grabacion) return null;
  const { data: f } = await sb
    .from("retell_calls")
    .select(COLUMNAS)
    .eq("call_id", callId)
    .maybeSingle();
  if (!f?.recording_url) return null;

  // La copia puede estar en MP3 (desde 30-nov-2026) o en WAV (las anteriores).
  const firmar = async () => {
    for (const formato of ["mp3", "wav"] as const) {
      const { data } = await sb.storage
        .from(ALMACEN)
        .createSignedUrl(rutaDe(f, formato), SEGUNDOS_ENLACE, {
          download: nombreDeArchivo(f, nombre, formato),
        });
      if (data?.signedUrl) return data.signedUrl;
    }
    return null;
  };

  let url = await firmar();
  if (!url) {
    try {
      await copiarGrabacion(f);
      url = await firmar();
    } catch (e) {
      console.error(`[grabaciones] ${callId}: ${e instanceof Error ? e.message : e}`);
    }
  }
  return url ? { url, propia: true } : { url: f.recording_url, propia: false };
}

// --- copiar lo que falte ------------------------------------------------

// Lo que este servidor ya sabe que está copiado. Se llena leyendo el almacén
// (una vez por carpeta) y con cada copia. Si el servidor se reinicia, se
// vuelve a leer.
const copiadas = new Set<string>();
const carpetasLeidas = new Set<string>();

// Grabaciones que fallaron: se dejan descansar antes de volver a intentar,
// para no pedirle a Retell el mismo archivo cada minuto.
const fallos = new Map<string, { veces: number; hasta: number }>();
const MINUTOS_ENTRE_REINTENTOS = 5;
const MAX_REINTENTOS = 12;

// Cada cuánto se revisa la ventana completa de llamadas con grabación (ver
// copiarGrabacionesPendientes). 0 = nunca: la primera vuelta es completa.
const MINUTOS_ENTRE_REVISIONES_COMPLETAS = 10;
let ultimaRevisionCompleta = 0;

async function leerCarpeta(carpeta: string): Promise<void> {
  if (carpetasLeidas.has(carpeta)) return;
  const sb = supabaseServer();
  if (!sb) return;
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await sb.storage
      .from(ALMACEN)
      .list(carpeta, { limit: 1000, offset: desde });
    if (error) throw new Error(`No se pudo leer el almacén: ${error.message}`);
    for (const o of data ?? []) copiadas.add(o.name.replace(/\.(wav|mp3)$/, ""));
    if (!data || data.length < 1000) break;
  }
  carpetasLeidas.add(carpeta);
}

export interface ResultadoCopia {
  copiadas: number;
  bytes: number;
  faltan: number; // quedaron para la siguiente vuelta
  errores: string[];
  // Copiadas en WAV porque la conversión a MP3 falló (el motivo va en errores).
  enWav: number;
}

// Busca llamadas con grabación que todavía no estén en el almacén y copia
// hasta `max`. Se puede llamar cuantas veces se quiera: lo ya copiado no se
// vuelve a bajar.
export async function copiarGrabacionesPendientes(max = 10): Promise<ResultadoCopia> {
  const out: ResultadoCopia = { copiadas: 0, bytes: 0, faltan: 0, errores: [], enWav: 0 };
  const sb = supabaseServer();
  if (!sb) return out;
  await asegurarAlmacen();

  // Antes se revisaban solo las 1,000 llamadas más recientes: si una copia
  // fallaba y después llegaban 1,000 llamadas nuevas (un día de campañas
  // grandes las rebasa), esa grabación ya nunca se volvía a intentar y se
  // perdía cuando Retell la borrara. Ahora, cada 10 minutos (y al arrancar) se
  // revisa la ventana completa por páginas; entre revisiones completas, solo
  // las últimas 200 para copiar pronto lo recién colgado.
  const desde = new Date(Date.now() - DIAS_VENTANA * 86_400_000).toISOString();
  const completa = Date.now() - ultimaRevisionCompleta > MINUTOS_ENTRE_REVISIONES_COMPLETAS * 60_000;
  const filas: Fila[] = [];
  for (let pagina = 0; ; pagina += 1000) {
    const { data, error } = await sb
      .from("retell_calls")
      .select(COLUMNAS)
      .not("recording_url", "is", null)
      .gte("created_at", desde)
      .order("created_at", { ascending: false })
      .order("call_id", { ascending: true })
      .range(pagina, pagina + (completa ? 999 : 199));
    if (error) throw new Error(`No se pudieron leer las llamadas: ${error.message}`);
    filas.push(...((data ?? []) as Fila[]));
    if (!completa || !data || data.length < 1000) break;
  }
  if (completa) ultimaRevisionCompleta = Date.now();

  for (const carpeta of new Set(filas.map(carpetaDe))) await leerCarpeta(carpeta);

  // De la más vieja a la más nueva: así ninguna se queda esperando para
  // siempre detrás de las nuevas. (Si alguien quiere oír una recién colgada,
  // enlaceGrabacion la copia en ese momento.)
  const ahora = Date.now();
  const pendientes = filas
    .filter((f) => {
      if (copiadas.has(f.call_id)) return false;
      const fallo = fallos.get(f.call_id);
      return !fallo || (fallo.veces < MAX_REINTENTOS && fallo.hasta <= ahora);
    })
    .reverse();

  for (const f of pendientes.slice(0, max)) {
    try {
      const { bytes, aviso } = await copiarGrabacion(f);
      out.copiadas++;
      out.bytes += bytes;
      if (aviso) {
        out.enWav++;
        out.errores.push(`${f.call_id}: ${aviso}`);
      }
      fallos.delete(f.call_id);
    } catch (e) {
      const veces = (fallos.get(f.call_id)?.veces ?? 0) + 1;
      fallos.set(f.call_id, {
        veces,
        hasta: Date.now() + MINUTOS_ENTRE_REINTENTOS * 60_000,
      });
      out.errores.push(`${f.call_id}: ${e instanceof Error ? e.message : e}`);
    }
  }
  out.faltan = Math.max(0, pendientes.length - max);
  // Si quedó rezago de una revisión completa, la siguiente vuelta también es
  // completa: la rápida (últimas 200) no lo vería.
  if (completa && out.faltan > 0) ultimaRevisionCompleta = 0;
  return out;
}

// --- desde el motor -----------------------------------------------------

let copiando = false;
let ultimaVuelta = 0;
let quedanPendientes = true; // al arrancar no se sabe: se revisa
const MINUTOS_ENTRE_VUELTAS = 10;

// La llama el motor en cada pulso. No espera a que termine: copiar audio no
// debe atrasar las llamadas. Revisa cuando acaba de colgar alguien, cuando
// quedó trabajo de la vuelta anterior y, si no, cada 10 minutos.
export function copiarEnSegundoPlano(hayLlamadasNuevas: boolean): void {
  if (copiando || !ALMACENAMIENTO.grabacion) return;
  const toca =
    hayLlamadasNuevas ||
    quedanPendientes ||
    Date.now() - ultimaVuelta > MINUTOS_ENTRE_VUELTAS * 60_000;
  if (!toca) return;

  copiando = true;
  ultimaVuelta = Date.now();
  void copiarGrabacionesPendientes()
    .then((r) => {
      quedanPendientes = r.faltan > 0;
      if (r.copiadas || r.errores.length) {
        console.log(
          `[grabaciones] copiadas ${r.copiadas} (${(r.bytes / 1_048_576).toFixed(1)} MB) · faltan ${r.faltan}` +
            (r.errores.length ? ` · con error ${r.errores.length}` : ""),
        );
        for (const e of r.errores) console.log(`[grabaciones]   ${e}`);
      }
    })
    .catch((e) => {
      quedanPendientes = false;
      console.error("[grabaciones] no se pudo revisar:", e instanceof Error ? e.message : e);
    })
    .finally(() => {
      copiando = false;
    });
}
