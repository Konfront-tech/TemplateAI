// ============================================================
// VARIABLES QUE RECIBE EL AGENTE DE VOZ
// ============================================================
//
// De qué columna del archivo sale cada variable del guion de Retell
// (`{{variable}}`) y cómo se formatea para que la voz la diga bien.
//
// Siempre se mandan, sin configurar nada:
//   nombre_paciente, nombre  — el nombre como está en la base
//   nombre_hablado           — el nombre con mayúscula inicial, para que la voz
//                              no lo deletree
//   telefono, crm_id
//   y TODAS las columnas del archivo, con su encabezado tal cual.
//
// Toda variable que el guion use debe llegar siempre: si falta, Retell deja
// el `{{marcador}}` sin resolver y el modelo improvisa. Las de esta lista se
// mandan vacías si no hay columna.

import type { FLUJOS } from "./flujo";

export type Formato =
  | "texto" //            tal cual, sin espacios de más
  | "fecha" //            "lunes 5 de octubre" (acepta AAAA-MM-DD o DD/MM/AAAA)
  | "horario" //          "9 AM a 12 PM" (acepta 09:00-12:00, 9 a 12, 13-18 hrs…)
  | "numero_en_palabras"; // "veintiún" (para cantidades que se dicen antes de un sustantivo)

export interface VariableAgente {
  variable: string; // nombre en el guion: {{variable}}
  etiqueta: string; // cómo se llama el dato en pantalla ("la fecha")
  // Palabras con las que se reconoce la columna en el encabezado del archivo
  // (sin importar mayúsculas ni acentos). Gana la primera columna que tenga
  // alguna.
  columnas: string[];
  formato: Formato;
  // Sin ella la fila no se puede lanzar (la pantalla la marca en rojo).
  obligatoria: boolean;
  // Si esta fecha ya pasó, no se llama al contacto. Solo una por flujo, y
  // con formato "fecha".
  fechaLimite?: boolean;
}

export const VARIABLES_POR_FLUJO: Record<keyof typeof FLUJOS, VariableAgente[]> = {
  entrega: [
    {
      variable: "fecha_entrega",
      etiqueta: "la fecha",
      columnas: ["fecha"],
      formato: "fecha",
      obligatoria: true,
      fechaLimite: true,
    },
    {
      variable: "hora_entrega",
      etiqueta: "el horario",
      columnas: ["horario", "hora"],
      formato: "horario",
      obligatoria: true,
    },
  ],
  demo: [
    {
      variable: "empresa",
      etiqueta: "la empresa",
      columnas: ["empresa"],
      formato: "texto",
      obligatoria: true,
    },
  ],
  demo_mujer: [
    {
      variable: "empresa",
      etiqueta: "la empresa",
      columnas: ["empresa"],
      formato: "texto",
      obligatoria: true,
    },
  ],
};
