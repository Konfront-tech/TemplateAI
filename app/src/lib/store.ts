"use client";

import { useEffect } from "react";
import { create } from "zustand";
import {
  ESTADO_LLAMADA_LABEL,
  ESTADO_SEGUIMIENTO_LABEL,
  RESULTADO_ENTREGA_LABEL,
  type Campana,
  type EstadoSeguimiento,
  type LlamadaManual,
  type MotivoNoConfirmada,
  type Paciente,
  type PacienteMaestro,
  type ResultadoEntrega,
  type TipoCampana,
} from "./types";
import type { AltaPaciente, RevisionAlta } from "./pacientes-alta";
import { fetchApi } from "@/lib/api";

// El estado vive en Supabase, no en el navegador. Este store es una copia
// para pintar la interfaz: se hidrata al abrir la app y se refresca después
// de cada cambio. Cerrar la pestaña ya no pierde nada.

// --- helpers ---------------------------------------------------------

// Cuánto se espera una respuesta antes de avisar. Sin límite, con la base
// saturada (27-nov-2026) la pantalla se quedaba en gris para siempre.
const TIEMPO_MAXIMO_MS = 25_000;

export const MENSAJE_SIN_RESPUESTA =
  "La base de datos no responde. Reintentando en unos segundos…";

export async function pedir<T>(url: string, init?: RequestInit): Promise<T> {
  let r: Response;
  try {
    r = await fetchApi(url, {
      cache: "no-store",
      headers: init?.body ? { "Content-Type": "application/json" } : undefined,
      signal: AbortSignal.timeout(TIEMPO_MAXIMO_MS),
      ...init,
    });
  } catch (e) {
    const nombre = e instanceof Error ? e.name : "";
    if (nombre === "TimeoutError" || nombre === "AbortError") {
      throw new Error(MENSAJE_SIN_RESPUESTA);
    }
    throw new Error("No hay conexión con el servidor. Revisa tu internet.");
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    // 500 del servidor por la base, o 502/503/504 del proxy: es la base o el
    // servidor, no algo que la persona hizo mal.
    if (r.status >= 500) {
      throw new Error(
        d?.error ? `La base de datos no respondió bien: ${d.error}` : MENSAJE_SIN_RESPUESTA,
      );
    }
    throw new Error(d?.error ?? `Error ${r.status}`);
  }
  return d as T;
}

// Marca de "hasta dónde ya tengo": la manda el servidor con cada carga.
interface Marca {
  pacientes: string | null;
  notas: string | null;
}

type CambioEstatus = Partial<
  Pick<
    Paciente,
    | "estadoLlamada"
    | "resultadoEntrega"
    | "estadoSeguimiento"
    | "requiereReintento"
    | "motivoNoConfirmada"
    | "palabraClave"
    | "notas"
  >
>;

// Resumen legible de lo que cambió, para la bitácora.
function describirCambios(anterior: Paciente, c: CambioEstatus): string {
  const p: string[] = [];
  if (c.estadoLlamada != null && c.estadoLlamada !== anterior.estadoLlamada)
    p.push(
      `Llamada: ${ESTADO_LLAMADA_LABEL[anterior.estadoLlamada]} → ${ESTADO_LLAMADA_LABEL[c.estadoLlamada]}`,
    );
  if (
    c.resultadoEntrega != null &&
    c.resultadoEntrega !== anterior.resultadoEntrega
  )
    p.push(
      `Resultado: ${RESULTADO_ENTREGA_LABEL[anterior.resultadoEntrega]} → ${RESULTADO_ENTREGA_LABEL[c.resultadoEntrega]}`,
    );
  if (
    c.estadoSeguimiento != null &&
    c.estadoSeguimiento !== anterior.estadoSeguimiento
  )
    p.push(
      `Seguimiento: ${ESTADO_SEGUIMIENTO_LABEL[anterior.estadoSeguimiento]} → ${ESTADO_SEGUIMIENTO_LABEL[c.estadoSeguimiento]}`,
    );
  return p.join(" · ");
}

// --- lo que la interfaz manda al crear una campaña -------------------

interface CrearCampanaInput {
  nombre: string;
  tipo: TipoCampana;
  descripcion: string;
  creadaPor: string;
  archivoOrigen: string;
  columnas: string[];
  // Una por fila del archivo, ya cruzada con la base de pacientes: `crmId`
  // es el del paciente dado de alta que corresponde a esa fila.
  pacientes: PacienteDeArchivo[];
  lanzar: boolean;
}

export interface PacienteDeArchivo {
  crmId: string;
  nombre: string;
  telefonoPrincipal: string;
  telefono2: string;
  telefono3: string;
  variables: Record<string, string>;
}

interface RegistrarLlamadaInput {
  campanaId: string | null;
  crmId: string;
  agente: string;
  telefono: string;
  resultado: ResultadoEntrega;
  motivoNoConfirmada: MotivoNoConfirmada | null;
  palabraClave: string | null;
  duracionSegundos: number | null;
  notas: string;
}

export interface ResultadoAlta {
  creados: number;
  resultados: (RevisionAlta & { creado: boolean; descartados: string[] })[];
}

export interface EdicionPaciente {
  crmId: string;
  nombre?: string;
  telefonoPrincipal?: string;
  telefono2?: string;
  telefono3?: string;
  // Campos de config/contactos.ts, por clave.
  datos?: Record<string, string>;
  // Confirma que, aunque el nombre se parece al de otro, es otra persona.
  distinto?: boolean;
}

interface JiviState {
  campanas: Campana[];
  pacientesMaestro: Record<string, PacienteMaestro>;
  llamadasManuales: LlamadaManual[];

  cargando: boolean;
  cargado: boolean;
  // Error de la carga inicial o del refresco. Lo muestra un aviso arriba de
  // todas las pantallas (AvisoConexion en app-shell).
  error: string | null;
  marca: Marca;
  sincronizando: boolean;

  // Trae todo desde el servidor. Se llama una vez al abrir la app.
  cargar: () => Promise<void>;
  // Trae solo lo que cambió desde la última vez (pacientes y estados de
  // campaña). Es lo que repiten las pantallas mientras hay campañas activas.
  sincronizar: () => Promise<void>;
  recargarCampana: (id: string) => Promise<void>;

  // Base de pacientes. Cada una devuelve lo que contestó el servidor y deja
  // la base actualizada en memoria.
  crearPacientes: (pacientes: AltaPaciente[]) => Promise<ResultadoAlta>;
  editarPaciente: (cambios: EdicionPaciente) => Promise<void>;
  eliminarPaciente: (crmId: string) => Promise<void>;

  crearCampana: (input: CrearCampanaInput) => Promise<string>;
  eliminarCampana: (id: string) => Promise<void>;
  // Pausar, reanudar o cancelar. Regresa el error si no se pudo.
  cambiarEstadoCampana: (
    id: string,
    accion: "pausar" | "reanudar" | "cancelar",
    quien: string,
  ) => Promise<string | null>;

  reencolar: (campanaId: string, pacienteIds: string[]) => Promise<void>;
  registrarCambioEstatus: (
    campanaId: string,
    pacienteId: string,
    cambios: CambioEstatus,
    autor: string,
  ) => Promise<void>;
  setEstadoSeguimiento: (
    campanaId: string,
    pacienteIds: string[],
    estado: EstadoSeguimiento,
    autor: string,
  ) => Promise<void>;
  agregarNota: (
    campanaId: string,
    pacienteId: string,
    autor: string,
    texto: string,
  ) => Promise<void>;
  // Regresa si la llamada cambió el estatus del paciente (no lo cambia si ya
  // tiene una llamada más reciente).
  registrarLlamada: (input: RegistrarLlamadaInput) => Promise<boolean>;
}

interface Datos {
  campanas: Campana[];
  llamadasManuales: LlamadaManual[];
  pacientesMaestro: Record<string, PacienteMaestro>;
  marca: Marca;
}

interface Cambios {
  campanas: Campana[];
  pacientes: Record<string, Paciente[]>;
  marca: Marca;
}

// Junta lo que cambió con lo que ya se tenía. Las campañas llegan sin
// pacientes: se conservan los de antes y se reemplazan o agregan los que
// cambiaron. Una campaña que ya no viene se borró.
function aplicarCambios(previas: Campana[], c: Cambios): Campana[] {
  const porId = new Map(previas.map((x) => [x.id, x]));
  return c.campanas.map((nueva) => {
    const antes = porId.get(nueva.id)?.pacientes ?? [];
    const cambiados = c.pacientes[nueva.id] ?? [];
    if (!cambiados.length) return { ...nueva, pacientes: antes };
    const nuevos = new Map(cambiados.map((p) => [p.id, p]));
    const pacientes = antes.map((p) => nuevos.get(p.id) ?? p);
    const yaEstaban = new Set(antes.map((p) => p.id));
    for (const p of cambiados) if (!yaEstaban.has(p.id)) pacientes.push(p);
    return { ...nueva, pacientes };
  });
}

export const useJivi = create<JiviState>()((set, get) => ({
  campanas: [],
  pacientesMaestro: {},
  llamadasManuales: [],
  cargando: false,
  cargado: false,
  error: null,
  marca: { pacientes: null, notas: null },
  sincronizando: false,

  cargar: async () => {
    // Una carga a la vez: el refresco automático no debe encimarse con la
    // anterior si la base va lenta.
    if (get().cargando) return;
    set({ cargando: true, error: null });
    try {
      const d = await pedir<Datos>("/api/datos");
      set({
        campanas: d.campanas ?? [],
        llamadasManuales: d.llamadasManuales ?? [],
        pacientesMaestro: d.pacientesMaestro ?? {},
        marca: d.marca ?? { pacientes: null, notas: null },
        cargando: false,
        cargado: true,
      });
    } catch (e) {
      // `cargado` se queda en falso: no hay datos que mostrar, y la pantalla
      // no debe decir "no hay campañas". El aviso de arriba dice qué pasó y
      // reintenta solo.
      set({
        cargando: false,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  },

  sincronizar: async () => {
    const { cargado, cargando, sincronizando, marca } = get();
    // Sin carga inicial no hay sobre qué aplicar cambios: se reintenta esa.
    if (!cargado) {
      if (!cargando) await get().cargar();
      return;
    }
    if (sincronizando) return; // nunca dos a la vez
    set({ sincronizando: true });
    try {
      const q = new URLSearchParams();
      if (marca.pacientes) q.set("pacientes", marca.pacientes);
      if (marca.notas) q.set("notas", marca.notas);
      const c = await pedir<Cambios>(`/api/cambios?${q}`);
      set({
        campanas: aplicarCambios(get().campanas, c),
        marca: c.marca ?? marca,
        error: null,
        sincronizando: false,
      });
    } catch (e) {
      set({
        sincronizando: false,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  },

  // Después de un cambio solo se vuelve a traer la campaña afectada, no
  // todas: con varias campañas de cientos de pacientes se notaría.
  recargarCampana: async (id) => {
    try {
      const { campana } = await pedir<{ campana: Campana }>(
        `/api/campanas/${id}`,
      );
      if (!campana) return;
      set({
        campanas: get().campanas.map((c) => (c.id === id ? campana : c)),
      });
    } catch {
      /* si falla, el siguiente refresco lo corrige */
    }
  },

  crearPacientes: async (pacientes) => {
    const r = await pedir<ResultadoAlta & { pacientes: Record<string, PacienteMaestro> }>(
      "/api/pacientes",
      { method: "POST", body: JSON.stringify({ pacientes }) },
    );
    set({ pacientesMaestro: r.pacientes ?? get().pacientesMaestro });
    return { creados: r.creados, resultados: r.resultados };
  },

  editarPaciente: async (cambios) => {
    const r = await pedir<{ pacientes: Record<string, PacienteMaestro> }>(
      "/api/pacientes",
      { method: "PATCH", body: JSON.stringify(cambios) },
    );
    set({ pacientesMaestro: r.pacientes ?? get().pacientesMaestro });
  },

  eliminarPaciente: async (crmId) => {
    const r = await pedir<{ pacientes: Record<string, PacienteMaestro> }>(
      `/api/pacientes?crmId=${encodeURIComponent(crmId)}`,
      { method: "DELETE" },
    );
    set({ pacientesMaestro: r.pacientes ?? get().pacientesMaestro });
  },

  crearCampana: async (input) => {
    const { campana } = await pedir<{ campana: Campana }>("/api/campanas", {
      method: "POST",
      body: JSON.stringify({
        nombre: input.nombre,
        tipo: input.tipo,
        descripcion: input.descripcion,
        creadaPor: input.creadaPor,
        archivoOrigen: input.archivoOrigen,
        columnas: input.columnas,
        lanzar: input.lanzar,
        pacientes: input.pacientes,
      }),
    });
    set({ campanas: [campana, ...get().campanas] });
    // La campaña acaba de actualizar teléfonos y demás datos de
    // sus pacientes: se vuelve a leer la base para que la pantalla de
    // Pacientes no muestre lo de antes.
    try {
      const { pacientes } = await pedir<{ pacientes: Record<string, PacienteMaestro> }>(
        "/api/pacientes",
      );
      set({ pacientesMaestro: pacientes ?? get().pacientesMaestro });
    } catch {
      /* si falla, la próxima carga completa lo corrige */
    }
    return campana.id;
  },

  cambiarEstadoCampana: async (id, accion, quien) => {
    const r = await fetchApi(`/api/campanas/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accion, quien }),
    });
    const d = await r.json().catch(() => ({}));
    await get().recargarCampana(id);
    return r.ok ? null : (d?.error ?? `Error ${r.status}`);
  },

  eliminarCampana: async (id) => {
    await pedir(`/api/campanas/${id}`, { method: "DELETE" });
    set({ campanas: get().campanas.filter((c) => c.id !== id) });
  },

  reencolar: async (campanaId, pacienteIds) => {
    await pedir(`/api/campanas/${campanaId}/pacientes`, {
      method: "PATCH",
      body: JSON.stringify({ accion: "reencolar", pacienteIds }),
    });
    await get().recargarCampana(campanaId);
  },

  registrarCambioEstatus: async (campanaId, pacienteId, cambios, autor) => {
    const paciente = get()
      .campanas.find((c) => c.id === campanaId)
      ?.pacientes.find((p) => p.id === pacienteId);
    const nota = paciente ? describirCambios(paciente, cambios) : "";

    await pedir(`/api/campanas/${campanaId}/pacientes`, {
      method: "PATCH",
      body: JSON.stringify({
        accion: "cambios",
        pacienteIds: [pacienteId],
        cambios,
        nota: nota || undefined,
        autor,
      }),
    });
    await get().recargarCampana(campanaId);
  },

  setEstadoSeguimiento: async (campanaId, pacienteIds, estado, autor) => {
    const campana = get().campanas.find((c) => c.id === campanaId);
    const objetivo = new Set(pacienteIds);
    // Solo los que de verdad cambian: marcar 40 pacientes con el estado que
    // ya tenían llenaría la bitácora de ruido.
    const cambian = (campana?.pacientes ?? [])
      .filter((p) => objetivo.has(p.id) && p.estadoSeguimiento !== estado)
      .map((p) => p.id);
    if (cambian.length === 0) return;

    await pedir(`/api/campanas/${campanaId}/pacientes`, {
      method: "PATCH",
      body: JSON.stringify({
        accion: "seguimiento",
        pacienteIds: cambian,
        estadoSeguimiento: estado,
        nota: `Seguimiento: ${ESTADO_SEGUIMIENTO_LABEL[estado]}`,
        autor,
      }),
    });
    await get().recargarCampana(campanaId);
  },

  agregarNota: async (campanaId, pacienteId, autor, texto) => {
    if (!texto.trim()) return;
    await pedir(`/api/campanas/${campanaId}/notas`, {
      method: "POST",
      body: JSON.stringify({ pacienteId, autor, texto }),
    });
    await get().recargarCampana(campanaId);
  },

  registrarLlamada: async (input) => {
    // El servidor guarda la llamada y actualiza al paciente en una sola
    // operación (ver registrarLlamadaManual en lib/motor-db.ts).
    const { aplicado } = await pedir<{ aplicado: boolean }>(
      "/api/llamadas-manuales",
      {
        method: "POST",
        body: JSON.stringify({
          campanaId: input.campanaId,
          crmId: input.crmId,
          agente: input.agente,
          telefono: input.telefono,
          resultado: input.resultado,
          motivoNoConfirmada: input.motivoNoConfirmada,
          palabraClave: input.palabraClave,
          duracionSegundos: input.duracionSegundos,
          notas: input.notas,
        }),
      },
    );
    if (input.campanaId) await get().recargarCampana(input.campanaId);

    // La lista de llamadas manuales (Dashboard). La ficha vuelve a pedir su
    // propio historial.
    try {
      const d = await pedir<{ llamadasManuales: LlamadaManual[] }>("/api/llamadas-manuales");
      set({ llamadasManuales: d.llamadasManuales ?? [] });
    } catch {
      /* si falla, la próxima carga lo corrige */
    }
    return aplicado;
  },
}));

// Hidrata el store la primera vez que se abre cualquier pantalla.
export function useDatosJivi() {
  const cargado = useJivi((s) => s.cargado);
  const cargando = useJivi((s) => s.cargando);
  const error = useJivi((s) => s.error);

  useEffect(() => {
    const { cargado, cargando, cargar } = useJivi.getState();
    if (!cargado && !cargando) void cargar();
  }, []);

  return {
    cargado,
    cargando,
    error,
    // Refresco ligero: solo lo que cambió (o la carga inicial si no la hay).
    recargar: () => useJivi.getState().sincronizar(),
  };
}

// Alias de compatibilidad.
export const useCampanas = useJivi;
export type { CambioEstatus };
