// El refresco de las pantallas: solo lo que cambió desde la última marca
// (ver cambiosDesde en lib/motor-db.ts). Pesa unos KB, no los ~6 MB de
// /api/datos, y no crece con el número de campañas.

import { cambiosDesde } from "@/lib/motor-db";
import { supabaseConfigurado } from "@/lib/supabase-server";
import { sinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

const fecha = (v: string | null) => (v && !Number.isNaN(Date.parse(v)) ? v : null);

export async function GET(req: Request) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  if (!supabaseConfigurado()) {
    return Response.json({ campanas: [], pacientes: {}, marca: { pacientes: null, notas: null } });
  }
  const q = new URL(req.url).searchParams;
  try {
    return Response.json(
      await cambiosDesde({ pacientes: fecha(q.get("pacientes")), notas: fecha(q.get("notas")) }),
    );
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}
