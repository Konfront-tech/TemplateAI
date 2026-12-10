// Llamadas que las agentes hacen por su cuenta y registran a mano.

import {
  PacienteEnLlamada,
  listarLlamadasManuales,
  registrarLlamadaManual,
} from "@/lib/motor-db";
import type { MotivoNoConfirmada, ResultadoEntrega } from "@/lib/types";
import { sinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

// La lista de llamadas manuales (la usa el Dashboard). Después de registrar
// una se pide solo esto, no todo /api/datos.
export async function GET(req: Request) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  try {
    return Response.json({ llamadasManuales: await listarLlamadasManuales() });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  const body = (await req.json()) as {
    campanaId: string | null;
    crmId: string;
    agente: string;
    telefono: string;
    resultado: ResultadoEntrega;
    motivoNoConfirmada: MotivoNoConfirmada | null;
    palabraClave: string | null;
    duracionSegundos: number | null;
    notas: string;
  };
  if (!body.crmId) {
    return Response.json({ error: "Falta el ID del CRM" }, { status: 400 });
  }
  try {
    const { aplicado } = await registrarLlamadaManual(body);
    return Response.json({ ok: true, aplicado });
  } catch (e) {
    if (e instanceof PacienteEnLlamada) {
      return Response.json({ error: e.message }, { status: 409 });
    }
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}
