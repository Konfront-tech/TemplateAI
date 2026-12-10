// El enlace para escuchar o descargar la grabación de una llamada.
//
// Las grabaciones viven en un almacén privado (ver lib/grabaciones.ts). Esta
// ruta revisa la sesión y entrega un enlace firmado que vence en minutos.

import { enlaceGrabacion } from "@/lib/grabaciones";
import { sinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ callId: string }> },
) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  const { callId } = await params;
  const nombre = new URL(req.url).searchParams.get("nombre") ?? "";
  try {
    const enlace = await enlaceGrabacion(callId, nombre);
    if (!enlace) {
      return Response.json(
        { error: "Esta llamada no tiene grabación." },
        { status: 404 },
      );
    }
    return Response.json(enlace);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}
