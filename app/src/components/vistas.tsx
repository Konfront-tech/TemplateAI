"use client";

import { Download } from "lucide-react";
import { cn } from "@/lib/cn";

export interface Vista<T extends string> {
  id: T;
  label: string;
  n: number;
}

// Las vistas de una lista de pacientes: cada botón dice cuántos hay, y abajo
// se descarga exactamente lo que se está viendo.
export function Vistas<T extends string>({
  vistas,
  activa,
  onCambiar,
  mostrando,
  onDescargar,
}: {
  vistas: Vista<T>[];
  activa: T;
  onCambiar: (id: T) => void;
  mostrando: number;
  onDescargar: () => void;
}) {
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {vistas.map((v) => (
          <button
            key={v.id}
            onClick={() => onCambiar(v.id)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              activa === v.id
                ? "border-brand-600 bg-brand-600 text-white"
                : "border-border bg-surface text-muted hover:text-fg",
            )}
          >
            {v.label} · <span className="tabular-nums">{v.n}</span>
          </button>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between gap-3">
        <p className="text-xs text-muted">
          {mostrando} paciente(s) en esta vista
        </p>
        <button
          onClick={onDescargar}
          disabled={mostrando === 0}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-700 hover:underline disabled:opacity-40"
        >
          <Download className="size-3.5" />
          Descargar esta lista
        </button>
      </div>
    </div>
  );
}
