"use client";

import { useCallback, useRef, useState } from "react";
import { FileSpreadsheet, UploadCloud, X, ClipboardPaste } from "lucide-react";
import { cn } from "@/lib/cn";
import { leerXlsx } from "@/lib/xlsx-read";
import type { FilaExcel } from "@/lib/types";

export interface ArchivoParseado {
  nombreArchivo: string;
  columnas: string[];
  filas: FilaExcel[];
}

const celda = (v: unknown) =>
  v == null
    ? ""
    : v instanceof Date
      ? v.toISOString().slice(0, 10)
      : String(v).trim();

// Primera fila con al menos 2 celdas no vacías = encabezados
// (salta títulos o filas en blanco arriba de la tabla).
function indiceEncabezado(m: unknown[][]): number {
  for (let i = 0; i < m.length; i++) {
    if ((m[i] ?? []).filter((c) => celda(c) !== "").length >= 2) return i;
  }
  return 0;
}

export function matrizAResultado(
  m: unknown[][],
  nombreArchivo: string,
): ArchivoParseado {
  const h = indiceEncabezado(m);
  const encabezados = m[h] ?? [];
  // Un archivo exportado a CSV suele traer decenas de columnas sin título y
  // sin datos al final de cada renglón: no son columnas de la tabla. Una
  // columna sin título pero con datos sí se conserva como "Columna N".
  const cuerpo = m.slice(h + 1);
  const indices = encabezados
    .map((_, i) => i)
    .filter(
      (i) =>
        celda(encabezados[i]) !== "" ||
        cuerpo.some((fila) => celda((fila ?? [])[i]) !== ""),
    );
  const columnas = indices.map((i) => celda(encabezados[i]) || `Columna ${i + 1}`);
  const filas: FilaExcel[] = cuerpo
    .map((fila) => {
      const obj: FilaExcel = {};
      indices.forEach((idx, k) => {
        obj[columnas[k]] = celda((fila ?? [])[idx]);
      });
      return obj;
    })
    .filter((f) => Object.values(f).some((v) => v !== ""));
  return { nombreArchivo, columnas, filas };
}

// Se cuenta en las primeras 10 líneas con texto, no solo en la primera: si el
// archivo trae un título arriba ("Programación de entrega") sin separadores,
// la primera línea no dice nada. Lo que va entre comillas no cuenta: una
// dirección "Calle 1, CDMX" en un archivo con ; no lo vuelve de comas.
function detectarDelimitador(texto: string): string {
  const lineas = texto.split("\n").filter((l) => l.trim()).slice(0, 10);
  let tabs = 0;
  let comas = 0;
  let puntoYComa = 0;
  for (const l of lineas) {
    const fuera = l.replace(/"[^"]*"/g, "");
    tabs += (fuera.match(/\t/g) || []).length;
    comas += (fuera.match(/,/g) || []).length;
    puntoYComa += (fuera.match(/;/g) || []).length;
  }
  if (tabs > 0 && tabs >= comas && tabs >= puntoYComa) return "\t";
  return puntoYComa > comas ? ";" : ",";
}

// Excel en Windows guarda el CSV "delimitado por comas" en Windows-1252, no
// en UTF-8. Leído como UTF-8, "NUÑEZ" llega como "NU�EZ" y el agente dice
// mal el nombre. Se intenta UTF-8 estricto y, si falla, Windows-1252.
async function leerTexto(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

// Parser CSV/TSV con soporte de comillas.
export function parseDelimitado(texto: string): string[][] {
  const t = texto.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!t) return [];
  const d = detectarDelimitador(t);
  const filas: string[][] = [];
  let campo = "";
  let fila: string[] = [];
  let enComillas = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (enComillas) {
      if (ch === '"') {
        if (t[i + 1] === '"') {
          campo += '"';
          i++;
        } else enComillas = false;
      } else campo += ch;
    } else if (ch === '"') {
      enComillas = true;
    } else if (ch === d) {
      fila.push(campo);
      campo = "";
    } else if (ch === "\n") {
      fila.push(campo);
      filas.push(fila);
      fila = [];
      campo = "";
    } else {
      campo += ch;
    }
  }
  fila.push(campo);
  filas.push(fila);
  return filas;
}

export function ExcelDropzone({
  onParsed,
  onError,
}: {
  onParsed: (r: ArchivoParseado) => void;
  onError: (mensaje: string) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [archivo, setArchivo] = useState<string | null>(null);
  const [pegar, setPegar] = useState(false);
  const [texto, setTexto] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  const entregar = useCallback(
    (r: ArchivoParseado) => {
      if (r.filas.length === 0) {
        onError(
          "No se encontraron filas de pacientes debajo del encabezado. Revisa que la tabla tenga títulos de columna y al menos un renglón.",
        );
        return;
      }
      setArchivo(r.nombreArchivo);
      onParsed(r);
    },
    [onParsed, onError],
  );

  const procesar = useCallback(
    async (file: File) => {
      const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
      setCargando(true);
      try {
        let m: unknown[][];
        let detalle = "";

        if (ext === "csv" || ext === "txt" || file.type === "text/csv") {
          m = parseDelimitado(await leerTexto(file));
        } else if (ext === "xls") {
          onError(
            "El archivo está en formato .xls (Excel antiguo). Ábrelo en Excel y usa Archivo → Guardar como → Libro de Excel (.xlsx), o guárdalo como .csv.",
          );
          return;
        } else {
          const r = await leerXlsx(file);
          m = r.matriz;
          detalle = ` (hojas: ${r.hojas.join(", ") || "—"}; hoja usada: ${
            r.hojaUsada
          }; filas leídas: ${m.length})`;
          console.log("[xlsx] lectura", { ...r, muestra: m.slice(0, 3) });
        }

        if (!m || m.length < 2) {
          onError(
            `El archivo no tiene datos suficientes: se necesita una fila de encabezados y al menos una de paciente.${detalle} Si tus datos están en otra hoja, muévelos a la primera; o usa la opción de pegar datos.`,
          );
          return;
        }
        entregar(matrizAResultado(m, file.name));
      } catch (e) {
        console.error(e);
        const msg = e instanceof Error ? e.message : String(e);
        onError(
          `No se pudo leer el archivo (${msg}). Guárdalo de nuevo como .xlsx o .csv, o usa "pegar datos".`,
        );
      } finally {
        setCargando(false);
      }
    },
    [onError, entregar],
  );

  function usarPegado() {
    const m = parseDelimitado(texto);
    if (m.length < 2) {
      onError("Pega al menos la fila de encabezados y una fila de paciente.");
      return;
    }
    entregar(matrizAResultado(m, "datos_pegados.csv"));
    setPegar(false);
  }

  if (pegar) {
    return (
      <div className="rounded-xl border border-border bg-surface p-4">
        <p className="text-sm font-medium text-fg">Pega los datos desde Excel</p>
        <p className="mt-0.5 text-xs text-muted">
          En Excel selecciona el rango (con encabezados), copia (Ctrl+C) y pega
          aquí.
        </p>
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={8}
          placeholder={"Nombre\tApellido paterno\tTeléfono\n..."}
          className="mt-3 w-full rounded-lg border border-border bg-surface px-3 py-2 font-mono text-xs"
        />
        <div className="mt-3 flex gap-2">
          <button
            onClick={usarPegado}
            disabled={!texto.trim()}
            className="h-9 rounded-lg bg-brand-600 px-4 text-sm font-medium text-white hover:bg-brand-700 disabled:opacity-50"
          >
            Usar estos datos
          </button>
          <button
            onClick={() => setPegar(false)}
            className="h-9 rounded-lg border border-border px-4 text-sm text-muted hover:text-fg"
          >
            Cancelar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) procesar(file);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        className={cn(
          "flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition-colors",
          dragging
            ? "border-brand-500 bg-brand-50"
            : "border-border bg-surface hover:border-brand-500/60 hover:bg-brand-50/40",
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx,.xls,.csv,.txt,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) procesar(file);
            e.target.value = "";
          }}
        />
        {cargando ? (
          <p className="text-sm text-muted">Leyendo archivo…</p>
        ) : archivo ? (
          <div className="flex items-center gap-3 rounded-lg border border-border bg-surface px-3 py-2">
            <FileSpreadsheet className="size-5 text-ok-500" />
            <span className="text-sm font-medium text-fg">{archivo}</span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setArchivo(null);
              }}
              className="text-muted hover:text-fg"
            >
              <X className="size-4" />
            </button>
          </div>
        ) : (
          <>
            <UploadCloud className="mb-3 size-8 text-muted" />
            <p className="text-sm font-medium text-fg">
              Arrastra el archivo de pacientes o haz clic para seleccionarlo
            </p>
            <p className="mt-1 text-xs text-muted">
              Excel (.xlsx) o CSV · la fila de encabezados puede tener texto
              arriba, se detecta automáticamente
            </p>
          </>
        )}
      </div>

      <button
        type="button"
        onClick={() => setPegar(true)}
        className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-brand-700 hover:underline"
      >
        <ClipboardPaste className="size-3.5" />
        o pega los datos desde Excel
      </button>
    </div>
  );
}
