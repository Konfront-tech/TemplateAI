// Todo lo que la interfaz necesita para arrancar, en un solo viaje. Se pide
// UNA vez al abrir la app; después las pantallas se mantienen al día con
// /api/cambios, que solo trae lo que cambió. El historial de llamadas ya no
// viene aquí: cada ficha pide el de su paciente (/api/historial).

import {
  listarCampanas,
  listarLlamadasManuales,
  listarPacientesMaestro,
} from "@/lib/motor-db";
import { supabaseConfigurado } from "@/lib/supabase-server";
import { sinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  if (!supabaseConfigurado()) {
    return Response.json({
      configurado: false,
      campanas: [],
      llamadasManuales: [],
      pacientesMaestro: {},
      marca: { pacientes: null, notas: null },
    });
  }
  try {
    const [{ campanas, marca }, llamadasManuales, pacientesMaestro] =
      await Promise.all([
        listarCampanas(),
        listarLlamadasManuales(),
        listarPacientesMaestro(),
      ]);
    return Response.json({
      configurado: true,
      campanas,
      llamadasManuales,
      pacientesMaestro,
      marca,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}
