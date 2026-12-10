// Reglas para dar de alta pacientes sin crear duplicados.
//
// Las usan la pantalla (para avisar antes de guardar) y el servidor (para
// que nada se cuele). Tienen que ser exactamente las mismas en los dos lados.
//
//   - Falta el ID o el nombre             → no se crea.
//   - Ya hay un paciente con ese ID       → no se crea. Si además se llama
//                                           igual, simplemente ya existía.
//   - Ya hay uno que se llama igual,      → no se crea: no puede haber dos
//     con otro ID                           pacientes con el mismo nombre.
//   - Hay uno con las mismas palabras     → se pregunta: "¿te refieres a este
//     en otro orden, o casi igual           paciente?". Si es el mismo, no se
//                                           crea. Si no lo es, se crea.
//   - Ninguna de las anteriores           → se crea.
//
// Cada paciente se revisa contra la base Y contra los que van antes que él en
// el mismo archivo, para que un archivo con duplicados tampoco los cree.

import { IndiceNombres, limpiarId } from "./nombres";
import { hayDato, telefonoValido, tieneCaracteresRaros } from "./datos-validos";
import { camposParaGuardar } from "./contactos";

export interface AltaPaciente {
  crmId: string;
  nombre: string;
  telefono?: string;
  telefono2?: string;
  telefono3?: string;
  // Los campos de config/contactos.ts, por clave.
  datos?: Record<string, string>;
  // Solo para los de "pregunta": quien lo carga confirma que NO es el
  // paciente parecido y que hay que crearlo.
  distinto?: boolean;
}

export type EstadoAlta =
  | "nuevo"
  | "ya_existe"
  | "incompleto"
  | "id_repetido"
  | "mismo_nombre"
  | "pregunta";

export interface RevisionAlta {
  estado: EstadoAlta;
  mensaje: string;
  // El paciente con el que choca, si hay uno.
  otro?: { crmId: string; nombre: string; enArchivo: boolean };
  // Para "pregunta": si es el mismo nombre en otro orden o casi igual.
  parecido?: "orden" | "casi";
}

interface Conocido {
  crmId: string;
  nombre: string;
  enArchivo: boolean;
}

const donde = (c: Conocido) => (c.enArchivo ? "más arriba en este archivo" : "en la base");

export function revisarAltas(
  nuevos: AltaPaciente[],
  existentes: { crmId: string; nombre: string }[],
): RevisionAlta[] {
  const indice = new IndiceNombres<Conocido>();
  const porId = new Map<string, Conocido>();
  const conocer = (c: Conocido) => {
    indice.agregar(c);
    porId.set(limpiarId(c.crmId), c);
  };
  for (const e of existentes) conocer({ ...e, enArchivo: false });

  return nuevos.map((n): RevisionAlta => {
    const crmId = n.crmId.trim();
    const nombre = n.nombre.trim();
    if (!crmId || !nombre) {
      return {
        estado: "incompleto",
        mensaje: !crmId && !nombre ? "Faltan el ID y el nombre." : !crmId ? "Falta el ID." : "Falta el nombre.",
      };
    }
    if (tieneCaracteresRaros(nombre) || tieneCaracteresRaros(crmId)) {
      return {
        estado: "incompleto",
        mensaje: "El ID o el nombre tienen caracteres no válidos (por ejemplo “�”). Revisa cómo se guardó el archivo.",
      };
    }
    const telMalo = telefonosInvalidos(n)[0];
    if (telMalo) {
      return { estado: "incompleto", mensaje: `${telMalo.campo}: "${telMalo.valor}" no es un teléfono válido (10 dígitos).` };
    }

    const coincidencias = indice.buscar(nombre);

    // 1. El ID ya está tomado.
    const mismoId = porId.get(limpiarId(crmId));
    if (mismoId) {
      const esElMismo = coincidencias.some(
        (c) => c.paciente === mismoId && c.parecido === "igual",
      );
      return esElMismo
        ? {
            estado: "ya_existe",
            mensaje: `Ya está ${donde(mismoId)} con ese ID y ese nombre.`,
            otro: mismoId,
          }
        : {
            estado: "id_repetido",
            mensaje: `El ID ${mismoId.crmId} ya es de ${mismoId.nombre} (${donde(mismoId)}).`,
            otro: mismoId,
          };
    }

    // 2. Alguien se llama igual, con otro ID.
    const igual = coincidencias.find((c) => c.parecido === "igual");
    if (igual) {
      return {
        estado: "mismo_nombre",
        mensaje: `Ya hay un paciente con ese nombre ${donde(igual.paciente)}: ${igual.paciente.nombre} (${igual.paciente.crmId}).`,
        otro: igual.paciente,
      };
    }

    // De aquí en adelante el paciente puede llegar a crearse: los que siguen
    // en el archivo se revisan también contra él.
    const yo: Conocido = { crmId, nombre, enArchivo: true };

    // 3. Alguien se llama casi igual.
    const parecido = coincidencias[0];
    if (parecido) {
      conocer(yo);
      return {
        estado: "pregunta",
        mensaje:
          parecido.parecido === "orden"
            ? `Mismo nombre en otro orden que ${parecido.paciente.nombre} (${parecido.paciente.crmId}).`
            : `Nombre casi igual a ${parecido.paciente.nombre} (${parecido.paciente.crmId}).`,
        otro: parecido.paciente,
        parecido: parecido.parecido === "orden" ? "orden" : "casi",
      };
    }

    conocer(yo);
    return { estado: "nuevo", mensaje: "Se va a crear." };
  });
}

// --- los datos opcionales -------------------------------------------------
//
// Solo el ID y el nombre son obligatorios. Los demás se guardan si son
// válidos; si no, no se guardan y se avisa. La excepción son los teléfonos:
// uno que viene escrito pero no es válido detiene el alta, porque guardarlo
// sería gastar después un intento de llamada en él.

export function telefonosInvalidos(p: AltaPaciente): { campo: string; valor: string }[] {
  return (
    [
      ["Teléfono", p.telefono],
      ["Teléfono 2", p.telefono2],
      ["Teléfono 3", p.telefono3],
    ] as const
  )
    .filter(([, v]) => hayDato(v) && !telefonoValido(v))
    .map(([campo, v]) => ({ campo, valor: String(v).trim() }));
}

// Lo que se va a guardar de verdad, y los datos opcionales que se quedan
// fuera por no ser válidos ("NA", caracteres raros…).
export function datosOpcionales(p: AltaPaciente): {
  datos: {
    telefonoPrincipal: string;
    telefono2: string;
    telefono3: string;
    datos: Record<string, string>;
  };
  descartados: string[];
} {
  const tel = (v: string | undefined) => (telefonoValido(v) ? String(v).trim() : "");
  // Los campos de config/contactos.ts: los que tienen `vacioEsValido` aceptan
  // un "N/A" como respuesta normal y quedan vacíos sin avisar.
  const { datos, rechazados } = camposParaGuardar(p.datos ?? {});
  return {
    datos: {
      telefonoPrincipal: tel(p.telefono),
      telefono2: tel(p.telefono2),
      telefono3: tel(p.telefono3),
      datos,
    },
    descartados: rechazados.map((r) => `${r.campo} ("${r.valor}")`),
  };
}

// Si con esa revisión (y lo que haya decidido quien lo carga) se crea.
export function seCrea(r: RevisionAlta, p: AltaPaciente): boolean {
  return r.estado === "nuevo" || (r.estado === "pregunta" && p.distinto === true);
}
