"use client";

// Alta de una campaña a partir del archivo de programación.
//
// El archivo trae el nombre del paciente, pero no su ID: cada fila se cruza
// contra la base de pacientes. Lo que no cuadra —un paciente que no está
// dado de alta, un teléfono que falta, un dato que el guion necesita— queda
// marcado como conflicto en su fila. Quien carga decide: corrige la celda,
// resuelve a qué paciente corresponde, o quita la fila. Mientras quede un
// conflicto, la campaña no se lanza.

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Loader2,
  Phone,
  Trash2,
  TriangleAlert,
  UserPlus,
} from "lucide-react";
import { useJivi } from "@/lib/store";
import { nombreDe, useUsuario } from "@/lib/auth";
import { Button, Card, PageHeader } from "@/components/ui";
import {
  ExcelDropzone,
  type ArchivoParseado,
} from "@/components/excel-dropzone";
import { FormularioPaciente } from "@/components/pacientes-base";
import { hoyCDMX } from "@/lib/format";
import { esColumnaDe, fechaLimiteISO, variablesDe } from "@/lib/retell-vars";
import { descargarPlantillaProgramacion } from "@/lib/export-excel";
import { IndiceNombres, limpiarNombre } from "@/lib/nombres";
import {
  datosDe,
  datosParaPaciente,
  esColumnaNombre,
  esColumnaTelefono,
  problemasDe,
  type Dato,
  type Problema,
} from "@/lib/validar-pacientes";
import {
  TIPO_CAMPANA_DESCRIPCION,
  TIPO_CAMPANA_LABEL,
  TIPO_CAMPANA_OPCIONES,
  TIPO_CAMPANA_TITULO,
  type TipoCampana,
} from "@/lib/types";
import { fetchApi } from "@/lib/api";
import {
  CAMPO_AGRUPADOR,
  CAMPOS_CONTACTO,
  completarCampos,
  esColumnaQueSeCompleta,
} from "@/lib/contactos";
import { coincideColumna } from "@/lib/columnas";

// Una fila del archivo. El `id` no cambia aunque se quiten otras filas: de él
// cuelgan las decisiones que se tomen sobre esa fila.
interface Fila {
  id: number;
  datos: Record<string, string>;
}

interface PacienteBase {
  crmId: string;
  nombre: string;
  datos: Record<string, string>;
}

// Lo que se muestra junto al ID del contacto: su valor del campo agrupador.
const detalleDe = (p: PacienteBase) => (CAMPO_AGRUPADOR ? (p.datos[CAMPO_AGRUPADOR.clave] ?? "") : "");

// El valor que tiene el contacto en el campo de esa columna (se muestra como
// sugerencia en la celda vacía: es el que se usará si no se escribe otro).
const valorDeCampoContacto = (col: string, p: PacienteBase) =>
  p.datos[CAMPOS_CONTACTO.find((c) => coincideColumna(col, c.columnas))?.clave ?? ""] ?? "";

// A qué paciente de la base corresponde una fila.
type Cruce =
  | { estado: "ok"; paciente: PacienteBase; como: "igual" | "orden" | "elegido" }
  // El nombre es casi igual al de alguien: hay que confirmar.
  | { estado: "sugerencia"; candidatos: PacienteBase[] }
  // Coincide con más de uno: hay que elegir.
  | { estado: "varios"; candidatos: PacienteBase[] }
  | { estado: "no_creado" }
  | { estado: "sin_nombre" };

function Dropdown({
  label,
  value,
  onChange,
  columnas,
  opcional,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  columnas: string[];
  opcional?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-fg">
        {label}
        {opcional && <span className="text-muted"> (opcional)</span>}
      </span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-9 w-full rounded-lg border border-border bg-surface px-3 text-sm"
      >
        <option value="">—</option>
        {columnas.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function NuevaCampanaPage() {
  const router = useRouter();
  const crearCampana = useJivi((s) => s.crearCampana);
  const pacientesMaestro = useJivi((s) => s.pacientesMaestro);
  // El responsable es quien está usando la app. Se puede cambiar a mano.
  const { usuario } = useUsuario();
  const [responsableEscrito, setResponsableEscrito] = useState<string | null>(null);
  const representante = responsableEscrito ?? nombreDe(usuario);

  const [parsed, setParsed] = useState<ArchivoParseado | null>(null);
  const [filas, setFilas] = useState<Fila[]>([]);
  const [error, setError] = useState<string | null>(null);

  // El nombre sale del tipo de flujo ("Confirmación de entrega — 2 de octubre")
  // y cambia con él, hasta que alguien lo escribe a mano.
  const [nombreEscrito, setNombreEscrito] = useState<string | null>(null);
  const [colNombre, setColNombre] = useState("");
  const [colTel1, setColTel1] = useState("");
  const [colTel2, setColTel2] = useState("");
  const [colTel3, setColTel3] = useState("");
  const [tipo, setTipo] = useState<TipoCampana>("entrega");
  const [tiposListos, setTiposListos] = useState<string[]>([]);
  const nombre =
    nombreEscrito ??
    `${TIPO_CAMPANA_TITULO[tipo]} — ${new Date().toLocaleDateString("es-MX", {
      day: "2-digit",
      month: "long",
    })}`;
  const [lanzando, setLanzando] = useState(false);

  // Decisiones tomadas en pantalla: "esta fila es este paciente". Se guarda
  // con el nombre que tenía la fila, para que deje de valer si lo cambian.
  const [elegidos, setElegidos] = useState<
    Record<number, { crmId: string; nombre: string }>
  >({});
  const [soloConflictos, setSoloConflictos] = useState(false);
  const [confirmarQuitar, setConfirmarQuitar] = useState(false);
  const [seleccion, setSeleccion] = useState<Set<number>>(new Set());
  // Fila desde la que se está dando de alta a un paciente.
  const [creandoDesde, setCreandoDesde] = useState<number | null>(null);

  useEffect(() => {
    // Qué tipos de llamada están listos para lanzarse.
    fetchApi("/api/retell/estado")
      .then((r) => r.json())
      .then((d) => setTiposListos(d.tipos ?? []))
      .catch(() => setTiposListos([]));
  }, []);

  function handleParsed(r: ArchivoParseado) {
    setError(null);
    setParsed(r);
    setFilas(r.filas.map((datos, id) => ({ id, datos })));
    setElegidos({});
    const cols = r.columnas;
    const tels = cols.filter(esColumnaTelefono);
    setColNombre(cols.find(esColumnaNombre) ?? "");
    setColTel1(
      tels.find((c) => /principal/i.test(c)) ??
        tels.find((c) => !/[23]/.test(c)) ??
        "",
    );
    setColTel2(tels.find((c) => /2/.test(c)) ?? "");
    setColTel3(tels.find((c) => /3/.test(c)) ?? "");
  }

  // Las columnas del archivo.
  const columnas = useMemo(() => [...(parsed?.columnas ?? [])], [parsed]);

  // --- cruce contra la base de pacientes --------------------------------

  const indice = useMemo(
    () =>
      new IndiceNombres<PacienteBase>(
        Object.values(pacientesMaestro).map((p) => ({
          crmId: p.crmId,
          nombre: p.nombreCompleto,
          datos: p.datos,
        })),
      ),
    [pacientesMaestro],
  );

  const revisadas = useMemo(() => {
    const val = (f: Fila, c: string) => (c ? (f.datos[c] ?? "").trim() : "");
    const yaUsados = new Map<string, number>(); // crmId -> primera fila que lo usa

    return filas.map((f, i) => {
      const nombreFila = val(f, colNombre);

      // 1. A qué paciente corresponde.
      let cruce: Cruce;
      const elegido = elegidos[f.id];
      const delElegido =
        elegido && limpiarNombre(elegido.nombre) === limpiarNombre(nombreFila)
          ? indice.porId(elegido.crmId)
          : undefined;
      if (!nombreFila) {
        cruce = { estado: "sin_nombre" };
      } else if (delElegido) {
        cruce = { estado: "ok", paciente: delElegido, como: "elegido" };
      } else {
        const todas = indice.buscar(nombreFila);
        const seguras = todas.filter((c) => c.parecido !== "casi");
        if (seguras.length === 1) {
          cruce = {
            estado: "ok",
            paciente: seguras[0].paciente,
            como: seguras[0].parecido === "igual" ? "igual" : "orden",
          };
        } else if (seguras.length > 1) {
          cruce = { estado: "varios", candidatos: seguras.map((c) => c.paciente) };
        } else if (todas.length > 0) {
          cruce = {
            estado: "sugerencia",
            candidatos: todas.slice(0, 3).map((c) => c.paciente),
          };
        } else {
          cruce = { estado: "no_creado" };
        }
      }
      const paciente = cruce.estado === "ok" ? cruce.paciente : null;

      // 2. Los datos que el flujo necesita. Los campos con `completaCampana`
      //    que la fila no trae se toman del contacto (config/contactos.ts).
      const deLaFila: Record<string, string> = {};
      for (const c of columnas) {
        const v = val(f, c);
        if (v) deLaFila[c] = v;
      }
      const variables = completarCampos(deLaFila, paciente?.datos);

      const problemas: Problema[] = problemasDe(
        {
          nombre: nombreFila,
          crmId: paciente?.crmId ?? "",
          telefonoPrincipal: val(f, colTel1),
          telefono2: val(f, colTel2),
          telefono3: val(f, colTel3),
          variables,
        },
        tipo,
      );

      // 3. El mismo paciente no puede ir dos veces en la campaña.
      if (paciente) {
        const antes = yaUsados.get(paciente.crmId);
        if (antes !== undefined) {
          problemas.push({
            dato: "paciente",
            mensaje: `es el mismo paciente que la fila ${antes + 1}`,
          });
        } else yaUsados.set(paciente.crmId, i);
      }

      // 4. Datos del archivo que actualizarán al paciente al lanzar. Los que
      //    no sean válidos no se guardan; no bloquean, solo se avisan. Los
      //    teléfonos inválidos no entran aquí: esos ya son conflicto.
      const rechazados = datosParaPaciente(deLaFila, {
        principal: val(f, colTel1),
        t2: val(f, colTel2),
        t3: val(f, colTel3),
      }).rechazados.filter((d) => !/^Tel/.test(d.campo));

      return { fila: f, numero: i + 1, nombreFila, cruce, paciente, variables, problemas, rechazados };
    });
  }, [filas, columnas, colNombre, colTel1, colTel2, colTel3, tipo, indice, elegidos]);

  const conConflicto = revisadas.filter((r) => r.problemas.length > 0);
  const conDatosNoValidos = revisadas.filter((r) => r.rechazados.length > 0);
  const listos = revisadas.length - conConflicto.length;
  const visibles = soloConflictos && conConflicto.length > 0 ? conConflicto : revisadas;

  // Cuántas filas tienen cada tipo de conflicto, para el resumen.
  const resumen = useMemo(() => {
    const c: Partial<Record<Dato, number>> = {};
    for (const r of conConflicto)
      for (const d of new Set(r.problemas.map((p) => p.dato))) c[d] = (c[d] ?? 0) + 1;
    return c;
  }, [conConflicto]);

  // Fechas límite que ya pasaron: a esos no se les va a llamar.
  const vencidas = useMemo(() => {
    const hoy = hoyCDMX();
    return filas.filter((f) => {
      const iso = fechaLimiteISO(f.datos, tipo);
      return iso && iso < hoy;
    }).length;
  }, [filas, tipo]);

  const puedeLanzar =
    !!parsed &&
    !!colNombre &&
    !!colTel1 &&
    !!nombre.trim() &&
    !!representante.trim() &&
    filas.length > 0 &&
    conConflicto.length === 0 &&
    tiposListos.includes(tipo);

  function editarCelda(id: number, col: string, valor: string) {
    setFilas((fs) =>
      fs.map((f) => (f.id === id ? { ...f, datos: { ...f.datos, [col]: valor } } : f)),
    );
  }
  function quitarFila(id: number) {
    setFilas((fs) => fs.filter((f) => f.id !== id));
  }
  function elegir(id: number, nombreFila: string, crmId: string) {
    setElegidos((e) => ({ ...e, [id]: { crmId, nombre: nombreFila } }));
  }

  async function lanzar() {
    if (!parsed || !puedeLanzar || lanzando) return;
    setLanzando(true);
    setError(null);
    try {
      // La campaña se guarda en Supabase y queda en la cola. El motor la
      // toma por su cuenta: no hace falta dejar esta pestaña abierta.
      const id = await crearCampana({
        nombre: nombre.trim(),
        descripcion: "",
        creadaPor: representante.trim(),
        archivoOrigen: parsed.nombreArchivo,
        columnas,
        pacientes: revisadas.map((r) => ({
          crmId: r.paciente?.crmId ?? "",
          nombre: r.paciente?.nombre ?? r.nombreFila,
          telefonoPrincipal: (r.fila.datos[colTel1] ?? "").trim(),
          telefono2: colTel2 ? (r.fila.datos[colTel2] ?? "").trim() : "",
          telefono3: colTel3 ? (r.fila.datos[colTel3] ?? "").trim() : "",
          variables: r.variables,
        })),
        tipo,
        lanzar: true,
      });
      router.push(`/campanas/${id}`);
    } catch (e) {
      // El mensaje del servidor tal cual: es lo único que dice qué falló.
      setError(
        e instanceof Error && e.message
          ? e.message
          : "El servidor no respondió. Revisa tu conexión y vuelve a intentar.",
      );
      setLanzando(false);
    }
  }

  // Qué dato alimenta cada columna, para pintar en rojo la celda que falta.
  const datoDeColumna = (col: string): Dato | null =>
    col === colTel1 || col === colTel2 || col === colTel3
      ? "telefono"
      : col === colNombre
        ? "paciente"
        : (variablesDe(tipo).find((v) => esColumnaDe(col, v))?.variable ?? null);

  const totalBase = Object.keys(pacientesMaestro).length;
  const filaCreando = revisadas.find((r) => r.fila.id === creandoDesde);

  return (
    <div className="space-y-6">
      <Link
        href="/campanas"
        className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg"
      >
        <ArrowLeft className="size-4" />
        Campañas
      </Link>

      <PageHeader
        title="Nueva campaña"
        description="Elige el tipo de llamada y carga el archivo de programación (Excel .xlsx o CSV). Cada fila se cruza con la base de pacientes: los pacientes tienen que estar dados de alta antes. Puedes corregir celdas o quitar filas antes de lanzar."
      />

      <Card className="p-5">
        <span className="mb-1.5 block text-xs font-medium text-fg">
          ¿Qué tipo de llamada?
        </span>
        <div className="flex flex-wrap gap-2">
          {TIPO_CAMPANA_OPCIONES.map((t) => {
            const listo = tiposListos.includes(t);
            return (
              <button
                key={t}
                onClick={() => setTipo(t)}
                title={TIPO_CAMPANA_DESCRIPCION[t]}
                className={
                  "rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors " +
                  (tipo === t
                    ? "border-brand-600 bg-brand-600 text-white"
                    : "border-border bg-surface text-muted hover:text-fg")
                }
              >
                {TIPO_CAMPANA_LABEL[t]}
                {!listo && (
                  <span
                    className={
                      "ml-1.5 text-xs " +
                      (tipo === t ? "text-white/70" : "text-muted")
                    }
                  >
                    · sin agente
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <p className="mt-1.5 text-xs text-muted">
          {TIPO_CAMPANA_DESCRIPCION[tipo]}
          {!tiposListos.includes(tipo) && (
            <span className="text-bad-700">
              {" "}
              Este flujo todavía no tiene un agente configurado en Retell,
              así que no se puede lanzar.
            </span>
          )}
        </p>
      </Card>

      {!parsed ? (
        <Card className="p-5">
          {totalBase === 0 && (
            <p className="mb-3 flex items-start gap-2 rounded-lg bg-warn-50 px-3 py-2 text-sm text-warn-700">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              <span>
                Todavía no hay pacientes dados de alta. Cárgalos primero en{" "}
                <Link href="/pacientes" className="font-medium underline">
                  Pacientes
                </Link>
                : sin ellos, todas las filas del archivo saldrían como “no
                está dado de alta”.
              </span>
            </p>
          )}
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted">
              Sube el archivo de programación. ¿No sabes qué columnas lleva?
            </p>
            <Button size="sm" onClick={() => descargarPlantillaProgramacion()}>
              <Download className="size-4" />
              Descargar plantilla
            </Button>
          </div>
          <ExcelDropzone onParsed={handleParsed} onError={setError} />
          {error && (
            <p className="mt-3 flex items-start gap-2 rounded-lg bg-bad-50 px-3 py-2 text-sm text-bad-700">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              {error}
            </p>
          )}
        </Card>
      ) : (
        <>
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm text-ok-700">
                <CheckCircle2 className="size-4" />
                {parsed.nombreArchivo} · {filas.length} fila(s) ·{" "}
                {parsed.columnas.length} columnas
              </p>
              <button
                onClick={() => {
                  setParsed(null);
                  setFilas([]);
                  setElegidos({});
                }}
                className="text-sm text-muted hover:text-fg"
              >
                Cargar otro archivo
              </button>
            </div>

            <div className="mt-4 grid gap-4 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4">
              <Dropdown
                label="Nombre del paciente"
                value={colNombre}
                onChange={setColNombre}
                columnas={parsed.columnas}
              />
              <Dropdown
                label="Teléfono principal"
                value={colTel1}
                onChange={setColTel1}
                columnas={parsed.columnas}
              />
              <Dropdown
                label="Teléfono 2"
                value={colTel2}
                onChange={setColTel2}
                columnas={parsed.columnas}
                opcional
              />
              <Dropdown
                label="Teléfono 3"
                value={colTel3}
                onChange={setColTel3}
                columnas={parsed.columnas}
                opcional
              />
            </div>
            {(!colNombre || !colTel1) && (
              <p className="mt-2 text-xs text-bad-700">
                Falta indicar la columna{" "}
                {!colNombre ? "del nombre del paciente" : ""}
                {!colNombre && !colTel1 ? " y la " : ""}
                {!colTel1 ? "del teléfono" : ""}.
              </p>
            )}
            <p className="mt-2 text-xs text-muted">
              El ID no se toma del archivo: sale del contacto dado de alta que corresponde al nombre de cada fila.
            </p>
          </Card>

          {conConflicto.length > 0 ? (
            <Card className="border-bad-500/30 bg-bad-50 p-4 text-sm text-bad-700">
              <div className="flex items-start gap-2.5">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p>
                    <strong>
                      {conConflicto.length} de {filas.length} filas tienen
                      conflictos.
                    </strong>{" "}
                    La campaña no se puede lanzar hasta resolverlos: corrige
                    la celda en la tabla, indica a qué paciente corresponde, o
                    quita la fila con el bote de basura.
                  </p>
                  <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-0.5">
                    {datosDe(tipo).map((d) =>
                      resumen[d.dato] ? (
                        <li key={d.dato}>
                          {resumen[d.dato]} sin {d.etiqueta}
                        </li>
                      ) : null,
                    )}
                  </ul>
                </div>
              </div>
            </Card>
          ) : (
            filas.length > 0 && (
              <Card className="border-ok-500/30 bg-ok-50 p-4 text-sm text-ok-700">
                <p className="flex items-center gap-2">
                  <CheckCircle2 className="size-4" />
                  Las {filas.length} filas están completas y corresponden a un
                  paciente dado de alta.
                </p>
              </Card>
            )
          )}

          {conDatosNoValidos.length > 0 && (
            <Card className="border-warn-500/30 bg-warn-50 p-4 text-sm text-warn-700">
              <div className="flex items-start gap-2.5">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <div>
                  <p>
                    <strong>
                      {conDatosNoValidos.length} fila(s) traen datos que no se
                      van a guardar en el paciente
                    </strong>{" "}
                    porque no son válidos. No impiden lanzar: al paciente se
                    le queda lo que ya tenía. Si quieres guardarlos,
                    corrígelos en la tabla.
                  </p>
                  <ul className="mt-2 space-y-0.5 text-xs">
                    {conDatosNoValidos.slice(0, 8).map((r) => (
                      <li key={r.fila.id}>
                        Fila {r.numero} · {r.nombreFila || "(sin nombre)"}:{" "}
                        {r.rechazados.map((d) => `${d.campo} "${d.valor}"`).join(", ")}
                      </li>
                    ))}
                  </ul>
                  {conDatosNoValidos.length > 8 && (
                    <p className="mt-1 text-xs">…y {conDatosNoValidos.length - 8} más.</p>
                  )}
                </div>
              </div>
            </Card>
          )}

          {vencidas > 0 && (
            <Card className="border-warn-500/30 bg-warn-50 p-4 text-sm text-warn-700">
              <p className="flex items-start gap-2.5">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <span>
                  <strong>
                    {vencidas} de {filas.length} filas tienen la fecha vencida.
                  </strong>{" "}
                  A esos pacientes no se les va a llamar: la fecha ya pasó.
                  Puedes lanzar de todos modos —a los demás sí se les llama—
                  pero revisa el archivo antes.
                </span>
              </p>
            </Card>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            {conConflicto.length > 0 ? (
              <label className="flex cursor-pointer items-center gap-2 text-sm text-muted">
                <input
                  type="checkbox"
                  checked={soloConflictos && conConflicto.length > 0}
                  onChange={(e) => setSoloConflictos(e.target.checked)}
                  className="size-4"
                />
                Ver solo las filas con conflicto ({conConflicto.length})
              </label>
            ) : (
              <span />
            )}
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-muted">
                Da clic en una celda para corregirla.
              </span>
              {seleccion.size > 0 && (
                <Button
                  size="sm"
                  onClick={() => {
                    setFilas((fs) => fs.filter((f) => !seleccion.has(f.id)));
                    setSeleccion(new Set());
                  }}
                >
                  <Trash2 className="size-4" />
                  Quitar {seleccion.size} seleccionada(s)
                </Button>
              )}
              {conConflicto.length > 0 &&
                (confirmarQuitar ? (
                  <span className="flex items-center gap-2 text-sm text-bad-700">
                    ¿Quitar {conConflicto.length} fila(s)?
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => {
                        const malas = new Set(conConflicto.map((r) => r.fila.id));
                        setFilas((fs) => fs.filter((f) => !malas.has(f.id)));
                        setConfirmarQuitar(false);
                        setSoloConflictos(false);
                      }}
                    >
                      Sí, quitar
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConfirmarQuitar(false)}>
                      No
                    </Button>
                  </span>
                ) : (
                  <Button size="sm" onClick={() => setConfirmarQuitar(true)}>
                    <Trash2 className="size-4" />
                    Eliminar filas con errores
                  </Button>
                ))}
            </div>
          </div>

          <Card className="overflow-hidden">
            <div className="max-h-[520px] overflow-auto">
              <table className="w-full min-w-[900px] text-sm">
                <thead className="sticky top-0 z-10 bg-surface text-left text-xs text-muted shadow-[0_1px_0_var(--color-border)]">
                  <tr>
                    <th className="w-8 px-3 py-2">
                      <input
                        type="checkbox"
                        className="size-4 align-middle"
                        aria-label="Seleccionar todas las filas visibles"
                        checked={
                          visibles.length > 0 && visibles.every((r) => seleccion.has(r.fila.id))
                        }
                        onChange={(e) =>
                          setSeleccion((s) => {
                            const n = new Set(s);
                            for (const r of visibles)
                              if (e.target.checked) n.add(r.fila.id);
                              else n.delete(r.fila.id);
                            return n;
                          })
                        }
                      />
                    </th>
                    <th className="px-3 py-2 font-medium">#</th>
                    <th className="min-w-[260px] px-3 py-2 font-medium">
                      Paciente en la base
                    </th>
                    {columnas.map((c) => (
                      <th key={c} className="px-3 py-2 font-medium whitespace-nowrap">
                        {c}
                      </th>
                    ))}
                    <th className="px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((r) => {
                    const malos = new Set(r.problemas.map((p) => p.dato));
                    const deOtros = r.problemas.filter((p) => p.dato !== "paciente");
                    return (
                      <tr
                        key={r.fila.id}
                        className={
                          "border-t border-border align-top " +
                          (r.problemas.length ? "bg-bad-50/50" : "")
                        }
                      >
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            className="size-4 align-middle"
                            aria-label={`Seleccionar la fila ${r.numero}`}
                            checked={seleccion.has(r.fila.id)}
                            onChange={() =>
                              setSeleccion((s) => {
                                const n = new Set(s);
                                if (n.has(r.fila.id)) n.delete(r.fila.id);
                                else n.add(r.fila.id);
                                return n;
                              })
                            }
                          />
                        </td>
                        <td className="px-3 py-2 tabular-nums text-muted">{r.numero}</td>
                        <td className="px-3 py-2">
                          <CeldaPaciente
                            cruce={r.cruce}
                            repetido={r.problemas.find(
                              (p) => p.dato === "paciente" && r.cruce.estado === "ok",
                            )}
                            onElegir={(crmId) => elegir(r.fila.id, r.nombreFila, crmId)}
                            onCrear={() => setCreandoDesde(r.fila.id)}
                          />
                          {deOtros.length > 0 && (
                            <ul className="mt-1.5 space-y-0.5 text-xs text-bad-700">
                              {deOtros.map((p, i) => (
                                <li key={i}>• {p.mensaje}</li>
                              ))}
                            </ul>
                          )}
                        </td>
                        {columnas.map((c) => {
                          const d = datoDeColumna(c);
                          const mal = !!d && malos.has(d);
                          return (
                            <td key={c} className="px-1 py-1">
                              <input
                                value={r.fila.datos[c] ?? ""}
                                placeholder={
                                  r.paciente && esColumnaQueSeCompleta(c)
                                    ? valorDeCampoContacto(c, r.paciente)
                                    : undefined
                                }
                                onChange={(e) => editarCelda(r.fila.id, c, e.target.value)}
                                size={Math.min(
                                  28,
                                  Math.max(6, (r.fila.datos[c] ?? "").length + 1),
                                )}
                                className={
                                  "h-8 rounded-md border bg-transparent px-2 text-sm text-fg focus:border-brand-600 focus:bg-surface focus:outline-none " +
                                  (mal
                                    ? "border-bad-500 bg-surface"
                                    : "border-transparent hover:border-border")
                                }
                              />
                            </td>
                          );
                        })}
                        <td className="px-3 py-2">
                          <button
                            onClick={() => quitarFila(r.fila.id)}
                            className="text-muted hover:text-bad-500"
                            aria-label="Quitar fila"
                            title="Quitar esta fila de la campaña"
                          >
                            <Trash2 className="size-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {visibles.length === 0 && (
                    <tr>
                      <td
                        colSpan={columnas.length + 4}
                        className="px-3 py-10 text-center text-muted"
                      >
                        {filas.length === 0
                          ? "No quedan filas en la lista."
                          : "Ninguna fila tiene conflictos."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-fg">
                  Nombre de la campaña <span className="text-bad-700">*</span>
                </span>
                <input
                  value={nombre}
                  required
                  aria-invalid={!nombre.trim()}
                  onChange={(e) => setNombreEscrito(e.target.value)}
                  className="h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-medium text-fg">
                  Responsable <span className="text-bad-700">*</span>
                </span>
                <input
                  value={representante}
                  onChange={(e) => setResponsableEscrito(e.target.value)}
                  placeholder="Tu nombre"
                  required
                  aria-invalid={!representante.trim()}
                  className={
                    "h-10 w-full rounded-lg border bg-surface px-3 text-sm " +
                    (representante.trim() ? "border-border" : "border-bad-500")
                  }
                />
                {!representante.trim() && (
                  <span className="mt-1 block text-xs text-bad-700">
                    Escribe tu nombre para poder lanzar la campaña.
                  </span>
                )}
              </label>
            </div>
          </Card>

          {/* Si algo falla al lanzar, el aviso tiene que estar aquí: antes
              solo se dibujaba dentro de la tarjeta de cargar archivo, que ya
              no existe en este punto, y el error se perdía en silencio. */}
          {error && (
            <Card className="border-bad-500/30 bg-bad-50 p-4 text-sm text-bad-700">
              <p className="flex items-start gap-2.5">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <span>
                  <strong>No se pudo lanzar la campaña.</strong> {error}
                </span>
              </p>
            </Card>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm text-muted">
              <p>
                Se llamará a <strong className="text-fg">{listos}</strong>{" "}
                paciente(s).
                {conConflicto.length > 0 && (
                  <span className="text-bad-700">
                    {" "}
                    Resuelve {conConflicto.length} fila(s) con conflicto para
                    poder lanzar.
                  </span>
                )}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <Link href="/campanas" className="text-sm text-muted hover:text-fg">
                Cancelar
              </Link>
              <Button
                variant="primary"
                onClick={lanzar}
                disabled={!puedeLanzar || lanzando}
              >
                {lanzando ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Phone className="size-4" />
                )}
                {lanzando ? "Detonando…" : "Confirmar y lanzar campaña"}
              </Button>
            </div>
          </div>
        </>
      )}

      {/* Dar de alta al paciente de una fila sin salir de aquí. Al crearlo,
          la fila lo encuentra sola. */}
      {filaCreando && (
        <FormularioPaciente
          nombreInicial={filaCreando.nombreFila}
          onClose={() => setCreandoDesde(null)}
        />
      )}

      {lanzando && <LanzandoOverlay total={listos} />}
    </div>
  );
}

// El paciente de la base al que corresponde la fila, o lo que hay que hacer
// para resolverlo.
function CeldaPaciente({
  cruce,
  repetido,
  onElegir,
  onCrear,
}: {
  cruce: Cruce;
  repetido?: Problema;
  onElegir: (crmId: string) => void;
  onCrear: () => void;
}) {
  if (cruce.estado === "ok") {
    return (
      <div>
        <p className="font-medium text-fg">{cruce.paciente.nombre}</p>
        <p className="text-xs tabular-nums text-muted">
          {cruce.paciente.crmId}
          {detalleDe(cruce.paciente) ? ` · ${detalleDe(cruce.paciente)}` : ""}
          {cruce.como === "orden" && " · mismo nombre en otro orden"}
          {cruce.como === "elegido" && " · elegido aquí"}
        </p>
        {repetido && (
          <p className="mt-1 text-xs text-bad-700">• {repetido.mensaje}</p>
        )}
      </div>
    );
  }

  if (cruce.estado === "sin_nombre") {
    return <p className="text-xs text-bad-700">• falta el nombre</p>;
  }

  const boton =
    "rounded-md border border-border bg-surface px-2 py-1 text-left text-xs hover:border-brand-600";

  if (cruce.estado === "no_creado") {
    return (
      <div className="space-y-1.5">
        <p className="text-xs text-bad-700">
          • no está dado de alta como paciente
        </p>
        <button onClick={onCrear} className={boton + " inline-flex items-center gap-1.5 font-medium text-fg"}>
          <UserPlus className="size-3.5" />
          Dar de alta
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <p className="text-xs text-bad-700">
        {cruce.estado === "sugerencia"
          ? "• no está tal cual en la base. ¿Es alguno de estos?"
          : "• hay más de un paciente con ese nombre. ¿Cuál es?"}
      </p>
      <div className="flex flex-col items-start gap-1">
        {cruce.candidatos.map((c) => (
          <button key={c.crmId} onClick={() => onElegir(c.crmId)} className={boton}>
            <span className="font-medium text-fg">{c.nombre}</span>
            <span className="block tabular-nums text-muted">
              {c.crmId}
              {detalleDe(c) ? ` · ${detalleDe(c)}` : ""}
            </span>
          </button>
        ))}
        <button onClick={onCrear} className={boton + " inline-flex items-center gap-1.5 text-muted"}>
          <UserPlus className="size-3.5" />
          Ninguno: dar de alta
        </button>
      </div>
    </div>
  );
}

const PASOS = [
  "Conectando con la central telefónica…",
  "Marcando a los pacientes…",
  "Registrando respuestas…",
  "Abriendo la campaña…",
];

function LanzandoOverlay({ total }: { total: number }) {
  const [ancho, setAncho] = useState(4);
  const [paso, setPaso] = useState(0);

  useEffect(() => {
    const a = window.setTimeout(() => setAncho(100), 60);
    const b = window.setInterval(
      () => setPaso((p) => Math.min(p + 1, PASOS.length - 1)),
      850,
    );
    return () => {
      window.clearTimeout(a);
      window.clearInterval(b);
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="w-full max-w-sm rounded-2xl border border-border bg-surface p-6 text-center shadow-xl">
        <Loader2 className="mx-auto size-8 animate-spin text-brand-600" />
        <p className="mt-4 text-base font-semibold text-fg">Detonando campaña</p>
        <p className="mt-1 text-sm text-muted">{total} llamada(s) en curso</p>
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-black/[0.06]">
          <div
            className="h-full rounded-full bg-brand-600 transition-[width] duration-[3000ms] ease-out"
            style={{ width: `${ancho}%` }}
          />
        </div>
        <p className="mt-3 text-xs text-muted">{PASOS[paso]}</p>
      </div>
    </div>
  );
}
