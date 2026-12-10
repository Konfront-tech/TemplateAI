// ============================================================
// CAMPOS DEL CONTACTO
// ============================================================
//
// Además del ID, el nombre y los tres teléfonos (fijos), cada contacto puede
// guardar los campos que necesite el cliente. Se guardan en la base como JSON
// (contactos.datos), así que agregar o quitar uno no toca la base.
//
// Cada campo:
//   clave          — nombre en contactos.datos (sin espacios ni acentos)
//   etiqueta       — cómo se ve en pantalla, en el Excel y en el formulario
//   columnas       — palabras con las que se reconoce su columna en los
//                    archivos (alta de contactos y archivo de la campaña)
//   vacioEsValido  — un "N/A" es una respuesta normal: queda vacío sin avisar
//   agrupaMetricas — las métricas se desglosan por este campo ("Por
//                    sucursal"). Solo uno; si ninguno, no hay desglose.
//   completaCampana — si la fila del archivo de la campaña no lo trae, se
//                    toma el del contacto (para que lo diga el agente o para
//                    agrupar las métricas).
//
// Los datos que trae el archivo de una campaña se guardan de vuelta en el
// contacto (son lo más reciente), solo si son válidos.

export interface CampoContacto {
  clave: string;
  etiqueta: string;
  columnas: string[];
  vacioEsValido?: boolean;
  agrupaMetricas?: boolean;
  completaCampana?: boolean;
}

// Ejemplo. Cambiar por los campos de cada cliente.
export const CAMPOS_CONTACTO: CampoContacto[] = [
  { clave: "sucursal", etiqueta: "Sucursal", columnas: ["sucursal"], agrupaMetricas: true, completaCampana: true },
  { clave: "domicilio", etiqueta: "Domicilio", columnas: ["domicilio", "direccion"] },
  { clave: "referencia", etiqueta: "Referencia", columnas: ["referencia"], vacioEsValido: true },
];
