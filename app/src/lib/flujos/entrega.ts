// Flujo de Entrega: confirmar la fecha y el horario de una entrega.
//
// EJEMPLO de reglas propias de un flujo. Además del análisis de Retell, lee la
// transcripción paso a paso porque en JIVI el análisis llegó a dar un falso
// "confirmada": aquí solo cuenta como confirmada si el agente dijo su frase de
// cierre. Si el guion cambia, los patrones de PASOS_ENTREGA y de los cierres
// tienen que cambiar con él. Un flujo nuevo puede empezar por
// `clasificarPorAnalisis` (lib/flujos/por-analisis.ts) y agregar reglas así
// solo donde haga falta.
//
// Campos del análisis post-llamada que usa (los define el agente en Retell):
//   situacion_extemporanea, keyword_detectada  → requiere a una persona
//   numero_equivocado, numero_equivocado_frase, no_reconoce_entrega
//   fecha_reprog                               → pidió otra fecha u horario
// Variable extraída: nombre_paciente (para "no conozco a Ana").

import type { Clasificacion, DatoIncorrecto, Flujo, Llamada } from "./tipos";
import {
  dijoNumeroEquivocado,
  esUno,
  fragmentosDeConfusion,
  fragmentosDelPaciente,
  leerTurnos,
  limpio,
  negoConocerA,
  recorrer,
  respuesta,
  texto,
  type Paso,
  type Turno,
} from "./transcripcion";

// --- el guion, paso a paso -------------------------------------------

const PASOS_ENTREGA: Paso[] = [
  {
    // Después de un "no" a la disponibilidad, el agente ofrece a las personas
    // autorizadas ("¿Alguna de estas personas estará disponible…?"). Un "no"
    // aquí es el mismo "no estaré": va antes que "autorizada" porque la frase
    // también dice "persona autorizada".
    id: "autorizada_disponible",
    estricto: true,
    pregunta: /alguna de estas personas|tambi[eé]n lo puede recibir/i,
    alDecirNo: {
      motivo: "horario",
      reintentar: false,
      detalle: "No estará disponible en la fecha y el horario de la entrega, ni nadie autorizado.",
    },
  },
  {
    id: "autorizada",
    pregunta: /persona autorizada/i,
    alDecirNo: {
      motivo: "no_disponible",
      reintentar: true,
      detalle: "Contestó alguien que no es el contacto ni está autorizado a recibir la entrega.",
    },
  },
  {
    id: "disponibilidad",
    pregunta: /estar[aá] disponible el|en un horario de/i,
    alDecirNo: {
      motivo: "horario",
      reintentar: false,
      detalle: "No estará disponible en la fecha y el horario de la entrega.",
    },
  },
  {
    id: "documentacion",
    // También la introducción: si la persona contesta antes de que termine,
    // la pregunta puede no llegar a aparecer completa.
    pregunta: /documentaci[oó]n completa|vigencia de derechohabiente|registro de infusiones/i,
    alDecirNo: {
      motivo: "documentacion",
      reintentar: false,
      detalle: "Le falta al menos uno de los documentos requeridos.",
    },
  },
  {
    id: "confirmacion",
    pregunta: /desea confirmar la entrega|tiempo l[ií]mite de espera/i,
    alDecirNo: {
      motivo: "no_quiso_confirmar",
      reintentar: false,
      detalle: "Llegó hasta el final del guion y no confirmó, sin decir por qué.",
    },
  },
];

// La frase con la que el guion cierra una entrega confirmada. Es la única
// evidencia que se acepta: el agente solo la dice después de un "sí".
const CIERRE_CONFIRMACION = /(queda|quedo|quedó)\s+confirmada|confirmada\s+para\s+el\s+d[ií]a/i;

// El guion cierra así cuando dijo que no a algo.
const CIERRE_ASESOR = /asesor se volver[aá] a comunicar/i;

// Pasos en los que la llamada todavía no avanzó: si ya contestó que sí a los
// documentos, entendió perfectamente de qué se trata.
const PASOS_TEMPRANOS = new Set(["autorizada_disponible", "autorizada", "disponibilidad"]);

// --- datos incorrectos ---------------------------------------------------

function detectarDatoIncorrecto(ll: Llamada, turnos: Turno[], ultimoPaso: Paso | null): DatoIncorrecto | null {
  const a = ll.analisis;
  const avanzo = !!ultimoPaso && !PASOS_TEMPRANOS.has(ultimoPaso.id);
  const fragmentos = fragmentosDelPaciente(turnos);

  // Número equivocado: por frase explícita, por "no conozco a <nombre>" o por
  // el análisis. La bandera de Retell la decide un modelo de lenguaje y se
  // equivoca a veces (en las pruebas marcó "no conozco al doctor"): solo se
  // acepta si la llamada no avanzó. Las frases explícitas valen siempre.
  const porFrase = fragmentos.find((f) => dijoNumeroEquivocado(f));
  const porNombre = negoConocerA(fragmentos, texto(ll.variables.nombre_paciente));
  if ((esUno(a.numero_equivocado) && !avanzo) || porFrase || porNombre) {
    const frase = limpio(
      texto(a.numero_equivocado_frase) || porFrase || porNombre || "(según el análisis de la llamada)",
    );
    return { tipo: "numero_equivocado", frase };
  }

  // No reconoce la entrega: dos o más veces, o una si el análisis lo marca, y
  // solo si la llamada no avanzó.
  if (avanzo) return null;
  const coinciden = fragmentosDeConfusion(fragmentos);
  if (coinciden.length >= 2 || (esUno(a.no_reconoce_entrega) && coinciden.length >= 1)) {
    return { tipo: "no_reconoce", frase: limpio(coinciden.slice(0, 2).join(" / ")) };
  }
  return null;
}

// --- la clasificación --------------------------------------------------

function clasificar(ll: Llamada): Clasificacion {
  const a = ll.analisis;
  const turnos = leerTurnos(ll.transcript);
  const recorrido = recorrer(turnos, PASOS_ENTREGA);

  // Tema de salud (dolor, un síntoma, una lesión): el agente dice su mensaje y
  // la llamada se escala a una persona; no se reintenta.
  const palabraClave = texto(a.keyword_detectada);
  const requiereHumano = esUno(a.situacion_extemporanea) || palabraClave !== "";

  // Descolgaron y colgaron sin decir nada. Un "Sí" o un "No" sueltos (dos
  // letras) sí son conversación, y la frase de cierre también: antes, quien
  // contestaba solo "Sí" a todo quedaba como "nadie habló" y se le volvía a
  // llamar aunque ya hubiera confirmado.
  const hablo =
    recorrido.huboRespuestaDelPaciente ||
    turnos.some((t) => t.quien === "paciente" && respuesta(t.texto) !== "?") ||
    CIERRE_CONFIRMACION.test(ll.transcript);
  if (!hablo && !requiereHumano) {
    return { resultado: "sin_contacto", detalle: "Contestaron pero no hubo conversación." };
  }

  // Va antes de leer la confirmación.
  if (requiereHumano) {
    return {
      resultado: "requiere_humano",
      porque: palabraClave || null,
      detalle: "Se detectó una situación de salud que debe revisar una persona.",
    };
  }

  // Confirmada: solo si el guion llegó a decir su frase de cierre.
  if (CIERRE_CONFIRMACION.test(ll.transcript)) return { resultado: "confirmada" };

  // Datos incorrectos: va después de la confirmada y antes de leer en qué
  // paso se quedó ("mal número" seguido de un "no" no es un "no estaré").
  const incorrecto = detectarDatoIncorrecto(ll, turnos, recorrido.ultimoPaso);
  if (incorrecto) return { resultado: "no_confirmada", datoIncorrecto: incorrecto };

  // Hubo conversación y no llegó al cierre: ¿dónde se quedó?
  const paso = recorrido.ultimoPaso;
  const reprog = texto(a.fecha_reprog);
  const motivoDelPaso = (p: Paso) => {
    // Un paso estricto con respuesta poco clara ("no estoy seguro") NO es un
    // "no hay nadie": se reintenta.
    if (p.estricto && recorrido.respuestaAlUltimo === "?") {
      return {
        motivo: "no_disponible",
        reintentar: true,
        detalle: "Respuesta poco clara sobre si una persona autorizada puede recibir la entrega; se reintenta.",
      };
    }
    // Pidió otra fecha u horario en lugar de confirmar: es un "no" por
    // horario, no "sin motivo".
    return p.alDecirNo.motivo === "no_quiso_confirmar" && reprog.length >= 3
      ? { motivo: "horario", reintentar: false, detalle: `Pidió otra fecha u horario para la entrega: «${reprog}».` }
      : p.alDecirNo;
  };

  // El agente cerró con "un asesor se volverá a comunicar": el guion solo lo
  // dice después de un no, así que fue un no al paso en el que iba.
  if (paso && CIERRE_ASESOR.test(ll.transcript)) {
    return { resultado: "no_confirmada", ...motivoDelPaso(paso) };
  }

  // Colgó sin contestar la pregunta en la que iba, o contestó que sí y la
  // llamada no siguió: se cortó a la mitad.
  if (!paso || recorrido.respuestaAlUltimo === "?") {
    return { resultado: "no_confirmada", motivo: "colgo", reintentar: true, detalle: "La llamada se cortó antes de terminar el guion." };
  }
  if (recorrido.respuestaAlUltimo === "si") {
    return {
      resultado: "no_confirmada",
      motivo: "colgo",
      reintentar: true,
      detalle: `La llamada se cortó después de "${paso.id}", sin llegar a la confirmación.`,
    };
  }

  // Dijo que no: el motivo depende del paso en el que iba.
  return { resultado: "no_confirmada", ...motivoDelPaso(paso) };
}

export const flujoEntrega: Flujo = { clasificar };
