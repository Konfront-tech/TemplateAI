// Qué cuenta como un dato válido.
//
// Una sola definición para toda la app: el formulario de pacientes, la carga
// masiva, el archivo de campaña y el motor (que no marca a un teléfono que no
// pasa esta regla). Si cambia aquí, cambia en todos lados.
//
// Los archivos de logística llenan los huecos de muchas formas: celda vacía,
// "NA", "N/A", "#N/D", dos comillas, un cero, un guion. Ninguna es un dato.

// Valores que significan "no hay dato".
const SIN_DATO = new Set([
  "",
  "na",
  "n/a",
  "n.a.",
  "n",
  "nd",
  "n/d",
  "#n/d",
  "#n/a",
  "0",
  "-",
  "--",
  "—",
  ".",
  "null",
  "none",
  "sin dato",
  "sin datos",
  "ninguno",
  "ninguna",
  "no aplica",
]);

const limpiar = (v: unknown) =>
  String(v ?? "")
    .replace(/^["'\s]+|["'\s]+$/g, "") // comillas sueltas alrededor: `""`, `"NA"`
    .trim();

// ¿La celda trae algo, o es una forma de decir "no hay dato"?
export function hayDato(v: unknown): boolean {
  return !SIN_DATO.has(limpiar(v).toLowerCase());
}

// Caracteres que delatan un archivo mal leído o basura: el "�" de una
// codificación equivocada y los caracteres de control.
const RAROS = /[�\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export function tieneCaracteresRaros(v: unknown): boolean {
  return RAROS.test(String(v ?? ""));
}

// Un texto (nombre, campos del contacto…) es válido si
// trae dato, no tiene caracteres raros y tiene al menos dos letras o
// números de verdad.
export function textoValido(v: unknown): boolean {
  if (!hayDato(v) || tieneCaracteresRaros(v)) return false;
  return (limpiar(v).match(/[\p{L}\p{N}]/gu) ?? []).length >= 2;
}

// Teléfono mexicano: 10 dígitos, o con el 52 (o 521) por delante. Se
// ignoran espacios, guiones, puntos y paréntesis; cualquier letra lo vuelve
// inválido ("55 1234 ABCD", "NA").
export function telefonoValido(v: unknown): boolean {
  const s = limpiar(v);
  if (!s || /[a-z]/i.test(s) || tieneCaracteresRaros(s)) return false;
  const d = s.replace(/\D/g, "");
  return (
    d.length === 10 ||
    (d.length === 12 && d.startsWith("52")) ||
    (d.length === 13 && d.startsWith("521"))
  );
}

// El texto ya limpio, para guardarlo: sin comillas sueltas ni espacios de
// más. Vacío si no es válido.
export function textoParaGuardar(v: unknown): string {
  return textoValido(v) ? limpiar(v).replace(/\s+/g, " ") : "";
}
