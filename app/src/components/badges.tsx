import { cn } from "@/lib/cn";
import {
  ESTADO_CAMPANA_LABEL,
  ESTADO_LLAMADA_LABEL,
  MOTIVO_NO_CONFIRMADA_LABEL,
  RESULTADO_ENTREGA_LABEL,
  TIPO_CAMPANA_LABEL,
  type EstadoCampana,
  type EstadoLlamada,
  type MotivoNoConfirmada,
  type ResultadoEntrega,
  type TipoCampana,
} from "@/lib/types";

function Pill({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone: "ok" | "warn" | "bad" | "info" | "neutral";
}) {
  const tones = {
    ok: "bg-ok-50 text-ok-700",
    warn: "bg-warn-50 text-warn-700",
    bad: "bg-bad-50 text-bad-700",
    info: "bg-info-50 text-info-700",
    neutral: "bg-black/5 text-muted",
  } as const;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap",
        tones[tone],
      )}
    >
      <span
        className={cn("size-1.5 rounded-full", {
          "bg-ok-500": tone === "ok",
          "bg-warn-500": tone === "warn",
          "bg-bad-500": tone === "bad",
          "bg-info-500": tone === "info",
          "bg-muted": tone === "neutral",
        })}
      />
      {children}
    </span>
  );
}

export function EstadoLlamadaBadge({ estado }: { estado: EstadoLlamada }) {
  const tone = (
    {
      pendiente: "neutral",
      en_curso: "info",
      sin_respuesta: "warn",
      fallida: "bad",
      completada: "ok",
      cancelado: "neutral",
    } as const
  )[estado];
  return <Pill tone={tone}>{ESTADO_LLAMADA_LABEL[estado]}</Pill>;
}

export function ResultadoEntregaBadge({
  resultado,
}: {
  resultado: ResultadoEntrega;
}) {
  const tone = (
    {
      confirmada: "ok",
      no_confirmada: "bad",
      requiere_humano: "warn",
      sin_definir: "neutral",
    } as const
  )[resultado];
  return <Pill tone={tone}>{RESULTADO_ENTREGA_LABEL[resultado]}</Pill>;
}

export function MotivoBadge({ motivo }: { motivo: MotivoNoConfirmada | null }) {
  if (!motivo) return <span className="text-xs text-muted">—</span>;
  return <Pill tone="bad">{MOTIVO_NO_CONFIRMADA_LABEL[motivo]}</Pill>;
}

export function TipoCampanaBadge({ tipo }: { tipo: TipoCampana }) {
  const tone = ({ entrega: "info" } as const)[tipo];
  return <Pill tone={tone}>{TIPO_CAMPANA_LABEL[tipo]}</Pill>;
}

export function EstadoCampanaBadge({ estado }: { estado: EstadoCampana }) {
  const tone = (
    {
      borrador: "neutral",
      en_espera: "neutral",
      en_progreso: "info",
      pausada: "warn",
      completada: "ok",
      cancelada: "neutral",
    } as const
  )[estado];
  return <Pill tone={tone}>{ESTADO_CAMPANA_LABEL[estado]}</Pill>;
}

// El único estatus que se muestra de un paciente en una campaña. Antes se
// mostraban tres a la vez (la llamada, el resultado y el seguimiento) y
// confundía. Se resume en uno:
//   - si la llamada no ha terminado, en qué va (pendiente, en llamada…);
//   - si terminó, el resultado (Confirmada, No confirmada, Requiere atención).
// "Completada" y "Resuelto" no son estatus: el seguimiento resuelto se ve en
// la vista de seguimiento, no aquí.
export function estatusDe(
  p: {
    estadoLlamada: EstadoLlamada;
    resultadoEntrega: ResultadoEntrega;
    intentos: number;
    motivoNoConfirmada?: string | null;
  },
): { texto: string; tono: "ok" | "warn" | "bad" | "info" | "neutral" } | null {
  switch (p.estadoLlamada) {
    case "pendiente":
      return p.intentos > 0
        ? { texto: "Reintento pendiente", tono: "neutral" }
        : { texto: "Pendiente", tono: "neutral" };
    case "en_curso":
      return { texto: "En llamada", tono: "info" };
    case "fallida":
      return { texto: "Fallida", tono: "bad" };
    case "sin_respuesta":
      return { texto: "Sin respuesta", tono: "warn" };
    case "cancelado":
      return { texto: "Cancelado", tono: "neutral" };
  }
  // Datos incorrectos (número equivocado o no reconoce).
  if (
    p.resultadoEntrega === "no_confirmada" &&
    (p.motivoNoConfirmada === "numero_equivocado" || p.motivoNoConfirmada === "no_reconoce")
  )
    return { texto: "Datos incorrectos", tono: "bad" };
  switch (p.resultadoEntrega) {
    case "confirmada":
      return { texto: "Confirmada", tono: "ok" };
    case "no_confirmada":
      return { texto: "No confirmada", tono: "bad" };
    case "requiere_humano":
      return { texto: "Requiere atención", tono: "warn" };
    default:
      return null;
  }
}

export function EstatusBadge({ paciente }: { paciente: Parameters<typeof estatusDe>[0] }) {
  const e = estatusDe(paciente);
  if (!e) return <span className="text-muted">—</span>;
  return <Pill tone={e.tono}>{e.texto}</Pill>;
}
