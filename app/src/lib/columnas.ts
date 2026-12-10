// Reconocer una columna de un archivo por su encabezado, sin importar
// mayúsculas, acentos ni signos. Lo usan las variables de Retell
// (config/variables-retell.ts) y los campos del contacto
// (config/contactos.ts).

const normalizar = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();

// ¿Alguna palabra del encabezado empieza con alguna de estas? ("HORARIO
// ESTIMADO" con "hora", "Dirección" con "direccion").
export function coincideColumna(encabezado: string, palabras: readonly string[]): boolean {
  const ws = normalizar(encabezado).split(/[^a-z0-9ñ]+/).filter(Boolean);
  return palabras.some((k) => ws.some((w) => w.startsWith(normalizar(k))));
}

// Los valores no vacíos de las columnas que coinciden, en orden.
export function valoresDeColumnas(fila: Record<string, string>, palabras: readonly string[]): string[] {
  return Object.entries(fila)
    .filter(([k, v]) => coincideColumna(k, palabras) && String(v ?? "").trim())
    .map(([, v]) => String(v).trim());
}
