// Clasificación genérica: el agente de Retell extrae el contrato directo en su
// análisis post-llamada, y aquí solo se lee. Es el punto de partida para un
// flujo nuevo: si el guion es sencillo, no hace falta escribir código.
//
// Campos que el análisis post-llamada del agente debe definir:
//   resultado               confirmada | no_confirmada | requiere_humano | sin_contacto
//   motivo                  por qué no se confirmó (uno de los motivos del flujo)
//   reintentar              sí/no: si se le vuelve a llamar
//   numero_equivocado       sí/no; numero_equivocado_frase: lo que dijo
//   requiere_humano         sí/no; requiere_humano_motivo: por qué
//   fecha_reprogramada      si pidió otra fecha u horario
//
// Si el análisis no trae `resultado`, la llamada cuenta como sin contacto y se
// reintenta: es más seguro volver a llamar que dar por buena una llamada que
// no se entendió. Ojo: el modelo que llena el análisis se puede equivocar;
// las descripciones de cada campo en Retell deben ser estrictas, y lo que
// mueve la operación (confirmar) conviene respaldarlo con una regla propia,
// como hace lib/flujos/entrega.ts.

import type { Clasificacion, Llamada } from "./tipos";
import { esUno, texto } from "./transcripcion";

export function clasificarPorAnalisis(ll: Llamada): Clasificacion {
  const a = ll.analisis;
  const fechaReprogramada = texto(a.fecha_reprogramada) || null;

  if (esUno(a.requiere_humano)) {
    return { resultado: "requiere_humano", porque: texto(a.requiere_humano_motivo) || null };
  }
  if (esUno(a.numero_equivocado)) {
    return {
      resultado: "no_confirmada",
      datoIncorrecto: {
        tipo: "numero_equivocado",
        frase: texto(a.numero_equivocado_frase) || "(según el análisis de la llamada)",
      },
    };
  }
  switch (texto(a.resultado).toLowerCase()) {
    case "confirmada":
      return { resultado: "confirmada", fechaReprogramada };
    case "no_confirmada":
      return {
        resultado: "no_confirmada",
        motivo: texto(a.motivo) || "otro",
        reintentar: "reintentar" in a ? esUno(a.reintentar) : undefined,
        fechaReprogramada,
      };
    case "requiere_humano":
      return { resultado: "requiere_humano", porque: texto(a.requiere_humano_motivo) || null };
    default:
      return { resultado: "sin_contacto", detalle: "El análisis de la llamada no trajo un resultado." };
  }
}
