// Horario permitido para marcar — SOLO servidor.
//
// Nunca se le llama a un paciente fuera de la ventana configurada. Si a un
// intento le toca fuera de horario, se recorre al inicio de la siguiente
// ventana: no se pierde el intento ni se adelanta el siguiente.
//
// POR OMISIÓN NO HAY RESTRICCIÓN: se marca a cualquier hora. Quién lanza la
// campaña decide cuándo es apropiado llamar. Si algún día se quiere acotar,
// se define MOTOR_HORARIO con el formato "HH:MM-HH:MM/dias", donde los días
// son números de 0 (domingo) a 6 (sábado):
//   "09:00-20:00/1,2,3,4,5,6"   lunes a sábado de 9 a 20
//   "10:00-18:00/1,2,3,4,5"     lunes a viernes de 10 a 18
//
// Las horas son de Ciudad de México, que es donde están los pacientes, sin
// importar en qué zona corra el servidor.

export const ZONA = "America/Mexico_City";

// La fecha de hoy en Ciudad de México, como "AAAA-MM-DD". La de UTC cambia
// de día a las 18:00 de aquí: con ella, una entrega de hoy se daba por
// vencida a media tarde y se dejaba de llamar al paciente.
export function hoyEnMexico(fecha = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: ZONA,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(fecha);
}

export interface Horario {
  inicioMin: number; // minutos desde medianoche
  finMin: number;
  dias: Set<number>; // 0=domingo … 6=sábado
}

// null = sin restricción de horario.
export function leerHorario(raw = process.env.MOTOR_HORARIO): Horario | null {
  const s = (raw ?? "").trim();
  if (!s) return null;

  const m = s.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\/([\d,]+)$/);
  if (!m) return null;

  const inicioMin = Number(m[1]) * 60 + Number(m[2]);
  const finMin = Number(m[3]) * 60 + Number(m[4]);
  const dias = new Set(
    m[5]
      .split(",")
      .map((d) => Number(d.trim()))
      .filter((d) => d >= 0 && d <= 6),
  );
  // Un horario mal escrito no debe detener las llamadas en silencio.
  if (finMin <= inicioMin || dias.size === 0) return null;
  return { inicioMin, finMin, dias };
}

// Día de la semana y minuto del día de una fecha, en hora de México.
// Se usa Intl para no depender de la zona horaria del servidor.
function enMexico(fecha: Date): { dia: number; minuto: number } {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: ZONA,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(fecha);

  const valor = (t: string) => partes.find((p) => p.type === t)?.value ?? "";
  const DIAS: Record<string, number> = {
    Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
  };
  const hora = Number(valor("hour")) % 24;
  return {
    dia: DIAS[valor("weekday")] ?? 0,
    minuto: hora * 60 + Number(valor("minute")),
  };
}

export function dentroDeHorario(
  fecha: Date,
  h = leerHorario(),
): boolean {
  if (!h) return true; // sin restricción configurada
  const { dia, minuto } = enMexico(fecha);
  return h.dias.has(dia) && minuto >= h.inicioMin && minuto < h.finMin;
}

// Devuelve la misma fecha si ya está dentro del horario, o el inicio de la
// siguiente ventana permitida. Avanza minuto a minuto en saltos grandes para
// no depender de aritmética de zonas horarias, que es donde se cuelan los
// errores de horario de verano.
export function siguienteHoraPermitida(
  fecha: Date,
  h = leerHorario(),
): Date {
  if (!h || dentroDeHorario(fecha, h)) return fecha;

  const cursor = new Date(fecha.getTime());
  // Como mucho una semana por delante; si en 7 días no cabe, el horario
  // está mal configurado y es mejor devolver algo que ciclar para siempre.
  const limite = fecha.getTime() + 7 * 24 * 60 * 60 * 1000;

  while (cursor.getTime() < limite) {
    const { dia, minuto } = enMexico(cursor);
    if (!h.dias.has(dia)) {
      // Día no permitido: saltar al siguiente día a las 00:00 de México.
      cursor.setTime(cursor.getTime() + (24 * 60 - minuto) * 60 * 1000);
      continue;
    }
    if (minuto < h.inicioMin) {
      cursor.setTime(cursor.getTime() + (h.inicioMin - minuto) * 60 * 1000);
      return cursor;
    }
    // Ya pasó la ventana de hoy: al día siguiente.
    cursor.setTime(cursor.getTime() + (24 * 60 - minuto) * 60 * 1000);
  }
  return cursor;
}

// Para mostrarlo en la interfaz y en los logs.
export function describirHorario(h = leerHorario()): string {
  if (!h) return "sin restricción de horario";
  const hhmm = (min: number) =>
    `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
  const NOMBRES = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];
  const dias = [...h.dias].sort().map((d) => NOMBRES[d]).join(", ");
  return `${hhmm(h.inicioMin)} a ${hhmm(h.finMin)} · ${dias} (hora de CDMX)`;
}
