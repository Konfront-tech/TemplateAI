"use client";

import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { MOTIVO_NO_CONFIRMADA_LABEL, type Paciente } from "@/lib/types";
import { MOTIVO_COLOR } from "./metricas-campana";
import { cn } from "@/lib/cn";
import { formatFechaHora, formatHoraCorta, formatTelefono } from "@/lib/format";
import { EstatusBadge } from "./badges";

export function PacientesTable({
  pacientes,
  seleccion,
  onToggle,
  onToggleTodos,
  onRowClick,
  campanaPorPaciente,
  columnaExtra,
}: {
  pacientes: Paciente[];
  seleccion: Set<string>;
  onToggle: (id: string) => void;
  onToggleTodos: (ids: string[], marcar: boolean) => void;
  onRowClick: (p: Paciente) => void;
  campanaPorPaciente?: Record<string, { id: string; nombre: string }>;
  columnaExtra?: "motivo" | "palabra";
}) {
  const conCampana = !!campanaPorPaciente;
  const ids = pacientes.map((p) => p.id);
  const todosMarcados = ids.length > 0 && ids.every((id) => seleccion.has(id));
  const algunoMarcado = ids.some((id) => seleccion.has(id));
  const colSpan = 7 + (conCampana ? 1 : 0) + (columnaExtra ? 1 : 0);
  const extraLabel = columnaExtra === "motivo" ? "Motivo" : "Palabra clave";

  return (
    <div className="overflow-x-auto rounded-xl border border-border bg-surface">
      <table
        className={cn(
          "w-full text-sm",
          conCampana ? "min-w-[1000px]" : "min-w-[880px]",
        )}
      >
        <thead className="border-b border-border bg-black/[0.02] text-left text-xs text-muted">
          <tr>
            <th className="w-10 px-3 py-2.5">
              <input
                type="checkbox"
                className="size-4 align-middle"
                checked={todosMarcados}
                ref={(el) => {
                  if (el) el.indeterminate = algunoMarcado && !todosMarcados;
                }}
                onChange={(e) => onToggleTodos(ids, e.target.checked)}
              />
            </th>
            <th className="px-3 py-2.5 font-medium">Paciente</th>
            <th className="px-3 py-2.5 font-medium">Teléfono</th>
            {conCampana && <th className="px-3 py-2.5 font-medium">Campaña</th>}
            <th className="px-3 py-2.5 font-medium">Estatus</th>
            {columnaExtra && (
              <th className="px-3 py-2.5 font-medium">{extraLabel}</th>
            )}
            <th className="px-3 py-2.5 font-medium text-center">Intentos</th>
            <th className="px-3 py-2.5 font-medium">Último intento</th>
            <th className="px-3 py-2.5 font-medium">Siguiente intento</th>
          </tr>
        </thead>
        <tbody>
          {pacientes.length === 0 && (
            <tr>
              <td colSpan={colSpan} className="px-3 py-10 text-center text-muted">
                No hay pacientes que coincidan con el filtro.
              </td>
            </tr>
          )}
          {pacientes.map((p) => {
            const marcado = seleccion.has(p.id);
            const camp = campanaPorPaciente?.[p.id];
            return (
              <tr
                key={p.id}
                onClick={() => onRowClick(p)}
                className={cn(
                  "cursor-pointer border-b border-border last:border-0 transition-colors",
                  marcado ? "bg-brand-50/60" : "hover:bg-black/[0.02]",
                )}
              >
                <td
                  className="px-3 py-2.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <input
                    type="checkbox"
                    className="size-4 align-middle"
                    checked={marcado}
                    onChange={() => onToggle(p.id)}
                  />
                </td>
                <td className="px-3 py-2.5">
                  <span className="flex items-center gap-1.5 font-medium text-fg">
                    {p.nombre}
                    {p.resultadoEntrega === "requiere_humano" && (
                      <AlertTriangle
                        className="size-3.5 text-warn-500"
                        aria-label="Requiere atención"
                      />
                    )}
                  </span>
                </td>
                <td className="px-3 py-2.5 tabular-nums text-muted">
                  {formatTelefono(p.telefonoPrincipal)}
                </td>
                {conCampana && (
                  <td
                    className="px-3 py-2.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {camp ? (
                      <Link
                        href={`/campanas/${camp.id}`}
                        className="text-brand-700 hover:underline"
                      >
                        {camp.nombre}
                      </Link>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                )}
                {/* Un solo estatus por paciente: ver estatusDe(). */}
                <td className="px-3 py-2.5">
                  <EstatusBadge paciente={p} />
                </td>
                {columnaExtra && (
                  <td className="px-3 py-2.5 text-muted">
                    {columnaExtra === "motivo"
                      ? p.motivoNoConfirmada
                        ? (
                            <span className="inline-flex items-center gap-1.5">
                              <span className={`size-2 rounded-full ${MOTIVO_COLOR[p.motivoNoConfirmada]}`} />
                              {MOTIVO_NO_CONFIRMADA_LABEL[p.motivoNoConfirmada]}
                            </span>
                          )
                        : "—"
                      : p.palabraClave || "—"}
                  </td>
                )}
                <td className="px-3 py-2.5 text-center tabular-nums">
                  {p.intentos}
                </td>
                <td className="px-3 py-2.5 text-muted">
                  {formatFechaHora(p.ultimoIntento)}
                </td>
                <td className="px-3 py-2.5 text-muted">
                  {formatHoraCorta(p.proximoIntento)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

