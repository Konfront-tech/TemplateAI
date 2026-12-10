// El contrato entre cada flujo y el núcleo.
//
// El núcleo (lib/retell-calls.ts) resuelve lo que es igual en cualquier
// llamada: si sigue en curso, si nunca se conectó, si contestó un buzón. Lo
// demás lo decide el flujo con su función `clasificar`, que recibe la llamada
// y devuelve una `Clasificacion`. El motor, los reintentos y las pantallas
// solo leen la Clasificacion: no dependen de cómo esté escrito el guion.
//
// Cómo agregar un flujo: ver lib/flujos/index.ts.

/* eslint-disable @typescript-eslint/no-explicit-any */
export type Row = Record<string, any>;

// Lo que el flujo recibe de cada llamada que sí se conectó.
export interface Llamada {
  transcript: string;
  // El análisis post-llamada de Retell (custom_analysis_data): los campos que
  // define el agente de cada flujo.
  analisis: Row;
  // Las variables que extrajo el agente durante la llamada
  // (collected_dynamic_variables).
  variables: Row;
  duracionSegundos: number | null;
  // La fila completa de retell_calls, por si el flujo necesita algo más.
  fila: Row;
}

// El teléfono marcado no sirve: la persona dijo que el número está
// equivocado, o no entiende de qué se le habla. El motor lo descarta y sigue
// con otro teléfono del contacto, si tiene.
export interface DatoIncorrecto {
  tipo: "numero_equivocado" | "no_reconoce";
  frase: string;
}

// El contrato. Solo `resultado` es obligatorio; lo demás tiene un valor por
// omisión razonable (ver `aResultado` en lib/retell-calls.ts).
export interface Clasificacion {
  //   confirmada       — logró el objetivo de la llamada
  //   no_confirmada    — habló con alguien y no se logró (con `motivo`)
  //   requiere_humano  — hay que escalar a una persona (con `porque`)
  //   sin_contacto     — contestaron pero no hubo conversación útil
  resultado: "confirmada" | "no_confirmada" | "requiere_humano" | "sin_contacto";
  // Por qué no se confirmó. Uno de los motivos del flujo; si no es uno
  // conocido, cuenta como "otro".
  motivo?: string | null;
  // Si se le vuelve a llamar. Por omisión: sí en sin_contacto, no en lo demás.
  reintentar?: boolean;
  // Número equivocado o no reconoce: descarta ese teléfono.
  datoIncorrecto?: DatoIncorrecto | null;
  // Por qué requiere a una persona (una palabra o frase corta).
  porque?: string | null;
  // Si pidió otra fecha u horario.
  fechaReprogramada?: string | null;
  // Explicación para la nota del contacto.
  detalle?: string | null;
  // Si pasa a seguimiento humano. Si no viene, lo decide el resultado
  // (no confirmada o requiere humano).
  seguimiento?: boolean;
}

export interface Flujo {
  clasificar(llamada: Llamada): Clasificacion;
}
