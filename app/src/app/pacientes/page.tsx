"use client";

import { Suspense, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useJivi } from "@/lib/store";
import { sinRespuestaReal } from "@/lib/stats";
import { sinAcentos } from "@/lib/format";
import { descargarPacientesExcel } from "@/lib/export-excel";
import { useSesion } from "@/lib/sesion";
import { useMounted } from "@/lib/use-mounted";
import {
  ESTADO_SEGUIMIENTO_LABEL,
  ESTADO_SEGUIMIENTO_OPCIONES,
  type EstadoSeguimiento,
  type Paciente,
} from "@/lib/types";
import { PageHeader } from "@/components/ui";
import { PacientesTable } from "@/components/pacientes-table";
import { PacienteModal } from "@/components/paciente-modal";
import { BasePacientes } from "@/components/pacientes-base";
import { Vistas } from "@/components/vistas";

// La base: quiénes son los pacientes (se dan de alta aquí, antes de cualquier
// campaña). El seguimiento: qué pasó con ellos en las campañas.
type Vista = "base" | "seguimiento";

type Filtro =
  | "todos"
  | "en_seguimiento"
  | "confirmados"
  | "no_confirmados"
  | "requiere_humano"
  | "sin_respuesta";

const FILTROS: { id: Filtro; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "en_seguimiento", label: "En seguimiento" },
  { id: "confirmados", label: "Confirmados" },
  { id: "no_confirmados", label: "No confirmados" },
  { id: "requiere_humano", label: "Requiere atención" },
  { id: "sin_respuesta", label: "Sin respuesta" },
];

function coincide(p: Paciente, f: Filtro): boolean {
  switch (f) {
    case "todos":
      return true;
    case "no_confirmados":
      return p.resultadoEntrega === "no_confirmada";
    case "requiere_humano":
      return p.resultadoEntrega === "requiere_humano";
    case "sin_respuesta":
      return sinRespuestaReal(p);
    case "en_seguimiento":
      return p.estadoSeguimiento === "en_seguimiento";
    case "confirmados":
      return p.resultadoEntrega === "confirmada";
  }
}

// Suspense: la página lee ?vista= y ?filtro= de la dirección (el dashboard
// enlaza directo a "en seguimiento").
export default function PacientesPage() {
  return (
    <Suspense>
      <Pacientes />
    </Suspense>
  );
}

function Pacientes() {
  const mounted = useMounted();
  const query = useSearchParams();
  const campanas = useJivi((s) => s.campanas);
  const cargado = useJivi((s) => s.cargado);
  const setEstadoSeguimiento = useJivi((s) => s.setEstadoSeguimiento);
  const representante = useSesion((s) => s.representante);

  const [vista, setVista] = useState<Vista>(
    query.get("vista") === "seguimiento" ? "seguimiento" : "base",
  );
  const [filtro, setFiltro] = useState<Filtro>(
    FILTROS.some((f) => f.id === query.get("filtro"))
      ? (query.get("filtro") as Filtro)
      : "todos",
  );
  const [busqueda, setBusqueda] = useState("");
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [activo, setActivo] = useState<{
    campanaId: string;
    pacienteId: string;
  } | null>(null);

  // Un registro por paciente (por ID del CRM), tomando la campaña más
  // reciente en la que aparece.
  const { pacientes, campanaDe } = useMemo(() => {
    const campanaDe: Record<string, { id: string; nombre: string }> = {};
    const vistos = new Set<string>();
    const pacientes: Paciente[] = [];
    for (const c of campanas) {
      for (const p of c.pacientes) {
        if (vistos.has(p.crmId)) continue;
        vistos.add(p.crmId);
        campanaDe[p.id] = { id: c.id, nombre: c.nombre };
        pacientes.push(p);
      }
    }
    return { pacientes, campanaDe };
  }, [campanas]);

  const filtrados = useMemo(() => {
    // Mismo arreglo que en la campaña: un nombre no trae dígitos y "" está
    // dentro de cualquier teléfono, así que no filtraba a nadie.
    const q = sinAcentos(busqueda);
    const digitos = busqueda.replace(/\D/g, "");
    return pacientes.filter(
      (p) =>
        coincide(p, filtro) &&
        (q === "" ||
          sinAcentos(p.nombre).includes(q) ||
          sinAcentos(p.crmId).includes(q) ||
          (digitos.length >= 4 &&
            [p.telefonoPrincipal, p.telefono2, p.telefono3].some((t) =>
              (t ?? "").replace(/\D/g, "").includes(digitos),
            ))),
    );
  }, [pacientes, filtro, busqueda]);

  if (!mounted || !cargado) {
    return <div className="h-64 animate-pulse rounded-xl border border-border" />;
  }

  function toggle(pid: string) {
    setSeleccion((s) => {
      const next = new Set(s);
      if (next.has(pid)) next.delete(pid);
      else next.add(pid);
      return next;
    });
  }
  function toggleTodos(ids: string[], marcar: boolean) {
    setSeleccion((s) => {
      const next = new Set(s);
      ids.forEach((i) => (marcar ? next.add(i) : next.delete(i)));
      return next;
    });
  }

  function porCampana(ids: string[]) {
    const grupos: Record<string, string[]> = {};
    for (const id of ids) {
      const c = campanaDe[id];
      if (!c) continue;
      (grupos[c.id] ??= []).push(id);
    }
    return grupos;
  }

  const seleccionIds = [...seleccion];
  const columnaExtra =
    filtro === "no_confirmados"
      ? "motivo"
      : filtro === "requiere_humano"
        ? "palabra"
        : undefined;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pacientes"
        description={
          vista === "base"
            ? "La base de pacientes. Un paciente tiene que estar dado de alta aquí, con su ID y su nombre, antes de poder entrar a una campaña. Da clic en una fila para corregir sus datos."
            : "Lo que pasó con cada paciente en las campañas. Da clic en una fila para ver el detalle, el historial de llamadas y registrar una llamada hecha por el agente."
        }
      />

      <div className="flex gap-1 border-b border-border">
        {(
          [
            ["base", "Base de pacientes"],
            ["seguimiento", "Seguimiento de campañas"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setVista(id)}
            className={
              "-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors " +
              (vista === id
                ? "border-brand-600 text-fg"
                : "border-transparent text-muted hover:text-fg")
            }
          >
            {label}
          </button>
        ))}
      </div>

      {vista === "base" ? (
        // Suspense: BasePacientes lee ?paciente= de la dirección.
        <Suspense>
          <BasePacientes />
        </Suspense>
      ) : (
        <>
      <div className="space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre, ID o teléfono…"
            className="h-9 w-full rounded-lg border border-border bg-surface pl-9 pr-3 text-sm"
          />
        </div>
        <Vistas
          vistas={FILTROS.map((f) => ({
            ...f,
            n: pacientes.filter((p) => coincide(p, f.id)).length,
          }))}
          activa={filtro}
          onCambiar={setFiltro}
          mostrando={filtrados.length}
          onDescargar={() =>
            descargarPacientesExcel(
              filtrados,
              campanaDe,
              `Pacientes_${FILTROS.find((f) => f.id === filtro)!.label}`,
            )
          }
        />
      </div>

      {seleccionIds.length > 0 && (
        <div className="sticky top-2 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-600/30 bg-brand-50 px-4 py-2.5 text-sm">
          <span className="font-medium text-brand-700">
            {seleccionIds.length} seleccionado(s)
          </span>
          <select
            value=""
            onChange={(e) => {
              const v = e.target.value as EstadoSeguimiento | "";
              if (!v) return;
              for (const [cId, ids] of Object.entries(
                porCampana(seleccionIds),
              ))
                setEstadoSeguimiento(cId, ids, v, representante);
              setSeleccion(new Set());
            }}
            className="h-8 rounded-lg border border-border bg-surface px-2 text-xs font-medium text-fg"
          >
            <option value="">Marcar seguimiento…</option>
            {ESTADO_SEGUIMIENTO_OPCIONES.map((s) => (
              <option key={s} value={s}>
                {ESTADO_SEGUIMIENTO_LABEL[s]}
              </option>
            ))}
          </select>
        </div>
      )}

      <PacientesTable
        pacientes={filtrados}
        seleccion={seleccion}
        onToggle={toggle}
        onToggleTodos={toggleTodos}
        onRowClick={(p) =>
          setActivo({ campanaId: campanaDe[p.id]?.id ?? "", pacienteId: p.id })
        }
        campanaPorPaciente={campanaDe}
        columnaExtra={columnaExtra}
      />


      <PacienteModal
        campanaId={activo?.campanaId ?? ""}
        paciente={
          activo
            ? (pacientes.find((p) => p.id === activo.pacienteId) ?? null)
            : null
        }
        contexto="pacientes"
        onClose={() => setActivo(null)}
      />
        </>
      )}
    </div>
  );
}
