// El trabajador — SOLO servidor.
//
// Corre cada minuto y hace tres cosas, en este orden:
//   1. Cierra las llamadas que ya terminaron y agenda el siguiente intento.
//   2. Marca a quienes les toca, respetando horario y llamadas simultáneas.
//   3. Actualiza el estado de las campañas (en_espera / en_progreso / lista).
//
// El orden importa: primero se liberan lugares y luego se ocupan, para no
// dejar huecos ni pasarse del límite.

import { ESPERAS_ENTRE_INTENTOS_MIN, PASA_A_SEGUIMIENTO } from "@/config/flujo";
import { supabaseServer } from "./supabase-server";
import { agenteDe, crearLlamada, e164, leerConfig } from "./retell-server";
import { telefonoValido } from "./datos-validos";
import { construirVariablesRetell } from "./retell-vars";
import { leerResultados } from "./retell-calls";
import { actualizarPaciente, registrarIntento } from "./motor-db";
import { copiarEnSegundoPlano } from "./grabaciones";
import { limpiezaEnSegundoPlano } from "./almacenamiento";
import { retencionEnSegundoPlano } from "./retencion";
import { registrarTelefonoIncorrecto, telefonosDescartados } from "./datos-incorrectos";
import {
  dentroDeHorario,
  hoyEnMexico,
  siguienteHoraPermitida,
} from "./motor-horario";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Fila = Record<string, any>;

// --- configuración ---------------------------------------------------

// Cuántos intentos y cada cuánto: config/flujo.ts.
export const MAX_INTENTOS = ESPERAS_ENTRE_INTENTOS_MIN.length + 1;

export function maxSimultaneas(): number {
  const n = Number(process.env.MOTOR_MAX_SIMULTANEAS);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 5;
}

// Cada cuánto late el reloj del motor.
export function intervaloSeg(): number {
  const n = Number(process.env.MOTOR_INTERVALO_SEG);
  return Number.isFinite(n) && n > 0 ? n : 60;
}

// Modo de prueba: hace todo (tomar pendientes, agendar reintentos, cerrar
// pacientes) pero NO le marca a nadie. Sirve para validar la lógica sin
// gastar llamadas ni molestar a un paciente real.
export function esSimulado(): boolean {
  return process.env.MOTOR_SIMULADO === "1";
}

// Twilio acepta 1 llamada nueva por segundo (CPS). Si se lanzan de golpe,
// las que se pasen rebotan con 503. Por eso se separan.
const MS_ENTRE_LLAMADAS = 1100;

// Espera después del intento n (config/flujo.ts).
const esperaTrasIntento = (n: number) => ESPERAS_ENTRE_INTENTOS_MIN[n - 1] ?? 10;

const TELEFONOS = ["principal", "telefono_2", "telefono_3"] as const;

const columnaDe = (cual: string) =>
  cual === "telefono_2" ? "telefono_2" : cual === "telefono_3" ? "telefono_3" : "telefono_principal";

// Los teléfonos del paciente a los que sí se puede marcar, en orden: el
// principal, el 2 y el 3, sin los vacíos, los inválidos ni los repetidos.
//
// `descartados` (E.164) son los teléfonos que ya se marcaron como incorrectos
// en esta campaña: no se les vuelve a llamar. Si no
// queda ninguno, regresa [] — sin descartados mantiene el comportamiento de
// siempre (["principal"] aunque no haya ninguno válido).
export function telefonosDe(p: Fila, descartados?: Set<string>): string[] {
  const vistos = new Set<string>();
  const out: string[] = [];
  for (const cual of TELEFONOS) {
    const n = String(p[columnaDe(cual)] ?? "");
    if (!telefonoValido(n)) continue;
    const clave = e164(n);
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    if (descartados?.has(clave)) continue;
    out.push(cual);
  }
  if (out.length) return out;
  return descartados?.size ? [] : ["principal"];
}

// El teléfono del siguiente intento. Sin descartados es la rotación de
// siempre. Con descartados se sigue con el que viene después del usado, en el
// mismo orden (principal, 2, 3), saltando los descartados. null = no queda
// ningún teléfono al que marcar.
export function telefonoSiguiente(
  p: Fila,
  usado: string,
  intentoSiguiente: number,
  descartados?: Set<string>,
): string | null {
  if (!descartados?.size) return telefonoDeIntento(intentoSiguiente, p);
  const validos = telefonosDe(p, descartados);
  if (!validos.length) return null;
  const desde = TELEFONOS.indexOf(usado as (typeof TELEFONOS)[number]);
  for (let k = 1; k <= TELEFONOS.length; k++) {
    const c = TELEFONOS[(desde + k + TELEFONOS.length) % TELEFONOS.length];
    if (validos.includes(c)) return c;
  }
  return validos[0];
}

// A qué teléfono le toca el intento n. Los intentos se reparten entre los
// teléfonos válidos que tenga el paciente, en orden y dando la vuelta:
//   3 teléfonos: 1 2 3 | 1 2 3 | 1 2 3
//   2 teléfonos: 1 2 1 | 2 1 2 | 1 2 1
//   1 teléfono:  1 1 1 | 1 1 1 | 1 1 1
// Así nunca se gasta un intento en un número que no sirve.
export function telefonoDeIntento(intento: number, p: Fila): string {
  const validos = telefonosDe(p);
  return validos[(Math.max(1, intento) - 1) % validos.length];
}

function numeroDe(p: Fila, cual: string): string {
  return String(p[columnaDe(cual)] || p.telefono_principal || "");
}

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

// --- resultado del tick ----------------------------------------------

export interface ResultadoTick {
  corrio: boolean;
  motivo?: string;
  cerradas: number; // llamadas que terminaron y se procesaron
  marcadas: number; // llamadas nuevas creadas
  activas: number; // llamadas en curso al terminar
  simulado: boolean;
  logs: string[];
}

// --- 1. cerrar lo que ya terminó -------------------------------------

async function cerrarTerminadas(logs: string[]): Promise<number> {
  const sb = supabaseServer();
  if (!sb) return 0;

  const { data: enCurso } = await sb
    .from("campana_contactos")
    .select("*")
    .in("estado", ["en_curso"])
    .not("call_id", "is", null);
  if (!enCurso?.length) return 0;

  // Las llamadas simuladas no existen en el proveedor: si no se cierran
  // aquí, el paciente se queda "en curso" para siempre y su lugar entre las
  // simultáneas nunca se libera. Pasó al cambiar de simulado a real.
  const simuladas = enCurso.filter((p) => String(p.call_id).startsWith("sim_"));
  for (const p of simuladas) {
    await actualizarPaciente(p.id, {
      estadoLlamada: "completada",
      resultadoEntrega: "confirmada",
      ultimoIntento: new Date().toISOString(),
      proximoIntentoEn: null,
      notas: "Llamada simulada (modo de prueba): no se marcó a nadie.",
    });
    logs.push(`[simulado] ${p.nombre}: cerrada`);
  }

  const reales = enCurso.filter((p) => !String(p.call_id).startsWith("sim_"));
  if (!reales.length) return simuladas.length;

  // Cada guion se interpreta distinto: hace falta saber de qué tipo es la
  // campaña de cada llamada.
  // Y su estado: si se canceló mientras la llamada seguía, ya no se agenda
  // otro intento.
  const tipoCampana = new Map<string, string>();
  const canceladas = new Set<string>();
  {
    const ids = [...new Set(reales.map((p) => p.campana_id))];
    const { data } = await sb.from("campanas").select("id, tipo, estado").in("id", ids);
    for (const c of data ?? []) {
      tipoCampana.set(c.id, c.tipo ?? "entrega");
      if (c.estado === "cancelada") canceladas.add(c.id);
    }
  }
  const esperandoAnalisis: string[] = [];
  const resultados = await leerResultados(
    reales.map((p) => p.call_id),
    new Map(
      reales.map((p) => [p.call_id, tipoCampana.get(p.campana_id) ?? "entrega"]),
    ),
    esperandoAnalisis,
  );
  // Llamadas que ya colgaron pero cuyo análisis aún no está en Retell (tarda
  // unos segundos). Nadie avisa cuando llega, así que se vuelve a revisar en
  // un momento en vez de esperar al siguiente pulso del reloj.
  if (esperandoAnalisis.length > 0) {
    logs.push(`${esperandoAnalisis.length} llamada(s) esperando su análisis.`);
    setTimeout(() => void tick().catch(() => {}), 6000);
  }
  let cerradas = simuladas.length;

  // Cada paciente por separado: si la base falla con uno, se anota y se
  // sigue con los demás. Antes, un solo error abortaba todo el pulso (no se
  // cerraba nadie más ni se marcaba a nadie), y si el error se repetía con el
  // mismo paciente, el motor quedaba trabado para todas las campañas. Ese
  // paciente sigue "en curso" y se vuelve a intentar cerrar en el siguiente
  // pulso.
  for (const p of reales) {
    const r = resultados.get(p.call_id);
    if (!r || !r.terminada) continue;
    try {
      await cerrarUna(p, r, canceladas, logs);
      cerradas++;
    } catch (e) {
      logs.push(
        `${p.nombre}: no se pudo guardar el resultado (${e instanceof Error ? e.message : e}); se reintenta en el siguiente pulso`,
      );
    }
  }

  return cerradas;
}

async function cerrarUna(
  p: Fila,
  r: Fila,
  canceladas: Set<string>,
  logs: string[],
): Promise<void> {
  // El intento se registra en el histórico DESPUÉS de guardar al paciente:
  // si guardar falla, el siguiente pulso lo vuelve a cerrar y no queda el
  // mismo intento registrado dos veces.
  // El teléfono que de verdad se marcó (el mismo que usó marcarUno).
  const usadoCual = p.telefono_proximo || telefonoDeIntento(p.intento_actual, p);
  const registrar = () => registrarIntento({
    campanaPacienteId: p.id,
    campanaId: p.campana_id,
    crmId: p.crm_id,
    intento: p.intento_actual,
    numero: numeroDe(p, usadoCual),
    // Las horas de Retell no sirven para esto: en una llamada que nadie
    // contestó, su "inicio" es cuando se rindió de timbrar. La hora real de
    // marcado es la que anotó el motor al crear la llamada.
    ejecutadoEn: p.ultimo_intento ?? null,
    callId: p.call_id,
    estado: r.estado,
    disconnectionReason: r.detalle,
    resultado: r.resultado,
    motivoNoConfirmada: r.motivo,
    palabraClave: r.palabraClave,
  });

  // Datos incorrectos: número equivocado o la persona no entiende de qué se
  // le habla. Ese teléfono se descarta. Si el paciente tiene otro teléfono
  // distinto se sigue con él (sin gastar más intentos en el malo); si no, su
  // gestión termina aquí.
  if (r.datoIncorrecto && !canceladas.has(p.campana_id)) {
    const malo = numeroDe(p, usadoCual);
    const guardado = await registrarTelefonoIncorrecto({
      crmId: p.crm_id,
      telefono: malo,
      tipo: r.datoIncorrecto.tipo,
      frase: r.datoIncorrecto.frase,
      campanaId: p.campana_id,
      callId: p.call_id,
    }).catch(() => false);
    const siguiente = p.intento_actual + 1;
    // Los malos de esta gestión (campaña), más el de esta llamada, que todavía
    // no está registrado como intento.
    const descartados = new Set((await telefonosDescartados([p.id])).get(p.id) ?? []);
    descartados.add(e164(malo));
    const proximo =
      guardado && siguiente <= MAX_INTENTOS
        ? telefonoSiguiente(p, usadoCual, siguiente, descartados)
        : null;
    if (proximo) {
      const espera = esperaTrasIntento(p.intento_actual);
      const cuando = siguienteHoraPermitida(
        new Date(Date.now() + espera * 60 * 1000 - intervaloSeg() * 1000),
      );
      await actualizarPaciente(p.id, {
        estadoLlamada: "pendiente",
        ultimoIntento: new Date().toISOString(),
        proximoIntentoEn: cuando.toISOString(),
        telefonoProximo: proximo,
        callId: null,
        motivoNoConfirmada: r.motivo ?? undefined,
        notas: `${r.detalle ?? ""} Se reintenta con otro teléfono del paciente.`.trim(),
      });
      await registrar();
      logs.push(`${p.nombre}: teléfono incorrecto (${r.datoIncorrecto.tipo}), se reintenta con otro teléfono`);
      return;
    }
    r = {
      ...r,
      detalle: `${r.detalle ?? ""} ${
        guardado ? "No hay otro teléfono al que marcar." : "No se pudo anotar el teléfono (falta el SQL de datos incorrectos)."
      }`.trim(),
    };
  }

  // Terminó su gestión: no hay más intentos. La bandera `reintentar` es
  // la que manda, no el estado: hay resultados "no confirmada" que sí
  // merecen otro intento, porque no llegamos a hablar con quien debía.
  if (!r.reintentar) {
    await actualizarPaciente(p.id, {
      estadoLlamada: "completada",
      resultadoEntrega: r.resultado,
      motivoNoConfirmada: r.motivo,
      palabraClave: r.palabraClave,
      duracionSegundos: r.duracionSegundos,
      transcripcion: r.transcripcion,
      ultimoIntento: new Date().toISOString(),
      proximoIntentoEn: null,
      estadoSeguimiento:
        (r.seguimiento ??
        ((r.resultado === "no_confirmada" && PASA_A_SEGUIMIENTO.noConfirmada) ||
          (r.resultado === "requiere_humano" && PASA_A_SEGUIMIENTO.requiereHumano)))
          ? "en_seguimiento"
          : undefined,
      notas: r.detalle ?? undefined,
    });
    await registrar();
    logs.push(`${p.nombre}: ${r.resultado}`);
    return;
  }

  // La campaña se canceló mientras esta llamada seguía: se guarda lo que
  // pasó, pero no se agenda otro intento.
  if (canceladas.has(p.campana_id)) {
    await actualizarPaciente(p.id, {
      estadoLlamada: "cancelado",
      motivoNoConfirmada: r.motivo ?? undefined,
      duracionSegundos: r.duracionSegundos,
      transcripcion: r.transcripcion,
      ultimoIntento: new Date().toISOString(),
      proximoIntentoEn: null,
      callId: null,
      notas: `${r.detalle ? r.detalle + " " : ""}La campaña se canceló: no se vuelve a intentar.`,
    });
    await registrar();
    logs.push(`${p.nombre}: campaña cancelada, sin reintento`);
    return;
  }

  // No se logró hablar con el paciente: se agenda el siguiente intento.
  const siguiente = p.intento_actual + 1;
  if (siguiente > MAX_INTENTOS) {
    await actualizarPaciente(p.id, {
      estadoLlamada: "sin_respuesta",
      // Si el último desenlace tuvo un motivo (por ejemplo, contestó
      // alguien no autorizado), se conserva: explica el cierre.
      resultadoEntrega: r.motivo ? "no_confirmada" : undefined,
      motivoNoConfirmada: r.motivo ?? undefined,
      ultimoIntento: new Date().toISOString(),
      proximoIntentoEn: null,
      estadoSeguimiento: PASA_A_SEGUIMIENTO.sinRespuesta ? "en_seguimiento" : undefined,
      notas: `Sin respuesta tras ${MAX_INTENTOS} intentos.`,
    });
    await registrar();
    logs.push(`${p.nombre}: sin respuesta tras ${MAX_INTENTOS} intentos`);
    return;
  }

  // Se agenda un latido antes de la hora exacta. El reloj revisa una vez
  // por intervalo: con la hora exacta, el reintento salía hasta un minuto
  // TARDE; así sale hasta un minuto ANTES, nunca tarde. Los 10 minutos
  // quedan entre 9 y 10.
  const espera = esperaTrasIntento(p.intento_actual);
  const cuando = siguienteHoraPermitida(
    new Date(Date.now() + espera * 60 * 1000 - intervaloSeg() * 1000),
  );
  await actualizarPaciente(p.id, {
    estadoLlamada: "pendiente",
    ultimoIntento: new Date().toISOString(),
    proximoIntentoEn: cuando.toISOString(),
    telefonoProximo: telefonoDeIntento(siguiente, p),
    callId: null,
    // Se guarda el motivo aunque vuelva a la fila: si se acaban los
    // intentos, es lo único que explica qué pasó la última vez.
    motivoNoConfirmada: r.motivo ?? undefined,
    notas: r.detalle ?? undefined,
  });
  await registrar();
  logs.push(
    `${p.nombre}: intento ${p.intento_actual} sin éxito, se reintenta en ${espera} min`,
  );
}

// --- 2. marcar a quienes les toca -------------------------------------

async function contarActivas(): Promise<number> {
  const sb = supabaseServer();
  if (!sb) return 0;
  const { count } = await sb
    .from("campana_contactos")
    .select("id", { count: "exact", head: true })
    .in("estado", ["marcando", "en_curso"]);
  return count ?? 0;
}

// Los errores de capacidad no son culpa del paciente: la llamada no se hizo,
// así que vuelve a la fila para el mismo intento, sin gastarlo.
function esFaltaDeCapacidad(msg: string): boolean {
  return /10004|concurrency|503|cps|rate limit|too many/i.test(msg);
}

// Pide los turnos a la base. El tope de llamadas simultáneas se aplica DENTRO
// de la base (tomar_pendientes_con_tope, supabase/esquema.sql): cuenta las
// activas y aparta los contactos en una sola operación, con un candado, así
// que dos servidores despiertos a la vez (un despliegue) no pueden sumar más
// del tope.
async function tomarTurnos(
  sb: NonNullable<ReturnType<typeof supabaseServer>>,
  logs: string[],
): Promise<{ data: Fila[] | null; error: { message: string } | null }> {
  const r = await sb.rpc("tomar_pendientes_con_tope", { tope: maxSimultaneas() });
  if (r.error) return { data: null, error: r.error };
  if (!r.data?.length && (await contarActivas()) >= maxSimultaneas()) {
    logs.push(`Sin lugares libres (${maxSimultaneas()} simultáneas en uso).`);
  }
  return { data: r.data as Fila[] | null, error: null };
}

let avisoSinRetell = false;

async function marcarPendientes(logs: string[]): Promise<number> {
  const sb = supabaseServer();
  if (!sb) return 0;

  // Sin la llave o el número de Retell no se puede marcar. No se aparta a
  // nadie: los pacientes siguen en la fila hasta que se configure. (Fingir la
  // llamada los cerraba como "confirmada" sin que nadie la recibiera.)
  const cfg = leerConfig();
  if (!cfg && !esSimulado()) {
    const aviso = "Retell no está configurado (RETELL_API_KEY, RETELL_FROM_NUMBER): no se marca a nadie.";
    logs.push(aviso);
    if (!avisoSinRetell) console.warn(`[motor] ${aviso}`); // se avisa una vez, no en cada pulso
    avisoSinRetell = true;
    return 0;
  }
  avisoSinRetell = false;

  // Primero la campaña más antigua; si no tiene a nadie listo ahora, se
  // aprovecha el hueco con la siguiente campaña.
  const { data: tomados, error } = await tomarTurnos(sb, logs);
  if (error) {
    logs.push(`Error al tomar pendientes: ${error.message}`);
    return 0;
  }
  if (!tomados?.length) return 0;

  // Cada campaña usa el agente de su tipo (flujo).
  const tipos = new Map<string, string>();
  {
    const ids = [...new Set((tomados as Fila[]).map((p) => p.campana_id))];
    const { data } = await sb.from("campanas").select("id, tipo").in("id", ids);
    for (const c of data ?? []) tipos.set(c.id, c.tipo ?? "entrega");
  }

  // Números que ya están en una llamada. Dos pacientes pueden compartir
  // teléfono (hermanos, misma casa): si se marcan juntos, la segunda llamada
  // da ocupado y se gasta un intento. Se espera a que cuelgue la primera.
  const ocupados = new Set<string>();
  {
    const { data } = await sb
      .from("campana_contactos")
      .select("telefono_principal, telefono_2, telefono_3, telefono_proximo, intento_actual")
      .eq("estado", "en_curso");
    for (const a of data ?? []) {
      const cual = a.telefono_proximo || telefonoDeIntento(a.intento_actual ?? 1, a);
      ocupados.add(e164(numeroDe(a, cual)));
    }
  }

  let marcadas = 0;
  const lote = tomados as Fila[];

  // Teléfonos que ya salieron incorrectos en ESTA campaña: no se vuelven a
  // marcar. En otra campaña el mismo número sí se llama.
  const descartados = await telefonosDescartados(lote.map((p) => p.id));

  for (const [i, p] of lote.entries()) {
    // Cada paciente por separado: un error de la base con uno no detiene al
    // resto del lote ni al pulso.
    try {
      const r = await marcarUno(p, i, { cfg, tipos, ocupados, logs, descartados });
      if (r === "marcada") marcadas++;
      if (r === "sin_capacidad") {
        // Si no hay capacidad, tampoco la habrá para los siguientes: regresan
        // a la fila en este momento. Antes se quedaban "marcando" hasta que el
        // vigilante de atorados los rescataba, 15 minutos después.
        for (const resto of lote.slice(i + 1)) {
          await actualizarPaciente(resto.id, {
            estadoLlamada: "pendiente",
            proximoIntentoEn: new Date(Date.now() + 60 * 1000).toISOString(),
          }).catch(() => {});
        }
        break;
      }
    } catch (e) {
      logs.push(`${p.nombre}: error al procesar (${e instanceof Error ? e.message : e})`);
    }
  }

  return marcadas;
}

type ResultadoMarcar = "marcada" | "omitida" | "sin_capacidad";

// Llamadas creadas cuyo "en curso" no se pudo guardar (la base falló dos
// veces). Vive en memoria: si el servidor se reinicia antes de guardarlas,
// el vigilante de atorados las rescata como antes.
const porGuardar = new Map<string, Parameters<typeof actualizarPaciente>[1]>();

async function guardarPendientes(logs: string[]): Promise<void> {
  for (const [id, cambios] of porGuardar) {
    try {
      await actualizarPaciente(id, cambios);
      porGuardar.delete(id);
      logs.push("Se guardó una llamada que había quedado sin registrar.");
    } catch {
      /* se vuelve a intentar en el siguiente pulso */
    }
  }
}

async function marcarUno(
  p: Fila,
  i: number,
  ctx: {
    cfg: ReturnType<typeof leerConfig>;
    tipos: Map<string, string>;
    ocupados: Set<string>;
    logs: string[];
    descartados: Map<string, Set<string>>;
  },
): Promise<ResultadoMarcar> {
  const { cfg, tipos, ocupados, logs, descartados } = ctx;
  const sb = supabaseServer()!;
  const intento = (p.intento_actual ?? 0) + 1;
  let cual = p.telefono_proximo || telefonoDeIntento(intento, p);
  // Si ese teléfono ya se marcó como incorrecto, se pasa al siguiente que sirva.
  const malos = descartados.get(p.id);
  if (malos?.size && malos.has(e164(numeroDe(p, cual)))) {
    const otro = telefonoSiguiente(p, cual, intento, malos);
    if (!otro) {
      await actualizarPaciente(p.id, {
        estadoLlamada: "completada",
        resultadoEntrega: "no_confirmada",
        motivoNoConfirmada: "numero_equivocado",
        proximoIntentoEn: null,
        estadoSeguimiento: PASA_A_SEGUIMIENTO.noConfirmada ? "en_seguimiento" : undefined,
        notas: "Todos sus teléfonos están marcados como incorrectos (Datos incorrectos): no se le llamó.",
      });
      logs.push(`${p.nombre}: todos sus teléfonos están marcados como incorrectos, no se le llamó`);
      return "omitida";
    }
    cual = otro;
  }
  const numero = e164(numeroDe(p, cual));

  if (ocupados.has(numero)) {
    // No se gasta el intento: vuelve a la fila y se revisa en un minuto.
    await actualizarPaciente(p.id, {
      estadoLlamada: "pendiente",
      proximoIntentoEn: new Date(Date.now() + 60 * 1000).toISOString(),
    });
    logs.push(`${p.nombre}: su número ya está en otra llamada, espera su turno`);
    return "omitida";
  }
  ocupados.add(numero);

  const tipo = tipos.get(p.campana_id) ?? "entrega";
  const agentId = agenteDe(tipo);

  if (esSimulado() || !cfg) {
    // (!cfg solo llega aquí en modo simulado: marcarPendientes no aparta a
    // nadie si falta la configuración.)
    // Modo de prueba: se comporta como si la llamada se hubiera creado,
    // con un call_id falso que nunca va a aparecer en retell_calls.
    const falso = `sim_${Date.now()}_${p.id.slice(0, 8)}`;
    await actualizarPaciente(p.id, {
      estadoLlamada: "en_curso",
      intentos: intento,
      callId: falso,
      ultimoIntento: new Date().toISOString(),
    });
    logs.push(`[simulado] ${p.nombre} · ${tipo} · intento ${intento} (${cual})`);
    return "marcada";
  }

  if (!agentId) {
    await actualizarPaciente(p.id, {
      estadoLlamada: "fallida",
      proximoIntentoEn: null,
      notas: `El flujo "${tipo}" todavía no tiene un agente configurado en Retell.`,
    });
    logs.push(`${p.nombre}: sin agente para el flujo "${tipo}"`);
    return "omitida";
  }

  if (i > 0) await dormir(MS_ENTRE_LLAMADAS); // respetar el CPS de Twilio

  // Entre que se apartó al paciente y este momento pudieron pasar unos
  // segundos (1.1 s por cada llamada anterior del lote). Si en ese lapso
  // pausaron o cancelaron la campaña, esta llamada ya no sale: regresa a la
  // fila sin gastar el intento, o queda cancelada.
  const { data: actual } = await sb
    .from("campanas")
    .select("estado")
    .eq("id", p.campana_id)
    .maybeSingle();
  if (!actual || !["en_espera", "en_progreso"].includes(actual.estado)) {
    const cancelar = !actual || actual.estado === "cancelada";
    await actualizarPaciente(p.id, {
      estadoLlamada: cancelar ? "cancelado" : "pendiente",
      proximoIntentoEn: cancelar ? null : (p.proximo_intento_en ?? new Date().toISOString()),
      ...(cancelar ? { notas: "La campaña se canceló antes de marcarle: no se le llamó." } : {}),
    });
    ocupados.delete(numero);
    logs.push(`${p.nombre}: la campaña se ${cancelar ? "canceló" : "pausó"} antes de marcarle`);
    return "omitida";
  }

  // Crear la llamada. Solo los errores de AQUÍ son de la llamada; si después
  // falla guardar el "en curso", la llamada ya está sonando y no se debe
  // marcar al paciente como fallida.
  let callId: string;
  try {
    ({ callId } = await crearLlamada({ ...cfg, agentId }, {
      toNumber: numero,
      dynamicVariables: construirVariablesRetell(
        p.nombre,
        numero,
        (p.variables ?? {}) as Record<string, string>,
        p.crm_id,
        tipo,
      ),
      metadata: {
        tipo,
        campana_id: p.campana_id,
        contacto_id: p.id,
        crm_id: p.crm_id,
        nombre: p.nombre,
        intento,
      },
    }));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);

    if (esFaltaDeCapacidad(msg)) {
      // No se gasta el intento: regresa a la fila tal como estaba.
      await actualizarPaciente(p.id, {
        estadoLlamada: "pendiente",
        proximoIntentoEn: new Date(Date.now() + 60 * 1000).toISOString(),
      });
      logs.push(`${p.nombre}: sin capacidad, vuelve a la fila (${msg.slice(0, 60)})`);
      return "sin_capacidad";
    }

    await actualizarPaciente(p.id, {
      estadoLlamada: "fallida",
      intentos: intento,
      proximoIntentoEn: null,
      notas: `No se pudo crear la llamada: ${msg}`,
    });
    await registrarIntento({
      campanaPacienteId: p.id,
      campanaId: p.campana_id,
      crmId: p.crm_id,
      intento,
      numero,
      error: msg,
    });
    logs.push(`${p.nombre}: error al marcar — ${msg.slice(0, 80)}`);
    return "omitida";
  }

  // La llamada ya salió. Si guardar falla, se reintenta una vez; si vuelve a
  // fallar, el paciente queda "marcando" y el vigilante lo rescata. Lo que
  // no se hace es marcarlo como fallido: está al teléfono.
  const enCurso = {
    estadoLlamada: "en_curso" as const,
    intentos: intento,
    callId,
    ultimoIntento: new Date().toISOString(),
    telefonoProximo: cual,
  };
  try {
    await actualizarPaciente(p.id, enCurso);
  } catch {
    try {
      await actualizarPaciente(p.id, enCurso);
    } catch {
      // Se recuerda y se vuelve a intentar al inicio de cada pulso, antes de
      // que el vigilante de atorados lo regrese a la fila (que le volvería a
      // marcar con el mismo intento y perdería el resultado de esta llamada).
      porGuardar.set(p.id, enCurso);
      logs.push(`${p.nombre}: la llamada salió pero no se pudo guardar; se reintenta guardar`);
    }
  }
  // Sin el número: esto viaja en la respuesta HTTP del pulso.
  logs.push(`${p.nombre} · intento ${intento} (${cual}) · ${callId}`);
  return "marcada";
}

// --- 1a. pendientes en campañas canceladas ------------------------------

// Al cancelar, los pendientes pasan a "cancelado" en el mismo momento. Pero
// pueden quedar pendientes después: si la base falló a media cancelación, si
// una llamada rebotó por falta de capacidad o por número ocupado justo
// entonces, o si alguien regresó a uno a "pendiente" desde su ficha. No se
// les llama (tomar_pendientes no toma de campañas canceladas), pero se verían
// como pendientes para siempre y contarían en las métricas. Cada pulso los
// termina de cancelar.
async function barrerCanceladas(logs: string[]): Promise<number> {
  const sb = supabaseServer();
  if (!sb) return 0;
  const { data: cs } = await sb.from("campanas").select("id").eq("estado", "cancelada");
  if (!cs?.length) return 0;
  const { data } = await sb
    .from("campana_contactos")
    .update({
      estado: "cancelado",
      proximo_intento_en: null,
      notas: "La campaña está cancelada: no se le llamó.",
    })
    .in("campana_id", cs.map((c) => c.id))
    .eq("estado", "pendiente")
    .select("id");
  const n = data?.length ?? 0;
  if (n) logs.push(`${n} pendiente(s) de campañas canceladas pasaron a cancelado.`);
  return n;
}

// --- 1b. rescatar a los que se quedaron atorados ----------------------

// Una llamada no puede durar más que el tope del agente. Si un paciente
// lleva mucho más que eso "marcando" o "en curso", algo se perdió en el
// camino (un aviso que nunca llegó, un reinicio a media llamada). Si no se
// rescata, se queda así para siempre Y ocupa un lugar de los simultáneos,
// frenando toda la campaña.
const MINUTOS_ATORADO = 15;

async function rescatarAtorados(logs: string[]): Promise<number> {
  const sb = supabaseServer();
  if (!sb) return 0;

  const limite = new Date(
    Date.now() - MINUTOS_ATORADO * 60 * 1000,
  ).toISOString();
  const { data } = await sb
    .from("campana_contactos")
    .select("id, campana_id, nombre, intento_actual, call_id, telefono_principal, telefono_2, telefono_3")
    .in("estado", ["marcando", "en_curso"])
    .lt("actualizado_en", limite);
  if (!data?.length) return 0;

  const canceladas = new Set<string>();
  {
    const ids = [...new Set(data.map((p) => p.campana_id))];
    const { data: cs } = await sb.from("campanas").select("id, estado").in("id", ids);
    for (const c of cs ?? []) if (c.estado === "cancelada") canceladas.add(c.id);
  }

  for (const p of data) {
    try {
      await rescatarUno(p, canceladas.has(p.campana_id), logs);
    } catch (e) {
      logs.push(`${p.nombre}: no se pudo rescatar (${e instanceof Error ? e.message : e})`);
    }
  }
  return data.length;
}

async function rescatarUno(p: Fila, cancelada: boolean, logs: string[]): Promise<void> {
  if (cancelada) {
    await actualizarPaciente(p.id, {
      estadoLlamada: "cancelado",
      proximoIntentoEn: null,
      callId: null,
      notas: "Se perdió el seguimiento de esta llamada y la campaña está cancelada: no se vuelve a intentar.",
    });
    logs.push(`${p.nombre}: rescatado (campaña cancelada)`);
    return;
  }
  const siguiente = (p.intento_actual ?? 0) + 1;
  const agotado = siguiente > MAX_INTENTOS;
  await actualizarPaciente(p.id, {
    estadoLlamada: agotado ? "sin_respuesta" : "pendiente",
    proximoIntentoEn: agotado ? null : new Date().toISOString(),
    telefonoProximo: telefonoDeIntento(siguiente, p),
    callId: null,
    notas: `Se perdió el seguimiento de esta llamada (más de ${MINUTOS_ATORADO} minutos sin respuesta del proveedor). ${
      agotado ? "Ya no quedan intentos." : "Se vuelve a intentar."
    }`,
  });
  logs.push(`${p.nombre}: rescatado tras quedarse atorado`);
}

// --- 2b. entregas cuya fecha ya pasó ----------------------------------

// La salvaguarda de `tomar_pendientes` los deja fuera para no llamarle a
// alguien por una entrega de ayer, pero si solo se saltan en silencio el
// paciente se queda "pendiente" para siempre y nadie entiende por qué.
// Se marcan para que se vean en la interfaz con el motivo.
async function marcarEntregasVencidas(logs: string[]): Promise<number> {
  const sb = supabaseServer();
  if (!sb) return 0;

  // En hora de México: el día de la entrega todavía se le puede llamar.
  const hoy = hoyEnMexico();
  const { data } = await sb
    .from("campana_contactos")
    .select("id, nombre, fecha_limite")
    .eq("estado", "pendiente")
    .not("fecha_limite", "is", null)
    .lt("fecha_limite", hoy);
  if (!data?.length) return 0;

  for (const p of data) {
    // Si falla con uno, el siguiente pulso lo vuelve a intentar.
    await actualizarPaciente(p.id, {
      estadoLlamada: "fallida",
      proximoIntentoEn: null,
      requiereReintento: true,
      notas: `No se llamó: la fecha límite (${p.fecha_limite}) ya pasó. Revisar con el equipo antes de volver a intentar.`,
    }).catch(() => {});
  }
  logs.push(
    `${data.length} contacto(s) con la fecha límite vencida: no se les llamó.`,
  );
  return data.length;
}

// --- 3. estado de las campañas ---------------------------------------

// Una campaña está "en progreso" si tiene a alguien marcando o esperando
// turno; "completada" cuando ya no le queda nadie por llamar.
async function actualizarCampanas(logs: string[]): Promise<void> {
  const sb = supabaseServer();
  if (!sb) return;

  const { data: campanas } = await sb
    .from("campanas")
    .select("id, nombre, estado")
    .in("estado", ["en_espera", "en_progreso"]);
  if (!campanas?.length) return;

  for (const c of campanas) {
    const { count: pendientes } = await sb
      .from("campana_contactos")
      .select("id", { count: "exact", head: true })
      .eq("campana_id", c.id)
      .in("estado", ["pendiente", "marcando", "en_curso"]);

    if ((pendientes ?? 0) === 0) {
      await sb.from("campanas").update({ estado: "completada" }).eq("id", c.id);
      logs.push(`Campaña "${c.nombre}" completada.`);
      continue;
    }

    const { count: activas } = await sb
      .from("campana_contactos")
      .select("id", { count: "exact", head: true })
      .eq("campana_id", c.id)
      .in("estado", ["marcando", "en_curso"]);

    // "En progreso" solo si de verdad está marcando; si todos sus pendientes
    // están esperando un reintento, vuelve a "en espera" y le cede el turno
    // a la siguiente campaña.
    const nuevo = (activas ?? 0) > 0 ? "en_progreso" : "en_espera";
    if (nuevo !== c.estado) {
      await sb.from("campanas").update({ estado: nuevo }).eq("id", c.id);
    }
  }
}

// --- el tick ----------------------------------------------------------

let corriendo = false;

export async function tick(): Promise<ResultadoTick> {
  const logs: string[] = [];
  const base = {
    cerradas: 0,
    marcadas: 0,
    activas: 0,
    simulado: esSimulado(),
    logs,
  };

  if (!supabaseServer()) {
    return { ...base, corrio: false, motivo: "Supabase no está configurado." };
  }

  // Dos ticks encimados se estorbarían. La base ya impide marcar dos veces
  // al mismo paciente, pero esto evita el trabajo duplicado.
  if (corriendo) {
    return { ...base, corrio: false, motivo: "Ya hay un tick en curso." };
  }
  corriendo = true;

  try {
    // Cerrar siempre, aunque sea fuera de horario: si una llamada terminó a
    // las 20:01 hay que guardar su resultado, no esperar al día siguiente.
    await guardarPendientes(logs);
    const cerradas = await cerrarTerminadas(logs);
    // Las grabaciones de lo que acaba de colgar se copian al almacén propio.
    // No se espera: copiar audio no debe atrasar las llamadas.
    copiarEnSegundoPlano(cerradas > 0);
    // Lo que config/almacenamiento.ts dice que no se guarda se quita de las
    // llamadas ya cerradas, y la retención borra lo viejo (apagada si
    // `retencionAnios` es null).
    limpiezaEnSegundoPlano();
    retencionEnSegundoPlano();
    await rescatarAtorados(logs);
    await barrerCanceladas(logs);
    await marcarEntregasVencidas(logs);

    let marcadas = 0;
    if (dentroDeHorario(new Date())) {
      marcadas = await marcarPendientes(logs);
    } else {
      logs.push("Fuera del horario permitido: no se marca.");
    }

    await actualizarCampanas(logs);

    return {
      ...base,
      corrio: true,
      cerradas,
      marcadas,
      activas: await contarActivas(),
      logs,
    };
  } finally {
    corriendo = false;
  }
}
