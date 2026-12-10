"use client";

// Métricas que cambian según el tipo de campaña. Viven en la página de la
// campaña, en el bloque de gráficas que se puede mostrar u ocultar, y son lo
// que sale al imprimir el reporte (una sola hoja).

import { AlertTriangle } from "lucide-react";
import { MOTIVOS } from "@/config/flujo";
import {
  MOTIVO_NO_CONFIRMADA_LABEL,
  TIPO_CAMPANA_TITULO,
  type Campana,
  type MotivoNoConfirmada,
  type Paciente,
} from "@/lib/types";
import {
  contarMotivos,
  resumirCampana,
  resumirPorGrupo,
} from "@/lib/stats";
import { CAMPO_AGRUPADOR } from "@/lib/contactos";
import { formatDuracion, formatFechaHora, porcentaje } from "@/lib/format";
import { cn } from "@/lib/cn";
import { Card } from "./ui";

// Paleta fija de los resultados: verde confirmado, rojo no confirmado, gris
// sin respuesta y naranja con ícono para "requiere atención" (no se usa para nada
// más). Los motivos de no confirmación llevan cada uno su color (config/flujo.ts),
// distinto de esos cuatro, para que se distingan de un vistazo.
export const MOTIVO_COLOR = Object.fromEntries(
  Object.entries(MOTIVOS).map(([k, v]) => [k, v.color]),
) as Record<MotivoNoConfirmada, string>;

// Por qué no se confirmó. Cada motivo con su color.
export function MotivosNoConfirmada({ pacientes }: { pacientes: Paciente[] }) {
  const motivos = contarMotivos(pacientes);
  const total = motivos.reduce((s, m) => s + m.n, 0);
  return (
    <Card className="p-5 print:p-3">
      <h2 className="text-sm font-semibold text-fg">Motivos de no confirmación</h2>
      {total === 0 ? (
        <p className="mt-3 text-xs text-muted">Nadie quedó sin confirmar.</p>
      ) : (
        <>
          <div className="mt-3 flex h-3 overflow-hidden rounded-full bg-black/[0.05]">
            {motivos.map((m) => (
              <div
                key={m.motivo}
                className={MOTIVO_COLOR[m.motivo]}
                style={{ width: `${(m.n / total) * 100}%` }}
                title={MOTIVO_NO_CONFIRMADA_LABEL[m.motivo]}
              />
            ))}
          </div>
          <ul className="mt-3 space-y-1.5">
            {motivos.map((m) => (
              <li key={m.motivo} className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2 text-fg">
                  <span className={cn("size-2.5 rounded-full", MOTIVO_COLOR[m.motivo])} />
                  {MOTIVO_NO_CONFIRMADA_LABEL[m.motivo]}
                </span>
                <span className="text-xs text-muted tabular-nums">
                  {m.n} · {porcentaje(m.n, total)}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

// Las métricas de la campaña, grupo por grupo (el campo con `agrupaMetricas`
// de config/contactos.ts). Sin ese campo no se muestra.
export function PorGrupo({ campana }: { campana: Campana }) {
  if (!CAMPO_AGRUPADOR) return null;
  const etiqueta = CAMPO_AGRUPADOR.etiqueta;
  const filas = resumirPorGrupo(campana);
  const th = "px-3 py-2.5 font-medium print:py-1";
  const num = "px-3 py-2.5 text-right tabular-nums print:py-1";
  return (
    <Card className="overflow-hidden">
      <div className="px-5 pt-5 pb-3 print:px-3 print:pt-3 print:pb-1">
        <h2 className="text-sm font-semibold text-fg">Por {etiqueta.toLowerCase()}</h2>
        <p className="mt-0.5 text-xs text-muted">
          Sale de la columna “{etiqueta}” de cada contacto en la campaña.
          Confirmados, no confirmados, requieren atención y sin respuesta suman los
          contactos de cada fila.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm print:min-w-0">
          <thead className="border-y border-border bg-black/[0.02] text-left text-xs text-muted">
            <tr>
              <th className={th}>{etiqueta}</th>
              <th className={`${th} text-right`}>Pacientes</th>
              <th className={`${th} text-right`}>Contactados</th>
              <th className={`${th} text-right`}>Confirmados</th>
              <th className={`${th} text-right`}>No confirmados</th>
              <th className={`${th} text-right`}>Requiere atención</th>
              <th className={`${th} text-right`}>Sin respuesta</th>
            </tr>
          </thead>
          <tbody>
            {filas.map(({ grupo, resumen: r }) => (
              <tr key={grupo} className="border-b border-border last:border-0">
                <td className="px-3 py-2.5 font-medium text-fg print:py-1">{grupo}</td>
                <td className={num}>{r.total}</td>
                <td className={num}>
                  {r.contactados}{" "}
                  <span className="text-xs text-muted">{porcentaje(r.contactados, r.total)}</span>
                </td>
                <td className={num}>
                  {r.confirmados}{" "}
                  <span className="text-xs text-muted">
                    {porcentaje(r.confirmados, r.total)}
                  </span>
                </td>
                <td className={num}>{r.noConfirmados}</td>
                <td className={num}>{r.requierenHumano}</td>
                <td className={num}>{r.sinRespuesta}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// --- el reporte ---------------------------------------------------------

// Las gráficas de la campaña. En pantalla se muestran u ocultan; al imprimir
// son lo único que sale, reducido para que quepa en una hoja.
export function ReporteCampana({ campana }: { campana: Campana }) {
  const r = resumirCampana(campana);
  // Todos los porcentajes van sobre el total de pacientes de la campaña.
  const pct = (n: number) => (r.total ? n / r.total : 0);

  return (
    <section className="reporte space-y-4">
      {/* Encabezado: solo en la hoja impresa (en pantalla ya está arriba). */}
      <div className="hidden print:block">
        <p className="text-xs font-medium tracking-wide text-muted uppercase">
          Reporte · {TIPO_CAMPANA_TITULO[campana.tipo]}
        </p>
        <h1 className="text-xl font-semibold text-fg">{campana.nombre}</h1>
        <p className="text-xs text-muted">
          {r.contactados} de {r.total} pacientes contactados ·{" "}
          {porcentaje(r.contactados, r.total)}
          {r.cancelados > 0 && ` · ${r.cancelados} cancelados (no cuentan)`} · generado{" "}
          {formatFechaHora(new Date().toISOString())}
        </p>
      </div>

      <>
          <div
            className="grid grid-cols-2 gap-3 lg:grid-cols-4 print:grid-cols-4 print:gap-2"
          >
            <Resultado
              titulo="Confirmados"
              valor={r.confirmados}
              pct={pct(r.confirmados)}
              tono="ok"
            />
            <Resultado titulo="No confirmados" valor={r.noConfirmados} pct={pct(r.noConfirmados)} tono="bad" />
            <Resultado
              titulo="Requiere atención"
              valor={r.requierenHumano}
              pct={pct(r.requierenHumano)}
              tono="warn"
              icono
            />
            <Resultado
              titulo="Sin respuesta"
              valor={r.sinRespuesta}
              pct={r.total ? r.sinRespuesta / r.total : 0}
              detalle="del total"
              tono="neutral"
            />
          </div>

          {r.total > 0 && (
            <div>
              <div className="flex h-3 overflow-hidden rounded-full bg-black/[0.06]">
                <span className="bg-ok-500" style={{ width: `${(r.confirmados / r.total) * 100}%` }} />
                <span className="bg-bad-500" style={{ width: `${(r.noConfirmados / r.total) * 100}%` }} />
                <span className="bg-warn-500" style={{ width: `${(r.requierenHumano / r.total) * 100}%` }} />
                <span className="bg-slate-400" style={{ width: `${(r.sinRespuesta / r.total) * 100}%` }} />
              </div>
              <p className="mt-1.5 text-xs text-muted">
                Del total de {r.total} pacientes
                {r.pendientes + r.enCurso > 0 &&
                  ` · ${r.pendientes + r.enCurso} todavía en proceso`}
              </p>
            </div>
          )}
      </>

      <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-2 print:gap-2">
        <MotivosNoConfirmada pacientes={campana.pacientes} />
        <Card className="p-5 print:p-3">
          <h2 className="text-sm font-semibold text-fg">Llamadas</h2>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 text-sm print:gap-y-1.5">
            <Dato label="Pacientes contactados" valor={`${r.contactados} de ${r.total}`} />
            <Dato label="Llamadas realizadas" valor={String(campana.pacientes.reduce((s, p) => s + p.intentos, 0))} />
            <Dato label="Duración promedio" valor={formatDuracion(r.duracionPromedioSegundos)} />
            <Dato label="Duración total" valor={formatDuracion(r.duracionTotalSegundos)} />
          </dl>
        </Card>
      </div>

      <PorGrupo campana={campana} />
    </section>
  );
}

function Resultado({
  titulo,
  valor,
  pct,
  detalle = "del total de pacientes",
  tono,
  icono,
}: {
  titulo: string;
  valor: number | string;
  pct?: number;
  detalle?: string;
  tono: "ok" | "bad" | "warn" | "neutral" | "info";
  icono?: boolean;
}) {
  const c = {
    ok: "text-ok-700 bg-ok-50",
    bad: "text-bad-700 bg-bad-50",
    warn: "text-warn-700 bg-warn-50",
    neutral: "text-slate-600 bg-slate-50",
    info: "text-brand-700 bg-brand-50",
  }[tono];
  return (
    <Card className={`p-4 print:p-2.5 ${c}`}>
      <p className="flex items-center gap-1 text-xs font-medium tracking-wide uppercase">
        {icono && <AlertTriangle className="size-3.5" />}
        {titulo}
      </p>
      <p className="mt-1 flex items-baseline gap-2">
        <span className="text-3xl font-semibold tabular-nums print:text-2xl">{valor}</span>
        {pct != null && <span className="text-sm font-medium">{Math.round(pct * 100)}%</span>}
      </p>
      <p className="mt-0.5 text-xs opacity-80">{detalle}</p>
    </Card>
  );
}

function Dato({ label, valor }: { label: string; valor: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="font-semibold text-fg tabular-nums">{valor}</dd>
    </div>
  );
}
