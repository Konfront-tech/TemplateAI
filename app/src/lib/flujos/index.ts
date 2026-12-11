// Los flujos registrados: cada tipo de campaña con su forma de clasificar
// las llamadas.
//
// Agregar un flujo:
//   1. Crear su agente en Retell, con el análisis post-llamada que necesite
//      (para empezar, los campos de lib/flujos/por-analisis.ts).
//   2. Agregarlo a FLUJOS en config/flujo.ts (con su variable de agente) y
//      poner esa variable en el .env.
//   3. Registrarlo aquí. Si el análisis basta: { clasificar: clasificarPorAnalisis }.
//      Si necesita reglas propias, un archivo como entrega.ts.
// No se toca la base ni el motor.

import type { TipoCampana } from "../types";
import type { Flujo } from "./tipos";
import { flujoEntrega } from "./entrega";
import { clasificarPorAnalisis } from "./por-analisis";

const FLUJOS: Record<TipoCampana, Flujo> = {
  entrega: flujoEntrega,
  demo: { clasificar: clasificarPorAnalisis },
  demo_mujer: { clasificar: clasificarPorAnalisis },
};

// Un tipo desconocido se clasifica como el primero registrado.
export function flujoDe(tipo: string | undefined): Flujo {
  return FLUJOS[tipo as TipoCampana] ?? Object.values(FLUJOS)[0];
}
