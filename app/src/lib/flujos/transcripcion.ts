// Ayudas para leer la transcripción de una llamada. Las usan los flujos que
// necesitan reglas propias además del análisis de Retell (ver
// lib/flujos/entrega.ts). Todo es en español.

export interface Turno {
  quien: "agente" | "paciente";
  texto: string;
}

export const sinAcentos = (t: string) =>
  t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Un "sí" en cualquiera de las formas en que lo guarda Retell.
export const esUno = (v: unknown) => {
  if (v === true || v === 1) return true;
  return ["1", "si", "sí", "true", "yes"].includes(String(v ?? "").toLowerCase().trim());
};

export const texto = (v: unknown) => String(v ?? "").trim();

// El buzón de voz no es un contacto: el agente le habla a una grabadora.
export const BUZON =
  /buz[oó]n de voz|graba tu mensaje|deja tu mensaje|despu[eé]s del tono|no est[aá] disponible en este momento|voicemail/i;

const AFIRMA =
  /\b(s[ií]|claro|correcto|as[ií] es|por supuesto|ajá|aja|exacto|afirmativo|ya los tengo|s[ií] los tengo|adelante|de acuerdo|est[aá] bien)\b/i;
const NIEGA =
  /\b(no|nop|ninguno|todav[ií]a no|a[uú]n no|me falta\w*|falta\w*|no tengo|no cuento|no los tengo|no la tengo|negativo|no soy|no est[aá]|no se encuentra|se equivoc)\b/i;

export function leerTurnos(transcript: string): Turno[] {
  const turnos: Turno[] = [];
  for (const l of transcript.split(/[\r\n]+/)) {
    const m = l.match(/^\s*(agent|assistant|user)\s*:(.*)$/i);
    if (m) {
      turnos.push({
        quien: /user/i.test(m[1]) ? "paciente" : "agente",
        texto: m[2].trim(),
      });
    } else if (turnos.length > 0 && l.trim()) {
      // Un renglón sin "Agent:" / "User:" es la continuación del turno
      // anterior: el guion puede traer saltos de línea dentro de un mismo
      // mensaje.
      turnos[turnos.length - 1].texto += " " + l.trim();
    }
  }
  return turnos.filter((t) => t.texto.length > 0);
}

// Qué dijo la persona, un fragmento por turno.
export function fragmentosDelPaciente(turnos: Turno[]): string[] {
  return turnos.filter((t) => t.quien === "paciente").map((t) => t.texto);
}

// ¿La persona dijo que sí o que no? Se mira su respuesta completa: si
// aparece una negación, gana la negación — "sí, pero no los tengo" es un no.
export function respuesta(t: string): "si" | "no" | "?" {
  if (NIEGA.test(t)) return "no";
  if (AFIRMA.test(t)) return "si";
  return "?";
}

// Sí/no claro: respuesta corta (máx. 6 palabras) que EMPIEZA por el sí o el no.
// Lo demás es ambiguo ("?"). Se juntan todos los turnos de la persona porque
// la transcripción parte las frases ("No te" / "preocupes, no pedí nada").
export function respuestaEstricta(t0: string): "si" | "no" | "?" {
  const t = sinAcentos(t0)
    .replace(/[^a-zñ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const palabras = t ? t.split(" ") : [];
  if (palabras.length === 0 || palabras.length > 6) return "?";
  if (/preocup|pedi|solicit|equivoc|numero|medicament|seguro|\bse\b|\bsabe\b/.test(t)) return "?";
  if (/^(no|nop|nel|negativo|nadie|ninguno|ninguna|tampoco)\b/.test(t)) return "no";
  if (/^(si|claro|correcto|asi es|por supuesto|exacto|afirmativo|aja|ok|de acuerdo)\b/.test(t)) return "si";
  return "?";
}

// --- recorrer el guion paso a paso --------------------------------------
//
// Cada paso del guion se reconoce por lo que dice el agente. Se camina la
// transcripción y se ve hasta dónde llegó la llamada y qué contestó la
// persona en el último paso. OJO: si cambia la redacción de un nodo en
// Retell, hay que actualizar su patrón.

export interface Paso {
  id: string;
  pregunta: RegExp;
  // Solo cuenta un sí/no CLARO (respuestaEstricta). Cualquier otra cosa se
  // queda en "?".
  estricto?: boolean;
  // Qué pasa si la persona contesta que NO en este paso.
  alDecirNo: { motivo: string; reintentar: boolean; detalle: string };
}

export interface Recorrido {
  ultimoPaso: Paso | null;
  respuestaAlUltimo: "si" | "no" | "?";
  huboRespuestaDelPaciente: boolean;
}

export function recorrer(turnos: Turno[], pasos: Paso[]): Recorrido {
  let ultimoPaso: Paso | null = null;
  let respuestaAlUltimo: "si" | "no" | "?" = "?";
  let esperandoRespuesta = false;
  let acumulado: string[] = [];

  for (const t of turnos) {
    if (t.quien === "agente") {
      const paso = pasos.find((p) => p.pregunta.test(t.texto));
      if (paso) {
        ultimoPaso = paso;
        respuestaAlUltimo = "?";
        esperandoRespuesta = true;
        acumulado = [];
      }
      continue;
    }
    acumulado.push(t.texto);
    if (esperandoRespuesta) {
      const r = respuesta(t.texto);
      // Un "mmm" o un ruido no cuenta como respuesta: se sigue esperando.
      if (r !== "?") {
        respuestaAlUltimo = r;
        esperandoRespuesta = false;
      }
    }
  }

  // Los pasos estrictos se evalúan con TODO lo que dijo la persona desde la
  // pregunta, no con el primer fragmento.
  if (ultimoPaso?.estricto) respuestaAlUltimo = respuestaEstricta(acumulado.join(" "));

  return {
    ultimoPaso,
    respuestaAlUltimo,
    huboRespuestaDelPaciente: turnos.some((t) => t.quien === "paciente" && t.texto.length > 2),
  };
}

// --- número equivocado y "no reconoce" -----------------------------------
//
// Se mira SOLO lo que dijo la persona (nunca el agente). Sirven de respaldo
// al análisis de Retell, que a veces no llega o se equivoca.

// Frases explícitas. Una sola basta. Nada ambiguo: "no está", "no puede
// contestar" o "no soy él" NO son número equivocado.
// FUERTES: dicen "número/teléfono equivocado" o "no conozco a esa persona";
// valen siempre.
const NUMERO_EQUIVOCADO_FUERTES: RegExp[] = [
  /n[uú]mero (esta |es |anda )?(mal|equivocad[oa]|incorrect[oa]|erron[eé][oa])/i,
  /(mal|equivocad[oa]|incorrect[oa]) (de |el )?(n[uú]mero|tel[eé]fono)/i,
  /(tel[eé]fono|celular|l[ií]nea) (esta |es )?(equivocad[oa]|incorrect[oa])/i,
  /\b(se|te|le) equivoc\w*/i,
  /(marc[oó]|marcaron|marcaste|marco) mal/i,
  /llam[oó] al n[uú]mero (equivocado|incorrecto)/i,
  /no (conozco|conocemos|se quien es|sabemos quien es) (a )?(esa|esta|ninguna|la|nadie)/i,
  /(cambi[eé]|cambiaron|cambie|cambio) (de |mi |el )?(n[uú]mero|tel[eé]fono|celular)/i,
  /ya no (es|tengo|uso|ocupo) (mi|este|ese|el) (n[uú]mero|tel[eé]fono|celular|l[ií]nea|chip)/i,
  /(este|ese) (n[uú]mero|tel[eé]fono|celular) (ya )?(no es|es nuevo|es de otra|no pertenece|no existe)/i,
  /no es (su|el|mi) (n[uú]mero|tel[eé]fono)/i,
  /\bestan? equivocad[oa]s?\b|^\W*equivocad[oa]\W*$/i,
  /otro n[uú]mero|n[uú]mero diferente/i,
  /(ese|este) (nombre|apellido) no (me )?(suena|conozco|conocemos)/i,
  /no (se|conozco|conocemos) de qui[eé]n (me )?(esta[ns]? )?(habla\w*|busca\w*|hablando)/i,
];

// DÉBILES: "aquí no hay / no vive / no es". Pueden querer decir "no hay nadie
// AHORITA", así que NO valen si la misma frase habla de un momento.
const NUMERO_EQUIVOCADO_DEBILES: RegExp[] = [
  /(aqui|aca|ahi) no (vive|vivio|hay|es|existe|conocemos|se llama)\b/i,
  /(ya )?no (vive|viven|trabaja) (aqui|ahi|aca|en este)/i,
  /nadie (con|de) (ese|ese nombre)|nadie se llama|no hay nadie (con|que se llame)/i,
  /no hay (ningun[ao]?|nadie)\b.*\b(aqui|aca|ahi)\b/i,
  /no (es|esta) (aqui|aca) (donde|esa|ese)|no es aqui\b/i,
  /\b(se|te) confundi\w*/i,
];
const HABLA_DE_UN_MOMENTO =
  /\b(ahorita|ahora|momento|en casa|todavia|hoy|manana|tarde|noche|luego|salio|salieron|trabajo|regres\w+|dormid\w+|ocupad\w+|hora|horario|visitas?)\b/i;
// "Aquí no vive el doctor, pero Ana sí es mi hija": hay una relación con el contacto.
const RELACION_CON_EL_CONTACTO =
  /\b(pero|soy (su|el|la)|es mi|es su|(su|mi) (hij[oa]|espos[oa]|mam[aá]|pap[aá]|herman[oa]|abuel[oa]|nuer[oa]|yerno|suegr[oa]|tia|tio|primo|prima|familiar|vecin[oa]))\b/i;

export function dijoNumeroEquivocado(fragmento: string): boolean {
  const t = sinAcentos(fragmento);
  if (NUMERO_EQUIVOCADO_FUERTES.some((re) => re.test(t))) return true;
  if (HABLA_DE_UN_MOMENTO.test(t) || RELACION_CON_EL_CONTACTO.test(t)) return false;
  return NUMERO_EQUIVOCADO_DEBILES.some((re) => re.test(t));
}

// "No conozco a Ana": niega conocer al contacto por su primer nombre.
export function negoConocerA(fragmentos: string[], nombre: string): string | undefined {
  const primer = sinAcentos(nombre).split(/\s+/)[0];
  if (!primer || primer.length < 3) return undefined;
  const re = new RegExp("no (conozco|conocemos|se quien es|sabemos quien es) (a )?" + primer, "i");
  return fragmentos.find((f) => re.test(sinAcentos(f)));
}

// Confusión: no entiende de qué se le habla. Cada fragmento suelto cuenta
// una vez; quien llama decide cuántos hacen falta.
const NO_RECONOCE: RegExp[] = [
  /de que (medicamento|entrega|me (habla|hablas|esta|estan)|se trata|habla)/i,
  /(que|cual) medicamento/i,
  /no (se|entiendo|comprendo|ubico) (de que|que |a que|por que|ni )/i,
  /no entiendo/i,
  /no (he |hemos |habia )?(pedido|solicitado)|no (pedi|solicite|pedimos|solicitamos)/i,
  /(pedid|solicitad)\w+ ning(u|ú)n|ningun (medicamento|tratamiento|pedido)/i,
  /no (tengo|he tenido|usamos|usamos ningun) (ningun )?(medicamento|tratamiento)/i,
  /no es conmigo|no es para mi|no tengo nada que ver/i,
  /(y )?(eso|esto) (que|qu[eé]) es\b|que es (eso|esto)\b/i,
];

export function fragmentosDeConfusion(fragmentos: string[]): string[] {
  return fragmentos.filter((f) => NO_RECONOCE.some((re) => re.test(sinAcentos(f))));
}

export const limpio = (t: string) => t.replace(/\s+/g, " ").trim();
