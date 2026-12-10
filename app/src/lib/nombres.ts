// Comparación de nombres de pacientes.
//
// El mismo paciente llega escrito de varias formas: con o sin acentos, con
// los apellidos antes o después del nombre ("RUIZ CARDENAS EDER ALAN" contra
// "EDER ALAN RUIZ CARDENAS") y con errores de captura ("MORALEZ" por
// "MORALES"). Esto decide qué tan parecidos son dos nombres.
//
// Se usa en dos lugares, con la misma regla:
//   - al dar de alta un paciente, para no crear un duplicado;
//   - al crear una campaña, para encontrar a qué paciente corresponde cada
//     fila del archivo (que trae el nombre, pero no el ID).

// MAYÚSCULAS, sin acentos, sin signos, con un solo espacio entre palabras.
// La Ñ se conserva: "PEÑA" y "PENA" no son el mismo apellido.
export function limpiarNombre(nombre: string): string {
  return String(nombre ?? "")
    .toUpperCase()
    .replace(/Ñ/g, "\u0001")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\u0001/g, "Ñ")
    .replace(/[^A-ZÑ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const palabras = (nombre: string) => limpiarNombre(nombre).split(" ").filter(Boolean);

// Cuántas letras hay que cambiar para pasar de una palabra a la otra.
function distancia(a: string, b: string): number {
  if (a === b) return 0;
  const fila = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = fila[0];
    fila[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const arriba = fila[j];
      fila[j] = Math.min(
        fila[j] + 1,
        fila[j - 1] + 1,
        diag + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      diag = arriba;
    }
  }
  return fila[b.length];
}

export type Parecido =
  | "igual" // el mismo nombre (pueden variar acentos y mayúsculas)
  | "orden" // las mismas palabras en otro orden
  | "casi" // una o dos letras distintas, o le falta un nombre
  | "distinto";

// Tope de letras distintas para considerar que es un error de captura.
const MAX_LETRAS = 2;

export function compararNombres(a: string, b: string): Parecido {
  const pa = palabras(a);
  const pb = palabras(b);
  if (pa.length === 0 || pb.length === 0) return "distinto";
  if (pa.join(" ") === pb.join(" ")) return "igual";
  if ([...pa].sort().join(" ") === [...pb].sort().join(" ")) return "orden";

  // Mismo número de palabras: se empareja cada una con la más parecida del
  // otro nombre y se suman las letras distintas.
  if (pa.length === pb.length) {
    const libres = [...pb];
    let total = 0;
    for (const p of pa) {
      let mejor = 0;
      let mejorDist = Infinity;
      libres.forEach((q, i) => {
        const d = distancia(p, q);
        if (d < mejorDist) {
          mejorDist = d;
          mejor = i;
        }
      });
      total += mejorDist;
      if (total > MAX_LETRAS) return "distinto";
      libres.splice(mejor, 1);
    }
    return "casi";
  }

  // A uno le falta un nombre o un apellido ("LUIS AGUIAR PALACIOS" contra
  // "LUIS HORACIO AGUIAR PALACIOS"). Solo si el corto tiene al menos tres
  // palabras y todas están en el largo: con menos, coincidirían hermanos.
  const [corto, largo] = pa.length < pb.length ? [pa, pb] : [pb, pa];
  if (largo.length - corto.length === 1 && corto.length >= 3) {
    const resto = [...largo];
    for (const p of corto) {
      const i = resto.indexOf(p);
      if (i < 0) return "distinto";
      resto.splice(i, 1);
    }
    return "casi";
  }
  return "distinto";
}

// --- buscar a un paciente por su nombre ---------------------------------

export interface ConNombre {
  crmId: string;
  nombre: string;
}

export interface Coincidencia<T extends ConNombre> {
  paciente: T;
  parecido: Exclude<Parecido, "distinto">;
}

// Índice para no comparar contra toda la base cada vez: solo se revisan los
// pacientes que comparten alguna palabra parecida.
export class IndiceNombres<T extends ConNombre> {
  private porPalabra = new Map<string, T[]>();
  private todos: T[] = [];

  constructor(pacientes: T[] = []) {
    for (const p of pacientes) this.agregar(p);
  }

  agregar(p: T) {
    this.todos.push(p);
    for (const w of new Set(palabras(p.nombre))) {
      const lista = this.porPalabra.get(w);
      if (lista) lista.push(p);
      else this.porPalabra.set(w, [p]);
    }
  }

  // Todos los pacientes cuyo nombre es igual, tiene otro orden o es casi
  // igual. Los más parecidos van primero.
  buscar(nombre: string): Coincidencia<T>[] {
    const ws = palabras(nombre);
    if (ws.length === 0) return [];

    // Candidatos: quienes comparten al menos una palabra exacta. Un nombre
    // con errores en todas sus palabras no se encuentra, y está bien: ya no
    // es "casi igual".
    const candidatos = new Set<T>();
    for (const w of new Set(ws)) for (const p of this.porPalabra.get(w) ?? []) candidatos.add(p);

    const orden = { igual: 0, orden: 1, casi: 2 } as const;
    const out: Coincidencia<T>[] = [];
    for (const p of candidatos) {
      const parecido = compararNombres(nombre, p.nombre);
      if (parecido !== "distinto") out.push({ paciente: p, parecido });
    }
    return out.sort((a, b) => orden[a.parecido] - orden[b.parecido]);
  }

  porId(crmId: string): T | undefined {
    const id = limpiarId(crmId);
    return this.todos.find((p) => limpiarId(p.crmId) === id);
  }
}

// El ID se compara sin espacios y sin importar mayúsculas.
export function limpiarId(id: string): string {
  return String(id ?? "").trim().toUpperCase();
}
