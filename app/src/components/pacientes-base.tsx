"use client";

// La base de pacientes: la lista, el alta de uno, la carga masiva y la
// corrección de datos. Un paciente tiene que estar aquí antes de entrar a una
// campaña.
//
// Las reglas para no crear duplicados están en lib/pacientes-alta.ts. Aquí
// solo se muestran: la pantalla avisa antes de guardar y el servidor vuelve a
// revisar al guardar.

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Download,
  Loader2,
  Plus,
  Search,
  Trash2,
  TriangleAlert,
  UploadCloud,
  X,
} from "lucide-react";
import { useJivi } from "@/lib/store";
import { formatTelefono } from "@/lib/format";
import { descargarPlantillaPacientes } from "@/lib/export-excel";
import {
  datosOpcionales,
  revisarAltas,
  type AltaPaciente,
  type EstadoAlta,
  type RevisionAlta,
} from "@/lib/pacientes-alta";
import {
  hayDato,
  telefonoValido,
  tieneCaracteresRaros,
} from "@/lib/datos-validos";
import type { PacienteMaestro } from "@/lib/types";
import { CAMPO_AGRUPADOR, CAMPOS_CONTACTO, camposDeFila, sinGrupo } from "@/lib/contactos";
import { coincideColumna } from "@/lib/columnas";
import { Button, Card } from "./ui";
import { ExcelDropzone, type ArchivoParseado } from "./excel-dropzone";

const low = (s: string) =>
  s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

// --- la lista -----------------------------------------------------------

export function BasePacientes() {
  const pacientesMaestro = useJivi((s) => s.pacientesMaestro);
  const [busqueda, setBusqueda] = useState("");
  const [agregando, setAgregando] = useState(false);
  const [cargaMasiva, setCargaMasiva] = useState(false);
  // ?paciente=ID abre su ficha: así se llega desde una campaña.
  const desdeEnlace = useSearchParams().get("paciente");
  const [editando, setEditando] = useState<string | null>(desdeEnlace);
  const [orden, setOrden] = useState<{ por: "crmId" | "nombre"; asc: boolean }>({
    por: "nombre",
    asc: true,
  });
  // Filtro por el campo agrupador (config/contactos.ts), si hay.
  // "" = todos; SIN_GRUPO = los que no lo tienen.
  const [grupo, setGrupo] = useState("");

  const pacientes = useMemo(() => Object.values(pacientesMaestro), [pacientesMaestro]);

  const grupos = useMemo(
    () =>
      [...new Set(pacientes.map(grupoDeContacto).filter(Boolean))].sort((a, b) =>
        a.localeCompare(b, "es"),
      ),
    [pacientes],
  );

  const filtrados = useMemo(() => {
    const q = low(busqueda);
    const digitos = busqueda.replace(/\D/g, "");
    const lista = pacientes.filter(
      (p) =>
        (grupo === "" ||
          (grupo === SIN_GRUPO ? !grupoDeContacto(p) : grupoDeContacto(p) === grupo)) &&
        (!q ||
          low(p.nombreCompleto).includes(q) ||
          low(p.crmId).includes(q) ||
          Object.values(p.datos).some((v) => low(v).includes(q)) ||
          (digitos.length >= 4 && p.telefonoPrincipal.replace(/\D/g, "").includes(digitos))),
    );
    const clave = (p: PacienteMaestro) => (orden.por === "crmId" ? p.crmId : p.nombreCompleto);
    // "numeric": B-000035823 y B-000041156 se ordenan por su número.
    return lista.sort(
      (a, b) =>
        clave(a).localeCompare(clave(b), "es", { numeric: true }) * (orden.asc ? 1 : -1),
    );
  }, [pacientes, busqueda, grupo, orden]);

  const ordenarPor = (por: "crmId" | "nombre") =>
    setOrden((o) => ({ por, asc: o.por === por ? !o.asc : true }));

  const sinElGrupo = CAMPO_AGRUPADOR ? pacientes.filter((p) => !grupoDeContacto(p)).length : 0;
  // Con cientos de pacientes no se pintan todos de golpe.
  const TOPE = 200;
  const visibles = filtrados.slice(0, TOPE);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <input
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar por nombre, ID, teléfono o cualquier dato…"
            className="h-9 w-full rounded-lg border border-border bg-surface pl-9 pr-3 text-sm"
          />
        </div>
        {CAMPO_AGRUPADOR && (
          <select
            value={grupo}
            onChange={(e) => setGrupo(e.target.value)}
            className="h-9 rounded-lg border border-border bg-surface px-3 text-sm text-fg"
            aria-label={`Filtrar por ${CAMPO_AGRUPADOR.etiqueta.toLowerCase()}`}
          >
            <option value="">{CAMPO_AGRUPADOR.etiqueta}: todos</option>
            {grupos.map((h) => (
              <option key={h} value={h}>
                {h}
              </option>
            ))}
            <option value={SIN_GRUPO}>{sinGrupo()}</option>
          </select>
        )}
        <Button size="sm" onClick={descargarPlantillaPacientes}>
          <Download className="size-4" />
          Descargar plantilla
        </Button>
        <Button size="sm" onClick={() => setCargaMasiva(true)}>
          <UploadCloud className="size-4" />
          Carga masiva
        </Button>
        <Button size="sm" variant="primary" onClick={() => setAgregando(true)}>
          <Plus className="size-4" />
          Agregar paciente
        </Button>
      </div>

      {CAMPO_AGRUPADOR && pacientes.length > 0 && sinElGrupo > 0 && (
        <p className="text-xs text-muted">
          {sinElGrupo} de {pacientes.length} contactos no tienen{" "}
          {CAMPO_AGRUPADOR.etiqueta.toLowerCase()}. Aparecen como “{sinGrupo()}”
          en los tableros.
        </p>
      )}

      <div className="overflow-x-auto rounded-xl border border-border bg-surface">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="border-b border-border bg-black/[0.02] text-left text-xs text-muted">
            <tr>
              <th className="px-3 py-2.5 font-medium">
                <Ordenable
                  activo={orden.por === "crmId"}
                  asc={orden.asc}
                  onClick={() => ordenarPor("crmId")}
                >
                  ID
                </Ordenable>
              </th>
              <th className="px-3 py-2.5 font-medium">
                <Ordenable
                  activo={orden.por === "nombre"}
                  asc={orden.asc}
                  onClick={() => ordenarPor("nombre")}
                >
                  Nombre
                </Ordenable>
              </th>
              {CAMPO_AGRUPADOR && (
                <th className="px-3 py-2.5 font-medium">{CAMPO_AGRUPADOR.etiqueta}</th>
              )}
              <th className="px-3 py-2.5 font-medium">Teléfono</th>
            </tr>
          </thead>
          <tbody>
            {pacientes.length === 0 && (
              <tr>
                <td colSpan={COLUMNAS_TABLA} className="px-3 py-12 text-center text-muted">
                  Todavía no hay pacientes. Agrega uno o usa la carga masiva
                  con el Excel de pacientes.
                </td>
              </tr>
            )}
            {pacientes.length > 0 && filtrados.length === 0 && (
              <tr>
                <td colSpan={COLUMNAS_TABLA} className="px-3 py-10 text-center text-muted">
                  Ningún paciente coincide con la búsqueda.
                </td>
              </tr>
            )}
            {visibles.map((p) => (
              <tr
                key={p.crmId}
                onClick={() => setEditando(p.crmId)}
                className="cursor-pointer border-b border-border last:border-0 hover:bg-black/[0.02]"
              >
                <td className="px-3 py-2.5 tabular-nums whitespace-nowrap text-muted">
                  {p.crmId}
                </td>
                <td className="px-3 py-2.5 font-medium text-fg">
                  {p.nombreCompleto}
                </td>
                {CAMPO_AGRUPADOR && (
                  <td className="px-3 py-2.5 text-muted">{grupoDeContacto(p) || "—"}</td>
                )}
                <td className="px-3 py-2.5 tabular-nums text-muted whitespace-nowrap">
                  {p.telefonoPrincipal ? formatTelefono(p.telefonoPrincipal) : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-muted">
        {filtrados.length > TOPE
          ? `Mostrando los primeros ${TOPE} de ${filtrados.length}. Usa la búsqueda para encontrar a uno.`
          : `${filtrados.length} de ${pacientes.length} pacientes.`}
      </p>

      {agregando && <FormularioPaciente onClose={() => setAgregando(false)} />}
      {editando && pacientesMaestro[editando] && (
        <FormularioPaciente
          paciente={pacientesMaestro[editando]}
          onClose={() => setEditando(null)}
        />
      )}
      {cargaMasiva && <CargaMasiva onClose={() => setCargaMasiva(false)} />}
    </div>
  );
}

const SIN_GRUPO = "__sin_grupo__";
const COLUMNAS_TABLA = CAMPO_AGRUPADOR ? 4 : 3;
const grupoDeContacto = (p: PacienteMaestro) =>
  CAMPO_AGRUPADOR ? (p.datos[CAMPO_AGRUPADOR.clave] ?? "") : "";

// Encabezado de columna que ordena la tabla al darle clic.
function Ordenable({
  activo,
  asc,
  onClick,
  children,
}: {
  activo: boolean;
  asc: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const Icono = !activo ? ArrowUpDown : asc ? ArrowUp : ArrowDown;
  return (
    <button
      onClick={onClick}
      className={
        "inline-flex items-center gap-1 hover:text-fg " + (activo ? "text-fg" : "")
      }
    >
      {children}
      <Icono className="size-3.5" />
    </button>
  );
}

// --- piezas comunes -----------------------------------------------------

function Ventana({
  titulo,
  ancho = "max-w-lg",
  onClose,
  children,
}: {
  titulo: string;
  ancho?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8">
      <div className="absolute inset-0" onClick={onClose} aria-hidden />
      <div
        className={`relative z-10 w-full ${ancho} rounded-2xl border border-border bg-surface shadow-xl`}
      >
        <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <h2 className="text-base font-semibold text-fg">{titulo}</h2>
          <button
            onClick={onClose}
            className="text-muted hover:text-fg"
            aria-label="Cerrar"
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

function Campo({
  label,
  value,
  onChange,
  placeholder,
  requerido,
  disabled,
  error,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  requerido?: boolean;
  disabled?: boolean;
  error?: string | null;
}) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-fg">
        {label} {requerido && <span className="text-bad-700">*</span>}
      </span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className={
          "h-10 w-full rounded-lg border bg-surface px-3 text-sm disabled:bg-black/[0.03] disabled:text-muted " +
          (error ? "border-bad-500" : "border-border")
        }
      />
      {error && <span className="mt-1 block text-xs text-bad-700">{error}</span>}
    </label>
  );
}

function Aviso({
  tono,
  children,
}: {
  tono: "bad" | "warn";
  children: React.ReactNode;
}) {
  return (
    <div
      className={
        "flex items-start gap-2.5 rounded-lg px-3 py-2.5 text-sm " +
        (tono === "bad" ? "bg-bad-50 text-bad-700" : "bg-warn-50 text-warn-700")
      }
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

// --- alta y corrección de un paciente -----------------------------------

// `nombreInicial`: para abrirlo desde una fila de campaña que no encontró a
// su paciente, con el nombre ya escrito.
export function FormularioPaciente({
  paciente,
  nombreInicial = "",
  onClose,
}: {
  paciente?: PacienteMaestro;
  nombreInicial?: string;
  onClose: () => void;
}) {
  const pacientesMaestro = useJivi((s) => s.pacientesMaestro);
  const crearPacientes = useJivi((s) => s.crearPacientes);
  const editarPaciente = useJivi((s) => s.editarPaciente);
  const eliminarPaciente = useJivi((s) => s.eliminarPaciente);

  const [crmId, setCrmId] = useState(paciente?.crmId ?? "");
  const [nombre, setNombre] = useState(paciente?.nombreCompleto ?? nombreInicial);
  const [telefono, setTelefono] = useState(paciente?.telefonoPrincipal ?? "");
  const [telefono2, setTelefono2] = useState(paciente?.telefono2 ?? "");
  const [telefono3, setTelefono3] = useState(paciente?.telefono3 ?? "");
  // Los campos de config/contactos.ts, por clave.
  const [datos, setDatos] = useState<Record<string, string>>(() =>
    Object.fromEntries(CAMPOS_CONTACTO.map((c) => [c.clave, paciente?.datos[c.clave] ?? ""])),
  );
  // "No, es otra persona": se crea aunque el nombre se parezca al de otro.
  const [distinto, setDistinto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [borrar, setBorrar] = useState(false);

  // La misma revisión que hará el servidor, para avisar mientras se escribe.
  const revision = useMemo<RevisionAlta | null>(() => {
    if (!crmId.trim() || !nombre.trim()) return null;
    const otros = Object.values(pacientesMaestro)
      .filter((p) => p.crmId !== paciente?.crmId)
      .map((p) => ({ crmId: p.crmId, nombre: p.nombreCompleto }));
    return revisarAltas([{ crmId, nombre }], otros)[0];
  }, [crmId, nombre, pacientesMaestro, paciente]);

  // Un teléfono escrito pero inválido detiene el guardado: después se
  // gastaría un intento de llamada en él. Los demás datos opcionales, si no
  // son válidos ("NA", caracteres raros), solo no se guardan.
  const telInvalido = (v: string) => hayDato(v) && !telefonoValido(v);
  const telMal = telInvalido(telefono) || telInvalido(telefono2) || telInvalido(telefono3);
  const { descartados } = datosOpcionales({ crmId, nombre, datos });
  const nombreRaro = tieneCaracteresRaros(nombre) || tieneCaracteresRaros(crmId);
  const bloqueado =
    revision?.estado === "id_repetido" ||
    revision?.estado === "ya_existe" ||
    revision?.estado === "mismo_nombre";
  const pregunta = revision?.estado === "pregunta";
  const puede =
    !!crmId.trim() &&
    !!nombre.trim() &&
    !telMal &&
    !nombreRaro &&
    !bloqueado &&
    (!pregunta || distinto);

  async function guardar() {
    if (!puede || guardando) return;
    setGuardando(true);
    setError(null);
    try {
      if (paciente) {
        await editarPaciente({
          crmId: paciente.crmId,
          nombre,
          telefonoPrincipal: telefono,
          telefono2,
          telefono3,
          datos,
          distinto,
        });
      } else {
        const r = await crearPacientes([
          {
            crmId,
            nombre,
            telefono,
            telefono2,
            telefono3,
            datos,
            distinto,
          },
        ]);
        if (r.creados === 0) {
          setError(r.resultados[0]?.mensaje ?? "No se pudo crear el paciente.");
          setGuardando(false);
          return;
        }
      }
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setGuardando(false);
    }
  }

  return (
    <Ventana
      titulo={paciente ? "Corregir paciente" : "Agregar paciente"}
      onClose={onClose}
    >
      <div className="space-y-4">
        <Campo
          label="ID del paciente"
          value={crmId}
          onChange={(v) => {
            setCrmId(v);
            setDistinto(false);
          }}
          placeholder="B-000036553"
          requerido
          disabled={!!paciente}
        />
        <Campo
          label="Nombre completo"
          value={nombre}
          onChange={(v) => {
            setNombre(v);
            setDistinto(false);
          }}
          placeholder="Nombres y apellidos"
          requerido
        />
        <div className="grid gap-3 sm:grid-cols-3">
          <Campo
            label="Teléfono"
            value={telefono}
            onChange={setTelefono}
            placeholder="10 dígitos"
            error={telInvalido(telefono) ? "Deben ser 10 dígitos." : null}
          />
          <Campo
            label="Teléfono 2"
            value={telefono2}
            onChange={setTelefono2}
            placeholder="10 dígitos"
            error={telInvalido(telefono2) ? "Deben ser 10 dígitos." : null}
          />
          <Campo
            label="Teléfono 3"
            value={telefono3}
            onChange={setTelefono3}
            placeholder="10 dígitos"
            error={telInvalido(telefono3) ? "Deben ser 10 dígitos." : null}
          />
        </div>
        {CAMPOS_CONTACTO.map((c) => (
          <Campo
            key={c.clave}
            label={c.etiqueta}
            value={datos[c.clave] ?? ""}
            onChange={(v) => setDatos((d) => ({ ...d, [c.clave]: v }))}
          />
        ))}

        {nombreRaro && (
          <Aviso tono="bad">
            El ID o el nombre tienen caracteres no válidos (por ejemplo “�”).
          </Aviso>
        )}
        {descartados.length > 0 && (
          <Aviso tono="warn">
            No se va a guardar, por no ser válido: {descartados.join(", ")}.
          </Aviso>
        )}

        {bloqueado && revision && (
          <Aviso tono="bad">
            <strong>No se puede {paciente ? "guardar" : "crear"}.</strong>{" "}
            {revision.estado === "mismo_nombre"
              ? `Ya hay un paciente con ese nombre: ${revision.otro?.nombre} (${revision.otro?.crmId}). No puede haber dos pacientes con el mismo nombre.`
              : revision.estado === "ya_existe"
                ? "Ese paciente ya existe, con ese ID y ese nombre."
                : `El ID ${revision.otro?.crmId} ya es de ${revision.otro?.nombre}.`}
          </Aviso>
        )}

        {pregunta && revision?.otro && (
          <Aviso tono="warn">
            <p>
              <strong>¿Te refieres a este paciente?</strong>
            </p>
            <p className="mt-1">
              {revision.otro.nombre}{" "}
              <span className="tabular-nums">({revision.otro.crmId})</span>
            </p>
            <p className="mt-1 text-xs">
              {revision.parecido === "orden"
                ? "Es el mismo nombre con las palabras en otro orden."
                : "El nombre es casi igual."}
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button size="sm" onClick={onClose}>
                Sí, es el mismo: no {paciente ? "cambiar" : "crear"}
              </Button>
              <Button
                size="sm"
                variant={distinto ? "primary" : "secondary"}
                onClick={() => setDistinto(true)}
              >
                {distinto && <CheckCircle2 className="size-4" />}
                No, es otra persona
              </Button>
            </div>
            {distinto && (
              <p className="mt-2 text-xs">
                Se va a {paciente ? "guardar" : "crear"} como un paciente
                distinto.
              </p>
            )}
          </Aviso>
        )}

        {error && <Aviso tono="bad">{error}</Aviso>}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
          {paciente ? (
            borrar ? (
              <span className="flex items-center gap-2 text-sm text-bad-700">
                ¿Eliminar al paciente?
                <Button
                  size="sm"
                  variant="danger"
                  onClick={async () => {
                    setGuardando(true);
                    try {
                      await eliminarPaciente(paciente.crmId);
                      onClose();
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e));
                      setGuardando(false);
                    }
                  }}
                >
                  Sí, eliminar
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setBorrar(false)}>
                  No
                </Button>
              </span>
            ) : (
              <button
                onClick={() => setBorrar(true)}
                className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-bad-700"
              >
                <Trash2 className="size-4" />
                Eliminar
              </button>
            )
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancelar
            </Button>
            <Button variant="primary" onClick={guardar} disabled={!puede || guardando}>
              {guardando && <Loader2 className="size-4 animate-spin" />}
              {paciente ? "Guardar" : "Crear paciente"}
            </Button>
          </div>
        </div>
      </div>
    </Ventana>
  );
}

// --- carga masiva -------------------------------------------------------

const ETIQUETA: Record<EstadoAlta, string> = {
  nuevo: "Se crea",
  ya_existe: "Ya existía",
  incompleto: "Incompleto",
  id_repetido: "ID repetido",
  mismo_nombre: "Mismo nombre",
  pregunta: "¿Es el mismo?",
};

// Encuentra las columnas del Excel de contactos por su encabezado. Las de
// los campos de config/contactos.ts se reconocen por sus `columnas`.
function detectarColumnas(cols: string[]) {
  const hallar = (test: (c: string) => boolean) => cols.find((c) => test(low(c))) ?? "";
  const deCampo = (c: string) => CAMPOS_CONTACTO.some((k) => coincideColumna(c, k.columnas));
  return {
    id: hallar((c) => c === "id") || hallar((c) => /\bid\b/.test(c)),
    nombre:
      hallar((c) => /nombre/.test(c) && !/doctor|medico/.test(c) && !deCampo(c)) ||
      hallar((c) => /paciente|contacto/.test(c) && !/\bid\b/.test(c) && !deCampo(c)),
    telefono: hallar((c) => /tel|cel|contact/.test(c) && !deCampo(c)),
    campos: CAMPOS_CONTACTO.map((k) => ({
      etiqueta: k.etiqueta,
      columna: cols.find((c) => coincideColumna(c, k.columnas)) ?? "",
    })).filter((x) => x.columna),
  };
}

function CargaMasiva({ onClose }: { onClose: () => void }) {
  const pacientesMaestro = useJivi((s) => s.pacientesMaestro);
  const crearPacientes = useJivi((s) => s.crearPacientes);

  const [archivo, setArchivo] = useState<ArchivoParseado | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Por fila con "¿es el mismo?": true = es otra persona (crear),
  // false = es el mismo (no crear). Sin decidir no se crea.
  const [decisiones, setDecisiones] = useState<Record<number, boolean>>({});
  const [guardando, setGuardando] = useState(false);
  const [creados, setCreados] = useState<number | null>(null);

  const cols = useMemo(
    () => (archivo ? detectarColumnas(archivo.columnas) : null),
    [archivo],
  );

  const filas = useMemo<AltaPaciente[]>(() => {
    if (!archivo || !cols) return [];
    return archivo.filas.map((f) => ({
      crmId: (f[cols.id] ?? "").trim(),
      nombre: (f[cols.nombre] ?? "").trim(),
      telefono: cols.telefono ? (f[cols.telefono] ?? "").trim() : "",
      datos: camposDeFila(f),
    }));
  }, [archivo, cols]);

  const revision = useMemo(() => {
    const base = Object.values(pacientesMaestro).map((p) => ({
      crmId: p.crmId,
      nombre: p.nombreCompleto,
    }));
    return revisarAltas(filas, base);
  }, [filas, pacientesMaestro]);

  const cuenta = useMemo(() => {
    const c: Record<EstadoAlta, number> = {
      nuevo: 0,
      ya_existe: 0,
      incompleto: 0,
      id_repetido: 0,
      mismo_nombre: 0,
      pregunta: 0,
    };
    for (const r of revision) c[r.estado]++;
    return c;
  }, [revision]);

  const conAviso = revision
    .map((r, i) => ({ r, i, p: filas[i] }))
    .filter((x) => x.r.estado !== "nuevo" && x.r.estado !== "ya_existe");
  // Campos que vienen como "NA" o con caracteres raros: el contacto se
  // crea, pero sin ese dato.
  const conCamposMalos = revision.filter(
    (r, i) => r.estado === "nuevo" && datosOpcionales(filas[i]).descartados.length > 0,
  ).length;
  const sinDecidir = revision.filter(
    (r, i) => r.estado === "pregunta" && decisiones[i] === undefined,
  ).length;
  const aCrear =
    cuenta.nuevo +
    revision.filter((r, i) => r.estado === "pregunta" && decisiones[i] === true).length;

  async function crear() {
    if (guardando || aCrear === 0) return;
    setGuardando(true);
    setError(null);
    try {
      const r = await crearPacientes(
        filas.map((p, i) => ({ ...p, distinto: decisiones[i] === true })),
      );
      setCreados(r.creados);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
    setGuardando(false);
  }

  return (
    <Ventana titulo="Carga masiva de pacientes" ancho="max-w-3xl" onClose={onClose}>
      {creados !== null ? (
        <div className="space-y-4 text-center">
          <CheckCircle2 className="mx-auto size-10 text-ok-500" />
          <p className="text-sm text-fg">
            Se {creados === 1 ? "creó" : "crearon"} <strong>{creados}</strong>{" "}
            paciente{creados === 1 ? "" : "s"}.
          </p>
          <Button variant="primary" onClick={onClose}>
            Listo
          </Button>
        </div>
      ) : !archivo ? (
        <div className="space-y-3">
          <p className="text-sm text-muted">
            Sube el Excel de pacientes. Debe traer una columna con el{" "}
            <strong className="text-fg">ID</strong> y otra con el{" "}
            <strong className="text-fg">nombre</strong>; el teléfono y los
            demás datos son opcionales. Antes de crear nada vas a ver qué se va a hacer con
            cada paciente.{" "}
            <button
              type="button"
              onClick={descargarPlantillaPacientes}
              className="font-medium text-brand-600 underline"
            >
              Descargar la plantilla vacía
            </button>
            .
          </p>
          <ExcelDropzone onParsed={(r) => { setError(null); setArchivo(r); }} onError={setError} />
          {error && <Aviso tono="bad">{error}</Aviso>}
        </div>
      ) : !cols?.id || !cols?.nombre ? (
        <div className="space-y-3">
          <Aviso tono="bad">
            No encontré {!cols?.id ? "la columna del ID" : ""}
            {!cols?.id && !cols?.nombre ? " ni " : ""}
            {!cols?.nombre ? "la columna del nombre" : ""}. Las columnas del
            archivo son: {archivo.columnas.join(", ")}.
          </Aviso>
          <Button onClick={() => setArchivo(null)}>Subir otro archivo</Button>
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            <strong className="text-fg">{archivo.nombreArchivo}</strong> ·{" "}
            {filas.length} filas. ID: “{cols.id}” · Nombre: “{cols.nombre}”
            {cols.telefono ? ` · Teléfono: “${cols.telefono}”` : ""}
            {cols.campos.map((x) => ` · ${x.etiqueta}: “${x.columna}”`).join("")}
          </p>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Numero titulo="Se van a crear" n={aCrear} tono="ok" />
            <Numero titulo="Ya existían" n={cuenta.ya_existe} />
            <Numero
              titulo="Hay que decidir"
              n={sinDecidir}
              tono={sinDecidir ? "warn" : undefined}
            />
            <Numero
              titulo="No se crean"
              n={cuenta.id_repetido + cuenta.mismo_nombre + cuenta.incompleto}
              tono={
                cuenta.id_repetido + cuenta.mismo_nombre + cuenta.incompleto
                  ? "bad"
                  : undefined
              }
            />
          </div>

          {conAviso.length > 0 && (
            <div className="max-h-[320px] overflow-auto rounded-xl border border-border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-surface text-left text-xs text-muted">
                  <tr className="border-b border-border">
                    <th className="px-3 py-2 font-medium">Paciente</th>
                    <th className="px-3 py-2 font-medium">Qué pasa</th>
                  </tr>
                </thead>
                <tbody>
                  {conAviso.map(({ r, i, p }) => (
                    <tr key={i} className="border-b border-border last:border-0 align-top">
                      <td className="px-3 py-2">
                        <span className="font-medium text-fg">{p.nombre || "(sin nombre)"}</span>
                        <span className="block text-xs tabular-nums text-muted">
                          {p.crmId || "(sin ID)"}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={
                            "rounded-full px-2 py-0.5 text-xs font-medium " +
                            (r.estado === "pregunta"
                              ? "bg-warn-50 text-warn-700"
                              : "bg-bad-50 text-bad-700")
                          }
                        >
                          {ETIQUETA[r.estado]}
                        </span>
                        <span className="mt-1 block text-xs text-muted">{r.mensaje}</span>
                        {r.estado === "pregunta" && (
                          <span className="mt-1.5 flex flex-wrap gap-1.5">
                            <Opcion
                              activa={decisiones[i] === false}
                              onClick={() => setDecisiones({ ...decisiones, [i]: false })}
                            >
                              Sí es el mismo: no crear
                            </Opcion>
                            <Opcion
                              activa={decisiones[i] === true}
                              onClick={() => setDecisiones({ ...decisiones, [i]: true })}
                            >
                              No, es otra persona: crear
                            </Opcion>
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {conCamposMalos > 0 && (
            <p className="text-xs text-warn-700">
              {conCamposMalos} contacto(s) traen algún dato que no es válido
              (“NA”, vacío entre comillas o caracteres raros). Se crean sin ese
              dato; se puede capturar después.
            </p>
          )}
          {sinDecidir > 0 && (
            <p className="text-xs text-warn-700">
              {sinDecidir} paciente(s) se parecen a otro y falta que digas si
              son la misma persona. Los que no decidas no se crean.
            </p>
          )}
          {error && <Aviso tono="bad">{error}</Aviso>}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
            <button
              onClick={() => { setArchivo(null); setDecisiones({}); }}
              className="text-sm text-muted hover:text-fg"
            >
              Subir otro archivo
            </button>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={onClose}>
                Cancelar
              </Button>
              <Button variant="primary" onClick={crear} disabled={guardando || aCrear === 0}>
                {guardando && <Loader2 className="size-4 animate-spin" />}
                Crear {aCrear} paciente{aCrear === 1 ? "" : "s"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </Ventana>
  );
}

function Numero({
  titulo,
  n,
  tono,
}: {
  titulo: string;
  n: number;
  tono?: "ok" | "warn" | "bad";
}) {
  const clase =
    tono === "ok"
      ? "bg-ok-50 text-ok-700"
      : tono === "warn"
        ? "bg-warn-50 text-warn-700"
        : tono === "bad"
          ? "bg-bad-50 text-bad-700"
          : "bg-black/[0.03] text-fg";
  return (
    <Card className={`p-3 text-center ${clase}`}>
      <p className="text-xl font-semibold tabular-nums">{n}</p>
      <p className="text-[11px]">{titulo}</p>
    </Card>
  );
}

function Opcion({
  activa,
  onClick,
  children,
}: {
  activa: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={
        "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors " +
        (activa
          ? "border-brand-600 bg-brand-600 text-white"
          : "border-border bg-surface text-muted hover:text-fg")
      }
    >
      {children}
    </button>
  );
}
