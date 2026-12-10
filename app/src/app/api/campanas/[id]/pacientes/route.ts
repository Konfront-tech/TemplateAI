// Cambios sobre los pacientes de una campaña: corregir el estatus, marcar
// seguimiento en lote, o regresarlos a la fila para volver a llamarles.

import {
  actualizarPaciente,
  actualizarPacientesSiLibres,
  agregarNota,
  reencolarPacientes,
  sonDeLaCampana,
  type CambiosPaciente,
} from "@/lib/motor-db";
import { sinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

interface Body {
  accion: "cambios" | "seguimiento" | "reencolar";
  pacienteIds: string[];
  cambios?: CambiosPaciente;
  estadoSeguimiento?: string;
  // Resumen que queda en la bitácora. Lo arma la interfaz porque es la que
  // sabe qué cambió respecto a lo que veía el usuario.
  nota?: string;
  autor?: string;
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  const { id } = await params;

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return Response.json({ error: "Body inválido" }, { status: 400 });
  }

  const ids = (body.pacienteIds ?? []).filter(Boolean);
  if (ids.length === 0) {
    return Response.json({ error: "Sin pacientes" }, { status: 400 });
  }

  try {
    if (!(await sonDeLaCampana(id, ids))) {
      return Response.json(
        { error: "Algún paciente no pertenece a esta campaña." },
        { status: 404 },
      );
    }
    if (body.accion === "reencolar") {
      await reencolarPacientes(id, ids);
    } else {
      const cambios =
        body.accion === "seguimiento"
          ? ({
              estadoSeguimiento: body.estadoSeguimiento,
            } as CambiosPaciente)
          : (body.cambios ?? {});

      // Corregir el estatus no aplica a quien está al teléfono (el resultado
      // de esa llamada se perdería). El seguimiento, que no toca la llamada,
      // sí se puede cambiar.
      const rechazados: string[] = [];
      for (const pid of ids) {
        if (body.accion === "seguimiento") {
          await actualizarPaciente(pid, cambios);
        } else if ((await actualizarPacientesSiLibres([pid], cambios)).length) {
          rechazados.push(pid);
          continue;
        }
        if (body.nota) {
          await agregarNota(pid, body.autor ?? "", body.nota, true);
        }
      }
      if (rechazados.length > 0) {
        return Response.json(
          {
            error:
              "Tiene una llamada en curso: no se puede corregir su estatus hasta que termine.",
            rechazados,
          },
          { status: 409 },
        );
      }
    }
    return Response.json({ ok: true });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}
