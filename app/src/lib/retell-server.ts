// Cliente de Retell — SOLO servidor (route handlers). No importar desde
// componentes de cliente.
//
// Verificar contra la doc vigente de Retell:
//   https://docs.retellai.com/api-references/create-phone-call

import { FLUJOS } from "@/config/flujo";

const API = "https://api.retellai.com/v2";

// La cuenta de Retell y el número que marca. El agente va aparte: depende del
// tipo de campaña (agenteDe).
export interface ConfigRetell {
  apiKey: string;
  fromNumber: string;
}

// Cada tipo de campaña tiene su agente en Retell, en la variable de entorno
// que dice config/flujo.ts (FLUJOS). Si falta la del tipo, no se puede lanzar
// ese flujo (mejor decirlo que llamar con el guion equivocado).
const VARIABLE_AGENTE: Record<string, string> = Object.fromEntries(
  Object.entries(FLUJOS).map(([tipo, f]) => [tipo, f.variableAgente]),
);

export function agenteDe(tipo: string): string | null {
  const variable = VARIABLE_AGENTE[tipo] ?? Object.values(VARIABLE_AGENTE)[0];
  return process.env[variable] || null;
}

// Un tipo está listo si tiene su agente Y la cuenta está configurada: sin la
// llave o el número, ningún flujo puede marcar.
export function tiposConfigurados(): string[] {
  if (!leerConfig()) return [];
  return Object.keys(VARIABLE_AGENTE).filter((t) => !!agenteDe(t));
}

// La cuenta de Retell (llave y número). El agente va aparte, por tipo de
// campaña (agenteDe). Sin config el motor no marca.
export function leerConfig(): ConfigRetell | null {
  const apiKey = process.env.RETELL_API_KEY;
  const fromNumber = process.env.RETELL_FROM_NUMBER;
  if (!apiKey || !fromNumber) return null;
  return { apiKey, fromNumber };
}

export interface CrearLlamadaInput {
  toNumber: string; // E.164
  dynamicVariables: Record<string, string>;
  metadata?: Record<string, string | number>;
}

export interface LlamadaCreada {
  callId: string;
}

// Crea una llamada saliente. Las variables van en
// retell_llm_dynamic_variables y se usan en el prompt como {{clave}}.
export async function crearLlamada(
  cfg: ConfigRetell & { agentId: string },
  input: CrearLlamadaInput,
): Promise<LlamadaCreada> {
  const res = await fetch(`${API}/create-phone-call`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from_number: cfg.fromNumber,
      to_number: input.toNumber,
      override_agent_id: cfg.agentId,
      retell_llm_dynamic_variables: input.dynamicVariables,
      metadata: input.metadata ?? {},
    }),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => "");
    throw new Error(`Retell create-phone-call ${res.status}: ${txt}`);
  }
  const data = (await res.json()) as { call_id: string };
  return { callId: data.call_id };
}

// Lee una llamada directo de Retell. Sirve de respaldo cuando la fila de
// `retell_calls` quedó incompleta.
export async function leerLlamada(
  apiKey: string,
  callId: string,
): Promise<Record<string, unknown> | null> {
  const res = await fetch(`${API}/get-call/${callId}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!res.ok) return null;
  return (await res.json()) as Record<string, unknown>;
}

// Normaliza un teléfono mexicano a E.164 (+52XXXXXXXXXX). El "1" de celular
// (521 + 10 dígitos) ya no se marca en México desde 2019: se quita, porque
// marcarlo puede fallar y gastar el intento.
export function e164(tel: string): string {
  const d = tel.replace(/\D/g, "");
  if (d.length === 13 && d.startsWith("521")) return "+52" + d.slice(3);
  if (tel.trim().startsWith("+")) return "+" + d;
  if (d.length === 10) return "+52" + d;
  if (d.length === 12 && d.startsWith("52")) return "+" + d;
  return "+" + d;
}
