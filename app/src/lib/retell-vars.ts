// Traduce el nombre y las columnas del archivo a las variables que espera
// el flujo conversacional en Retell: las fijas (nombre_paciente, nombre,
// nombre_hablado, telefono, crm_id), las de cada flujo según
// config/variables-retell.ts y todas las columnas crudas por si el agente usa
// otras. Los formateadores
// (fecha y hora dichas en voz alta, números en palabras) sirven para que la
// voz lea bien cada dato.
//
// IMPORTANTE: toda variable que el guion usa debe enviarse siempre. Si una
// variable no llega, Retell deja el `{{marcador}}` sin resolver y el modelo
// improvisa.

import { VARIABLES_POR_FLUJO, type VariableAgente } from "@/config/variables-retell";
import { fechaISO } from "./format";
import { textoValido } from "./datos-validos";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

// --- las variables de cada flujo (config/variables-retell.ts) -----------

export function variablesDe(tipo: string): VariableAgente[] {
  return VARIABLES_POR_FLUJO[tipo as keyof typeof VARIABLES_POR_FLUJO] ?? Object.values(VARIABLES_POR_FLUJO)[0];
}

// ¿Esta columna del archivo es la de esta variable? Alguna palabra del
// encabezado empieza con una de sus palabras clave ("HORARIO" con "hora").
export function esColumnaDe(col: string, v: VariableAgente): boolean {
  const palabras = norm(col).split(/[^a-z0-9ñ]+/).filter(Boolean);
  return v.columnas.some((k) => palabras.some((w) => w.startsWith(norm(k))));
}

export function valorValido(v: VariableAgente, valor: string): boolean {
  switch (v.formato) {
    case "fecha":
      return !!fechaISO(valor);
    case "horario":
      return !!leerRango(valor);
    case "numero_en_palabras":
      return /\d/.test(valor);
    default:
      return textoValido(valor);
  }
}

// El valor de la variable en la fila: la primera columna que le corresponde
// con un valor válido; si ninguno es válido, el primero que traiga algo.
export function valorDe(v: VariableAgente, variables: Record<string, string>): string {
  const valores = Object.entries(variables)
    .filter(([k, x]) => esColumnaDe(k, v) && String(x ?? "").trim())
    .map(([, x]) => String(x).trim());
  return valores.find((x) => valorValido(v, x)) ?? valores[0] ?? "";
}

export function formatear(v: VariableAgente, valor: string): string {
  if (!valor) return "";
  switch (v.formato) {
    case "fecha":
      return formatearFechaLarga(valor);
    case "horario":
      return formatearHora(valor);
    case "numero_en_palabras": {
      const n = Math.round(Number(valor.replace(/[^\d.-]/g, "")));
      return Number.isFinite(n) && n >= 0 ? cantidadEnPalabras(n) : valor;
    }
    default:
      return valor.replace(/\s+/g, " ").trim();
  }
}

// La fecha límite de la fila (ISO), si el flujo tiene una: pasada esa fecha
// no se llama al contacto.
export function fechaLimiteISO(variables: Record<string, string>, tipo: string): string | null {
  const v = variablesDe(tipo).find((x) => x.fechaLimite);
  return v ? fechaISO(valorDe(v, variables)) : null;
}

const DIAS = [
  "domingo",
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
];
const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

// "2026-09-02" o "02/09/2026" -> "miércoles 2 de septiembre".
// Si no se puede parsear, devuelve el texto tal cual.
export function formatearFechaLarga(raw: string): string {
  const s = String(raw ?? "").trim();
  let y = 0;
  let m = 0;
  let d = 0;
  let mm: RegExpMatchArray | null;
  if ((mm = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) {
    [, y, m, d] = mm.map(Number);
  } else if ((mm = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) {
    [, d, m, y] = mm.map(Number);
  } else {
    return s;
  }
  const fecha = new Date(y, m - 1, d);
  if (Number.isNaN(fecha.getTime()) || m < 1 || m > 12) return s;
  return `${DIAS[fecha.getDay()]} ${d} de ${MESES[m - 1]}`;
}

// 13 -> { txt: "una", periodo: "PM" }, 9:30 -> { txt: "9:30", periodo: "AM" }.
// La hora 1 va escrita como "una": en español la hora es femenina y la voz,
// si ve el dígito, lee "uno a seis" en vez de "una a seis".
function hora12(h: number, min: number) {
  const h12 = h % 12 === 0 ? 12 : h % 12;
  let txt: string;
  if (h12 === 1) {
    txt =
      min === 0
        ? "una"
        : min === 15
          ? "una y cuarto"
          : min === 30
            ? "una y media"
            : `una ${min}`;
  } else {
    txt = min ? `${h12}:${String(min).padStart(2, "0")}` : String(h12);
  }
  return { txt, periodo: h < 12 ? "AM" : "PM" };
}

// Lee un rango de horas del archivo. Las horas se toman en 24 h y se ignora
// el "am", "pm" o "p. m." del final: en los archivos de logística viene
// puesto a mano y a veces mal ("09:00-12:00 pm" es en la mañana).
// null si no es un rango reconocible.
export function leerRango(
  raw: string,
): { h1: number; m1: number; h2: number; m2: number } | null {
  const s = String(raw ?? "")
    .trim()
    .replace(/\s*[ap]\.?\s*m\.?$/i, "");
  const m = s.match(
    /^(\d{1,2})(?::(\d{2}))?\s*(?:hrs?\.?)?\s*(?:-|–|a)\s*(\d{1,2})(?::(\d{2}))?\s*(?:hrs?\.?)?$/i,
  );
  if (!m) return null;
  const [h1, m1, h2, m2] = [m[1], m[2], m[3], m[4]].map((x) => Number(x ?? 0));
  if (h1 > 23 || h2 > 23 || m1 > 59 || m2 > 59) return null;
  return { h1, m1, h2, m2 };
}

// Rango del archivo (24 h) a como lo diría una persona, en 12 h:
//   "13:00 - 18:00" -> "una a 6 PM"
//   "9:00 - 11:30"  -> "9 a 11:30 AM"
//   "9:00 - 12:00"  -> "9 AM a 12 PM"
// También acepta "13-18" o "13 a 18 hrs". Otros formatos se dejan igual.
// Sin el "de" inicial: el guion de Retell ya dice "en un horario de …".
export function formatearHora(raw: string): string {
  const s = String(raw ?? "").trim();
  const r = leerRango(s);
  if (!r) return s;
  const { h1, m1, h2, m2 } = r;
  const ini = hora12(h1, m1);
  const fin = hora12(h2, m2);
  return ini.periodo === fin.periodo
    ? `${ini.txt} a ${fin.txt} ${fin.periodo}`
    : `${ini.txt} ${ini.periodo} a ${fin.txt} ${fin.periodo}`;
}

// Números en palabras, para que la voz los lea bien: el dígito "1" se lee
// "uno", y antes de un sustantivo debe ser "un" ("un paquete"), igual que 21,
// 31… Formateador disponible para las variables de cada flujo.
const HASTA_29 = [
  "cero", "un", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho",
  "nueve", "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis",
  "diecisiete", "dieciocho", "diecinueve", "veinte", "veintiún", "veintidós",
  "veintitrés", "veinticuatro", "veinticinco", "veintiséis", "veintisiete",
  "veintiocho", "veintinueve",
];
const DECENAS = [
  "", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta",
  "ochenta", "noventa",
];
export function cantidadEnPalabras(n: number): string {
  if (n < 30) return HASTA_29[n];
  if (n < 100) {
    const u = n % 10;
    const d = DECENAS[Math.floor(n / 10)];
    return u ? `${d} y ${HASTA_29[u]}` : d;
  }
  return String(n);
}

// "JUAN BAUCHE SAUCEDO" -> "Juan Bauche Saucedo". Palabra por palabra: no
// separa nombre de apellidos, así que el orden del archivo no importa.
export function nombreHablado(nombre: string): string {
  return nombre
    .trim()
    .replace(/\s+/g, " ")
    .split(" ")
    .map((p) =>
      p
        .toLocaleLowerCase("es")
        .replace(/(^|[-'’])(\p{L})/gu, (_m, sep: string, l: string) => sep + l.toLocaleUpperCase("es")),
    )
    .join(" ");
}

export function construirVariablesRetell(
  nombre: string,
  telefono: string,
  variables: Record<string, string>,
  crmId = "",
  tipo = "",
): Record<string, string> {
  const out: Record<string, string> = {};

  // crudas (por si el agente usa otros nombres)
  for (const [k, v] of Object.entries(variables)) out[k] = String(v ?? "");

  // las del flujo (config/variables-retell.ts), formateadas para la voz. Si
  // no hay columna van vacías: un {{marcador}} sin resolver lo improvisa el
  // modelo.
  for (const v of variablesDe(tipo)) out[v.variable] = formatear(v, valorDe(v, variables));

  // resueltas
  out.nombre_paciente = nombre;
  out.nombre = nombre;
  // Lo que se dice en voz alta. Las voces deletrean los apellidos en
  // MAYÚSCULAS que no reconocen (Bauche, Saucedo), así que se manda aparte
  // con la primera letra en mayúscula. `nombre_paciente` no se toca: la app
  // lo usa para reconocer frases como "no conozco a Ana".
  out.nombre_hablado = nombreHablado(nombre);
  out.telefono = telefono;
  out.crm_id = crmId;

  return out;
}

