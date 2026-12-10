// El historial de llamadas de un paciente, para su ficha. Sin tope: todas sus
// llamadas automáticas y manuales (ver historialDePaciente en lib/motor-db.ts).
//   ?pacienteId=<id de campana_contactos>  → dentro de una campaña
//   ?crmId=<ID del CRM>                    → vista global de pacientes

import { historialDePaciente } from "@/lib/motor-db";
import { supabaseConfigurado } from "@/lib/supabase-server";
import { sinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  if (!supabaseConfigurado()) {
    return Response.json({ llamadasMotor: [], llamadasManuales: [] });
  }
  const q = new URL(req.url).searchParams;
  const pacienteId = q.get("pacienteId")?.trim();
  const crmId = q.get("crmId")?.trim();
  if (!pacienteId && !crmId) {
    return Response.json({ error: "Falta pacienteId o crmId" }, { status: 400 });
  }
  try {
    return Response.json(
      await historialDePaciente(pacienteId ? { pacienteId } : { crmId: crmId! }),
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}
