import {
  cambiarEstadoCampana,
  eliminarCampana,
  leerCampana,
  type AccionCampana,
} from "@/lib/motor-db";
import { supabaseConfigurado } from "@/lib/supabase-server";
import { sinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  const { id } = await params;
  if (!supabaseConfigurado()) {
    return Response.json({ configurado: false, campana: null });
  }
  // ?transcripcion=1 solo para la descarga a Excel: la pantalla no la usa.
  const conTranscripcion = new URL(req.url).searchParams.get("transcripcion") === "1";
  try {
    const campana = await leerCampana(id, { conTranscripcion });
    if (!campana) return Response.json({ error: "No existe" }, { status: 404 });
    return Response.json({ configurado: true, campana });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  const { id } = await params;
  await eliminarCampana(id);
  return Response.json({ ok: true });
}

// Pausar, reanudar o cancelar la campaña. Cancelar solo se permite estando
// pausada. Las llamadas en curso nunca se cortan.
export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  const { id } = await params;
  let body: { accion?: AccionCampana; quien?: string };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Body inválido" }, { status: 400 });
  }
  if (!body.accion || !["pausar", "reanudar", "cancelar"].includes(body.accion)) {
    return Response.json({ error: "Acción inválida" }, { status: 400 });
  }
  const r = await cambiarEstadoCampana(id, body.accion, (body.quien ?? "").trim());
  return Response.json(r, { status: r.ok ? 200 : 409 });
}
