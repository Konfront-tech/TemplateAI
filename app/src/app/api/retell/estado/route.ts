import { leerConfig, tiposConfigurados } from "@/lib/retell-server";
import { supabaseConfigurado } from "@/lib/supabase-server";
import { sinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

// La pantalla de nueva campaña usa esto para saber qué tipos de campaña
// tienen todo listo para llamar.
export async function GET(req: Request) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  const retell = !!leerConfig();
  const supabase = supabaseConfigurado();
  return Response.json({
    configurado: retell && supabase,
    retell,
    supabase,
    // Qué tipos de campaña tienen su agente listo en Retell.
    tipos: tiposConfigurados(),
  });
}
