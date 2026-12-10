// Lector de .xlsx sin dependencias. Descomprime el ZIP con la API nativa
// del navegador (DecompressionStream) y parsea el XML con DOMParser.
// Lee todas las hojas y devuelve la que tenga más filas con datos.

const td = new TextDecoder();

function le(b: Uint8Array, o: number, n: number): number {
  let v = 0;
  for (let i = n - 1; i >= 0; i--) v = v * 256 + b[o + i];
  return v;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(ds);
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

async function unzip(buf: Uint8Array): Promise<Map<string, Uint8Array>> {
  let eocd = -1;
  const min = Math.max(0, buf.length - 22 - 65536);
  for (let i = buf.length - 22; i >= min; i--) {
    if (
      buf[i] === 0x50 &&
      buf[i + 1] === 0x4b &&
      buf[i + 2] === 0x05 &&
      buf[i + 3] === 0x06
    ) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("el archivo no es un .xlsx válido (ZIP no encontrado)");

  const count = le(buf, eocd + 10, 2);
  let p = le(buf, eocd + 16, 4);
  const out = new Map<string, Uint8Array>();

  for (let n = 0; n < count; n++) {
    if (le(buf, p, 4) !== 0x02014b50) break;
    const method = le(buf, p + 10, 2);
    const compSize = le(buf, p + 20, 4);
    const fnLen = le(buf, p + 28, 2);
    const extraLen = le(buf, p + 30, 2);
    const commentLen = le(buf, p + 32, 2);
    const lho = le(buf, p + 42, 4);
    const name = td.decode(buf.subarray(p + 46, p + 46 + fnLen));

    const lfnLen = le(buf, lho + 26, 2);
    const lextraLen = le(buf, lho + 28, 2);
    const start = lho + 30 + lfnLen + lextraLen;
    const raw = buf.subarray(start, start + compSize);

    let data: Uint8Array;
    if (method === 0) data = raw;
    else if (method === 8) data = await inflateRaw(raw);
    else throw new Error(`compresión ZIP no soportada (método ${method})`);

    out.set(name, data);
    p += 46 + fnLen + extraLen + commentLen;
  }
  return out;
}

function xml(bytes: Uint8Array | undefined): Document | null {
  if (!bytes) return null;
  return new DOMParser().parseFromString(td.decode(bytes), "application/xml");
}

function readShared(doc: Document | null): string[] {
  if (!doc) return [];
  return Array.from(doc.getElementsByTagName("si")).map((si) =>
    Array.from(si.getElementsByTagName("t"))
      .map((t) => t.textContent ?? "")
      .join(""),
  );
}

function readDateXfs(doc: Document | null): Set<number> {
  const dates = new Set<number>();
  if (!doc) return dates;
  const builtin = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
  const custom = new Set<number>();
  for (const nf of Array.from(doc.getElementsByTagName("numFmt"))) {
    const id = Number(nf.getAttribute("numFmtId"));
    const code = (nf.getAttribute("formatCode") || "").toLowerCase();
    const limpio = code.replace(/\[[^\]]*\]/g, "").replace(/"[^"]*"/g, "");
    if (/[dmy]/.test(limpio) && !/[#0]/.test(limpio)) custom.add(id);
  }
  const xfs = doc.getElementsByTagName("cellXfs")[0];
  if (!xfs) return dates;
  Array.from(xfs.getElementsByTagName("xf")).forEach((xf, i) => {
    const id = Number(xf.getAttribute("numFmtId"));
    if (builtin.has(id) || custom.has(id)) dates.add(i);
  });
  return dates;
}

function colIdx(ref: string): number {
  const m = ref.match(/^[A-Za-z]+/);
  if (!m) return 0;
  let n = 0;
  for (const ch of m[0].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function serialADdMmYyyy(n: number): string {
  const ms = Math.round((n - 25569) * 86400 * 1000);
  const d = new Date(ms);
  const p = (x: number) => String(x).padStart(2, "0");
  return `${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
}

function readSheet(
  doc: Document,
  shared: string[],
  dateXfs: Set<number>,
): unknown[][] {
  const filas = Array.from(doc.getElementsByTagName("row"));
  const matriz: unknown[][] = [];
  let maxCol = 0;

  filas.forEach((row, idx) => {
    const rAttr = Number(row.getAttribute("r") || 0) - 1;
    const r = rAttr >= 0 ? rAttr : idx;
    const arr: unknown[] = [];
    let autoCol = 0;

    for (const c of Array.from(row.getElementsByTagName("c"))) {
      const ref = c.getAttribute("r") || "";
      const ci = ref ? colIdx(ref) : autoCol;
      autoCol = ci + 1;

      const t = c.getAttribute("t");
      const s = c.getAttribute("s");
      const vEl = c.getElementsByTagName("v")[0];
      const isEl = c.getElementsByTagName("is")[0];

      let val: unknown = "";
      if (t === "s" && vEl) {
        val = shared[Number(vEl.textContent)] ?? "";
      } else if (t === "inlineStr" && isEl) {
        val = Array.from(isEl.getElementsByTagName("t"))
          .map((x) => x.textContent ?? "")
          .join("");
      } else if (t === "str" && vEl) {
        val = vEl.textContent ?? "";
      } else if (t === "b" && vEl) {
        val = vEl.textContent === "1";
      } else if (vEl) {
        const num = Number(vEl.textContent);
        if (s != null && dateXfs.has(Number(s)) && Number.isFinite(num)) {
          val = serialADdMmYyyy(num);
        } else {
          val = Number.isFinite(num) ? num : (vEl.textContent ?? "");
        }
      }
      arr[ci] = val;
      if (ci + 1 > maxCol) maxCol = ci + 1;
    }
    matriz[r] = arr;
  });

  const dense: unknown[][] = [];
  for (let i = 0; i < matriz.length; i++) {
    const row = matriz[i] ?? [];
    for (let j = 0; j < maxCol; j++) if (row[j] === undefined) row[j] = "";
    dense.push(row);
  }
  return dense;
}

const noVacias = (m: unknown[][]) =>
  m.filter((r) => r.some((c) => String(c ?? "").trim() !== "")).length;

export interface LecturaXlsx {
  matriz: unknown[][];
  hojas: string[];
  hojaUsada: string;
}

export async function leerXlsx(file: File): Promise<LecturaXlsx> {
  if (typeof DecompressionStream === "undefined") {
    throw new Error(
      "este navegador no puede descomprimir .xlsx; usa un CSV o la opción de pegar datos",
    );
  }
  const files = await unzip(new Uint8Array(await file.arrayBuffer()));
  const wbDoc = xml(files.get("xl/workbook.xml"));
  const relDoc = xml(files.get("xl/_rels/workbook.xml.rels"));
  const shared = readShared(xml(files.get("xl/sharedStrings.xml")));
  const dateXfs = readDateXfs(xml(files.get("xl/styles.xml")));

  const rels = new Map<string, string>();
  if (relDoc) {
    for (const rel of Array.from(relDoc.getElementsByTagName("Relationship"))) {
      rels.set(rel.getAttribute("Id") || "", rel.getAttribute("Target") || "");
    }
  }

  const candidatos: { nombre: string; matriz: unknown[][] }[] = [];

  const sheetEls = wbDoc ? Array.from(wbDoc.getElementsByTagName("sheet")) : [];
  for (const s of sheetEls) {
    const nombre = s.getAttribute("name") || `Hoja ${candidatos.length + 1}`;
    const rid =
      s.getAttribute("r:id") ||
      s.getAttributeNS(
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        "id",
      ) ||
      "";
    let target = rels.get(rid) || "";
    if (!target) continue;
    target = target.replace(/^\/?xl\//, "").replace(/^\//, "");
    const doc = xml(files.get("xl/" + target));
    if (doc) candidatos.push({ nombre, matriz: readSheet(doc, shared, dateXfs) });
  }

  if (candidatos.length === 0) {
    for (const [k, v] of files) {
      if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(k)) {
        const doc = xml(v);
        if (doc)
          candidatos.push({ nombre: k, matriz: readSheet(doc, shared, dateXfs) });
      }
    }
  }

  candidatos.sort((a, b) => noVacias(b.matriz) - noVacias(a.matriz));
  const mejor = candidatos[0];
  if (!mejor) throw new Error("no se encontró ninguna hoja en el archivo");

  return {
    matriz: mejor.matriz,
    hojas: candidatos.map((c) => c.nombre),
    hojaUsada: mejor.nombre,
  };
}
