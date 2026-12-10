// Base de pacientes: listar, dar de alta (uno o muchos), corregir y eliminar.
//
// Un paciente tiene que existir aquí antes de poder entrar a una campaña.

import {
  crearPacientesMaestro,
  editarPacienteMaestro,
  eliminarPacienteMaestro,
  listarPacientesMaestro,
} from "@/lib/motor-db";
import { supabaseConfigurado } from "@/lib/supabase-server";
import {
  datosOpcionales,
  revisarAltas,
  seCrea,
  type AltaPaciente,
} from "@/lib/pacientes-alta";
import { limpiarId } from "@/lib/nombres";
import { CAMPOS_CONTACTO } from "@/lib/contactos";
import {
  hayDato,
  telefonoValido,
  tieneCaracteresRaros,
} from "@/lib/datos-validos";
import { sinSesion } from "@/lib/sesion-servidor";

export const dynamic = "force-dynamic";

const sinBase = () =>
  Response.json(
    { error: "Supabase no está configurado en el servidor." },
    { status: 501 },
  );

export async function GET(req: Request) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  if (!supabaseConfigurado()) return Response.json({ pacientes: {} });
  try {
    return Response.json({ pacientes: await listarPacientesMaestro() });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}

// Alta. Recibe la lista completa que se quiere crear y devuelve qué pasó con
// cada uno. La revisión de duplicados se repite aquí aunque la pantalla ya
// la haya hecho: es el servidor el que garantiza que no entren.
export async function POST(req: Request) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  if (!supabaseConfigurado()) return sinBase();

  let body: { pacientes?: AltaPaciente[] };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Body inválido" }, { status: 400 });
  }
  const txt = (v: unknown) => String(v ?? "").trim();
  const nuevos: AltaPaciente[] = (body.pacientes ?? []).map((p) => ({
    crmId: txt(p.crmId),
    nombre: txt(p.nombre),
    telefono: txt(p.telefono),
    telefono2: txt(p.telefono2),
    telefono3: txt(p.telefono3),
    datos: Object.fromEntries(Object.entries(p.datos ?? {}).map(([k, v]) => [k, txt(v)])),
    distinto: p.distinto === true,
  }));
  if (nuevos.length === 0) {
    return Response.json({ error: "No hay pacientes que crear." }, { status: 400 });
  }

  try {
    const base = Object.values(await listarPacientesMaestro()).map((p) => ({
      crmId: p.crmId,
      nombre: p.nombreCompleto,
    }));
    const revision = revisarAltas(nuevos, base);

    const resultados = nuevos.map((p, i) => {
      const r = revision[i];
      const creado = seCrea(r, p);
      return {
        ...r,
        creado,
        // Datos opcionales que no se guardaron por no ser válidos.
        descartados: creado ? datosOpcionales(p).descartados : [],
      };
    });

    // Solo se guarda lo válido: un "NA" en un campo no se guarda.
    const aCrear = nuevos
      .filter((_, i) => resultados[i].creado)
      .map((p) => ({ crmId: p.crmId, nombre: p.nombre, ...datosOpcionales(p).datos }));
    await crearPacientesMaestro(aCrear);

    return Response.json({
      creados: aCrear.length,
      resultados,
      pacientes: await listarPacientesMaestro(),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}

// Corrección de un paciente. El ID no se puede cambiar.
export async function PATCH(req: Request) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  if (!supabaseConfigurado()) return sinBase();

  let body: {
    crmId?: string;
    nombre?: string;
    telefonoPrincipal?: string;
    telefono2?: string;
    telefono3?: string;
    // Los campos de config/contactos.ts que se corrigen, por clave.
    datos?: Record<string, string>;
    distinto?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Body inválido" }, { status: 400 });
  }

  try {
    const base = await listarPacientesMaestro();
    const actual = Object.values(base).find(
      (p) => limpiarId(p.crmId) === limpiarId(body.crmId ?? ""),
    );
    if (!actual) {
      return Response.json({ error: "Ese paciente no existe." }, { status: 404 });
    }

    for (const [campo, valor] of [
      ["Teléfono principal", body.telefonoPrincipal],
      ["Teléfono 2", body.telefono2],
      ["Teléfono 3", body.telefono3],
    ] as const) {
      if (hayDato(valor) && !telefonoValido(valor)) {
        return Response.json(
          { error: `${campo}: "${String(valor).trim()}" no es válido, deben ser 10 dígitos.` },
          { status: 400 },
        );
      }
    }

    // Si cambia el nombre, no puede quedar igual al de otro paciente.
    const nombre = body.nombre?.trim();
    if (nombre !== undefined && nombre !== actual.nombreCompleto) {
      if (!nombre) {
        return Response.json({ error: "El nombre no puede quedar vacío." }, { status: 400 });
      }
      const otros = Object.values(base)
        .filter((p) => p.crmId !== actual.crmId)
        .map((p) => ({ crmId: p.crmId, nombre: p.nombreCompleto }));
      const [r] = revisarAltas([{ crmId: actual.crmId, nombre }], otros);
      if (r.estado === "mismo_nombre" || (r.estado === "pregunta" && !body.distinto)) {
        return Response.json(
          { error: r.mensaje, revision: r },
          { status: 409 },
        );
      }
    }

    if (nombre && tieneCaracteresRaros(nombre)) {
      return Response.json(
        { error: "El nombre tiene caracteres no válidos." },
        { status: 400 },
      );
    }

    // Los opcionales se guardan limpios: un "NA" queda como "sin dato".
    const { datos } = datosOpcionales({
      crmId: actual.crmId,
      nombre: actual.nombreCompleto,
      telefono: body.telefonoPrincipal,
      telefono2: body.telefono2,
      telefono3: body.telefono3,
      datos: body.datos,
    });
    const enviados = (k: keyof typeof body) => body[k] !== undefined;
    // Los campos enviados reemplazan a los que tenía (vacío o no válido = se
    // borra); los que no se enviaron, incluidos los que ya no están en
    // config/contactos.ts, se quedan como estaban.
    let campos: Record<string, string> | undefined;
    if (body.datos) {
      campos = { ...actual.datos };
      for (const c of CAMPOS_CONTACTO) if (c.clave in body.datos) delete campos[c.clave];
      Object.assign(campos, datos.datos);
    }
    await editarPacienteMaestro(actual.crmId, {
      nombre,
      telefonoPrincipal: enviados("telefonoPrincipal") ? datos.telefonoPrincipal : undefined,
      telefono2: enviados("telefono2") ? datos.telefono2 : undefined,
      telefono3: enviados("telefono3") ? datos.telefono3 : undefined,
      datos: campos,
    });
    return Response.json({ pacientes: await listarPacientesMaestro() });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const sinAcceso = await sinSesion(req);
  if (sinAcceso) return sinAcceso;
  if (!supabaseConfigurado()) return sinBase();
  const crmId = new URL(req.url).searchParams.get("crmId")?.trim();
  if (!crmId) {
    return Response.json({ error: "Falta el ID del paciente." }, { status: 400 });
  }
  try {
    await eliminarPacienteMaestro(crmId);
    return Response.json({ pacientes: await listarPacientesMaestro() });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return Response.json({ error: msg }, { status: 500 });
  }
}
