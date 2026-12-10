// Teléfonos marcados como incorrectos (número equivocado / no reconoce la
// entrega). La pantalla "Datos incorrectos" los lista y los resuelve.
// No se borra nada: resolver solo deja de descartar el teléfono.

import { listarIncorrectos, resolverIncorrecto } from "@/lib/datos-incorrectos";
import { sinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  const resueltos = new URL(req.url).searchParams.get("resueltos") === "1";
  try {
    return Response.json(await listarIncorrectos(resueltos));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  const { id, resolucion, quien } = (await req.json()) as {
    id: string;
    resolucion: "corregido" | "es_correcto";
    quien: string;
  };
  if (!id || !["corregido", "es_correcto"].includes(resolucion)) {
    return Response.json({ error: "Faltan datos" }, { status: 400 });
  }
  try {
    await resolverIncorrecto(id, resolucion, quien || "");
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
