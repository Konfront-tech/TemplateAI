import type { Campana, Paciente } from "./types";
import { grupoDe } from "./contactos";

// Los pacientes cancelados (la campaña se canceló antes de llamarles) no
// cuentan en ninguna métrica: ni en el total ni en las tasas.
export const cuentaEnMetricas = (p: Paciente) => p.estadoLlamada !== "cancelado";

// Quien contestó y colgó queda con estado "sin_respuesta" (se agotaron los
// intentos) pero con resultado "no confirmada, colgó". Contestó, así que cuenta
// como contactado y NO como sin respuesta: cada paciente va en una sola
// categoría y los porcentajes suman 100 %.
export const sinRespuestaReal = (p: Paciente) =>
  p.estadoLlamada === "sin_respuesta" && p.resultadoEntrega === "sin_definir";
export const hablo = (p: Paciente) =>
  p.estadoLlamada === "completada" ||
  (p.estadoLlamada === "sin_respuesta" && p.resultadoEntrega !== "sin_definir");

export interface ResumenCampana {
  total: number;
  cancelados: number; // fuera de todo lo demás
  pendientes: number;
  enCurso: number;
  contactados: number; // llamada completada
  sinRespuesta: number;
  fallidas: number;
  confirmados: number;
  noConfirmados: number;
  requierenHumano: number;
  requierenReintento: number;
  duracionTotalSegundos: number;
  duracionPromedioSegundos: number;
}

export function resumirCampana(campana: Campana): ResumenCampana {
  const p = campana.pacientes.filter(cuentaEnMetricas);
  const total = p.length;

  const contactados = p.filter(hablo).length;
  const confirmados = p.filter(
    (x) => x.resultadoEntrega === "confirmada",
  ).length;
  const noConfirmados = p.filter(
    (x) => x.resultadoEntrega === "no_confirmada",
  ).length;
  const requierenHumano = p.filter(
    (x) => x.resultadoEntrega === "requiere_humano",
  ).length;

  const conDuracion = p.filter((x) => x.duracionSegundos != null);
  const duracionTotalSegundos = conDuracion.reduce(
    (s, x) => s + (x.duracionSegundos ?? 0),
    0,
  );

  return {
    total,
    cancelados: campana.pacientes.length - p.length,
    pendientes: p.filter((x) => x.estadoLlamada === "pendiente").length,
    enCurso: p.filter((x) => x.estadoLlamada === "en_curso").length,
    contactados,
    sinRespuesta: p.filter(sinRespuestaReal).length,
    fallidas: p.filter((x) => x.estadoLlamada === "fallida").length,
    confirmados,
    noConfirmados,
    requierenHumano,
    requierenReintento: p.filter((x) => x.requiereReintento).length,
    duracionTotalSegundos,
    duracionPromedioSegundos: conDuracion.length
      ? Math.round(duracionTotalSegundos / conDuracion.length)
      : 0,
  };
}

// --- datos incorrectos -------------------------------------------------

// Número equivocado o no reconoce: el dato del paciente está mal. Solo
// cuenta si así TERMINÓ ("no confirmada", igual que la etiqueta de estatus):
// cuando un teléfono sale equivocado el motor guarda el motivo y prueba el
// siguiente; si ese no contesta, el paciente acaba en "sin respuesta" con el
// motivo viejo, y contarlo aquí lo pondría en dos grupos.
export function datoIncorrecto(p: Paciente): boolean {
  return (
    p.resultadoEntrega === "no_confirmada" &&
    (p.motivoNoConfirmada === "numero_equivocado" ||
      p.motivoNoConfirmada === "no_reconoce")
  );
}

// --- por grupo y por motivo --------------------------------------------
//
// El grupo es el campo del contacto con `agrupaMetricas` en
// config/contactos.ts ("Sucursal"); si no hay ninguno, no hay desglose.

export interface ResumenGrupo {
  grupo: string;
  resumen: ResumenCampana;
}

// Las mismas métricas de la campaña, separadas por grupo. Los grupos con más
// contactos van primero.
export function resumirPorGrupo(campana: Campana): ResumenGrupo[] {
  const grupos = new Map<string, Paciente[]>();
  for (const p of campana.pacientes.filter(cuentaEnMetricas)) {
    const g = grupoDe(p);
    grupos.set(g, [...(grupos.get(g) ?? []), p]);
  }
  return [...grupos.entries()]
    .map(([grupo, pacientes]) => ({
      grupo,
      resumen: resumirCampana({ ...campana, pacientes }),
    }))
    .sort((a, b) => b.resumen.total - a.resumen.total);
}

type Motivo = NonNullable<Paciente["motivoNoConfirmada"]>;

// Cuántos no confirmados hay por cada motivo, de mayor a menor.
export function contarMotivos(
  pacientes: Paciente[],
): { motivo: Motivo; n: number }[] {
  const cuenta = new Map<Motivo, number>();
  for (const p of pacientes) {
    if (p.resultadoEntrega !== "no_confirmada" || !p.motivoNoConfirmada) continue;
    cuenta.set(p.motivoNoConfirmada, (cuenta.get(p.motivoNoConfirmada) ?? 0) + 1);
  }
  return [...cuenta.entries()]
    .map(([motivo, n]) => ({ motivo, n }))
    .sort((a, b) => b.n - a.n);
}
