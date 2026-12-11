import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const RETELL_API_KEY = Deno.env.get("RETELL_API_KEY")!;

// Supabase pone solo sus llaves en la función. Las nuevas (sb_secret_…) llegan
// en SUPABASE_SECRET_KEYS, un JSON {nombre: llave}; se usa la "default" (o la
// primera). Si el proyecto aún no tiene llaves nuevas, la legacy service_role.
function llaveSecreta(): string {
  try {
    const llaves = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}");
    const llave = llaves.default ?? Object.values(llaves)[0];
    if (typeof llave === "string" && llave) return llave;
  } catch {
    // sin llaves nuevas
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

const supabase = createClient(SUPABASE_URL, llaveSecreta());

const FIVE_MINUTES_MS = 5 * 60 * 1000;

async function verifyRetellSignature(
  rawBody: string,
  signatureHeader: string | null,
  apiKey: string,
): Promise<boolean> {
  const match = /^v=(\d+),d=(.*)$/.exec(signatureHeader ?? "");
  if (!match) return false;

  const [, timestamp, digest] = match;
  const age = Date.now() - Number(timestamp);
  if (Math.abs(age) > FIVE_MINUTES_MS) return false;

  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(apiKey),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuffer = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(rawBody + timestamp),
  );
  const expected = Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

  if (expected.length !== digest.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ digest.charCodeAt(i);
  }
  return diff === 0;
}

// Solo las columnas de retell_calls (supabase/esquema.sql). Todo lo demás
// que manda Retell queda en raw_payload.
// Los campos de cada flujo (los que define el análisis post-llamada del
// agente) no tienen columna propia: viajan en custom_analysis_data y
// collected_dynamic_variables, y los lee el flujo (app/src/lib/flujos/).
// deno-lint-ignore no-explicit-any
function mapCallToRow(call: any, rawPayload: unknown) {
  return {
    call_id: call.call_id,
    call_status: call.call_status ?? null,
    disconnection_reason: call.disconnection_reason ?? null,

    start_timestamp: call.start_timestamp
      ? new Date(call.start_timestamp).toISOString()
      : null,
    end_timestamp: call.end_timestamp
      ? new Date(call.end_timestamp).toISOString()
      : null,
    duration_ms: call.duration_ms ?? null,

    transcript: call.transcript ?? null,
    recording_url: call.recording_url ?? null,

    call_analysis: call.call_analysis ?? null,
    custom_analysis_data: call.call_analysis?.custom_analysis_data ?? null,
    collected_dynamic_variables: call.collected_dynamic_variables ?? null,

    raw_payload: rawPayload,
  };
}

// La transcripción como texto ("Agent: …\nUser: …"). En transcript_updated
// Retell no manda `call.transcript`: los turnos llegan en
// `transcript_with_tool_calls` al nivel del aviso (o dentro de `call`, o en
// `transcript_object`). Se toma el primero que traiga turnos, sin las
// herramientas.
// deno-lint-ignore no-explicit-any
function transcripcionDe(payload: any, call: any): string {
  for (const fuente of [call, payload]) {
    if (typeof fuente?.transcript === "string" && fuente.transcript.trim()) return fuente.transcript;
  }
  const candidatos = [
    payload?.transcript_with_tool_calls,
    call?.transcript_with_tool_calls,
    call?.transcript_object,
    payload?.transcript_object,
    payload?.transcript,
  ];
  const turnos = candidatos.find((c) => Array.isArray(c) && c.length > 0) ?? [];
  return turnos
    // deno-lint-ignore no-explicit-any
    .filter((t: any) => (t?.role === "agent" || t?.role === "user") && typeof t.content === "string" && t.content.trim())
    // deno-lint-ignore no-explicit-any
    .map((t: any) => `${t.role === "agent" ? "Agent" : "User"}: ${t.content.trim()}`)
    .join("\n");
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response("method not allowed", { status: 405 });
  }

  const rawBody = await req.text();
  const signature = req.headers.get("x-retell-signature");

  if (!(await verifyRetellSignature(rawBody, signature, RETELL_API_KEY))) {
    console.warn("Firma inválida, request rechazado");
    return new Response("invalid signature", { status: 401 });
  }

  let payload: { event?: string; call?: Record<string, unknown> };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return new Response("invalid json", { status: 400 });
  }

  const { event, call } = payload;

  if (!call?.call_id) {
    return new Response("missing call_id", { status: 400 });
  }

  if (
    event === "call_started" ||
    event === "call_ended" ||
    event === "call_analyzed"
  ) {
    // Solo se escriben los campos que traen valor. Retell manda los avisos
    // desordenados o con el análisis vacío (call_started siempre, y a veces
    // call_ended después de call_analyzed): escribir la fila completa con
    // nulos borraba el análisis que ya estaba guardado. Con upsert, una
    // columna que no va en la fila no se toca.
    const row = Object.fromEntries(
      Object.entries(mapCallToRow(call, payload)).filter(
        ([, v]) => v !== null && v !== undefined,
      ),
    );
    const { error } = await supabase
      .from("retell_calls")
      .upsert(row, { onConflict: "call_id" });

    if (error) {
      console.error("Error guardando en Supabase:", error.message);
      return new Response("internal error", { status: 500 });
    }
    console.log(`[${event}] guardado call_id=${call.call_id}`);
  } else if (event === "transcript_updated") {
    // Llega en cada turno mientras se habla (la landing de la demo muestra la
    // conversación en vivo). Solo se escribe la transcripción: el estado y el
    // análisis los traen los otros avisos.
    const texto = transcripcionDe(payload, call);
    console.log(`[transcript_updated] call_id=${call.call_id} letras=${texto.length}`);
    if (!texto) {
      // Para saber dónde viene el texto: solo los nombres de los campos.
      console.log(
        `[transcript_updated] sin texto. Campos del aviso: ${Object.keys(payload).join(", ")} · de call: ${Object.keys(call).join(", ")}`,
      );
    }
    if (texto) {
      const { error } = await supabase
        .from("retell_calls")
        .upsert({ call_id: call.call_id, transcript: texto }, { onConflict: "call_id" });
      if (error) {
        console.error("Error guardando la transcripción:", error.message);
        return new Response("internal error", { status: 500 });
      }
    }
  } else {
    console.log("Evento no manejado:", event);
  }

  return new Response(null, { status: 204 });
});
