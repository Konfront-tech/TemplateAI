"use client";

// El dashboard cuenta una historia en tres partes, en este orden:
//   1. ¿Qué necesita mi atención hoy?  (franja de alertas)
//   2. ¿Cómo vamos?                    (cuatro indicadores y el embudo)
//   3. ¿Dónde está el problema?        (campañas, grupos, días)
// Todo sale de los pacientes de las campañas, así que las cifras cuadran
// entre bloques. Los bloques sin datos no se muestran.

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Pause,
  XCircle,
  PhoneCall,
  UserRoundCheck,
} from "lucide-react";
import { useJivi } from "@/lib/store";
import { useMounted } from "@/lib/use-mounted";
import {
  casosRequierenHumano,
  indicadores,
  porCampana,
  porDia,
  porGrupo,
  type Indicadores,
  type TipoFiltro,
} from "@/lib/stats-dashboard";
import { formatDuracion, porcentaje } from "@/lib/format";
import { TIPO_CAMPANA_LABEL, TIPO_CAMPANA_OPCIONES, type Campana } from "@/lib/types";
import { cn } from "@/lib/cn";
import { CAMPO_AGRUPADOR, sinGrupo } from "@/lib/contactos";
import { Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";

const diaISO = (d: Date) => d.toISOString().slice(0, 10);
const sumarDias = (base: string, n: number) => {
  const d = new Date(base + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return diaISO(d);
};
const diasEntre = (a: string, b: string) =>
  Math.round((Date.parse(b) - Date.parse(a)) / 864e5) + 1;

// El filtro por tipo de campaña solo aparece si hay más de un flujo.
const TIPOS: { id: TipoFiltro; label: string }[] = [
  { id: "general", label: "General" },
  ...TIPO_CAMPANA_OPCIONES.map((t) => ({ id: t, label: TIPO_CAMPANA_LABEL[t] })),
];
const VARIOS_TIPOS = TIPO_CAMPANA_OPCIONES.length > 1;

export default function DashboardPage() {
  const mounted = useMounted();
  const campanas = useJivi((s) => s.campanas);
  const pacientesMaestro = useJivi((s) => s.pacientesMaestro);
  const llamadasManuales = useJivi((s) => s.llamadasManuales);
  const cargado = useJivi((s) => s.cargado);

  const [tipo, setTipo] = useState<TipoFiltro>("general");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");

  // "hoy" = el día más reciente con campañas (útil cuando los datos son de
  // días anteriores).
  const hoy = useMemo(
    () =>
      ([...campanas.map((c) => c.creadaEn)].sort().at(-1) ?? new Date().toISOString()).slice(0, 10),
    [campanas],
  );
  const preset = (n: number | null) => {
    if (n == null) {
      setDesde("");
      setHasta("");
    } else {
      setDesde(sumarDias(hoy, -(n - 1)));
      setHasta(hoy);
    }
  };
  const presetActivo = !desde && !hasta
    ? "todo"
    : hasta === hoy && [7, 30, 90].find((n) => desde === sumarDias(hoy, -(n - 1)))?.toString() || "custom";

  const delTipo = useMemo(
    () => campanas.filter((c) => tipo === "general" || c.tipo === tipo),
    [campanas, tipo],
  );
  const enRango = (c: Campana, d0: string, d1: string) => {
    const d = c.creadaEn.slice(0, 10);
    return (!d0 || d >= d0) && (!d1 || d <= d1);
  };
  const actuales = useMemo(
    () => delTipo.filter((c) => enRango(c, desde, hasta)),
    [delTipo, desde, hasta],
  );
  // El periodo anterior, del mismo largo, para comparar. Solo con un rango.
  const anteriores = useMemo(() => {
    if (!desde || !hasta) return null;
    const largo = diasEntre(desde, hasta);
    const lista = delTipo.filter((c) =>
      enRango(c, sumarDias(desde, -largo), sumarDias(desde, -1)),
    );
    return lista.length ? lista : null;
  }, [delTipo, desde, hasta]);

  const ind = useMemo(() => indicadores(actuales), [actuales]);
  const prev = useMemo(() => (anteriores ? indicadores(anteriores) : null), [anteriores]);

  if (!mounted || !cargado) {
    return <div className="h-64 animate-pulse rounded-xl border border-border" />;
  }

  const manuales = llamadasManuales.filter((l) => {
    const d = l.fecha.slice(0, 10);
    return (!desde || d >= desde) && (!hasta || d <= hasta);
  }).length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description="Qué necesita atención, cómo van las campañas y dónde está el problema."
        actions={
          <LinkButton href="/campanas/nueva" size="sm" variant="primary">
            Nueva campaña
          </LinkButton>
        }
      />

      {/* Filtros: tipo de campaña y rango de fechas */}
      <Card className="flex flex-wrap items-center gap-x-4 gap-y-3 p-3">
        {VARIOS_TIPOS && (
        <div className="flex rounded-lg border border-border bg-black/[0.02] p-0.5">
          {TIPOS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTipo(t.id)}
              className={cn(
                "rounded-md px-3 py-1 text-sm font-medium transition-colors",
                tipo === t.id ? "bg-surface text-fg shadow-sm" : "text-muted hover:text-fg",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              ["7", "7 días"],
              ["30", "30 días"],
              ["90", "90 días"],
              ["todo", "Todo"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              onClick={() => preset(k === "todo" ? null : Number(k))}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                presetActivo === k
                  ? "border-brand-600 bg-brand-600 text-white"
                  : "border-border bg-surface text-muted hover:text-fg",
              )}
            >
              {label}
            </button>
          ))}
          <input
            type="date"
            value={desde}
            max={hasta || undefined}
            onChange={(e) => setDesde(e.target.value)}
            className="h-8 rounded-lg border border-border bg-surface px-2 text-xs"
          />
          <span className="text-xs text-muted">a</span>
          <input
            type="date"
            value={hasta}
            min={desde || undefined}
            onChange={(e) => setHasta(e.target.value)}
            className="h-8 rounded-lg border border-border bg-surface px-2 text-xs"
          />
        </div>
        <span className="ml-auto text-xs text-muted tabular-nums">
          {ind.campanas} campaña(s) · {ind.cargados} paciente(s)
        </span>
      </Card>

      {ind.cargados === 0 ? (
        <EmptyState
          title="Sin campañas en este filtro"
          description="Cambia el rango de fechas o crea una campaña."
        />
      ) : (
        <>
          <Atencion campanas={actuales} />

          <section className="space-y-4">
            <Titulo n={2} texto="¿Cómo vamos?" />
            <Kpis ind={ind} prev={prev} />
            <div className="grid gap-4 lg:grid-cols-3">
              <Embudo ind={ind} className="lg:col-span-2" />
              <div className="space-y-4">
                <Operacion
                  ind={ind}
                  manuales={manuales}
                  base={Object.keys(pacientesMaestro).length}
                />
                {ind.canceladas > 0 && (
                  <Card className="flex items-center gap-3 p-4">
                    <XCircle className="size-5 text-muted" />
                    <div>
                      <p className="text-xs font-medium tracking-wide text-muted uppercase">
                        Campañas canceladas
                      </p>
                      <p className="text-xl font-semibold text-fg tabular-nums">{ind.canceladas}</p>
                      <p className="text-xs text-muted">
                        Sus pacientes sin llamar no cuentan en las métricas.
                      </p>
                    </div>
                  </Card>
                )}
              </div>
            </div>
          </section>

          <section className="space-y-4">
            <Titulo n={3} texto="¿Dónde está el problema?" />
            <TablaCampanas campanas={actuales} tipo={tipo} />
            {/* Sin gráfica por día (menos de 2 días) la tabla ocupa todo el ancho. */}
            <div className={`grid gap-4 ${porDia(actuales).length >= 2 ? "xl:grid-cols-2" : ""}`}>
              <TablaGrupos campanas={actuales} />
              <Tendencia campanas={actuales} />
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function Titulo({ n, texto }: { n: number; texto: string }) {
  return (
    <h2 className="flex items-center gap-2 text-sm font-semibold text-fg">
      <span className="flex size-5 items-center justify-center rounded-full bg-brand-50 text-[11px] text-brand-700">
        {n}
      </span>
      {texto}
    </h2>
  );
}

// --- 1. lo que necesita atención -----------------------------------------

function Atencion({ campanas }: { campanas: Campana[] }) {
  const eventos = casosRequierenHumano(campanas);
  const seguimiento = campanas.reduce(
    (s, c) => s + c.pacientes.filter((p) => p.estadoSeguimiento === "en_seguimiento").length,
    0,
  );
  const llamando = campanas.filter((c) => c.estado === "en_progreso" || c.estado === "en_espera");
  const pausadas = campanas.filter((c) => c.estado === "pausada");
  const nada = eventos.length + seguimiento === 0;

  return (
    <section className="space-y-3">
      <Titulo n={1} texto="¿Qué necesita atención hoy?" />
      {nada ? (
        <div className="flex items-center gap-2.5 rounded-xl border border-ok-500/30 bg-ok-50 px-4 py-3 text-sm text-ok-700">
          <CheckCircle2 className="size-4" />
          <span>
            <strong>Todo al día.</strong> No hay casos que requieran atención abiertos ni
            pacientes esperando seguimiento.
          </span>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {eventos.length > 0 && (
            <Card className="border-warn-500/40 bg-warn-50 p-4">
              <p className="flex items-center gap-2 text-sm font-semibold text-warn-700">
                <AlertTriangle className="size-4" />
                {eventos.length} caso(s) que requieren atención
              </p>
              <p className="mt-0.5 text-xs text-warn-700/80">
                Una persona tiene que atenderlos.
              </p>
              <ul className="mt-2 space-y-1 text-sm">
                {eventos.slice(0, 4).map(({ campana, paciente }) => (
                  <li key={paciente.id}>
                    <Link
                      href={`/campanas/${campana.id}?paciente=${paciente.id}`}
                      className="flex items-center justify-between gap-2 text-warn-700 hover:underline"
                    >
                      <span className="truncate font-medium">{paciente.nombre}</span>
                      <span className="shrink-0 text-xs">{paciente.palabraClave ?? ""}</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {eventos.length > 4 && (
                <Link
                  href="/pacientes?vista=seguimiento&filtro=requiere_humano"
                  className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-warn-700 hover:underline"
                >
                  Ver los {eventos.length} <ArrowRight className="size-3" />
                </Link>
              )}
            </Card>
          )}
          {seguimiento > 0 && (
            <Alerta
              icono={<UserRoundCheck className="size-4" />}
              titulo={`${seguimiento} paciente(s) en seguimiento`}
              detalle="No confirmaron o no contestaron: alguien tiene que llamarles."
              href="/pacientes?vista=seguimiento&filtro=en_seguimiento"
            />
          )}
        </div>
      )}
      {pausadas.length > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-warn-700">
          <Pause className="size-3.5" />
          {pausadas.length} campaña(s) pausada(s):{" "}
          {pausadas.map((c, i) => (
            <span key={c.id}>
              {i > 0 && ", "}
              <Link href={`/campanas/${c.id}`} className="font-medium hover:underline">
                {c.nombre}
              </Link>
            </span>
          ))}
        </p>
      )}
      {llamando.length > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-muted">
          <PhoneCall className="size-3.5 text-info-500" />
          {llamando.length} campaña(s) llamando en este momento:{" "}
          {llamando.map((c, i) => (
            <span key={c.id}>
              {i > 0 && ", "}
              <Link href={`/campanas/${c.id}`} className="font-medium text-fg hover:underline">
                {c.nombre}
              </Link>
            </span>
          ))}
        </p>
      )}
    </section>
  );
}

function Alerta({
  icono,
  titulo,
  detalle,
  href,
}: {
  icono: React.ReactNode;
  titulo: string;
  detalle: string;
  href: string;
}) {
  return (
    <Link href={href} className="group">
      <Card className="h-full p-4 transition-colors group-hover:border-brand-500">
        <p className="flex items-center gap-2 text-sm font-semibold text-fg">
          <span className="text-brand-600">{icono}</span>
          {titulo}
        </p>
        <p className="mt-0.5 text-xs text-muted">{detalle}</p>
        <p className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-700">
          Atender <ArrowRight className="size-3" />
        </p>
      </Card>
    </Link>
  );
}

// --- 2. cómo vamos ------------------------------------------------------

interface Kpi {
  label: string;
  valor: string;
  detalle: string;
  // Diferencia contra el periodo anterior, ya formateada, y si es buena.
  delta?: { texto: string; bueno: boolean } | null;
  tono?: "warn" | "bad";
}

function deltaPct(a: number, b: number | undefined, masEsMejor = true) {
  if (b == null) return null;
  const pts = Math.round((a - b) * 100);
  if (pts === 0) return { texto: "igual que el periodo anterior", bueno: true };
  return {
    texto: `${pts > 0 ? "▲" : "▼"} ${Math.abs(pts)} pts vs periodo anterior`,
    bueno: masEsMejor ? pts > 0 : pts < 0,
  };
}
function deltaNum(a: number, b: number | undefined | null, masEsMejor: boolean, dec = 0) {
  if (b == null) return null;
  const d = Math.round((a - b) * 10 ** dec) / 10 ** dec;
  if (d === 0) return { texto: "igual que el periodo anterior", bueno: true };
  return {
    texto: `${d > 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(dec)} vs periodo anterior`,
    bueno: masEsMejor ? d > 0 : d < 0,
  };
}

function Kpis({ ind, prev }: { ind: Indicadores; prev: Indicadores | null }) {
  const contacto: Kpi = {
    label: "Tasa de contacto",
    valor: porcentaje(ind.contestaron, ind.cargados),
    detalle: `${ind.contestaron} de ${ind.cargados} pacientes contestaron`,
    delta: deltaPct(ind.tasaContacto, prev?.tasaContacto),
  };
  const confirmacion: Kpi = {
    label: "Tasa de confirmación",
    valor: porcentaje(ind.confirmados, ind.pacientesConfirman),
    detalle: `${ind.confirmados} de ${ind.pacientesConfirman} pacientes`,
    delta: deltaPct(ind.tasaConfirmacion, prev?.tasaConfirmacion),
  };
  const atender: Kpi = {
    label: "Por atender",
    valor: String(ind.porAtender),
    detalle: "en seguimiento",
    delta: deltaNum(ind.porAtender, prev?.porAtender, false),
    tono: ind.porAtender > 0 ? "warn" : undefined,
  };
  const eventosKpi: Kpi = {
    label: "Requieren atención (abiertos)",
    valor: String(ind.humanoAbiertos),
    detalle: `${ind.requierenHumano} detectados en el periodo`,
    tono: ind.humanoAbiertos > 0 ? "bad" : undefined,
  };
  const kpis: Kpi[] = [confirmacion, contacto, eventosKpi, atender];

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {kpis.map((k) => (
        <Card key={k.label} className="p-4">
          <p className="text-xs font-medium tracking-wide text-muted uppercase">{k.label}</p>
          <p
            className={cn(
              "mt-1.5 text-3xl font-semibold tabular-nums",
              k.tono === "bad" ? "text-bad-700" : k.tono === "warn" ? "text-warn-700" : "text-fg",
            )}
          >
            {k.valor}
          </p>
          <p className="mt-1 text-xs text-muted">{k.detalle}</p>
          {k.delta && (
            <p className={cn("mt-1 text-xs font-medium", k.delta.bueno ? "text-ok-700" : "text-bad-700")}>
              {k.delta.texto}
            </p>
          )}
        </Card>
      ))}
    </div>
  );
}

// Dónde se pierde la gente: de los pacientes cargados a los que llegaron al
// resultado que buscamos.
function Embudo({ ind, className }: { ind: Indicadores; className?: string }) {
  const pasos: { label: string; n: number; color: string }[] = [
    { label: "Pacientes cargados", n: ind.cargados, color: "bg-brand-100" },
    { label: "Llamados", n: ind.llamados, color: "bg-brand-500/60" },
    { label: "Contestaron", n: ind.contestaron, color: "bg-brand-600" },
    { label: "Confirmados", n: ind.confirmados, color: "bg-ok-500" },
  ];

  return (
    <Card className={cn("p-5", className)}>
      <p className="text-sm font-semibold text-fg">Embudo de pacientes</p>
      <p className="mt-0.5 text-xs text-muted">
        De cuántos se cargaron a cuántos llegaron al final. Entre paso y paso,
        cuántos se pierden.
      </p>
      <ol className="mt-4 space-y-2">
        {pasos.map((p, i) => {
          const antes = i > 0 ? pasos[i - 1].n : null;
          return (
            <li key={p.label}>
              {antes != null && antes - p.n > 0 && (
                <p className="mb-1 pl-1 text-[11px] text-muted">
                  ↓ se pierden {antes - p.n} ({porcentaje(antes - p.n, antes)})
                </p>
              )}
              <div className="flex items-center gap-3">
                <div className="h-8 flex-1 overflow-hidden rounded-lg bg-black/[0.04]">
                  <div
                    className={cn("flex h-full items-center rounded-lg px-3 text-xs font-medium", p.color, i >= 2 ? "text-white" : "text-brand-700")}
                    style={{ width: `${Math.max(8, (p.n / Math.max(1, ind.cargados)) * 100)}%` }}
                  >
                    {p.label}
                  </div>
                </div>
                <span className="w-24 shrink-0 text-right text-sm tabular-nums">
                  <strong className="text-fg">{p.n}</strong>{" "}
                  <span className="text-xs text-muted">{porcentaje(p.n, ind.cargados)}</span>
                </span>
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function Operacion({ ind, manuales, base }: { ind: Indicadores; manuales: number; base: number }) {
  const filas: [string, string][] = [
    ["Campañas", `${ind.campanas}${ind.activas ? ` · ${ind.activas} activa(s)` : ""}`],
    ["Llamadas realizadas por IA", String(ind.llamadas)],
    ["Llamadas manuales", String(manuales)],
    ["Duración promedio", formatDuracion(ind.duracionPromedio)],
    ["Minutos al teléfono", String(ind.minutos)],
    ["Pacientes en la base", String(base)],
  ];
  return (
    <Card className="p-5">
      <p className="text-sm font-semibold text-fg">Operación</p>
      <dl className="mt-3 divide-y divide-border text-sm">
        {filas.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between py-2">
            <dt className="text-muted">{k}</dt>
            <dd className="font-semibold text-fg tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

// --- 3. dónde está el problema -------------------------------------------

// La barra de resultados de un grupo de pacientes, con la paleta fija.
function BarraResultado({ ind }: { ind: Indicadores }) {
  const total = Math.max(1, ind.cargados);
  const segs = [
    { n: ind.confirmados, c: "bg-ok-500" },
    { n: ind.noConfirmados, c: "bg-bad-500" },
    { n: ind.requierenHumano, c: "bg-warn-500" },
    { n: ind.sinRespuesta, c: "bg-slate-400" },
  ];
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-full bg-black/[0.06]">
      {segs.map((s, i) =>
        s.n > 0 ? <span key={i} className={s.c} style={{ width: `${(s.n / total) * 100}%` }} /> : null,
      )}
    </div>
  );
}

function Leyenda() {
  const items: [string, string, boolean?][] = [
    ["bg-ok-500", "Confirmados"],
    ["bg-bad-500", "No confirmados"],
    ["bg-warn-500", "Requiere atención", true],
    ["bg-slate-400", "Sin respuesta"],
  ];
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {items.map(([c, t, icono]) => (
        <span key={t} className="inline-flex items-center gap-1.5">
          <span className={cn("size-2.5 rounded-full", c)} />
          {icono && <AlertTriangle className="size-3 text-warn-500" />}
          {t}
        </span>
      ))}
    </div>
  );
}

function TablaCampanas({ campanas, tipo }: { campanas: Campana[]; tipo: TipoFiltro }) {
  const filas = porCampana(campanas);
  const th = "px-4 py-2 font-medium";
  return (
    <Card className="overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-2 px-5 pt-5 pb-3">
        <div>
          <p className="text-sm font-semibold text-fg">Campañas</p>
          <p className="mt-0.5 text-xs text-muted">De la más reciente a la más antigua.</p>
        </div>
        <Leyenda />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-sm">
          <thead className="border-y border-border bg-black/[0.02] text-left text-xs text-muted">
            <tr>
              <th className={th}>Campaña</th>
              {VARIOS_TIPOS && tipo === "general" && <th className={th}>Tipo</th>}
              <th className={`${th} text-right`}>Pacientes</th>
              <th className={`${th} text-right`}>Contacto</th>
              <th className={`${th} w-[28%]`}>Resultado</th>
              <th className={`${th} text-right`}>Confirmación</th>
              <th className={`${th} text-right`}>Por atender</th>
            </tr>
          </thead>
          <tbody>
            {filas.map(({ campana: c, ind }) => (
              <tr key={c.id} className="border-b border-border last:border-0">
                <td className="px-4 py-2.5">
                  <Link href={`/campanas/${c.id}`} className="font-medium text-fg hover:text-brand-700 hover:underline">
                    {c.nombre}
                  </Link>
                </td>
                {VARIOS_TIPOS && tipo === "general" && (
                  <td className="px-4 py-2.5 text-muted">{TIPO_CAMPANA_LABEL[c.tipo]}</td>
                )}
                <td className="px-4 py-2.5 text-right tabular-nums">{ind.cargados}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{porcentaje(ind.contestaron, ind.cargados)}</td>
                <td className="px-4 py-2.5">
                  <BarraResultado ind={ind} />
                </td>
                <td className="px-4 py-2.5 text-right tabular-nums">
                  <strong className="text-fg">{porcentaje(ind.confirmados, ind.pacientesConfirman)}</strong>
                </td>
                <td className="px-4 py-2.5 text-right">
                  {ind.porAtender > 0 ? (
                    <Link
                      href={`/campanas/${c.id}`}
                      className="inline-flex items-center gap-1 font-semibold text-warn-700 tabular-nums hover:underline"
                    >
                      {ind.porAtender} <ArrowRight className="size-3" />
                    </Link>
                  ) : (
                    <span className="text-muted">0</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// Por el campo con `agrupaMetricas` de config/contactos.ts; sin él no se muestra.
function TablaGrupos({ campanas }: { campanas: Campana[] }) {
  if (!CAMPO_AGRUPADOR) return null;
  const etiqueta = CAMPO_AGRUPADOR.etiqueta;
  const filas = porGrupo(campanas);
  if (filas.length === 0 || (filas.length === 1 && filas[0].grupo === sinGrupo())) return null;
  const th = "px-4 py-2 font-medium";
  return (
    <Card className="overflow-hidden">
      <div className="px-5 pt-5 pb-3">
        <p className="text-sm font-semibold text-fg">Por {etiqueta.toLowerCase()}</p>
        <p className="mt-0.5 text-xs text-muted">
          Cada contacto cuenta según la columna “{etiqueta}” que trae en su campaña.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-y border-border bg-black/[0.02] text-left text-xs text-muted">
            <tr>
              <th className={th}>{etiqueta}</th>
              <th className={`${th} text-right`}>Pacientes</th>
              <th className={`${th} text-right`}>Contacto</th>
              <th className={`${th} text-right`}>Confirmación</th>
              <th className={`${th} text-right`}>Por atender</th>
            </tr>
          </thead>
          <tbody>
            {filas.map(({ grupo, ind }) => (
              <tr key={grupo} className="border-b border-border last:border-0">
                <td className="px-4 py-2.5 font-medium text-fg">{grupo}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{ind.cargados}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{porcentaje(ind.contestaron, ind.cargados)}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">
                  {ind.pacientesConfirman ? porcentaje(ind.confirmados, ind.pacientesConfirman) : "—"}
                </td>
                <td
                  className={cn(
                    "px-4 py-2.5 text-right tabular-nums",
                    ind.porAtender > 0 ? "font-semibold text-warn-700" : "text-muted",
                  )}
                >
                  {ind.porAtender}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// Un punto por día de campaña: cuántos pacientes y cómo terminaron.
function Tendencia({ campanas }: { campanas: Campana[] }) {
  const dias = porDia(campanas);
  if (dias.length < 2) return null;
  const max = Math.max(...dias.map((d) => d.ind.cargados));
  const fmt = (iso: string) =>
    new Date(iso + "T12:00:00Z").toLocaleDateString("es-MX", { day: "2-digit", month: "short" });
  return (
    <Card className="p-5">
      <p className="text-sm font-semibold text-fg">Por día</p>
      <p className="mt-0.5 text-xs text-muted">
        Pacientes de las campañas creadas cada día y cómo terminaron.
      </p>
      <div className="mt-4 flex h-44 items-end gap-2">
        {dias.map(({ fecha, ind }) => {
          const segs = [
            { n: ind.sinRespuesta, c: "bg-slate-400" },
            { n: ind.requierenHumano, c: "bg-warn-500" },
            { n: ind.noConfirmados, c: "bg-bad-500" },
            { n: ind.confirmados, c: "bg-ok-500" },
          ];
          const resto = ind.cargados - segs.reduce((s, x) => s + x.n, 0);
          return (
            <div key={fecha} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
              <span className="text-[10px] text-muted tabular-nums">
                {ind.pacientesConfirman ? porcentaje(ind.confirmados, ind.pacientesConfirman) : ""}
              </span>
              <div
                className="flex w-full max-w-10 flex-col-reverse overflow-hidden rounded-t-md"
                style={{ height: `${(ind.cargados / max) * 100}%` }}
                title={`${fecha} · ${ind.cargados} pacientes`}
              >
                {segs.map((s, i) =>
                  s.n > 0 ? <span key={i} className={s.c} style={{ height: `${(s.n / ind.cargados) * 100}%` }} /> : null,
                )}
                {resto > 0 && (
                  <span className="bg-black/[0.08]" style={{ height: `${(resto / ind.cargados) * 100}%` }} />
                )}
              </div>
              <span className="text-[10px] text-muted">{fmt(fecha)}</span>
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] text-muted">
        Arriba de cada barra: la tasa de confirmación.
      </p>
    </Card>
  );
}
