// Exportación a .xlsx sin dependencias externas.
// Genera un archivo Office Open XML (ZIP "store", sin compresión).

import type { Campana, Paciente } from "./types";
import {
  ESTADO_LLAMADA_LABEL,
  ESTADO_SEGUIMIENTO_LABEL,
  MOTIVO_NO_CONFIRMADA_LABEL,
  RESULTADO_ENTREGA_LABEL,
} from "./types";
import { CAMPO_AGRUPADOR, CAMPOS_CONTACTO, grupoDe, sinGrupo } from "./contactos";
import { ALMACENAMIENTO } from "@/config/almacenamiento";

type Celda = string | number;

const enc = new TextEncoder();

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const u16 = (n: number) => new Uint8Array([n & 255, (n >>> 8) & 255]);
const u32 = (n: number) =>
  new Uint8Array([
    n & 255,
    (n >>> 8) & 255,
    (n >>> 16) & 255,
    (n >>> 24) & 255,
  ]);

let CRC_TABLE: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
      CRC_TABLE[i] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = (c >>> 8) ^ CRC_TABLE[(c ^ bytes[i]) & 0xff];
  }
  return (c ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

function zip(entries: ZipEntry[]): Uint8Array {
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const e of entries) {
    const name = enc.encode(e.name);
    const crc = crc32(e.data);
    const size = e.data.length;

    const lfh = concat([
      u32(0x04034b50),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(size),
      u32(size),
      u16(name.length),
      u16(0),
    ]);
    local.push(lfh, name, e.data);

    const cdr = concat([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(size),
      u32(size),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
    ]);
    central.push(cdr, name);
    offset += lfh.length + name.length + size;
  }

  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const eocd = concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(entries.length),
    u16(entries.length),
    u32(cdSize),
    u32(offset),
    u16(0),
  ]);

  return concat([...local, ...central, eocd]);
}

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function colLetra(n: number): string {
  let s = "";
  n += 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function sheetXml(rows: Celda[][]): string {
  const filas = rows
    .map((fila, r) => {
      const celdas = fila
        .map((valor, c) => {
          const ref = `${colLetra(c)}${r + 1}`;
          if (typeof valor === "number" && Number.isFinite(valor)) {
            return `<c r="${ref}"><v>${valor}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(
            String(valor ?? ""),
          )}</t></is></c>`;
        })
        .join("");
      return `<row r="${r + 1}">${celdas}</row>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${filas}</sheetData></worksheet>`;
}

function nombreHoja(s: string): string {
  return (s.replace(/[[\]:*?/\\]/g, " ").trim().slice(0, 31) || "Hoja1");
}

export function construirXlsx(hoja: string, rows: Celda[][]): Blob {
  const nombre = nombreHoja(hoja);
  const files: ZipEntry[] = [
    {
      name: "[Content_Types].xml",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
      ),
    },
    {
      name: "_rels/.rels",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      ),
    },
    {
      name: "xl/workbook.xml",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(
          nombre,
        )}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      ),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: enc.encode(
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      ),
    },
    { name: "xl/worksheets/sheet1.xml", data: enc.encode(sheetXml(rows)) },
  ];

  const bytes = zip(files);
  return new Blob([bytes as unknown as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export function descargarBlob(nombreArchivo: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nombreArchivo;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function nombreArchivo(base: string): string {
  return `${base.replace(/[^\w\-áéíóúñ ]+/gi, "").trim().replace(/\s+/g, "_")}.xlsx`;
}

function filasDePacientes(campana: Campana, pacientes: Paciente[]): Celda[][] {
  const extra = campana.columnas;
  const encabezado: Celda[] = [
    "ID CRM",
    "Nombre",
    "Teléfono principal",
    "Teléfono 2",
    "Teléfono 3",
    ...extra,
    "Estado de llamada",
    "Resultado",
    "Motivo (no confirmada)",
    "Palabra clave",
    "Intentos",
    "Último intento",
    "Siguiente intento",
    "Duración (s)",
    "Seguimiento",
    "Notas",
    "Bitácora",
    "ID de llamada",
    // Solo si config/almacenamiento.ts guarda la transcripción.
    ...(ALMACENAMIENTO.transcripcion ? ["Transcripción"] : []),
  ];

  const filas = pacientes.map((p): Celda[] => [
    p.crmId,
    p.nombre,
    p.telefonoPrincipal,
    p.telefono2,
    p.telefono3,
    ...extra.map((col) => p.variables[col] ?? ""),
    ESTADO_LLAMADA_LABEL[p.estadoLlamada],
    RESULTADO_ENTREGA_LABEL[p.resultadoEntrega],
    p.motivoNoConfirmada
      ? MOTIVO_NO_CONFIRMADA_LABEL[p.motivoNoConfirmada]
      : "",
    p.palabraClave ?? "",
    p.intentos,
    p.ultimoIntento ?? "",
    p.proximoIntento ?? "",
    p.duracionSegundos ?? "",
    ESTADO_SEGUIMIENTO_LABEL[p.estadoSeguimiento],
    p.notas ?? "",
    p.seguimiento
      .map((n) => `[${n.fecha}] ${n.autor}: ${n.texto}`)
      .join(" | "),
    p.idLlamada ?? "",
    ...(ALMACENAMIENTO.transcripcion ? [p.transcripcion ?? ""] : []),
  ]);

  return [encabezado, ...filas];
}

// Plantillas vacías: solo el encabezado, para que quien arma un archivo sepa qué
// columnas llevar. Son las columnas del archivo que se usa en la práctica.
// La de contactos lleva además un encabezado por cada campo de
// config/contactos.ts.
export const ENCABEZADO_PLANTILLA_PACIENTES: string[] = [
  "ID",
  "Nombre completo",
  ...CAMPOS_CONTACTO.map((c) => c.etiqueta),
];

export const ENCABEZADO_PLANTILLA_PROGRAMACION: string[] = [
  "ID",
  "NOMBRE",
  "FECHA DE ENTREGA",
  "HORARIO ESTIMADO DE ENTREGA",
  "Teléfono 1",
  "Teléfono 2",
  "Teléfono 3",
];

export function descargarPlantillaPacientes() {
  descargarBlob(
    "Plantilla_pacientes.xlsx",
    construirXlsx("Pacientes", [ENCABEZADO_PLANTILLA_PACIENTES]),
  );
}

export function descargarPlantillaProgramacion() {
  descargarBlob(
    "Plantilla_programacion.xlsx",
    construirXlsx("Programación", [ENCABEZADO_PLANTILLA_PROGRAMACION]),
  );
}

export function descargarCampanaExcel(
  campana: Campana,
  pacientes: Paciente[] = campana.pacientes,
  sufijo = "",
) {
  const rows = filasDePacientes(campana, pacientes);
  const blob = construirXlsx(campana.nombre.slice(0, 28), rows);
  descargarBlob(nombreArchivo(campana.nombre + (sufijo ? `_${sufijo}` : "")), blob);
}

// Pacientes de varias campañas (la pestaña de seguimiento de Pacientes). Solo
// las columnas comunes: cada campaña trae las suyas en su propio Excel.
export function descargarPacientesExcel(
  pacientes: Paciente[],
  campanaDe: Record<string, { nombre: string }>,
  nombre: string,
) {
  const rows: Celda[][] = [
    [
      "Campaña",
      "ID CRM",
      "Nombre",
      "Teléfono principal",
      ...(CAMPO_AGRUPADOR ? [CAMPO_AGRUPADOR.etiqueta] : []),
      "Estado de llamada",
      "Resultado",
      "Motivo (no confirmada)",
      "Palabra clave",
      "Intentos",
      "Último intento",
      "Seguimiento",
      "Notas",
    ],
    ...pacientes.map((p): Celda[] => [
      campanaDe[p.id]?.nombre ?? "",
      p.crmId,
      p.nombre,
      p.telefonoPrincipal,
      ...(CAMPO_AGRUPADOR ? [grupoDe(p) === sinGrupo() ? "" : grupoDe(p)] : []),
      ESTADO_LLAMADA_LABEL[p.estadoLlamada],
      RESULTADO_ENTREGA_LABEL[p.resultadoEntrega],
      p.motivoNoConfirmada ? MOTIVO_NO_CONFIRMADA_LABEL[p.motivoNoConfirmada] : "",
      p.palabraClave ?? "",
      p.intentos,
      p.ultimoIntento ?? "",
      ESTADO_SEGUIMIENTO_LABEL[p.estadoSeguimiento],
      p.notas ?? "",
    ]),
  ];
  descargarBlob(nombreArchivo(nombre), construirXlsx("Pacientes", rows));
}
