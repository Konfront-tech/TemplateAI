// La demo de la landing (/demo): quien llena el formulario recibe una llamada
// de Kai que dice su nombre y el de su empresa.
//
// Es la ÚNICA ruta pública que hace llamadas, así que se protege:
//   · solo si DEMO_ACTIVA=1 (interruptor para apagarla sin desplegar);
//   · captcha de Cloudflare Turnstile si TURNSTILE_SECRET_KEY está puesto;
//   · solo celulares/fijos de México (10 dígitos);
//   · DEMO_MAX_POR_TELEFONO llamadas por teléfono en 24 horas (sin límite si no está);
//   · DEMO_MAX_POR_IP por hora desde la misma IP (3 por omisión);
//   · DEMO_MAX_DIARIAS en total al día (30 por omisión).
//
// Cada solicitud se da de alta como contacto (ID "DEMO-<teléfono>") y entra a
// una campaña "Demo" de una sola persona: la llama el motor como a cualquier
// otra, y el resultado se ve en el panel.

import {
  crearCampana,
  crearPacientesMaestro,
  editarPacienteMaestro,
  listarPacientesMaestro,
} from "@/lib/motor-db";
import { supabaseConfigurado, supabaseServer } from "@/lib/supabase-server";
import { telefonoValido, tieneCaracteresRaros } from "@/lib/datos-validos";
import { agenteDe } from "@/lib/retell-server";
import { TIPOS_DEMO, primerNombre } from "@/lib/demo";
import { tick } from "@/lib/motor";

export const dynamic = "force-dynamic";

const numero = (v: string | undefined, porOmision: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : porOmision;
};

// "1" o "true", sin importar espacios, comillas o mayúsculas (así se pega en Railway).
function demoActiva(): boolean {
  const v = (process.env.DEMO_ACTIVA ?? "").trim().replace(/^["']|["']$/g, "").trim().toLowerCase();
  return v === "1" || v === "true";
}

// Por IP, en memoria: basta con una sola instancia del servidor.
const porIp = new Map<string, number[]>();

const error = (mensaje: string, status = 400) => Response.json({ error: mensaje }, { status });

async function captchaValido(token: string, ip: string): Promise<boolean> {
  const secreto = process.env.TURNSTILE_SECRET_KEY;
  if (!secreto) return true;
  if (!token) return false;
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({ secret: secreto, response: token, remoteip: ip }),
  });
  const d = (await r.json().catch(() => ({}))) as { success?: boolean };
  return d.success === true;
}

export async function POST(req: Request) {
  if (!demoActiva()) {
    // Sin el valor (que no es secreto, pero tampoco hace falta): solo si llegó y cuánto mide.
    const v = process.env.DEMO_ACTIVA;
    console.warn(`[demo] apagada: DEMO_ACTIVA ${v === undefined ? "no está definida" : `vale algo distinto de 1 (${v.length} caracteres)`}`);
    return error("La demo no está disponible por ahora.", 503);
  }
  if (!supabaseConfigurado()) return error("Supabase no está configurado en el servidor.", 501);
  if (!agenteDe("demo")) return error("Falta configurar el agente de la demo.", 501);

  let body: { nombre?: string; empresa?: string; telefono?: string; acepta?: boolean; captcha?: string; voz?: string };
  try {
    body = await req.json();
  } catch {
    return error("Solicitud inválida.");
  }
  const nombre = String(body.nombre ?? "").trim().replace(/\s+/g, " ");
  const empresa = String(body.empresa ?? "").trim().replace(/\s+/g, " ");
  const telefono = String(body.telefono ?? "").replace(/\D/g, "").replace(/^52(?=\d{10}$)/, "");

  if (!nombre || nombre.length > 60 || tieneCaracteresRaros(nombre)) return error("Escribe tu nombre.");
  if (!empresa || empresa.length > 80 || tieneCaracteresRaros(empresa)) return error("Escribe el nombre de tu empresa.");
  if (!telefonoValido(telefono)) return error("El teléfono debe tener 10 dígitos.");
  if (body.acepta !== true) return error("Necesitamos tu autorización para llamarte.");

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "desconocida";
  if (!(await captchaValido(String(body.captcha ?? ""), ip))) return error("No pudimos verificar que no eres un robot.");

  const ahora = Date.now();
  const recientes = (porIp.get(ip) ?? []).filter((t) => ahora - t < 3_600_000);
  if (recientes.length >= numero(process.env.DEMO_MAX_POR_IP, 3)) {
    return error("Ya pediste varias demos. Intenta más tarde.", 429);
  }

  const sb = supabaseServer()!;
  const crmId = `DEMO-${telefono}`;
  const hace24h = new Date(ahora - 86_400_000).toISOString();

  // Por teléfono en 24 horas, solo si DEMO_MAX_POR_TELEFONO está puesto (se
  // quitó por omisión para poder probar varias veces con el mismo número).
  const maxPorTelefono = numero(process.env.DEMO_MAX_POR_TELEFONO, 0);
  if (maxPorTelefono > 0) {
    const { count: delTelefono } = await sb
      .from("campana_contactos")
      .select("id", { count: "exact", head: true })
      .eq("crm_id", crmId)
      .gte("creado_en", hace24h);
    if ((delTelefono ?? 0) >= maxPorTelefono) return error("A este número ya le llamamos hoy. Intenta mañana.", 429);
  }

  // Tope diario total.
  const { count: hoy } = await sb
    .from("campanas")
    .select("id", { count: "exact", head: true })
    .in("tipo", TIPOS_DEMO)
    .gte("creada_en", hace24h);
  if ((hoy ?? 0) >= numero(process.env.DEMO_MAX_DIARIAS, 30)) {
    return error("Por hoy ya no hay demos disponibles. Intenta mañana.", 429);
  }

  // La voz que eligió: cada una es su propio agente en Retell. Si el de voz de
  // mujer no está configurado, se usa el otro para que la demo no falle.
  const tipo = body.voz === "mujer" && agenteDe("demo_mujer") ? "demo_mujer" : "demo";

  try {
    const base = await listarPacientesMaestro();
    if (base[crmId]) {
      await editarPacienteMaestro(crmId, { nombre, telefonoPrincipal: telefono, datos: { empresa } });
    } else {
      await crearPacientesMaestro([{ crmId, nombre, telefonoPrincipal: telefono, datos: { empresa } }]);
    }
    const campana = await crearCampana({
      nombre: `Demo · ${empresa} · ${nombre}`,
      tipo,
      descripcion: "Pedida desde la landing.",
      creadaPor: "Landing de demo",
      archivoOrigen: "landing",
      columnas: ["Empresa"],
      lanzar: true,
      pacientes: [
        {
          crmId,
          nombre,
          telefonoPrincipal: telefono,
          telefono2: "",
          telefono3: "",
          // primer_nombre: el agente dice el nombre completo solo al saludar.
          variables: { Empresa: empresa, primer_nombre: primerNombre(nombre) },
        },
      ],
    });
    porIp.set(ip, [...recientes, ahora]);
    // Que el motor marque ya, sin esperar al siguiente pulso.
    void tick().catch((e) => console.error("[demo] al lanzar:", e));
    // Con este id la landing sigue la llamada en vivo (api/demo/estado).
    return Response.json({ ok: true, seguimiento: campana.id });
  } catch (e) {
    console.error("[demo]", e instanceof Error ? e.message : e);
    return error("No pudimos programar la llamada. Intenta de nuevo.", 500);
  }
}
