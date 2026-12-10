"use client";

import { Suspense, use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  RotateCcw,
  Download,
  BarChart3,
  Pause,
  Play,
  Printer,
  XCircle,
  Search,
  AlertTriangle,
  Trash2,
} from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { pedir, useDatosJivi, useJivi } from "@/lib/store";
import { useSesion } from "@/lib/sesion";
import { nombreDe, useUsuario } from "@/lib/auth";
import { useMounted } from "@/lib/use-mounted";
import { resumirCampana, sinRespuestaReal, datoIncorrecto } from "@/lib/stats";
import { fechaLimiteVencida, formatFechaHora, sinAcentos } from "@/lib/format";
import { descargarCampanaExcel } from "@/lib/export-excel";
import {
  ESTADO_SEGUIMIENTO_LABEL,
  ESTADO_SEGUIMIENTO_OPCIONES,
  type Campana,
  type EstadoSeguimiento,
  type Paciente,
} from "@/lib/types";
import { Button, Card, PageHeader } from "@/components/ui";
import { EstadoCampanaBadge, TipoCampanaBadge } from "@/components/badges";
import { PacientesTable } from "@/components/pacientes-table";
import { PacienteModal } from "@/components/paciente-modal";
import { ReporteCampana } from "@/components/metricas-campana";
import { Vistas } from "@/components/vistas";
import { fetchApi } from "@/lib/api";

type Filtro =
  | "todos"
  | "confirmados"
  | "sin_respuesta"
  | "no_confirmados"
  | "requiere_humano"
  | "datos_incorrectos"
  | "cancelados";

const LABEL: Record<Filtro, string> = {
  todos: "Todos",
  confirmados: "Confirmados",
  sin_respuesta: "Sin respuesta",
  no_confirmados: "No confirmados",
  requiere_humano: "Requiere atención",
  datos_incorrectos: "Datos incorrectos",
  cancelados: "Cancelados",
};

const FILTROS: Filtro[] = ["todos", "confirmados", "no_confirmados", "requiere_humano", "datos_incorrectos", "sin_respuesta"];

function coincideFiltro(p: Paciente, f: Filtro): boolean {
  switch (f) {
    case "todos":
      return true;
    case "confirmados":
      return p.resultadoEntrega === "confirmada";
    case "no_confirmados":
      return p.resultadoEntrega === "no_confirmada";
    case "requiere_humano":
      return p.resultadoEntrega === "requiere_humano";
    case "sin_respuesta":
      return sinRespuestaReal(p);
    case "datos_incorrectos":
      return datoIncorrecto(p);
    case "cancelados":
      return p.estadoLlamada === "cancelado";
  }
}

// Suspense: la página lee ?graficas= y ?paciente= de la dirección.
export default function CampanaDetallePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return (
    <Suspense>
      <CampanaDetalle id={id} />
    </Suspense>
  );
}

function CampanaDetalle({ id }: { id: string }) {
  const router = useRouter();
  const mounted = useMounted();
  const query = useSearchParams();

  const campana = useJivi((s) => s.campanas.find((c) => c.id === id));
  const reencolar = useJivi((s) => s.reencolar);
  const eliminarCampana = useJivi((s) => s.eliminarCampana);
  const setEstadoSeguimiento = useJivi((s) => s.setEstadoSeguimiento);
  const cambiarEstadoCampana = useJivi((s) => s.cambiarEstadoCampana);
  const representante = useSesion((s) => s.representante);
  const { usuario } = useUsuario();
  const [accionando, setAccionando] = useState(false);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const { cargado } = useDatosJivi();

  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [busqueda, setBusqueda] = useState("");
  const [seleccion, setSeleccion] = useState<Set<string>>(new Set());
  const [activo, setActivo] = useState<string | null>(query.get("paciente"));
  // Gráficas: mientras la campaña está llamando, lo útil es ver la tabla y
  // cómo va marcando; cuando ya terminó, el reporte. Se puede cambiar.
  const [graficasElegido, setGraficas] = useState<boolean | null>(
    query.get("graficas") === "1" ? true : null,
  );
  // Estado del motor, para poder explicar por qué no está marcando.
  const [motor, setMotor] = useState<{
    dentroDeHorario: boolean;
    seRetomaEn: string | null;
  } | null>(null);
  useEffect(() => {
    fetchApi("/api/motor/tick")
      .then((r) => r.json())
      .then(setMotor)
      .catch(() => setMotor(null));
  }, []);

  // La campaña corre en el servidor; esta pantalla solo la mira. Mientras
  // siga activa se refresca sola para que los resultados aparezcan en vivo.
  const activa =
    campana?.estado === "en_progreso" || campana?.estado === "en_espera";
  const pausada = campana?.estado === "pausada";
  const cancelada = campana?.estado === "cancelada";
  // Mientras hay alguien al teléfono se refresca seguido, para que el
  // cambio de estado se vea casi en el momento. Cuando solo quedan
  // reintentos agendados no hace falta esa prisa. El refresco trae solo los
  // pacientes que cambiaron (sincronizar), no la campaña completa.
  const hayLlamadasAhora = !!campana?.pacientes.some(
    (p) => p.estadoLlamada === "en_curso",
  );
  // Pausada también se vigila: las llamadas que estaban en curso terminan y
  // su resultado tiene que aparecer.
  const vigilar = activa || pausada;
  useEffect(() => {
    if (!vigilar) return;
    const cada = hayLlamadasAhora ? 3000 : 8000;
    const iv = window.setInterval(() => {
      if (!document.hidden) void useJivi.getState().sincronizar();
    }, cada);
    return () => window.clearInterval(iv);
  }, [vigilar, hayLlamadasAhora]);

  const resumen = useMemo(
    () => (campana ? resumirCampana(campana) : null),
    [campana],
  );

  const filtrados = useMemo(() => {
    if (!campana) return [];
    // Un nombre no trae dígitos: antes se comparaba "" contra cada teléfono,
    // y "" está dentro de cualquier texto, así que no filtraba a nadie.
    const q = sinAcentos(busqueda);
    const digitos = busqueda.replace(/\D/g, "");
    const lista = campana.pacientes.filter(
      (p) =>
        coincideFiltro(p, filtro) &&
        (q === "" ||
          sinAcentos(p.nombre).includes(q) ||
          (digitos.length >= 4 &&
            [p.telefonoPrincipal, p.telefono2, p.telefono3].some((t) =>
              (t ?? "").replace(/\D/g, "").includes(digitos),
            ))),
    );
    return lista;
  }, [campana, filtro, busqueda]);

  if (!mounted || !cargado) {
    return <div className="h-64 animate-pulse rounded-xl border border-border" />;
  }

  if (!campana || !resumen) {
    return (
      <div className="space-y-4">
        <Link
          href="/campanas"
          className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"
        >
          <ArrowLeft className="size-4" />
          Campañas
        </Link>
        <Card className="p-10 text-center text-sm text-muted">
          No se encontró la campaña. Es posible que se haya eliminado.
        </Card>
      </div>
    );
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

  const graficas = graficasElegido ?? !(activa || pausada);
  const quien = nombreDe(usuario) || representante || "";
  async function accion(a: "pausar" | "reanudar" | "cancelar") {
    if (!campana) return;
    setAccionando(true);
    setErrorAccion(null);
    const error = await cambiarEstadoCampana(campana.id, a, quien);
    setAccionando(false);
    if (error) setErrorAccion(error);
  }
  // El Excel lleva la transcripción de cada paciente, que la pantalla no
  // carga (pesa mucho): se pide la campaña completa solo al descargar.
  async function descargarExcel(lista?: Paciente[], sufijo = "") {
    if (!campana) return;
    setErrorAccion(null);
    try {
      const { campana: completa } = await pedir<{ campana: Campana }>(
        `/api/campanas/${campana.id}?transcripcion=1`,
      );
      const porId = new Map(completa.pacientes.map((p) => [p.id, p]));
      const pacientes = (lista ?? completa.pacientes).map((p) => porId.get(p.id) ?? p);
      descargarCampanaExcel(completa, pacientes, sufijo);
    } catch (e) {
      setErrorAccion(
        `No se pudo descargar el Excel: ${e instanceof Error ? e.message : String(e)}`,
      );
    }
  }
  const enEspera = campana.pacientes.filter((p) => p.estadoLlamada === "pendiente").length;
  const enLlamada = campana.pacientes.filter((p) => p.estadoLlamada === "en_curso").length;
  const ultimo = (a: "pausar" | "cancelar") =>
    [...campana.historial].reverse().find((h) => h.accion === a);
  const quienYCuando = (a: "pausar" | "cancelar") => {
    const h = ultimo(a);
    if (!h) return "";
    return (h.quien ? ` por ${h.quien}` : "") + ` · ${formatFechaHora(h.fecha).toLowerCase()}`;
  };
  const vencidos = campana.pacientes.filter((p) =>
    fechaLimiteVencida(p.fechaLimite),
  );
  const seleccionIds = [...seleccion];
  const pacienteActivo =
    campana.pacientes.find((p) => p.id === activo) ?? null;
  const vistas = [...FILTROS, "cancelados" as Filtro]
    .map((f) => ({
      id: f,
      label: LABEL[f],
      n: campana.pacientes.filter((p) => coincideFiltro(p, f)).length,
    }))
    // "Cancelados" solo aparece si hay.
    .filter((v) => v.id !== "cancelados" || v.n > 0);
  const columnaExtra =
    filtro === "no_confirmados" || filtro === "datos_incorrectos"
      ? "motivo"
      : filtro === "requiere_humano"
        ? "palabra"
        : undefined;

  // Desde las alertas se abre la vista de esos pacientes.
  const verDesdeGrafica = (f: Filtro) => {
    setFiltro(f);
    document.getElementById("pacientes")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="space-y-6">
      <div className="no-print space-y-6">
        <Link
          href="/campanas"
          className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"
        >
          <ArrowLeft className="size-4" />
          Campañas
        </Link>

        <PageHeader
          title={campana.nombre}
          description={campana.descripcion || undefined}
          actions={
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  if (
                    confirm(
                      `¿Eliminar la campaña "${campana.nombre}"? Esta acción no se puede deshacer.`,
                    )
                  ) {
                    eliminarCampana(campana.id);
                    router.push("/campanas");
                  }
                }}
              >
                <Trash2 className="size-4" />
              </Button>
              {activa && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={accionando}
                  onClick={() => void accion("pausar")}
                >
                  <Pause className="size-4" />
                  Pausar
                </Button>
              )}
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setGraficas(!graficas)}
              >
                <BarChart3 className="size-4" />
                {graficas ? "Ocultar gráficas" : "Mostrar gráficas"}
              </Button>
              {graficas && (
                <Button size="sm" variant="secondary" onClick={() => window.print()}>
                  <Printer className="size-4" />
                  Imprimir reporte
                </Button>
              )}
              {/* La campaña completa. La vista que se está viendo se baja con
                  "Descargar esta lista", junto a la tabla. */}
              <Button
                size="sm"
                variant="primary"
                onClick={() => void descargarExcel()}
              >
                <Download className="size-4" />
                Excel
              </Button>
            </>
          }
        />

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
          <TipoCampanaBadge tipo={campana.tipo} />
          <EstadoCampanaBadge estado={campana.estado} />
          {activa && motor && !motor.dentroDeHorario && (
            <>
              <span>·</span>
              <span className="text-warn-700">
                fuera del horario de llamadas, se retoman{" "}
                {motor.seRetomaEn
                  ? formatFechaHora(motor.seRetomaEn).toLowerCase()
                  : "en la siguiente ventana"}
              </span>
            </>
          )}
          <span>·</span>
          <span>Archivo: {campana.archivoOrigen}</span>
          <span>·</span>
          <span>{campana.creadaPor}</span>
        </div>

        {errorAccion && (
          <div className="rounded-xl border border-bad-500/30 bg-bad-50 px-4 py-3 text-sm text-bad-700">
            {errorAccion}
          </div>
        )}

        {pausada && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn-500/30 bg-warn-50 px-4 py-3 text-sm text-warn-700">
            <p className="flex items-start gap-2.5">
              <Pause className="mt-0.5 size-4 shrink-0" />
              <span>
                <strong>Campaña pausada</strong>
                {quienYCuando("pausar")}. No sale ninguna llamada nueva:{" "}
                {enEspera} paciente(s) en espera.
                {enLlamada > 0 &&
                  ` ${enLlamada} llamada(s) que ya estaban en curso terminan normalmente.`}
              </span>
            </p>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="primary"
                disabled={accionando}
                onClick={() => void accion("reanudar")}
              >
                <Play className="size-4" />
                Reanudar
              </Button>
              <Button
                size="sm"
                variant="danger"
                disabled={accionando}
                onClick={() => {
                  if (
                    confirm(
                      `¿Cancelar la campaña "${campana.nombre}"?\n\nSe cancelan ${enEspera} paciente(s) que no se han llamado y sus reintentos. Lo que ya se habló con los demás se conserva.\n\nNo se puede deshacer.`,
                    )
                  )
                    void accion("cancelar");
                }}
              >
                <XCircle className="size-4" />
                Cancelar campaña
              </Button>
            </div>
          </div>
        )}

        {cancelada && (
          <div className="flex items-start gap-2.5 rounded-xl border border-border bg-black/[0.03] px-4 py-3 text-sm text-muted">
            <XCircle className="mt-0.5 size-4 shrink-0" />
            <p>
              <strong className="text-fg">Campaña cancelada</strong>
              {quienYCuando("cancelar")}. {resumen.cancelados} paciente(s) no se
              llamaron y no cuentan en las métricas. Lo que se habló con los
              demás se conserva.
            </p>
          </div>
        )}

        {vencidos.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-xl border border-warn-500/30 bg-warn-50 px-4 py-3 text-sm text-warn-700">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <p>
              <strong>
                {vencidos.length} paciente(s) con la fecha de entrega vencida.
              </strong>{" "}
              No se les va a llamar: la entrega ya pasó y confirmarla no tiene
              sentido. Revisa el archivo con el equipo y vuelve a cargarlo con
              las fechas correctas.
            </p>
          </div>
        )}

        {resumen.requierenHumano > 0 && (
          <div className="flex items-start gap-2.5 rounded-xl border border-warn-500/30 bg-warn-50 px-4 py-3 text-sm text-warn-700">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <p>
              <strong>{resumen.requierenHumano}</strong> paciente(s) requieren
              que una persona los atienda (ver el motivo en cada uno).{" "}
              <button
                onClick={() => verDesdeGrafica("requiere_humano")}
                className="font-medium underline underline-offset-2"
              >
                Ver
              </button>
            </p>
          </div>
        )}

        {campana.pacientes.some((p) => p.estadoLlamada === "fallida") && (
          <div className="rounded-xl border border-bad-500/30 bg-bad-50 px-4 py-3 text-sm text-bad-700">
            <p className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>Falló el disparo de una o más llamadas. Detalle del error:</span>
            </p>
            <ul className="mt-2 space-y-1 pl-6 text-xs">
              {campana.pacientes
                .filter((p) => p.estadoLlamada === "fallida")
                .map((p) => (
                  <li key={p.id}>
                    <strong>{p.nombre}:</strong> {p.notas ?? "sin detalle"}
                  </li>
                ))}
            </ul>
          </div>
        )}

        {!graficas && <Avance campana={campana} />}
      </div>

      {graficas && (
        <ReporteCampana campana={campana} />
      )}

      <div id="pacientes" className="no-print scroll-mt-4 space-y-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre o teléfono…"
            className="h-9 w-full rounded-lg border border-border bg-surface pl-9 pr-3 text-sm"
          />
        </div>

        <Vistas
          vistas={vistas}
          activa={filtro}
          onCambiar={setFiltro}
          mostrando={filtrados.length}
          onDescargar={() =>
            void descargarExcel(filtrados, filtro === "todos" ? "" : LABEL[filtro])
          }
        />

        {seleccionIds.length > 0 && (
          <div className="sticky top-2 z-10 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-brand-600/30 bg-brand-50 px-4 py-2.5 text-sm">
            <span className="font-medium text-brand-700">
              {seleccionIds.length} seleccionado(s)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <select
                  value=""
                  onChange={(e) => {
                    const v = e.target.value as EstadoSeguimiento | "";
                    if (!v) return;
                    setEstadoSeguimiento(campana.id, seleccionIds, v, quien);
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
              {!cancelada && (
                <Button
                  size="sm"
                  onClick={() => {
                    reencolar(campana.id, seleccionIds);
                    setSeleccion(new Set());
                  }}
                >
                  <RotateCcw className="size-4" />
                  Volver a llamar
                </Button>
              )}
            </div>
          </div>
        )}

        <PacientesTable
          pacientes={filtrados}
          seleccion={seleccion}
          onToggle={toggle}
          onToggleTodos={toggleTodos}
          onRowClick={(p) => setActivo(p.id)}
          columnaExtra={columnaExtra}
        />
      </div>

      <PacienteModal
        campanaId={campana.id}
        paciente={pacienteActivo}
        contexto="campana"
        onClose={() => setActivo(null)}
      />
    </div>
  );
}

// Con las gráficas ocultas: una sola línea de cómo va la campaña.
function Avance({ campana }: { campana: Campana }) {
  const r = resumirCampana(campana);
  const enProceso = r.pendientes + r.enCurso;
  const segmentos = [
    { n: r.confirmados, c: "bg-ok-500" },
    { n: r.noConfirmados, c: "bg-bad-500" },
    { n: r.requierenHumano, c: "bg-warn-500" },
    { n: r.sinRespuesta + r.fallidas, c: "bg-slate-400" },
    { n: r.enCurso, c: "bg-info-500" },
  ];
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="font-medium text-fg tabular-nums">
          {r.total - enProceso} de {r.total} pacientes con desenlace
        </span>
        <span className="text-xs text-muted tabular-nums">
          {r.enCurso > 0 && `${r.enCurso} en llamada · `}
          {r.pendientes > 0 ? `${r.pendientes} en espera` : "nadie en espera"}
          {r.cancelados > 0 && ` · ${r.cancelados} cancelados`}
        </span>
      </div>
      <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-black/[0.06]">
        {segmentos.map((s, i) =>
          s.n > 0 ? (
            <span
              key={i}
              className={s.c}
              style={{ width: `${(s.n / Math.max(1, r.total)) * 100}%` }}
            />
          ) : null,
        )}
      </div>
    </Card>
  );
}
