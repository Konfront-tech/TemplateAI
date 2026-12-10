export function formatFecha(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleDateString("es-MX", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatFechaHora(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("es-MX", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDuracion(segundos: number | null): string {
  if (segundos == null) return "—";
  const m = Math.floor(segundos / 60);
  const s = segundos % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function formatTelefono(tel: string): string {
  const d = tel.replace(/\D/g, "");
  if (d.length === 10) return `${d.slice(0, 2)} ${d.slice(2, 6)} ${d.slice(6)}`;
  return tel;
}

export function porcentaje(parte: number, total: number): string {
  if (total === 0) return "0%";
  return `${Math.round((parte / total) * 100)}%`;
}

// Hoy en Ciudad de México como YYYY-MM-DD. Se compara contra la fecha
// límite, que también viene en ese formato.
export function hoyCDMX(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Mexico_City",
  }).format(new Date());
}

export function fechaLimiteVencida(fechaLimite: string | null): boolean {
  return !!fechaLimite && fechaLimite < hoyCDMX();
}

// ¿Existe ese día en el calendario? Sin esto, "10/13/2026" (mes primero) se
// leía como el mes 13 y pasaba la validación; la base lo rechazaba después, al
// guardar la campaña, con un error que no decía qué fila era.
function fechaReal(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate(); // último día de ese mes
}

// Una fecha del archivo (AAAA-MM-DD o DD/MM/AAAA) en ISO (YYYY-MM-DD), o null
// si no es una fecha real. Es la MISMA regla en la pantalla y en el servidor,
// para que lo que avisa la interfaz coincida con lo que hará el motor.
export function fechaISO(raw: string): string | null {
  const s = String(raw ?? "").trim();
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) {
    if (!fechaReal(+m[1], +m[2], +m[3])) return null;
    return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  }
  if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/))) {
    if (!fechaReal(+m[3], +m[2], +m[1])) return null;
    return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  }
  return null;
}

// Cuándo le toca el siguiente intento, en corto. Lo que importa al mirar una
// campaña corriendo es "falta poco" o "falta mucho", no la fecha exacta.
export function formatHoraCorta(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";

  const minutos = Math.round((d.getTime() - Date.now()) / 60000);
  if (minutos <= 0) return "ahora";
  if (minutos < 60) return `en ${minutos} min`;

  const hora = d.toLocaleTimeString("es-MX", {
    hour: "2-digit",
    minute: "2-digit",
  });
  const mismoDia = d.toDateString() === new Date().toDateString();
  if (mismoDia) return hora;
  return `${d.toLocaleDateString("es-MX", { day: "2-digit", month: "short" })} ${hora}`;
}

// Para buscar: minúsculas, sin acentos y sin espacios en las orillas
// ("Pérez" encuentra a "PEREZ").
export function sinAcentos(t: string): string {
  return t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
}
