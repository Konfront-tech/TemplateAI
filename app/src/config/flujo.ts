// ============================================================
// CONFIGURACIÓN DEL FLUJO DE LLAMADAS
// ============================================================
//
// Lo que cada cliente define sobre sus llamadas. Se edita aquí; el resto de
// la app lo toma de este archivo. Cómo decide la app el resultado de cada
// llamada (las reglas del guion) va aparte, en lib/flujos/.

// --- 1. Los flujos (tipos de campaña) -----------------------------------
//
// Un flujo por cada agente de voz en Retell. `variableAgente` es la variable
// del .env con el ID de su agente. Para agregar un flujo: una entrada aquí,
// su variable en el .env y su clasificación en lib/flujos/index.ts.

export const FLUJOS = {
  entrega: {
    etiqueta: "Entrega",
    titulo: "Confirmación de entrega", // nombre por omisión de una campaña nueva
    descripcion: "Confirma la entrega: fecha y horario.",
    variableAgente: "RETELL_AGENT_ID",
  },
  // La demo de la landing (/demo): Kai llama a quien llenó el formulario.
  demo: {
    etiqueta: "Demo",
    titulo: "Demo",
    descripcion: "Llamada de demostración pedida desde la landing.",
    variableAgente: "RETELL_AGENT_ID_DEMO",
  },
  // La misma demo con voz de mujer (en la landing se elige la voz).
  demo_mujer: {
    etiqueta: "Demo (voz de mujer)",
    titulo: "Demo",
    descripcion: "Llamada de demostración pedida desde la landing, con voz de mujer.",
    variableAgente: "RETELL_AGENT_ID_DEMO_MUJER",
  },
} as const;

// --- 2. Cómo se muestra cada resultado ----------------------------------
//
// Los resultados son fijos (los usa el núcleo); aquí solo se cambia cómo se
// llaman en pantalla, en el Excel y en los reportes.

export const ETIQUETAS_RESULTADO = {
  confirmada: "Confirmada",
  no_confirmada: "No confirmada",
  requiere_humano: "Requiere atención",
  sin_definir: "Sin definir",
} as const;

// --- 3. Motivos de "no confirmada" --------------------------------------
//
// Los del flujo se pueden cambiar, quitar o agregar: el identificador es el
// que manda la clasificación (o el campo `motivo` del análisis de Retell).
// Los marcados "del núcleo" los usa la app y NO se quitan (sí se puede
// cambiar su etiqueta). `color` es la clase de Tailwind de su punto en
// gráficas y tablas.

export const MOTIVOS = {
  // Del flujo de Entrega
  no_disponible: { etiqueta: "No disponible", color: "bg-violet-500" },
  horario: { etiqueta: "Horario", color: "bg-indigo-500" },
  documentacion: { etiqueta: "Documentación", color: "bg-sky-500" },
  no_quiso_confirmar: { etiqueta: "Sin motivo declarado", color: "bg-rose-400" },
  // De la demo
  no_le_interesa: { etiqueta: "No le interesa", color: "bg-slate-500" },
  ya_tiene_solucion: { etiqueta: "Ya tiene una solución", color: "bg-teal-500" },
  no_aplica: { etiqueta: "No le sirve a su empresa", color: "bg-cyan-600" },
  // Del núcleo
  colgo: { etiqueta: "Se cortó la llamada", color: "bg-amber-400" },
  numero_equivocado: { etiqueta: "Número equivocado", color: "bg-fuchsia-500" },
  no_reconoce: { etiqueta: "No reconoce la llamada", color: "bg-pink-400" },
  otro: { etiqueta: "Otro", color: "bg-stone-400" },
} as const;

// --- 4. Reintentos --------------------------------------------------------
//
// Espera, en minutos, después de cada intento sin contacto. El número de
// intentos es el largo de la lista más uno (aquí, 9). Los intentos rotan
// entre los teléfonos válidos del contacto. Por omisión: dentro de una ronda
// de tres se cambia de teléfono a los 10 minutos; entre rondas, una hora.

// Rama demo: la instancia solo hace demos, así que un solo reintento a los
// 5 minutos (dos intentos en total). En la plantilla: [10, 10, 60, 10, 10, 60, 10, 10].
export const ESPERAS_ENTRE_INTENTOS_MIN = [5];

// --- 5. Qué pasa a seguimiento humano ------------------------------------
//
// Cuando la llamada termina así, el contacto queda "En seguimiento" para que
// una persona lo atienda.

export const PASA_A_SEGUIMIENTO = {
  noConfirmada: true,
  requiereHumano: true,
  sinRespuesta: true, // se agotaron los intentos sin hablar con nadie
};
