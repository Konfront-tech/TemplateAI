// Los campos extra del contacto (config/contactos.ts): leerlos de un archivo,
// validarlos y agrupar por ellos. Lo usan la pantalla y el servidor.

import { CAMPOS_CONTACTO, type CampoContacto } from "@/config/contactos";
import { hayDato, textoParaGuardar, textoValido } from "./datos-validos";
import { coincideColumna, valoresDeColumnas } from "./columnas";
import type { Paciente } from "./types";

export { CAMPOS_CONTACTO, type CampoContacto };

// El campo por el que se desglosan las métricas, si hay.
export const CAMPO_AGRUPADOR: CampoContacto | undefined = CAMPOS_CONTACTO.find((c) => c.agrupaMetricas);

export const sinGrupo = () => `Sin ${(CAMPO_AGRUPADOR?.etiqueta ?? "grupo").toLowerCase()}`;

// El valor del campo en una fila de archivo (la primera columna que le
// corresponde con algo escrito), o "".
function valorDeCampo(campo: CampoContacto, fila: Record<string, string>): string {
  return valoresDeColumnas(fila, campo.columnas)[0] ?? "";
}

// El grupo de un contacto en una campaña: el valor del campo agrupador en
// sus variables (si tiene `completaCampana`, la campaña ya lo dejó bajo su
// etiqueta, con el de la base si la fila no lo traía).
export function grupoDe(p: Paciente): string {
  if (!CAMPO_AGRUPADOR) return sinGrupo();
  return (
    String(p.variables[CAMPO_AGRUPADOR.etiqueta] ?? "").trim() ||
    valorDeCampo(CAMPO_AGRUPADOR, p.variables) ||
    sinGrupo()
  );
}

// Los campos que la campaña completa con los del contacto.
const QUE_COMPLETAN = CAMPOS_CONTACTO.filter((c) => c.completaCampana);

// ¿Esta columna del archivo de campaña es de un campo que se completa? (Su
// valor queda bajo la etiqueta del campo, no bajo el encabezado del archivo.)
export const esColumnaQueSeCompleta = (col: string) =>
  QUE_COMPLETAN.some((c) => coincideColumna(col, c.columnas));

// Las variables de una fila de campaña con los campos `completaCampana` ya
// resueltos: el de la fila si es válido; si no, el del contacto. Cada uno
// queda bajo su etiqueta ("Sucursal"), sea cual sea el encabezado del archivo.
export function completarCampos(
  variables: Record<string, string>,
  datosContacto: Record<string, string> | undefined,
): Record<string, string> {
  const out = { ...variables };
  for (const c of QUE_COMPLETAN) {
    const delArchivo = valorDeCampo(c, variables);
    for (const k of Object.keys(out)) if (coincideColumna(k, c.columnas)) delete out[k];
    const v = textoValido(delArchivo) ? delArchivo : (datosContacto?.[c.clave] ?? "");
    if (v) out[c.etiqueta] = v;
  }
  return out;
}

// Las columnas que guarda la campaña: las del archivo, sin las de campos que
// se completan, más la etiqueta de cada uno que algún contacto tenga.
export function columnasConCampos(
  columnas: string[],
  pacientes: { variables: Record<string, string> }[],
): string[] {
  const out = columnas.filter((c) => !esColumnaQueSeCompleta(c));
  for (const c of QUE_COMPLETAN)
    if (pacientes.some((p) => p.variables[c.etiqueta]) && !out.includes(c.etiqueta)) out.push(c.etiqueta);
  return out;
}

// Qué se guarda de cada campo y qué se rechaza por no ser válido ("NA",
// caracteres raros). Una celda vacía no se reporta. `valores`: clave → texto.
export function camposParaGuardar(valores: Record<string, string | undefined>): {
  datos: Record<string, string>;
  rechazados: { campo: string; valor: string }[];
} {
  const datos: Record<string, string> = {};
  const rechazados: { campo: string; valor: string }[] = [];
  for (const c of CAMPOS_CONTACTO) {
    const escrito = String(valores[c.clave] ?? "").trim();
    if (!escrito) continue;
    const limpio = textoParaGuardar(escrito);
    if (limpio) datos[c.clave] = limpio;
    else if (!(c.vacioEsValido && !hayDato(escrito))) rechazados.push({ campo: c.etiqueta, valor: escrito });
  }
  return { datos, rechazados };
}

// Los campos que trae una fila de archivo, por clave.
export function camposDeFila(fila: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of CAMPOS_CONTACTO) {
    const v = valorDeCampo(c, fila);
    if (v) out[c.clave] = v;
  }
  return out;
}
