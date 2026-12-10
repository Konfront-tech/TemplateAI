// Métricas del dashboard general. Todo sale de los pacientes de las campañas
// (campana_contactos), para que las cifras cuadren entre sí: el embudo, los
// indicadores y la tabla de campañas cuentan sobre la misma base.

import { cuentaEnMetricas, hablo, sinRespuestaReal } from "./stats";
import { grupoDe } from "./contactos";
import type { Campana, Paciente, TipoCampana } from "./types";

export type TipoFiltro = "general" | TipoCampana;

// Se le marcó al menos una vez (o ya tiene un desenlace).
export const fueLlamado = (p: Paciente) =>
  p.intentos > 0 || p.estadoLlamada !== "pendiente";
// Hubo conversación.
export const contesto = hablo;

// Lo que una persona tiene que atender: el seguimiento abierto.
export function porAtender(p: Paciente): boolean {
  return p.estadoSeguimiento === "en_seguimiento";
}

export interface Indicadores {
  campanas: number;
  activas: number;
  canceladas: number;
  cargados: number;
  llamados: number;
  contestaron: number;
  pacientesConfirman: number; // todos los pacientes de campañas que confirman
  confirmados: number;
  noConfirmados: number;
  requierenHumano: number;
  humanoAbiertos: number;
  sinRespuesta: number;
  // Operación
  llamadas: number;
  duracionPromedio: number;
  minutos: number;
  porAtender: number;
  // Todas las tasas van sobre el total de pacientes (sin cancelados), no sobre
  // los llamados ni sobre los que contestaron.
  tasaContacto: number; // contestaron / pacientes cargados
  tasaConfirmacion: number; // confirmados / pacientes
}

export function indicadores(campanas: Campana[]): Indicadores {
  // Los cancelados no cuentan: la campaña se canceló antes de llamarles.
  const todos = campanas.flatMap((c) => c.pacientes.filter(cuentaEnMetricas));
  const confirman = todos;

  const llamados = todos.filter(fueLlamado).length;
  const contestaron = todos.filter(contesto).length;
  const confirmados = confirman.filter((p) => p.resultadoEntrega === "confirmada").length;
  const conDur = todos.filter((p) => p.duracionSegundos != null);
  const segundos = conDur.reduce((s, p) => s + (p.duracionSegundos ?? 0), 0);

  return {
    campanas: campanas.length,
    activas: campanas.filter((c) => c.estado === "en_progreso" || c.estado === "en_espera").length,
    canceladas: campanas.filter((c) => c.estado === "cancelada").length,
    cargados: todos.length,
    llamados,
    contestaron,
    pacientesConfirman: confirman.length,
    confirmados,
    noConfirmados: confirman.filter((p) => p.resultadoEntrega === "no_confirmada").length,
    requierenHumano: todos.filter((p) => p.resultadoEntrega === "requiere_humano").length,
    humanoAbiertos: todos.filter(
      (p) => p.resultadoEntrega === "requiere_humano" && p.estadoSeguimiento !== "resuelto",
    ).length,
    sinRespuesta: todos.filter(sinRespuestaReal).length,
    llamadas: todos.reduce((s, p) => s + p.intentos, 0),
    duracionPromedio: conDur.length ? Math.round(segundos / conDur.length) : 0,
    minutos: Math.round(segundos / 60),
    porAtender: todos.filter(porAtender).length,
    tasaContacto: todos.length ? contestaron / todos.length : 0,
    tasaConfirmacion: confirman.length ? confirmados / confirman.length : 0,
  };
}

// --- lo que necesita atención ---------------------------------------

export interface CasoAtencion {
  campana: Campana;
  paciente: Paciente;
}

export function casosRequierenHumano(campanas: Campana[]): CasoAtencion[] {
  return campanas.flatMap((c) =>
    c.pacientes
      .filter((p) => p.resultadoEntrega === "requiere_humano" && p.estadoSeguimiento !== "resuelto")
      .map((paciente) => ({ campana: c, paciente })),
  );
}

// --- por campaña, por grupo y por día --------------------------------

export interface FilaCampana {
  campana: Campana;
  ind: Indicadores;
}

export const porCampana = (campanas: Campana[]): FilaCampana[] =>
  [...campanas]
    .sort((a, b) => b.creadaEn.localeCompare(a.creadaEn))
    .map((campana) => ({ campana, ind: indicadores([campana]) }));

export interface FilaGrupo {
  grupo: string;
  ind: Indicadores;
}

// Junta a los contactos de todas las campañas por grupo (el campo con
// `agrupaMetricas` de config/contactos.ts). Cada grupo se mide como si fuera
// una campaña por tipo, para no mezclar reglas.
export function porGrupo(campanas: Campana[]): FilaGrupo[] {
  const grupos = new Map<string, Map<string, Paciente[]>>();
  for (const c of campanas) {
    for (const p of c.pacientes.filter(cuentaEnMetricas)) {
      const h = grupoDe(p);
      const porCamp = grupos.get(h) ?? new Map<string, Paciente[]>();
      porCamp.set(c.id, [...(porCamp.get(c.id) ?? []), p]);
      grupos.set(h, porCamp);
    }
  }
  const porId = new Map(campanas.map((c) => [c.id, c]));
  return [...grupos.entries()]
    .map(([grupo, porCamp]) => ({
      grupo,
      ind: indicadores(
        [...porCamp.entries()].map(([id, pacientes]) => ({ ...porId.get(id)!, pacientes })),
      ),
    }))
    .sort((a, b) => b.ind.cargados - a.ind.cargados);
}

export interface Dia {
  fecha: string; // YYYY-MM-DD
  ind: Indicadores;
}

// Un punto por día de campaña (el día en que se creó).
export function porDia(campanas: Campana[]): Dia[] {
  const dias = new Map<string, Campana[]>();
  for (const c of campanas) {
    const d = c.creadaEn.slice(0, 10);
    dias.set(d, [...(dias.get(d) ?? []), c]);
  }
  return [...dias.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([fecha, cs]) => ({ fecha, ind: indicadores(cs) }));
}
