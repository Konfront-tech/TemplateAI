// Lo que comparten las rutas de la demo de la landing (app/api/demo).

// Las campañas de la landing: una por voz (config/flujo.ts).
export const TIPOS_DEMO = ["demo", "demo_mujer"];

// El nombre con el que Kai le habla después de saludar (al saludar dice el
// completo). "ana sofía pérez lópez" → "Ana Sofía"; "Ana Pérez" → "Ana".
export function primerNombre(nombre: string): string {
  const partes = nombre.split(" ").filter(Boolean);
  const elegidas = partes.length >= 4 ? partes.slice(0, 2) : partes.slice(0, 1);
  return elegidas.map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join(" ") || nombre;
}
