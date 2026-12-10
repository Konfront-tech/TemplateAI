// La bitácora de seguimiento de un paciente. Solo se agregan notas: la
// bitácora es un registro y nada se borra desde la app.

import { agregarNota, sonDeLaCampana } from "@/lib/motor-db";
import { sinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  const { id } = await params;
  const { pacienteId, autor, texto } = (await req.json()) as {
    pacienteId: string;
    autor: string;
    texto: string;
  };
  if (!pacienteId || !texto?.trim()) {
    return Response.json({ error: "Falta el texto" }, { status: 400 });
  }
  try {
    if (!(await sonDeLaCampana(id, [pacienteId]))) {
      return Response.json(
        { error: "El paciente no pertenece a esta campaña." },
        { status: 404 },
      );
    }
    const nota = await agregarNota(pacienteId, autor, texto);
    return Response.json({ nota });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}
