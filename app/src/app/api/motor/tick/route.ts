// Pulso del motor. Lo llama el minutero interno, y también se puede llamar
// a mano para probar o para forzar un avance.
//
// Si MOTOR_SECRET está definido, hay que mandarlo en el header
// `x-motor-secret`. Sin eso, cualquiera con la URL podría disparar llamadas.

import { tick, maxSimultaneas, esSimulado } from "@/lib/motor";
import { ffmpegDisponible } from "@/lib/audio-mp3";
import {
  dentroDeHorario,
  describirHorario,
  siguienteHoraPermitida,
} from "@/lib/motor-horario";

export const dynamic = "force-dynamic";

function autorizado(req: Request): boolean {
  const secreto = process.env.MOTOR_SECRET;
  if (!secreto) return true;
  return req.headers.get("x-motor-secret") === secreto;
}

export async function POST(req: Request) {
  if (!autorizado(req)) {
    return Response.json({ error: "No autorizado" }, { status: 401 });
  }
  const r = await tick();
  return Response.json(r);
}

// Para ver cómo está configurado el motor sin dispararlo.
export function GET() {
  const ahora = new Date();
  const dentro = dentroDeHorario(ahora);
  return Response.json({
    simulado: esSimulado(),
    maxSimultaneas: maxSimultaneas(),
    horario: describirHorario(),
    activo: process.env.MOTOR_ACTIVO === "1",
    dentroDeHorario: dentro,
    // Cuándo se retoman las llamadas, para poder decirlo en la interfaz.
    seRetomaEn: dentro ? null : siguienteHoraPermitida(ahora).toISOString(),
    // Si el servidor puede convertir grabaciones a MP3. Si es falso, se
    // guardan en WAV (ver lib/audio-mp3.ts).
    mp3: ffmpegDisponible(),
  });
}
