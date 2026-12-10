"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  X,
  Save,
  Plus,
  Download,
  RotateCcw,
  PhoneCall,
  ChevronRight,
} from "lucide-react";
import { pedir, useJivi } from "@/lib/store";
import { useSesion } from "@/lib/sesion";
import { nombreDe, useUsuario } from "@/lib/auth";
import {
  ESTADO_LLAMADA_LABEL,
  ESTADO_SEGUIMIENTO_LABEL,
  ESTADO_SEGUIMIENTO_OPCIONES,
  MOTIVO_NO_CONFIRMADA_LABEL,
  MOTIVO_NO_CONFIRMADA_OPCIONES,
  RESULTADO_ENTREGA_LABEL,
  RESULTADO_ENTREGA_OPCIONES,
  type EstadoLlamada,
  type EstadoSeguimiento,
  type LlamadaManual,
  type LlamadaMotor,
  type MotivoNoConfirmada,
  type Paciente,
  type ResultadoEntrega,
} from "@/lib/types";
import { formatFechaHora, formatDuracion, formatTelefono } from "@/lib/format";
import { fetchApi } from "@/lib/api";
import { Button } from "./ui";
import {
  EstadoLlamadaBadge,
  EstatusBadge,
  MotivoBadge,
  ResultadoEntregaBadge,
} from "./badges";

const ESTADOS_LLAMADA = Object.keys(ESTADO_LLAMADA_LABEL) as EstadoLlamada[];

const norm = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

// Separa las columnas del archivo: la fecha y el horario van a la franja de
// arriba; el resto queda en "otros datos".
function clasificarVariables(variables: Record<string, string>) {
  let fecha = "";
  let horario = "";
  const otros: [string, string][] = [];
  for (const [k, v] of Object.entries(variables)) {
    const c = norm(k);
    if (!fecha && c.includes("fecha")) fecha = v;
    else if (!horario && (c.includes("horario") || c.includes("hora")))
      horario = v;
    else otros.push([k, v]);
  }
  return { fecha, horario, otros };
}

export function PacienteModal({
  campanaId,
  paciente,
  contexto,
  onClose,
}: {
  campanaId: string;
  paciente: Paciente | null;
  contexto: "campana" | "pacientes";
  onClose: () => void;
}) {
  const registrarCambioEstatus = useJivi((s) => s.registrarCambioEstatus);
  const agregarNota = useJivi((s) => s.agregarNota);
  const reencolar = useJivi((s) => s.reencolar);
  const registrarLlamada = useJivi((s) => s.registrarLlamada);
  // El historial de llamadas de ESTE paciente. Lo pide la ficha al abrirse
  // (antes venía de las últimas 2,000 llamadas de todos y las anteriores al
  // 20-nov-2026 ya no aparecían).
  const [llamadasMotor, setLlamadasMotor] = useState<LlamadaMotor[]>([]);
  const [llamadasManuales, setLlamadasManuales] = useState<LlamadaManual[]>([]);
  const [estadoHistorial, setEstadoHistorial] = useState<"cargando" | "listo" | string>("cargando");
  const [pedirOtraVez, setPedirOtraVez] = useState(0);
  const representante = useSesion((s) => s.representante);
  const setRepresentante = useSesion((s) => s.setRepresentante);
  // Las notas se firman como pausar o cancelar: con el usuario de la sesión y,
  // solo si no tiene nombre, con el que se escribió en "Registrando como".
  const { usuario } = useUsuario();
  const firmaNota = nombreDe(usuario) || representante;

  // editor de estatus (solo contexto campaña)
  const [estadoLlamada, setEstadoLlamada] = useState<EstadoLlamada>("pendiente");
  const [resultado, setResultado] = useState<ResultadoEntrega>("sin_definir");
  const [motivo, setMotivo] = useState<MotivoNoConfirmada | "">("");
  const [seguimiento, setSeguimiento] =
    useState<EstadoSeguimiento>("sin_seguimiento");
  const [palabraClave, setPalabraClave] = useState("");
  const [notas, setNotas] = useState("");
  const [nuevaNota, setNuevaNota] = useState("");

  // formulario "registrar llamada"
  // El teléfono viene con el principal puesto; el resultado NO viene elegido y
  // es obligatorio: así un clic de más no guarda una llamada que nadie hizo.
  const [regTel, setRegTel] = useState("principal");
  const [regResultado, setRegResultado] = useState<ResultadoEntrega | "">("");
  const [regMotivo, setRegMotivo] = useState<MotivoNoConfirmada>("horario");
  const [regPalabra, setRegPalabra] = useState("");
  const [regMin, setRegMin] = useState("");
  const [regNotas, setRegNotas] = useState("");

  // Lo que no se pudo hacer (abrir una grabación). Antes
  // fallaba en silencio.
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  // Al abrir otro paciente, todo se reinicia. Si llegan datos nuevos del
  // MISMO paciente (se agregó una nota, se guardó algo, terminó una llamada
  // de la IA), lo que la persona está escribiendo no se borra: los
  // borradores (nota nueva, llamada a mano) se quedan, y en el estatus solo
  // se actualiza lo que no ha tocado, para no guardar después un valor viejo
  // encima del resultado nuevo.
  const previo = useRef<Paciente | null>(null);
  useEffect(() => {
    if (!paciente) return;
    const antes = previo.current;
    previo.current = paciente;
    if (antes && antes.id === paciente.id) {
      const si = <T,>(actual: T, viejo: T, nuevo: T) => (actual === viejo ? nuevo : actual);
      setEstadoLlamada((v) => si(v, antes.estadoLlamada, paciente.estadoLlamada));
      setResultado((v) => si(v, antes.resultadoEntrega, paciente.resultadoEntrega));
      setMotivo((v) => si(v, antes.motivoNoConfirmada ?? "", paciente.motivoNoConfirmada ?? ""));
      setSeguimiento((v) => si(v, antes.estadoSeguimiento, paciente.estadoSeguimiento));
      setPalabraClave((v) => si(v, antes.palabraClave ?? "", paciente.palabraClave ?? ""));
      setNotas((v) => si(v, antes.notas ?? "", paciente.notas ?? ""));
      return;
    }
    setEstadoLlamada(paciente.estadoLlamada);
    setResultado(paciente.resultadoEntrega);
    setMotivo(paciente.motivoNoConfirmada ?? "");
    setSeguimiento(paciente.estadoSeguimiento);
    setPalabraClave(paciente.palabraClave ?? "");
    setNotas(paciente.notas ?? "");
    setNuevaNota("");
    setRegTel("principal");
    setRegResultado("");
    setRegPalabra("");
    setRegMin("");
    setRegNotas("");
    setAviso(null);
  }, [paciente]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Se vuelve a pedir cuando cambia algo de la llamada del paciente (terminó
  // una llamada, llegó un resultado) o después de registrar una a mano.
  const claveHistorial = paciente
    ? [paciente.id, paciente.crmId, paciente.intentos, paciente.estadoLlamada,
       paciente.ultimoIntento, paciente.resultadoEntrega, pedirOtraVez].join("|")
    : "";
  useEffect(() => {
    if (!paciente) return;
    let vigente = true;
    const q =
      contexto === "campana"
        ? `pacienteId=${encodeURIComponent(paciente.id)}`
        : `crmId=${encodeURIComponent(paciente.crmId)}`;
    pedir<{ llamadasMotor: LlamadaMotor[]; llamadasManuales: LlamadaManual[] }>(
      `/api/historial?${q}`,
    )
      .then((d) => {
        if (!vigente) return;
        setLlamadasMotor(d.llamadasMotor ?? []);
        setLlamadasManuales(d.llamadasManuales ?? []);
        setEstadoHistorial("listo");
      })
      .catch((e) => {
        if (vigente) setEstadoHistorial(e instanceof Error ? e.message : String(e));
      });
    return () => {
      vigente = false;
    };
    // claveHistorial resume lo que importa de `paciente`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claveHistorial, contexto]);

  const bitacora = useMemo(
    () => (paciente ? [...paciente.seguimiento].reverse() : []),
    [paciente],
  );

  const historial = useMemo(() => {
    if (!paciente) return [];
    // Dentro de una campaña el historial es de ESTE paciente (el ID del CRM
    // puede venir repetido en el archivo). En la vista global de pacientes
    // sí se juntan todas las llamadas del mismo ID de CRM.
    // El servidor ya manda solo las de este paciente; el filtro es por si
    // la respuesta llega de un paciente anterior.
    const mio = (l: { pacienteId?: string | null; crmId: string }) =>
      contexto === "campana"
        ? l.pacienteId === paciente.id || (!l.pacienteId && l.crmId === paciente.crmId)
        : l.crmId === paciente.crmId;

    const delMotor = llamadasMotor.filter(mio).map((l) => ({
      id: l.id,
      origen: "IA" as const,
      quien: l.campanaNombre,
      fecha: l.fecha,
      estadoLlamada: l.estadoLlamada,
      resultado: l.resultado,
      motivo: l.motivoNoConfirmada,
      palabra: l.palabraClave,
      duracion: l.duracionSegundos,
      // Lo que pasó en ESTA llamada (no contestaron, buzón…).
      notas: l.estadoLlamada === "completada" ? "" : (l.detalle ?? ""),
      grabacionUrl: l.grabacionUrl,
      transcripcion: l.transcripcion,
      callId: l.idLlamadaExterno,
    }));
    const delAgente = llamadasManuales.filter(mio).map((l) => ({
      id: l.id,
      origen: "Agente" as const,
      quien: l.agente,
      fecha: l.fecha,
      estadoLlamada: "completada" as EstadoLlamada,
      resultado: l.resultado,
      motivo: l.motivoNoConfirmada,
      palabra: l.palabraClave,
      duracion: l.duracionSegundos,
      notas: l.notas,
      grabacionUrl: l.grabacionUrl,
      transcripcion: null as string | null,
      callId: null as string | null,
    }));
    return [...delMotor, ...delAgente].sort((a, b) =>
      (b.fecha || "").localeCompare(a.fecha || ""),
    );
  }, [paciente, contexto, llamadasMotor, llamadasManuales]);

  const datos = useMemo(
    () => clasificarVariables(paciente?.variables ?? {}),
    [paciente],
  );

  if (!paciente) return null;

  const telValor = (k: string) =>
    k === "telefono2"
      ? paciente.telefono2
      : k === "telefono3"
        ? paciente.telefono3
        : paciente.telefonoPrincipal;

  // Mientras haya una llamada en curso no se corrige el estatus ni se registra
  // otra llamada: el resultado de la que está sonando se perdería.
  const enLlamada = paciente.estadoLlamada === "en_curso";

  const sucio =
    contexto === "campana" &&
    (estadoLlamada !== paciente.estadoLlamada ||
      resultado !== paciente.resultadoEntrega ||
      (motivo || null) !== paciente.motivoNoConfirmada ||
      seguimiento !== paciente.estadoSeguimiento ||
      palabraClave !== (paciente.palabraClave ?? "") ||
      notas !== (paciente.notas ?? ""));

  function guardarEstatus() {
    if (!paciente) return;
    const p = paciente;
    void intentar("estatus", () =>
      registrarCambioEstatus(
        campanaId,
        p.id,
        {
          estadoLlamada,
          resultadoEntrega: resultado,
          motivoNoConfirmada:
            resultado === "no_confirmada" ? motivo || "otro" : null,
          palabraClave:
            resultado === "requiere_humano" ? palabraClave.trim() || null : null,
          estadoSeguimiento: seguimiento,
          notas: notas.trim() || null,
        },
        firmaNota,
      ),
    );
  }

  function publicarNota() {
    if (!paciente || !nuevaNota.trim()) return;
    agregarNota(campanaId, paciente.id, firmaNota, nuevaNota);
    setNuevaNota("");
  }

  // Corre una acción y dice si no se pudo.
  async function intentar(clave: string, accion: () => Promise<void>) {
    setAviso(null);
    setOcupado(clave);
    try {
      await accion();
    } catch (e) {
      setAviso(e instanceof Error ? e.message : String(e));
    } finally {
      setOcupado(null);
    }
  }

  // Las grabaciones están en un almacén privado: el servidor entrega un
  // enlace que vence en minutos (ver lib/grabaciones.ts).
  function abrirGrabacion(callId: string) {
    if (!paciente) return;
    const nombre = paciente.nombre;
    void intentar(`g:${callId}`, async () => {
      const r = await fetchApi(
        `/api/grabaciones/${callId}?nombre=${encodeURIComponent(nombre)}`,
      );
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.url) {
        throw new Error(d.error ?? "No se pudo obtener la grabación.");
      }
      // La copia propia se descarga; el enlace de respaldo se abre aparte.
      if (d.propia) window.location.assign(d.url);
      else window.open(d.url, "_blank", "noopener");
    });
  }

  function guardarRegistro() {
    if (!paciente || !regResultado) return;
    const p = paciente;
    void intentar("registro", async () => {
      const aplicado = await registrarLlamada({
      campanaId: contexto === "campana" ? campanaId : (campanaId || null),
      crmId: p.crmId,
      agente: representante,
      telefono: telValor(regTel),
      resultado: regResultado,
      motivoNoConfirmada:
        regResultado === "no_confirmada" ? regMotivo : null,
      palabraClave:
        regResultado === "requiere_humano" ? regPalabra.trim() || null : null,
      duracionSegundos: regMin ? Math.round(Number(regMin) * 60) : null,
      notas: regNotas,
      });
      setRegTel("principal");
      setRegResultado("");
      setRegNotas("");
      setRegPalabra("");
      setRegMin("");
      setPedirOtraVez((n) => n + 1);
      if (!aplicado && campanaId) {
        setAviso(
          "La llamada quedó en el historial, pero el estatus del paciente no cambió: ya tiene una llamada más reciente.",
        );
      }
    });
  }

  const telefonos = [
    paciente.telefonoPrincipal,
    paciente.telefono2,
    paciente.telefono3,
  ].filter(Boolean);

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8">
      <div className="absolute inset-0" onClick={onClose} aria-hidden />
      <div className="relative z-10 w-full max-w-4xl rounded-2xl border border-border bg-surface shadow-xl">
        {/* Encabezado */}
        <div className="sticky top-0 z-20 rounded-t-2xl border-b border-border bg-surface px-5 pt-4 pb-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <h2 className="text-lg font-semibold text-fg">
                  {paciente.crmId ? (
                    <Link
                      href={`/pacientes?paciente=${encodeURIComponent(paciente.crmId)}`}
                      className="underline decoration-brand-500 decoration-2 underline-offset-4 hover:text-brand-700"
                      title="Ver los datos del paciente en la base de pacientes"
                    >
                      {paciente.nombre}
                    </Link>
                  ) : (
                    paciente.nombre
                  )}
                </h2>
                <span className="rounded bg-black/[0.05] px-1.5 py-0.5 text-xs font-medium text-muted tabular-nums">
                  ID CRM {paciente.crmId || "—"}
                </span>
              </div>
              <p className="mt-1 text-sm text-muted tabular-nums">
                {telefonos.map(formatTelefono).join("  ·  ") || "Sin teléfono"}
              </p>
            </div>
            <button
              onClick={onClose}
              className="rounded-lg p-1 text-muted hover:bg-black/[0.04] hover:text-fg"
              aria-label="Cerrar"
            >
              <X className="size-5" />
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <EstatusBadge paciente={paciente} />
            {paciente.resultadoEntrega === "no_confirmada" &&
              paciente.motivoNoConfirmada && (
                <span className="text-xs text-muted">
                  Motivo: {MOTIVO_NO_CONFIRMADA_LABEL[paciente.motivoNoConfirmada]}
                </span>
              )}
            {paciente.palabraClave && (
              <span className="rounded-full bg-warn-50 px-2.5 py-0.5 text-xs font-medium text-warn-700">
                {paciente.palabraClave}
              </span>
            )}
          </div>
        </div>

        {/* Franja de datos clave */}
        <div className="grid grid-cols-2 gap-x-4 gap-y-3 border-b border-border bg-black/[0.015] px-5 py-3 sm:grid-cols-4">
          <Dato label="Fecha de entrega" valor={datos.fecha || "—"} />
          <Dato label="Horario" valor={datos.horario || "—"} />
          <Dato label="Intentos" valor={String(paciente.intentos)} />
          <Dato
            label="Última llamada"
            valor={
              paciente.ultimoIntento
                ? `${formatFechaHora(paciente.ultimoIntento)} · ${formatDuracion(
                    paciente.duracionSegundos,
                  )}`
                : "—"
            }
          />
        </div>

        {/* A todo lo ancho: en una sola columna la lista quedaba muy alta. */}
        {datos.otros.length > 0 && (
          <div className="px-5 pt-5">
            <Desplegable titulo={`Datos completos (${datos.otros.length})`}>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3 md:grid-cols-4">
                {datos.otros.map(([k, v]) => (
                  <Dato key={k} label={k} valor={v} />
                ))}
              </dl>
            </Desplegable>
          </div>
        )}

        {aviso && (
          <p className="mx-5 mt-5 rounded-lg bg-bad-50 px-3 py-2 text-sm text-bad-700">
            {aviso}
          </p>
        )}

        <div className="grid gap-5 p-5 md:grid-cols-2">
          {/* Columna izquierda: acciones */}
          <div className="space-y-4">
            {contexto === "campana" && (
              <Desplegable titulo="Corregir estatus">
                <fieldset
                  disabled={enLlamada}
                  className="m-0 min-w-0 space-y-3 border-0 p-0"
                >
                  {enLlamada && (
                    <p className="rounded-lg bg-warn-50 px-3 py-2 text-xs text-warn-700">
                      Tiene una llamada en curso. Podrás corregir su estatus
                      cuando termine.
                    </p>
                  )}
                  <p className="text-xs leading-relaxed text-muted">
                    Para cuando el estatus que quedó guardado está mal (por
                    ejemplo, la llamada se clasificó como confirmada y no lo
                    era). Cambia el estatus del paciente en esta campaña sin
                    registrar una llamada; el cambio queda anotado en la
                    bitácora. Si tú hablaste con el paciente, usa “Registrar
                    llamada del agente”.
                  </p>
                  <Select
                    label="Estado de la llamada"
                    value={estadoLlamada}
                    onChange={(v) => setEstadoLlamada(v as EstadoLlamada)}
                    options={ESTADOS_LLAMADA.map((e) => [
                      e,
                      ESTADO_LLAMADA_LABEL[e],
                    ])}
                  />
                  <Select
                    label="Resultado"
                    value={resultado}
                    onChange={(v) => setResultado(v as ResultadoEntrega)}
                    options={RESULTADO_ENTREGA_OPCIONES.map((r) => [
                      r,
                      RESULTADO_ENTREGA_LABEL[r],
                    ])}
                  />
                  {resultado === "no_confirmada" && (
                    <Select
                      label="Motivo"
                      value={motivo || "otro"}
                      onChange={(v) => setMotivo(v as MotivoNoConfirmada)}
                      options={MOTIVO_NO_CONFIRMADA_OPCIONES.map((m) => [
                        m,
                        MOTIVO_NO_CONFIRMADA_LABEL[m],
                      ])}
                    />
                  )}
                  {resultado === "requiere_humano" && (
                    <Campo
                      label="Palabra clave"
                      value={palabraClave}
                      onChange={setPalabraClave}
                      placeholder="p. ej. reacción"
                    />
                  )}
                  <Select
                    label="Seguimiento"
                    value={seguimiento}
                    onChange={(v) => setSeguimiento(v as EstadoSeguimiento)}
                    options={ESTADO_SEGUIMIENTO_OPCIONES.map((s) => [
                      s,
                      ESTADO_SEGUIMIENTO_LABEL[s],
                    ])}
                  />
                  <label className="block">
                    <span className="mb-1 block text-xs font-medium text-fg">
                      Notas de la llamada
                    </span>
                    <textarea
                      value={notas}
                      onChange={(e) => setNotas(e.target.value)}
                      rows={2}
                      className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                    />
                  </label>
                  {sucio && (
                    <Button
                      variant="primary"
                      size="sm"
                      className="w-full"
                      onClick={guardarEstatus}
                    >
                      <Save className="size-4" />
                      Guardar cambios
                    </Button>
                  )}
                  <Button
                    size="sm"
                    className="w-full"
                    onClick={() => {
                      reencolar(campanaId, [paciente.id]);
                      onClose();
                    }}
                  >
                    <RotateCcw className="size-4" />
                    Volver a llamar (en la campaña)
                  </Button>
                </fieldset>
              </Desplegable>
            )}

            <section className="space-y-3 rounded-xl border border-brand-600/30 bg-brand-50/40 p-4">
              <p className="flex items-center gap-1.5 text-xs font-medium tracking-wide text-brand-700 uppercase">
                <PhoneCall className="size-3.5" />
                Registrar llamada del agente
              </p>
              {enLlamada && (
                <p className="rounded-lg bg-warn-50 px-3 py-2 text-xs text-warn-700">
                  Tiene una llamada en curso. Podrás registrar la tuya cuando
                  termine.
                </p>
              )}
              <fieldset
                disabled={enLlamada}
                className="m-0 min-w-0 space-y-3 border-0 p-0"
              >
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo
                  label="Registrando como"
                  value={representante}
                  onChange={setRepresentante}
                  placeholder="Tu nombre"
                />
                <Select
                  label="Teléfono usado"
                  value={regTel}
                  onChange={setRegTel}
                  options={[
                    [
                      "principal",
                      `Principal · ${formatTelefono(paciente.telefonoPrincipal)}`,
                    ],
                    ...(paciente.telefono2
                      ? ([
                          [
                            "telefono2",
                            `Tel 2 · ${formatTelefono(paciente.telefono2)}`,
                          ],
                        ] as [string, string][])
                      : []),
                    ...(paciente.telefono3
                      ? ([
                          [
                            "telefono3",
                            `Tel 3 · ${formatTelefono(paciente.telefono3)}`,
                          ],
                        ] as [string, string][])
                      : []),
                  ]}
                />
                <Select
                  label="Resultado"
                  value={regResultado}
                  placeholder="Elige un resultado…"
                  onChange={(v) => setRegResultado(v as ResultadoEntrega)}
                  options={RESULTADO_ENTREGA_OPCIONES.filter(
                    (r) => r !== "sin_definir",
                  ).map((r) => [r, RESULTADO_ENTREGA_LABEL[r]])}
                />
                <Campo
                  label="Duración (minutos)"
                  value={regMin}
                  onChange={setRegMin}
                  placeholder="opcional"
                  type="number"
                />
                {regResultado === "no_confirmada" && (
                  <Select
                    label="Motivo"
                    value={regMotivo}
                    onChange={(v) => setRegMotivo(v as MotivoNoConfirmada)}
                    options={MOTIVO_NO_CONFIRMADA_OPCIONES.map((m) => [
                      m,
                      MOTIVO_NO_CONFIRMADA_LABEL[m],
                    ])}
                  />
                )}
                {regResultado === "requiere_humano" && (
                  <Campo
                    label="Palabra clave"
                    value={regPalabra}
                    onChange={setRegPalabra}
                    placeholder="p. ej. reacción"
                  />
                )}
              </div>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-fg">
                  Notas
                </span>
                <textarea
                  value={regNotas}
                  onChange={(e) => setRegNotas(e.target.value)}
                  rows={2}
                  placeholder="Qué se habló, siguiente paso…"
                  className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
                />
              </label>
              <Button
                variant="primary"
                size="sm"
                className="w-full"
                onClick={guardarRegistro}
                disabled={!regResultado || ocupado === "registro"}
              >
                Registrar llamada
              </Button>
              </fieldset>
            </section>
          </div>

          {/* Columna derecha: historial y bitácora */}
          <div className="space-y-4">
            <section>
              <p className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">
                Historial de llamadas
              </p>
              <ul className="space-y-2">
                {historial.length === 0 && (
                  <li className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted">
                    {estadoHistorial === "cargando"
                      ? "Cargando historial…"
                      : estadoHistorial === "listo"
                        ? "Sin llamadas registradas."
                        : `No se pudo cargar el historial: ${estadoHistorial}`}
                  </li>
                )}
                {historial.map((h) => (
                  <li
                    key={h.id}
                    className="rounded-lg border border-border p-3 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="flex items-center gap-1.5">
                        <span
                          className={
                            "rounded px-1.5 py-0.5 text-[10px] font-medium uppercase " +
                            (h.origen === "Agente"
                              ? "bg-brand-100 text-brand-700"
                              : "bg-black/5 text-muted")
                          }
                        >
                          {h.origen}
                        </span>
                        <span className="truncate text-muted">{h.quien}</span>
                      </span>
                      <span className="shrink-0 text-muted">
                        {formatFechaHora(h.fecha)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      {h.estadoLlamada === "completada" ? (
                        <ResultadoEntregaBadge resultado={h.resultado} />
                      ) : (
                        <EstadoLlamadaBadge estado={h.estadoLlamada} />
                      )}
                      {h.motivo && <MotivoBadge motivo={h.motivo} />}
                      {h.palabra && (
                        <span className="rounded bg-warn-50 px-2 py-0.5 text-xs font-medium text-warn-700">
                          {h.palabra}
                        </span>
                      )}
                      <span className="text-xs text-muted tabular-nums">
                        {formatDuracion(h.duracion)}
                      </span>
                      {h.grabacionUrl && h.callId && (
                        <button
                          onClick={() => abrirGrabacion(h.callId as string)}
                          disabled={ocupado === `g:${h.callId}`}
                          className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:underline disabled:opacity-50"
                        >
                          <Download className="size-3.5" />
                          {ocupado === `g:${h.callId}` ? "Preparando…" : "Grabación"}
                        </button>
                      )}
                    </div>
                    {h.notas && (
                      <p className="mt-1.5 text-xs whitespace-pre-wrap text-fg">
                        {h.notas}
                      </p>
                    )}
                    {h.transcripcion && (
                      <Desplegable titulo="Ver transcripción" plano>
                        <Transcripcion texto={h.transcripcion} />
                      </Desplegable>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            <section>
              <p className="mb-2 text-xs font-medium tracking-wide text-muted uppercase">
                Bitácora de seguimiento
              </p>
              <textarea
                value={nuevaNota}
                onChange={(e) => setNuevaNota(e.target.value)}
                rows={2}
                placeholder="Agregar nota…"
                className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm"
              />
              <Button
                size="sm"
                className="mt-2 w-full"
                onClick={publicarNota}
                disabled={!nuevaNota.trim()}
              >
                <Plus className="size-4" />
                Agregar nota
              </Button>
              <ul className="mt-2 space-y-2">
                {bitacora.map((n) => (
                  <li
                    key={n.id}
                    className="rounded-lg border border-border bg-black/[0.015] p-3 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-muted">
                      <span className="font-medium text-fg">{n.autor}</span>
                      <span className="flex items-center gap-2">
                        {n.automatica && (
                          <span className="rounded bg-black/5 px-1.5 py-0.5 text-[10px] uppercase">
                            Auto
                          </span>
                        )}
                        {formatFechaHora(n.fecha)}
                      </span>
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-fg">{n.texto}</p>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

// La transcripción de Retell viene como "Agent: …" / "User: …" por renglón.
function Transcripcion({ texto }: { texto: string }) {
  const turnos = texto
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const m = l.match(/^(agent|user|assistant|agente|paciente)\s*:\s*(.*)$/i);
      if (!m) return { quien: null, texto: l };
      const quien = /^(agent|assistant|agente)$/i.test(m[1])
        ? "Agente"
        : "Paciente";
      return { quien, texto: m[2].replace(/^"|"$/g, "") };
    });

  return (
    <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
      {turnos.map((t, i) => (
        <p key={i} className="text-xs leading-relaxed">
          {t.quien && (
            <span
              className={
                "mr-1.5 font-medium " +
                (t.quien === "Agente" ? "text-brand-700" : "text-muted")
              }
            >
              {t.quien}:
            </span>
          )}
          <span className="text-fg">{t.texto}</span>
        </p>
      ))}
    </div>
  );
}

function Desplegable({
  titulo,
  children,
  plano,
}: {
  titulo: string;
  children: React.ReactNode;
  plano?: boolean;
}) {
  return (
    <details
      className={
        "group " + (plano ? "mt-1.5" : "rounded-xl border border-border")
      }
    >
      <summary
        className={
          "flex cursor-pointer list-none items-center gap-1 text-xs font-medium " +
          (plano
            ? "text-brand-700 hover:underline"
            : "p-4 tracking-wide text-muted uppercase hover:text-fg")
        }
      >
        <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" />
        {titulo}
      </summary>
      <div className={plano ? "mt-1.5" : "px-4 pb-4"}>{children}</div>
    </details>
  );
}

function Dato({ label, valor }: { label: string; valor: string }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-0.5 font-medium break-words text-fg">{valor}</dd>
    </div>
  );
}

function Select({
  label,
  value,
  onChange,
  options,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: [string, string][];
  // Con esto el campo empieza sin nada elegido.
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-fg">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm"
      >
        {placeholder && (
          <option value="" disabled>
            {placeholder}
          </option>
        )}
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}

function Campo({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-fg">{label}</span>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm"
      />
    </label>
  );
}
