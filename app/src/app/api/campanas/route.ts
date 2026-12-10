// Crear una campaña en Supabase.

import {
  crearCampana,
  actualizarDatosMaestro,
  listarPacientesMaestro,
  type CampanaNueva,
} from "@/lib/motor-db";
import { limpiarId } from "@/lib/nombres";
import { supabaseConfigurado } from "@/lib/supabase-server";
import { TIPO_CAMPANA_OPCIONES } from "@/lib/types";
import { tick } from "@/lib/motor";
import { datosParaPaciente, problemasDe } from "@/lib/validar-pacientes";
import { columnasConCampos, completarCampos } from "@/lib/contactos";
import { sinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  if (!supabaseConfigurado()) {
    return Response.json(
      { error: "Supabase no está configurado en el servidor." },
      { status: 501 },
    );
  }

  let body: CampanaNueva;
  try {
    body = (await req.json()) as CampanaNueva;
  } catch {
    return Response.json({ error: "Body inválido" }, { status: 400 });
  }

  const recibidos = body.pacientes ?? [];
  if (!body.nombre?.trim() || recibidos.length === 0) {
    return Response.json(
      { error: "Falta el nombre de la campaña o los pacientes." },
      { status: 400 },
    );
  }

  // Cada campaña tiene que decir quién la lanzó: es a quien se le pregunta
  // cuando algo sale mal.
  if (!body.creadaPor?.trim()) {
    return Response.json(
      { error: "Falta el nombre del responsable de la campaña." },
      { status: 400 },
    );
  }

  const tipo = TIPO_CAMPANA_OPCIONES.includes(body.tipo)
    ? body.tipo
    : "entrega";

  // Cada fila tiene que corresponder a un paciente dado de alta. El archivo
  // de programación trae el nombre, no el ID: la pantalla resolvió a qué
  // paciente corresponde y manda su ID. Aquí se comprueba que exista, y de
  // él se toman el nombre (como está en la base) y los campos con
  // `completaCampana` que la fila no traiga (config/contactos.ts).
  let base: Awaited<ReturnType<typeof listarPacientesMaestro>>;
  try {
    base = await listarPacientesMaestro();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
  const porId = new Map(
    Object.values(base).map((p) => [limpiarId(p.crmId), p]),
  );

  const pacientes = recibidos.map((p) => {
    const dado = porId.get(limpiarId(p.crmId ?? ""));
    if (!dado) return { ...p, crmId: "" };
    const variables = completarCampos({ ...(p.variables ?? {}) }, dado.datos);
    return { ...p, crmId: dado.crmId, nombre: dado.nombreCompleto, variables };
  });

  // Ninguna fila incompleta entra a la cola: la pantalla ya lo impide, pero
  // aquí es donde de verdad se garantiza. Misma regla que la pantalla: cada
  // flujo exige los datos que su guion dice en voz alta.
  const conProblemas = pacientes
    .map((p, i) => ({ p, nombre: recibidos[i].nombre, problemas: problemasDe(p, tipo) }))
    .filter((x) => x.problemas.length > 0);
  if (conProblemas.length > 0) {
    const detalle = conProblemas
      .slice(0, 5)
      .map((x) => `${x.nombre || "(sin nombre)"}: ${x.problemas.map((q) => q.mensaje).join(", ")}`)
      .join("; ");
    return Response.json(
      {
        error: `${conProblemas.length} paciente(s) con conflictos. ${detalle}${
          conProblemas.length > 5 ? "…" : "."
        }`,
      },
      { status: 400 },
    );
  }

  // Un paciente no puede ir dos veces en la misma campaña: los resultados se
  // mezclarían. La base también lo impide, pero aquí el error es claro.
  const vistos = new Set<string>();
  const repetidos = new Set<string>();
  for (const p of pacientes) {
    if (vistos.has(p.crmId)) repetidos.add(p.nombre);
    vistos.add(p.crmId);
  }
  if (repetidos.size > 0) {
    return Response.json(
      {
        error: `Hay pacientes repetidos en el archivo: ${[...repetidos]
          .slice(0, 8)
          .join(", ")}. Cada paciente puede ir una sola vez por campaña.`,
      },
      { status: 400 },
    );
  }

  // Los campos completados entran como una columna más, para que se vean en
  // la tabla, en la descarga a Excel y en el desglose de las métricas.
  const columnas = columnasConCampos([...(body.columnas ?? [])], pacientes);

  try {
    const campana = await crearCampana({ ...body, tipo, columnas, pacientes });

    // Ya creada la campaña, sus datos se dan por buenos: se guardan en cada
    // paciente los que sean válidos. Los que no, no tocan al paciente (la
    // pantalla ya se los mostró a quien lanzó la campaña).
    const pacientesActualizados = await actualizarDatosMaestro(
      pacientes.map((p) => ({
        crmId: p.crmId,
        datos: datosParaPaciente(p.variables, {
          principal: p.telefonoPrincipal,
          t2: p.telefono2,
          t3: p.telefono3,
        }).guardar,
      })),
    );

    // Despertar al motor de inmediato. Sin esto la campaña espera al
    // siguiente pulso del reloj: hasta un minuto sin que pase nada, que es
    // justo lo que se siente como "no arrancó".
    // No se espera el resultado: marcar varios números toma segundos y la
    // pantalla no tiene por qué quedarse esperando.
    void tick().catch((e) => console.error("[motor] al lanzar campaña:", e));

    return Response.json({ campana, pacientesActualizados });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}
