// Qué tiene que traer cada paciente para poder lanzar la campaña.
//
// Se usa en la pantalla de carga (para decir qué fila está mal antes de
// lanzar) y en el servidor (para que nada incompleto llegue al motor). Las
// dos tienen que aplicar exactamente la misma regla.
//
// La regla sale del guion: **cada flujo exige las variables que su guion de
// Retell dice en voz alta**. Si una falta, Retell deja el {{marcador}} sin
// resolver y el agente lo lee tal cual o se inventa el dato. Por eso no se
// deja lanzar con un dato faltante.

import { valorDe, valorValido, variablesDe } from "./retell-vars";
import { hayDato, telefonoValido, tieneCaracteresRaros } from "./datos-validos";
import { CAMPOS_CONTACTO, camposDeFila, camposParaGuardar } from "./contactos";
import { coincideColumna } from "./columnas";

export { telefonoValido };

export interface PacienteArchivo {
  nombre: string;
  // Vacío = la fila no corresponde a ningún paciente dado de alta.
  crmId: string;
  telefonoPrincipal: string;
  telefono2?: string;
  telefono3?: string;
  // Las columnas del archivo. Los campos con `completaCampana` que la fila no
  // trae se completan con los del contacto (config/contactos.ts).
  variables: Record<string, string>;
}

// --- qué necesita cada flujo --------------------------------------------
//
// Si un guion empieza a decir en voz alta una variable nueva, se agrega en
// config/variables-retell.ts como obligatoria.

// "paciente", "telefono" o el nombre de una variable del flujo.
export type Dato = string;

export interface DatoRequerido {
  dato: Dato;
  // Cómo se llama en pantalla ("la fecha").
  etiqueta: string;
  // De dónde sale, para explicarlo en pantalla.
  origen: string;
}

const NOMBRE: DatoRequerido = {
  dato: "paciente",
  etiqueta: "el contacto dado de alta",
  origen: "El contacto dado de alta que corresponde al nombre de la fila",
};
const TELEFONO: DatoRequerido = {
  dato: "telefono",
  etiqueta: "teléfono válido",
  origen: "La columna del teléfono de contacto (10 dígitos)",
};

// Lo que exige cada flujo: nombre y teléfono siempre, y las variables
// obligatorias de config/variables-retell.ts.
export function datosDe(tipo: string): DatoRequerido[] {
  return [
    NOMBRE,
    TELEFONO,
    ...variablesDe(tipo)
      .filter((v) => v.obligatoria)
      .map((v) => ({ dato: v.variable, etiqueta: v.etiqueta, origen: `La columna de ${v.etiqueta}` })),
  ];
}

// --- cómo se reconoce cada columna --------------------------------------

const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

// El teléfono llega como "# Teléfono Contacto Paciente" o "Contacto del
// paciente" (en un archivo, escrito "Contacti").
export const esColumnaTelefono = (col: string) => /tel|cel|whats|contact/.test(norm(col));
// "NOMBRE DEL PACIENTE". No "Nombre del doctor" ni "ID PACIENTE".
export const esColumnaNombre = (col: string) =>
  /nombre|name/.test(norm(col)) &&
  !/doctor|medico/.test(norm(col)) &&
  !CAMPOS_CONTACTO.some((c) => coincideColumna(col, c.columnas));

// --- la revisión ---------------------------------------------------------

export interface Problema {
  dato: Dato;
  mensaje: string;
}

// Lista de problemas de la fila para ese flujo; vacía si está completa.
export function problemasDe(p: PacienteArchivo, tipo: string): Problema[] {
  const out: Problema[] = [];
  for (const { dato } of datosDe(tipo)) {
    switch (dato) {
      case "paciente":
        if (!p.nombre.trim()) out.push({ dato, mensaje: "falta el nombre" });
        else if (tieneCaracteresRaros(p.nombre))
          out.push({ dato, mensaje: "el nombre tiene caracteres no válidos" });
        else if (!p.crmId.trim())
          out.push({ dato, mensaje: "no está dado de alta como paciente" });
        break;

      // Solo el Teléfono 1 es obligatorio. El 2 y el 3 son opcionales: si
      // vienen vacíos, con "NA" o inválidos, no bloquean la campaña; el motor
      // los salta y reparte los intentos entre los teléfonos válidos.
      case "telefono": {
        const tel = p.telefonoPrincipal.trim();
        if (!telefonoValido(tel))
          out.push({
            dato,
            mensaje: hayDato(tel) ? `teléfono inválido ("${tel}")` : "no tiene teléfono",
          });
        break;
      }

      // Una variable obligatoria del flujo.
      default: {
        const v = variablesDe(tipo).find((x) => x.variable === dato);
        if (!v) break;
        const valor = valorDe(v, p.variables);
        const ejemplo = v.formato === "fecha" ? " (DD/MM/AAAA)" : v.formato === "horario" ? " (09:00-12:00)" : "";
        if (!valor) out.push({ dato, mensaje: `falta ${v.etiqueta}${ejemplo}` });
        else if (!valorValido(v, valor)) out.push({ dato, mensaje: `no se reconoce ${v.etiqueta} ("${valor}")${ejemplo}` });
        break;
      }

    }
  }
  return out;
}

// --- datos del archivo que actualizan al contacto ----------------------
//
// El archivo de la campaña puede traer teléfonos y campos del contacto
// (config/contactos.ts). Al crear la campaña se guardan en el contacto,
// porque son lo más reciente, pero SOLO los válidos: un "NA" o una celda
// vacía nunca pisa lo que ya estaba. Que no sean válidos no bloquea la
// campaña; solo se avisa.

export interface DatosDePaciente {
  telefonoPrincipal?: string;
  telefono2?: string;
  telefono3?: string;
  // Campos de config/contactos.ts, por clave.
  datos?: Record<string, string>;
}

export interface DatoRechazado {
  campo: string;
  valor: string;
}

// Qué datos de la fila se guardan en el contacto y cuáles no, por no ser
// válidos. Una celda vacía no se reporta: simplemente no trae dato.
export function datosParaPaciente(
  variables: Record<string, string>,
  telefonos: { principal: string; t2?: string; t3?: string },
): { guardar: DatosDePaciente; rechazados: DatoRechazado[] } {
  const guardar: DatosDePaciente = {};
  const rechazados: DatoRechazado[] = [];

  const telefono = (campo: string, v: string | undefined, clave: "telefonoPrincipal" | "telefono2" | "telefono3") => {
    const s = String(v ?? "").trim();
    if (!s) return;
    if (telefonoValido(s)) guardar[clave] = s;
    else if (hayDato(s)) rechazados.push({ campo, valor: s });
  };
  telefono("Teléfono", telefonos.principal, "telefonoPrincipal");
  telefono("Teléfono 2", telefonos.t2, "telefono2");
  telefono("Teléfono 3", telefonos.t3, "telefono3");

  const campos = camposParaGuardar(camposDeFila(variables));
  if (Object.keys(campos.datos).length) guardar.datos = campos.datos;
  rechazados.push(...campos.rechazados);

  return { guardar, rechazados };
}
