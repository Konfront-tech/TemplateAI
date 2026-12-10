// ============================================================
// QUÉ SE GUARDA DE CADA LLAMADA
// ============================================================
//
// grabacion      — true: el audio se copia al almacén propio (Supabase
//                  Storage, bucket `grabaciones`) y el panel lo deja
//                  escuchar y descargar.
//                  false: no se copia, no se muestra y el enlace de Retell
//                  se quita de la base al cerrar la llamada.
// transcripcion  — true: el texto de la conversación se guarda (ficha del
//                  contacto, historial y Excel).
//                  false: se usa para clasificar la llamada y después se
//                  borra de la base; no se muestra ni va en el Excel.
//
// Las cuatro combinaciones valen: las dos, solo una o ninguna. Lo que no se
// guarda se quita en cuanto la llamada se cierra (lib/almacenamiento.ts).
//
// Esto es lo que guarda la APP. Retell guarda su propia copia según la
// opción de almacenamiento del agente (docs/arquitectura.md, "Qué se guarda
// de cada llamada"): si el cliente no quiere que exista en ningún lado, hay
// que configurarlo también allá.
//
// retencionAnios — a los N años de la llamada se borra su contenido (audio y
//                  texto); se conservan resultado, motivo, duración y hora.
//                  null = nunca (apagada). Para probarla sin borrar nada:
//                  variable GRABACIONES_BORRADO_SIMULADO=1.
// borrarEnRetell — al aplicar la retención, borrar también la llamada en
//                  Retell (borra la llamada completa allá; probar antes).

export const ALMACENAMIENTO = {
  grabacion: true,
  transcripcion: true,
  retencionAnios: null as number | null,
  borrarEnRetell: false,
};
