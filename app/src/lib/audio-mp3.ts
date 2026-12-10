// Conversión de grabaciones WAV → MP3 — SOLO servidor.
//
// Retell entrega WAV sin comprimir (1 canal, 24,000 Hz, 16 bits: ~2.9 MB por
// minuto). En MP3 a 48 kbps pesa 8 veces menos y se oye igual (probado con
// grabaciones reales el 30-nov-2026). A 32 kbps NO: la librería en JavaScript
// (lamejs) bajaba la frecuencia a 22,050 Hz y entregaba un archivo mudo sin dar
// error. Por eso se usa ffmpeg y cada MP3 se verifica antes de darlo por bueno.
//
// ffmpeg corre como proceso aparte: convertir una llamada de 4 minutos tarda
// unos segundos y, dentro del proceso de la app, congelaría el panel y el motor.

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import ffmpegStatic from "ffmpeg-static";

const KBPS = 48;
// Una conversión que tarde más que esto se da por fallida (se guarda el WAV).
const TIEMPO_MAXIMO_MS = 120_000;

function rutaFfmpeg(): string {
  const ruta = process.env.FFMPEG_PATH || (ffmpegStatic as unknown as string | null);
  if (!ruta) throw new Error("No hay ffmpeg disponible en este servidor.");
  return ruta;
}

// Si existe el ejecutable. Lo muestra GET /api/motor/tick para comprobar un
// despliegue sin esperar a que haya llamadas.
export function ffmpegDisponible(): boolean {
  try {
    return existsSync(rutaFfmpeg());
  } catch {
    return false;
  }
}

function ejecutar(args: string[], entrada: Uint8Array): Promise<{ salida: Buffer; log: string }> {
  return new Promise((resolver, rechazar) => {
    const p = spawn(rutaFfmpeg(), args, { stdio: ["pipe", "pipe", "pipe"] });
    const salida: Buffer[] = [];
    let log = "";
    const reloj = setTimeout(() => {
      p.kill("SIGKILL");
      rechazar(new Error(`ffmpeg tardó más de ${TIEMPO_MAXIMO_MS / 1000} s`));
    }, TIEMPO_MAXIMO_MS);
    p.stdout.on("data", (d: Buffer) => salida.push(d));
    p.stderr.on("data", (d: Buffer) => (log += d.toString()));
    p.on("error", (e) => {
      clearTimeout(reloj);
      rechazar(e);
    });
    p.on("close", (codigo) => {
      clearTimeout(reloj);
      if (codigo === 0) resolver({ salida: Buffer.concat(salida), log });
      else rechazar(new Error(`ffmpeg terminó con código ${codigo}: ${log.slice(-300)}`));
    });
    // Si ffmpeg cierra la entrada antes de tiempo, el error sale por "close".
    p.stdin.on("error", () => {});
    p.stdin.end(Buffer.from(entrada));
  });
}

// Duración y pico de volumen de un WAV PCM de 16 bits, leyendo el archivo.
// Devuelve null si el WAV no es de ese tipo (entonces no se compara volumen).
function medirWav(wav: Uint8Array): { segundos: number; picoDb: number | null } | null {
  const b = Buffer.from(wav.buffer, wav.byteOffset, wav.byteLength);
  if (b.length < 44 || b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") return null;
  let p = 12;
  let canales = 0, hz = 0, bits = 0, formato = 0;
  while (p + 8 <= b.length) {
    const id = b.toString("ascii", p, p + 4);
    const tam = b.readUInt32LE(p + 4);
    if (id === "fmt ") {
      formato = b.readUInt16LE(p + 8);
      canales = b.readUInt16LE(p + 10);
      hz = b.readUInt32LE(p + 12);
      bits = b.readUInt16LE(p + 22);
    } else if (id === "data" && canales && hz && bits) {
      const fin = Math.min(b.length, p + 8 + tam);
      const segundos = (fin - (p + 8)) / (hz * canales * (bits / 8));
      if (formato !== 1 || bits !== 16) return { segundos, picoDb: null };
      // Con una vista de enteros de 16 bits (copiada si no cae alineada) es
      // varias veces más rápido que leer muestra por muestra: una llamada
      // larga no detiene el proceso ni unas décimas de segundo.
      const ini = p + 8;
      const bytes = (fin - ini) & ~1;
      const alineado = (b.byteOffset + ini) % 2 === 0;
      const muestras = alineado
        ? new Int16Array(b.buffer, b.byteOffset + ini, bytes / 2)
        : new Int16Array(new Uint8Array(b.subarray(ini, ini + bytes)).buffer);
      let pico = 0;
      for (let i = 0; i < muestras.length; i++) {
        const v = muestras[i] < 0 ? -muestras[i] : muestras[i];
        if (v > pico) pico = v;
      }
      return { segundos, picoDb: pico ? 20 * Math.log10(pico / 32768) : -Infinity };
    }
    p += 8 + tam + (tam % 2);
  }
  return null;
}

// Duración y pico de volumen del MP3, decodificándolo con ffmpeg.
async function medirMp3(mp3: Buffer): Promise<{ segundos: number; picoDb: number }> {
  const { log } = await ejecutar(["-hide_banner", "-i", "pipe:0", "-af", "volumedetect", "-f", "null", "-"], mp3);
  // La duración real decodificada: la última marca "time=" del progreso.
  const tiempos = [...log.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
  const t = tiempos.at(-1);
  const pico = /max_volume:\s*(-?[\d.]+|-inf) dB/.exec(log);
  if (!t || !pico) throw new Error("No se pudo leer el MP3 convertido.");
  return {
    segundos: Number(t[1]) * 3600 + Number(t[2]) * 60 + Number(t[3]),
    picoDb: pico[1] === "-inf" ? -Infinity : Number(pico[1]),
  };
}

// Convierte y VERIFICA. Lanza un error si el MP3 no dura lo mismo que el
// original o si salió mudo cuando el original tiene sonido; quien llama guarda
// entonces el WAV, así que una conversión mala nunca hace perder la grabación.
export async function wavAMp3(wav: Uint8Array): Promise<{ mp3: Buffer }> {
  const original = medirWav(wav);
  const { salida: mp3 } = await ejecutar(
    ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-vn", "-codec:a", "libmp3lame", "-b:a", `${KBPS}k`, "-f", "mp3", "pipe:1"],
    wav,
  );
  if (mp3.length === 0) throw new Error("ffmpeg no produjo audio.");

  const convertido = await medirMp3(mp3);
  if (original) {
    const tolerancia = Math.max(1.5, original.segundos * 0.02);
    if (Math.abs(convertido.segundos - original.segundos) > tolerancia) {
      throw new Error(
        `El MP3 dura ${convertido.segundos.toFixed(1)} s y el original ${original.segundos.toFixed(1)} s.`,
      );
    }
    // Si el original tiene sonido (pico arriba de -50 dB), el MP3 también.
    if (original.picoDb != null && original.picoDb > -50 && convertido.picoDb < -50) {
      throw new Error(
        `El MP3 salió mudo (pico ${convertido.picoDb} dB; el original tiene ${original.picoDb.toFixed(1)} dB).`,
      );
    }
  }
  return { mp3 };
}
