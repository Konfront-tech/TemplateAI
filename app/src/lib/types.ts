// Modelo de dominio del panel de campañas.
// El archivo de contactos se carga tal cual: cada columna se conserva como
// "variable" y se usa en el flujo de llamada. Lo que define cada cliente
// (flujos, etiquetas, motivos, reintentos) está en config/flujo.ts.

import { ETIQUETAS_RESULTADO, FLUJOS, MOTIVOS } from "@/config/flujo";

export type EstadoLlamada =
  | "pendiente" // aún no se marca
  | "en_curso" // llamada activa
  | "sin_respuesta" // no contestó tras todos los intentos
  | "fallida" // error técnico de telefonía
  | "completada" // la llamada terminó y se capturó información
  | "cancelado"; // la campaña se canceló antes de que terminara su gestión

export type ResultadoEntrega =
  | "confirmada" // el paciente confirmó que recibió el medicamento
  | "no_confirmada" // el paciente indicó que NO lo recibió
  | "requiere_humano" // hay que escalar a una persona (el porqué en palabraClave)
  | "sin_definir"; // no se pudo determinar en la llamada

export const ESTADO_LLAMADA_LABEL: Record<EstadoLlamada, string> = {
  pendiente: "Pendiente",
  en_curso: "En curso",
  sin_respuesta: "Sin respuesta",
  fallida: "Fallida",
  completada: "Completada",
  cancelado: "Cancelado",
};

export const RESULTADO_ENTREGA_LABEL: Record<ResultadoEntrega, string> = ETIQUETAS_RESULTADO;

// Categorías del dashboard de resultados.
export const RESULTADO_ENTREGA_OPCIONES: ResultadoEntrega[] = [
  "confirmada",
  "no_confirmada",
  "requiere_humano",
  "sin_definir",
];

// Motivo por el que el paciente no confirmó la entrega (viene del análisis
// de la llamada).
// Los motivos se definen en config/flujo.ts (MOTIVOS).
export type MotivoNoConfirmada = keyof typeof MOTIVOS;

export const MOTIVO_NO_CONFIRMADA_LABEL = Object.fromEntries(
  Object.entries(MOTIVOS).map(([k, v]) => [k, v.etiqueta]),
) as Record<MotivoNoConfirmada, string>;

export const MOTIVO_NO_CONFIRMADA_OPCIONES = Object.keys(MOTIVOS) as MotivoNoConfirmada[];

// Seguimiento manual que hace el agente después de la llamada.
export type EstadoSeguimiento =
  | "sin_seguimiento"
  | "en_seguimiento"
  | "resuelto"
  | "no_aplica";

export const ESTADO_SEGUIMIENTO_LABEL: Record<EstadoSeguimiento, string> = {
  sin_seguimiento: "Sin seguimiento",
  en_seguimiento: "En seguimiento",
  resuelto: "Resuelto",
  no_aplica: "No aplica",
};

export const ESTADO_SEGUIMIENTO_OPCIONES: EstadoSeguimiento[] = [
  "sin_seguimiento",
  "en_seguimiento",
  "resuelto",
  "no_aplica",
];

// Entrada de la bitácora de seguimiento de un paciente.
export interface NotaSeguimiento {
  id: string;
  fecha: string; // ISO
  autor: string;
  texto: string;
  automatica?: boolean; // true si la generó el sistema al cambiar un estatus
}

// --- Base de datos de pacientes (maestro) -------------------------------
// Identificados por el ID del CRM (único por paciente). Al cargar un Excel
// se crean los que no existan y se actualizan los teléfonos de los que sí.

export interface PacienteMaestro {
  crmId: string;
  nombreCompleto: string;
  // Puede estar vacío: llega con el archivo de programación de una campaña.
  telefonoPrincipal: string;
  telefono2: string;
  telefono3: string;
  // Los campos de config/contactos.ts, por clave. Se capturan a mano o llegan
  // con el archivo de la campaña.
  datos: Record<string, string>;
}

// --- Bases de llamadas (dos, separadas) -----------------------------
// 1) `LlamadaMotor`: las llamadas de las campañas hechas por el motor de
//    voz (la IA). Es la que en el futuro alimentará el proveedor.
// 2) `LlamadaManual`: las que registran los agentes a mano. Tabla simple.

export interface LlamadaMotor {
  id: string;
  campanaId: string;
  campanaNombre: string;
  pacienteId: string;
  crmId: string;
  telefono: string;
  intento: number; // número de intento en que se resolvió
  fecha: string; // ISO
  estadoLlamada: EstadoLlamada; // completada / sin_respuesta / fallida
  resultado: ResultadoEntrega;
  motivoNoConfirmada: MotivoNoConfirmada | null;
  palabraClave: string | null;
  duracionSegundos: number | null;
  grabacionUrl: string | null;
  transcripcion: string | null;
  idLlamadaExterno: string | null; // id del proveedor de voz
  // Qué pasó en ESTA llamada ("No contestaron.", "Buzón de voz"…).
  detalle: string | null;
}

export interface LlamadaManual {
  id: string;
  crmId: string;
  campanaId: string | null;
  // Paciente dentro de la campaña. El crmId puede repetirse entre pacientes
  // distintos, así que el historial de una campaña se filtra por este id.
  pacienteId: string | null;
  agente: string; // quién la registró
  fecha: string; // ISO
  telefono: string;
  resultado: ResultadoEntrega;
  motivoNoConfirmada: MotivoNoConfirmada | null;
  palabraClave: string | null;
  duracionSegundos: number | null;
  grabacionUrl: string | null;
  notas: string;
}

// --- Paciente dentro de una campaña ----------------------------------

export interface Paciente {
  id: string;
  crmId: string;
  nombre: string;
  telefonoPrincipal: string;
  telefono2: string;
  telefono3: string;
  // Todas las columnas del archivo, tal cual. Variables del flujo de llamada.
  variables: Record<string, string>;
  // Fecha límite en ISO (YYYY-MM-DD), de la columna que marca
  // config/variables-retell.ts. Si ya pasó, no se le llama.
  fechaLimite: string | null;

  // Resultado de la gestión telefónica
  estadoLlamada: EstadoLlamada;
  resultadoEntrega: ResultadoEntrega;
  intentos: number;
  ultimoIntento: string | null; // ISO
  // Cuándo le toca el siguiente intento. null = ya no hay más.
  proximoIntento: string | null; // ISO
  requiereReintento: boolean;

  // Detalle capturado en la llamada
  motivoNoConfirmada: MotivoNoConfirmada | null;
  palabraClave: string | null; // por qué requiere a una persona
  notas: string | null;

  // Seguimiento manual del agente
  estadoSeguimiento: EstadoSeguimiento;
  seguimiento: NotaSeguimiento[]; // bitácora, más reciente al final

  // Metadatos de la llamada
  duracionSegundos: number | null;
  transcripcion: string | null;
  idLlamada: string | null;
}

export type EstadoCampana =
  | "borrador"
  | "en_espera" // lanzada, esperando turno en la cola
  | "en_progreso"
  | "pausada" // no sale ninguna llamada nueva; las que estaban en curso terminan
  | "completada"
  | "cancelada"; // se canceló estando pausada: lo pendiente no se llama

export const ESTADO_CAMPANA_LABEL: Record<EstadoCampana, string> = {
  borrador: "Borrador",
  en_espera: "En espera",
  en_progreso: "En progreso",
  pausada: "Pausada",
  completada: "Completada",
  cancelada: "Cancelada",
};

// Bitácora de la campaña: quién la pausó, la reanudó o la canceló.
export interface EventoCampana {
  accion: "pausar" | "reanudar" | "cancelar";
  quien: string;
  fecha: string; // ISO
}

// Cada tipo de campaña (flujo) usa su agente en Retell, con su propio guion
// y su propio análisis. Se definen en config/flujo.ts (FLUJOS).
export type TipoCampana = keyof typeof FLUJOS;

const deFlujos = (campo: "etiqueta" | "titulo" | "descripcion") =>
  Object.fromEntries(Object.entries(FLUJOS).map(([k, v]) => [k, v[campo]])) as Record<TipoCampana, string>;

export const TIPO_CAMPANA_LABEL = deFlujos("etiqueta");
// Nombre del flujo, para titular la campaña.
export const TIPO_CAMPANA_TITULO = deFlujos("titulo");
export const TIPO_CAMPANA_DESCRIPCION = deFlujos("descripcion");
export const TIPO_CAMPANA_OPCIONES = Object.keys(FLUJOS) as TipoCampana[];

export interface Campana {
  id: string;
  nombre: string;
  tipo: TipoCampana;
  descripcion: string;
  creadaPor: string;
  creadaEn: string; // ISO
  estado: EstadoCampana;
  archivoOrigen: string;
  columnas: string[]; // orden original de columnas del archivo
  historial: EventoCampana[];
  pacientes: Paciente[];
}

// Fila cruda proveniente del archivo, antes de mapear columnas.
export interface FilaExcel {
  [columna: string]: string;
}

