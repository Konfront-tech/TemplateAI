"use client";

// Landing de la demo: quien llena el formulario recibe una llamada de Kai,
// el asistente de voz de Konfront, que dice su nombre y el de su empresa.
// El servidor (app/api/demo/route.ts) valida, limita y programa la llamada.
//
// Identidad: el producto es Konfirma (logo y acento cian, components/marca.tsx)
// y el asistente es Kai (orbe cian → violeta), dentro de la familia Konfront
// (Inter Tight, azules #013DCE / #1D72F1 / #081D5D). Los nombres salen de
// config/marca.ts. El captcha (Cloudflare Turnstile) aparece solo si está
// NEXT_PUBLIC_TURNSTILE_SITE_KEY.
//
// Al enviar, la página baja sola a la sección de Kai y el diálogo de ejemplo se
// cambia por la llamada real, en vivo (LlamadaEnVivo, que consulta
// app/api/demo/estado).

import { useEffect, useRef, useState } from "react";
import type { DatosDemo, FaseDemo, LineaDemo } from "@/app/api/demo/estado/route";
import { MOTIVOS } from "@/config/flujo";
import {
  BarChart3,
  CheckCircle2,
  Loader2,
  Mic,
  PhoneCall,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Upload,
  Zap,
} from "lucide-react";
import { MARCA } from "@/config/marca";
import { LogoKonfirma, OrbeKai } from "@/components/marca";
import { Aparece, CasosDeUso, EntradaYSalida, LlamadaFinal, Navegacion, PalabraRotativa, Preguntas } from "./secciones";

const SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: { sitekey: string; callback: (t: string) => void; "expired-callback": () => void }) => string;
      reset: (id?: string) => void;
    };
  }
}

type Estado = { tipo: "listo" } | { tipo: "enviando" } | { tipo: "enviado"; nombre: string } | { tipo: "error"; mensaje: string };

// La demo que pidió este navegador: con el id se sigue la llamada en vivo.
type Seguimiento = { id: string; nombre: string };

export default function DemoPage() {
  const [seguimiento, setSeguimiento] = useState<Seguimiento | null>(null);

  // Al pedir la demo, la página baja sola a donde se ve la llamada.
  useEffect(() => {
    if (!seguimiento) return;
    const t = window.setTimeout(
      () => document.getElementById("en-vivo")?.scrollIntoView({ behavior: "smooth", block: "start" }),
      350,
    );
    return () => window.clearTimeout(t);
  }, [seguimiento]);

  return (
    <main className="min-h-screen bg-[#FCFCFD] text-[#4D5761]">
      <Navegacion />
      <Hero onEnviado={setSeguimiento} />
      <ConoceAKai seguimiento={seguimiento} />
      <ComoFunciona />
      <CasosDeUso />
      <EntradaYSalida />
      <Ventajas />
      <Preguntas />
      <LlamadaFinal />
      <Pie />
    </main>
  );
}

// --- portada con el formulario --------------------------------------------

function Hero({ onEnviado }: { onEnviado: (s: Seguimiento) => void }) {
  return (
    <section id="inicio" className="relative overflow-hidden bg-gradient-to-br from-[#081D5D] via-[#013DCE] to-[#1D72F1] text-white">
      <div aria-hidden className="flotar pointer-events-none absolute -right-32 -top-40 size-[560px] rounded-full bg-[#8FE9D4]/25 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-56 -left-32 size-[460px] rounded-full bg-[#9747FF]/20 blur-3xl" />
      <div className="relative mx-auto grid max-w-6xl gap-12 px-6 pb-20 pt-28 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:pb-28 lg:pt-32">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-sm font-medium text-white/90">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#8FE9D4] opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-[#8FE9D4]" />
            </span>
            Agentes de voz con IA · by {MARCA.empresa}
          </span>
          <h1 className="mt-6 text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl">
            Confirma <PalabraRotativa />
            <br />
            con cada cliente.{" "}
            <span className="text-white/90">Sin que tu equipo levante el teléfono.</span>
          </h1>
          <p className="mt-6 max-w-xl text-lg text-white/85">
            Con {MARCA.producto}, {MARCA.asistente} llama a tus clientes, confirma citas,
            entregas o pagos y deja el resultado listo para tu equipo. Déjanos tus datos y
            compruébalo en tu propio teléfono.
          </p>
          <ul className="mt-8 space-y-3 text-white/90">
            {[
              "Te llama en menos de un minuto y te dice por tu nombre",
              "Habla como una persona, no como un menú de opciones",
              "Al colgar, el resultado ya está en el panel de tu equipo",
            ].map((t) => (
              <li key={t} className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-[#8FE9D4]" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <div id="probar" className="scroll-mt-24">
          <Formulario onEnviado={onEnviado} />
        </div>
      </div>
    </section>
  );
}

function Formulario({ onEnviado }: { onEnviado: (s: Seguimiento) => void }) {
  const [nombre, setNombre] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [telefono, setTelefono] = useState("");
  const [acepta, setAcepta] = useState(false);
  const [voz, setVoz] = useState<"mujer" | "hombre">("mujer");
  const [captcha, setCaptcha] = useState("");
  const [estado, setEstado] = useState<Estado>({ tipo: "listo" });
  const cajaCaptcha = useRef<HTMLDivElement>(null);
  const idCaptcha = useRef<string | undefined>(undefined);

  // Turnstile: se carga el script y se dibuja el recuadro, solo si hay llave.
  useEffect(() => {
    if (!SITE_KEY || !cajaCaptcha.current) return;
    const dibujar = () => {
      if (!window.turnstile || !cajaCaptcha.current || idCaptcha.current) return;
      idCaptcha.current = window.turnstile.render(cajaCaptcha.current, {
        sitekey: SITE_KEY,
        callback: setCaptcha,
        "expired-callback": () => setCaptcha(""),
      });
    };
    if (window.turnstile) return dibujar();
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = dibujar;
    document.head.appendChild(s);
  }, []);

  const digitos = telefono.replace(/\D/g, "");
  const completo =
    nombre.trim().length > 1 && empresa.trim().length > 1 && digitos.length === 10 && acepta && (!SITE_KEY || !!captcha);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!completo || estado.tipo === "enviando") return;
    setEstado({ tipo: "enviando" });
    try {
      const r = await fetch("/api/demo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre, empresa, telefono: digitos, acepta, captcha, voz }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string; seguimiento?: string };
      if (!r.ok) throw new Error(d.error ?? "No pudimos programar la llamada.");
      const primerNombre = nombre.trim().split(" ")[0];
      setEstado({ tipo: "enviado", nombre: primerNombre });
      if (d.seguimiento) onEnviado({ id: d.seguimiento, nombre: primerNombre });
    } catch (err) {
      setEstado({ tipo: "error", mensaje: err instanceof Error ? err.message : String(err) });
      if (idCaptcha.current) window.turnstile?.reset(idCaptcha.current);
      setCaptcha("");
    }
  }

  if (estado.tipo === "enviado") {
    return (
      <div className="rounded-3xl border border-white/30 bg-white/95 p-8 text-center text-[#4D5761] shadow-2xl backdrop-blur">
        <span className="mx-auto flex size-16 items-center justify-center rounded-full bg-[#F0F7FF]">
          <PhoneCall className="size-8 animate-pulse text-[#013DCE]" />
        </span>
        <h2 className="mt-6 text-2xl font-bold text-[#081D5D]">¡Listo, {estado.nombre}!</h2>
        <p className="mt-3">
          {MARCA.asistente} te está marcando. Ten tu teléfono a la mano: la llamada llega en menos de un minuto.
        </p>
        <p className="mt-6 text-sm text-[#6C727E]">
          Si no contestas, lo intentará de nuevo en unos minutos.
        </p>
        <a
          href="#en-vivo"
          className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#013DCE] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#1D72F1]"
        >
          Ver la llamada en vivo
        </a>
      </div>
    );
  }

  const campo =
    "h-12 w-full rounded-xl border border-[#D2D6DB] bg-white px-4 text-[#1F2A37] placeholder:text-[#9DA4AE] focus:border-[#013DCE] focus:outline-none focus:ring-4 focus:ring-[#1D72F1]/15";

  return (
    <form
      onSubmit={enviar}
      className="rounded-3xl border border-white/30 bg-white/95 p-7 text-[#4D5761] shadow-2xl backdrop-blur sm:p-8"
    >
      <h2 className="text-2xl font-bold text-[#081D5D]">Recibe una llamada de prueba</h2>
      <p className="mt-1.5 text-sm">Tarda un minuto. Sin compromiso.</p>

      <div className="mt-6 space-y-4">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-[#1F2A37]">Tu nombre</span>
          <input className={campo} value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Nombre y apellido" autoComplete="name" maxLength={60} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-[#1F2A37]">Empresa</span>
          <input className={campo} value={empresa} onChange={(e) => setEmpresa(e.target.value)} placeholder="¿Dónde trabajas?" autoComplete="organization" maxLength={80} />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-[#1F2A37]">Celular</span>
          <div className="flex gap-2">
            <span className="flex h-12 items-center rounded-xl border border-[#D2D6DB] bg-[#F9FAFB] px-3 text-[#4D5761]">+52</span>
            <input
              className={campo}
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              placeholder="10 dígitos"
              inputMode="tel"
              autoComplete="tel-national"
              maxLength={14}
            />
          </div>
          {digitos.length > 0 && digitos.length !== 10 && (
            <span className="mt-1 block text-xs text-[#FF8511]">Deben ser 10 dígitos.</span>
          )}
        </label>
        <div>
          <span className="mb-1.5 block text-sm font-medium text-[#1F2A37]">¿Con qué voz quieres que te llame {MARCA.asistente}?</span>
          <div className="grid grid-cols-2 gap-2" role="radiogroup">
            {(["mujer", "hombre"] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={voz === v}
                onClick={() => setVoz(v)}
                className={
                  "h-11 rounded-xl border text-sm font-medium transition " +
                  (voz === v
                    ? "border-[#013DCE] bg-[#F0F7FF] text-[#013DCE] ring-4 ring-[#1D72F1]/15"
                    : "border-[#D2D6DB] bg-white text-[#4D5761] hover:border-[#1D72F1]")
                }
              >
                Voz de {v}
              </button>
            ))}
          </div>
        </div>
        <label className="flex items-start gap-3 text-sm">
          <input
            type="checkbox"
            checked={acepta}
            onChange={(e) => setAcepta(e.target.checked)}
            className="mt-0.5 size-4 shrink-0 accent-[#013DCE]"
          />
          <span>
            Acepto recibir una llamada de demostración de {MARCA.asistente}, el asistente de voz de {MARCA.producto} ({MARCA.empresa}), y que
            se grabe para mostrar el resultado, y que {MARCA.empresa} me contacte después sobre sus servicios. Ver el <a href="#privacidad" className="font-medium text-[#013DCE] underline">aviso de privacidad</a>.
          </span>
        </label>
        {SITE_KEY && <div ref={cajaCaptcha} />}
      </div>

      {estado.tipo === "error" && (
        <p className="mt-4 rounded-xl bg-[#FF8511]/10 px-4 py-3 text-sm text-[#B45309]">{estado.mensaje}</p>
      )}

      <button
        type="submit"
        disabled={!completo || estado.tipo === "enviando"}
        className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#013DCE] font-semibold text-white transition hover:bg-[#1D72F1] disabled:cursor-not-allowed disabled:bg-[#9DA4AE]"
      >
        {estado.tipo === "enviando" ? <Loader2 className="size-5 animate-spin" /> : <PhoneCall className="size-5" />}
        Llámame ahora
      </button>
    </form>
  );
}

// --- Kai ---------------------------------------------------------------------

function ConoceAKai({ seguimiento }: { seguimiento: Seguimiento | null }) {
  const [fase, setFase] = useState<FaseDemo | null>(null);
  const dialogo: { quien: "kai" | "cliente"; texto: string }[] = [
    { quien: "kai", texto: "Hola, ¿hablo con Laura Méndez?" },
    { quien: "cliente", texto: "Sí, ella habla." },
    { quien: "kai", texto: "Le llamo para confirmar su cita del jueves a las 10 de la mañana. ¿Sigue en pie?" },
    { quien: "cliente", texto: "Mejor el viernes, ¿se puede?" },
    { quien: "kai", texto: "Claro. Le paso el cambio al equipo para que se lo confirmen. ¡Gracias!" },
  ];
  return (
    <section id="en-vivo" className="mx-auto max-w-6xl scroll-mt-6 px-6 py-20">
      <div className="grid items-center gap-12 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
          <OrbeKai className="size-36" hablando={!seguimiento || fase === "en_llamada"} />
          <p className="mt-8 text-sm font-semibold uppercase tracking-wider text-[#9747FF]">Conoce a {MARCA.asistente}</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-[#081D5D]">
            Suena como alguien de tu equipo
          </h2>
          <p className="mt-4 max-w-md text-[17px] leading-relaxed">
            {MARCA.asistente} habla en español natural, entiende cuando le cambian los planes y sabe
            cuándo pasarle el caso a una persona. Tú decides qué dice y qué confirma.
          </p>
        </div>
        {seguimiento ? (
          <LlamadaEnVivo seguimiento={seguimiento} onFase={setFase} />
        ) : (
        <div className="rounded-3xl border border-[#D2D6DB]/70 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex items-center justify-between border-b border-[#D2D6DB]/60 pb-4">
            <span className="flex items-center gap-2 text-sm font-semibold text-[#081D5D]">
              <span className="relative flex size-2.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#19C7E6] opacity-75" />
                <span className="relative inline-flex size-2.5 rounded-full bg-[#19C7E6]" />
              </span>
              Llamada en curso
            </span>
            <span className="text-xs text-[#9DA4AE]">Ejemplo</span>
          </div>
          <div className="mt-5 space-y-3">
            {dialogo.map((d, i) => (
              <div key={i} className={d.quien === "kai" ? "flex" : "flex justify-end"}>
                <p
                  className={
                    "max-w-[85%] rounded-2xl px-4 py-2.5 text-[15px] leading-snug " +
                    (d.quien === "kai"
                      ? "rounded-tl-md bg-gradient-to-br from-[#013DCE] to-[#1D72F1] text-white"
                      : "rounded-tr-md bg-[#F0F7FF] text-[#1F2A37]")
                  }
                >
                  {d.texto}
                </p>
              </div>
            ))}
          </div>
          <div className="mt-6 flex items-center justify-between rounded-2xl bg-[#F9FAFB] px-4 py-3 text-sm">
            <span className="text-[#6C727E]">Resultado en el panel</span>
            <span className="rounded-full bg-[#FFD045]/25 px-3 py-1 font-medium text-[#8A5A00]">Pidió otra fecha · viernes</span>
          </div>
        </div>
        )}
      </div>
    </section>
  );
}

// --- la llamada real, en vivo ------------------------------------------------

const CADA_MS = 700;
const TOPE_MS = 15 * 60_000; // después de esto deja de preguntar

type EstadoLlamada = {
  fase: FaseDemo;
  lineas: LineaDemo[];
  resultado: string | null;
  proximoIntento: string | null;
  datos: DatosDemo | null;
};

function LlamadaEnVivo({ seguimiento, onFase }: { seguimiento: Seguimiento; onFase: (f: FaseDemo) => void }) {
  const [llamada, setLlamada] = useState<EstadoLlamada>({ fase: "marcando", lineas: [], resultado: null, proximoIntento: null, datos: null });
  const caja = useRef<HTMLDivElement>(null);

  // Pregunta cada 0.7 s hasta que la llamada termina.
  useEffect(() => {
    let vivo = true;
    let t: number | undefined;
    const inicio = Date.now();
    const preguntar = async () => {
      try {
        const r = await fetch(`/api/demo/estado?id=${encodeURIComponent(seguimiento.id)}`, { cache: "no-store" });
        if (r.ok && vivo) {
          const d = (await r.json()) as EstadoLlamada;
          setLlamada(d);
          onFase(d.fase);
          if (d.fase === "terminada" || d.fase === "sin_respuesta") return;
        }
      } catch {
        // se reintenta en el siguiente turno
      }
      if (vivo && Date.now() - inicio < TOPE_MS) t = window.setTimeout(preguntar, CADA_MS);
    };
    void preguntar();
    return () => {
      vivo = false;
      window.clearTimeout(t);
    };
  }, [seguimiento.id, onFase]);

  // La conversación baja sola conforme llegan los turnos.
  useEffect(() => {
    const el = caja.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [llamada.lineas]);

  const { fase, lineas } = llamada;
  const encabezado: Record<FaseDemo, string> = {
    marcando: "Marcando a tu celular…",
    en_llamada: "Llamada en curso",
    reintento: "No contestaste",
    analizando: "Llamada terminada",
    terminada: "Llamada terminada",
    sin_respuesta: "No pudimos comunicarnos",
  };
  const activa = fase === "marcando" || fase === "en_llamada";
  const hora = llamada.proximoIntento
    ? new Date(llamada.proximoIntento).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })
    : null;

  return (
    <div className="burbuja-entra rounded-3xl border border-[#013DCE]/25 bg-white p-6 shadow-xl shadow-[#013DCE]/10 sm:p-8">
      <div className="flex items-center justify-between border-b border-[#D2D6DB]/60 pb-4">
        <span className="flex items-center gap-2 text-sm font-semibold text-[#081D5D]">
          <span className="relative flex size-2.5">
            {activa && <span className="absolute inline-flex size-full animate-ping rounded-full bg-[#19C7E6] opacity-75" />}
            <span className={"relative inline-flex size-2.5 rounded-full " + (activa ? "bg-[#19C7E6]" : "bg-[#9DA4AE]")} />
          </span>
          {fase === "en_llamada" && lineas.length === 0 ? "Llamando a tu celular…" : encabezado[fase]}
        </span>
        <span
          className={
            "rounded-full px-2.5 py-0.5 text-xs font-semibold " +
            (fase === "en_llamada" ? "bg-[#FF8511]/15 text-[#B45309]" : "bg-[#F0F7FF] text-[#1D72F1]")
          }
        >
          {fase === "en_llamada" ? "● En vivo" : "Tu llamada"}
        </span>
      </div>

      <div ref={caja} className="mt-5 max-h-[420px] min-h-[220px] space-y-3 overflow-y-auto pr-1">
        {lineas.length === 0 && (fase === "marcando" || fase === "en_llamada") && <Sonando nombre={seguimiento.nombre} />}
        {fase === "reintento" && lineas.length === 0 && (
          <p className="burbuja-entra py-10 text-center text-[15px] text-[#6C727E]">
            {MARCA.asistente} lo vuelve a intentar{hora ? ` a las ${hora}` : " en unos minutos"}. Ten tu teléfono a la mano.
          </p>
        )}
        {fase === "sin_respuesta" && (
          <p className="burbuja-entra py-10 text-center text-[15px] text-[#6C727E]">
            No logramos comunicarnos contigo. Si quieres, alguien de {MARCA.empresa} te busca después.
          </p>
        )}
        {lineas.map((l, i) => (
          <div key={i} className={"burbuja-entra " + (l.quien === "kai" ? "flex" : "flex justify-end")}>
            <p
              className={
                "max-w-[85%] rounded-2xl px-4 py-2.5 text-[15px] leading-snug " +
                (l.quien === "kai"
                  ? "rounded-tl-md bg-gradient-to-br from-[#013DCE] to-[#1D72F1] text-white"
                  : "rounded-tr-md bg-[#F0F7FF] text-[#1F2A37]")
              }
            >
              {i === lineas.length - 1 && fase === "en_llamada" ? <TextoQueAparece texto={l.texto} /> : l.texto}
            </p>
          </div>
        ))}
        {fase === "en_llamada" && lineas.length > 0 && (
          <div className={lineas.at(-1)?.quien === "kai" ? "flex justify-end" : "flex"}>
            <Escribiendo kai={lineas.at(-1)?.quien !== "kai"} />
          </div>
        )}
      </div>

      {(fase === "analizando" || fase === "terminada") && (
        <DatosDeLaLlamada datos={llamada.datos} resultado={llamada.resultado} nombre={seguimiento.nombre} />
      )}
    </div>
  );
}

// --- lo que registró Kai al colgar -----------------------------------------
//
// Llega unos segundos después de colgar (el análisis de Retell). Mientras,
// se ve "Registrando…"; luego aparece el anuncio y los datos uno por uno.

type Anuncio = { titulo: string; detalle: string | null; tono: string };

const cuando = (d: DatosDemo) => [d.dia, d.hora].filter(Boolean).join(", ") || null;
const motivoLegible = (d: DatosDemo) =>
  d.motivoDetalle ?? (d.motivo ? (MOTIVOS as Record<string, { etiqueta: string }>)[d.motivo]?.etiqueta ?? null : null);

function anuncioDe(d: DatosDemo, resultado: string | null, nombre: string): Anuncio {
  const r = d.resultado ?? resultado;
  if (r === "confirmada" && d.siguientePaso === "volver_a_llamar") {
    return { titulo: `Te volvemos a llamar${cuando(d) ? ` el ${cuando(d)}` : ""}`, detalle: "Lo agendamos tal como lo pediste.", tono: "from-[#013DCE] to-[#1D72F1]" };
  }
  if (r === "confirmada") {
    return {
      titulo: `${nombre}, te contactamos${cuando(d) ? ` el ${cuando(d)}` : " muy pronto"}`,
      detalle: d.interes ? `Para platicar sobre: ${d.interes}` : "Alguien de nuestro equipo te buscará.",
      tono: "from-[#013DCE] to-[#19C7E6]",
    };
  }
  if (r === "requiere_humano") {
    return { titulo: "Alguien de nuestro equipo te llamará", detalle: d.porQuePersona, tono: "from-[#6B2BC2] to-[#9747FF]" };
  }
  if (d.motivo === "numero_equivocado") {
    return { titulo: "Número equivocado", detalle: "No volveremos a llamar a este número.", tono: "from-[#4D5761] to-[#6C727E]" };
  }
  if (r === "no_confirmada") {
    const m = motivoLegible(d);
    return { titulo: "Entendido: no te vamos a contactar", detalle: m ? `Motivo: ${m}` : null, tono: "from-[#4D5761] to-[#6C727E]" };
  }
  return { titulo: "Llamada registrada", detalle: null, tono: "from-[#4D5761] to-[#6C727E]" };
}

const ETIQUETA_RESULTADO: Record<string, string> = {
  confirmada: "Quiere que lo contactemos",
  no_confirmada: "No le interesa por ahora",
  requiere_humano: "Pidió hablar con una persona",
};
const ETIQUETA_PASO: Record<string, string> = {
  contactar: "Contactarlo para platicar",
  volver_a_llamar: "Volver a llamarle",
  ninguno: "Ninguno",
};

function DatosDeLaLlamada({ datos, resultado, nombre }: { datos: DatosDemo | null; resultado: string | null; nombre: string }) {
  if (!datos || !(datos.resultado ?? resultado)) {
    return (
      <div className="burbuja-entra mt-6 flex items-center gap-3 rounded-2xl bg-[#F0F7FF] px-4 py-4 text-sm text-[#1D72F1]">
        <Loader2 className="size-4 animate-spin" />
        {MARCA.asistente} está registrando los datos de la llamada…
      </div>
    );
  }
  const anuncio = anuncioDe(datos, resultado, nombre);
  const r = datos.resultado ?? resultado ?? "";
  const filas: [string, string | null][] = [
    ["Resultado", ETIQUETA_RESULTADO[r] ?? null],
    ["Siguiente paso", datos.siguientePaso ? (ETIQUETA_PASO[datos.siguientePaso] ?? datos.siguientePaso) : null],
    ["Día", datos.dia],
    ["Horario", datos.hora],
    ["Le interesa", datos.interes],
    ["Motivo", r === "no_confirmada" ? motivoLegible(datos) : null],
    ["Por qué", r === "requiere_humano" ? datos.porQuePersona : null],
  ];
  return (
    <div className="mt-6 space-y-3">
      <div className={"burbuja-entra rounded-2xl bg-gradient-to-br px-5 py-4 text-white shadow-lg " + anuncio.tono}>
        <p className="flex items-center gap-2 text-lg font-bold leading-snug">
          <CheckCircle2 className="size-5 shrink-0" />
          {anuncio.titulo}
        </p>
        {anuncio.detalle && <p className="mt-1 text-sm text-white/90">{anuncio.detalle}</p>}
      </div>
      <div className="rounded-2xl border border-[#D2D6DB]/70 bg-[#F9FAFB] px-4 py-3">
        <p className="text-xs font-semibold uppercase tracking-wider text-[#9DA4AE]">Así llega al panel de tu equipo</p>
        <dl className="mt-2 divide-y divide-[#D2D6DB]/60 text-sm">
          {filas
            .filter(([, v]) => v)
            .map(([k, v], i) => (
              <div key={k} className="burbuja-entra flex justify-between gap-4 py-2" style={{ animationDelay: `${0.25 + i * 0.2}s` }}>
                <dt className="text-[#6C727E]">{k}</dt>
                <dd className="text-right font-medium text-[#1F2A37]">{v}</dd>
              </div>
            ))}
        </dl>
      </div>
    </div>
  );
}

// El turno más reciente aparece palabra por palabra.
function TextoQueAparece({ texto }: { texto: string }) {
  const palabras = texto.split(" ");
  const [vistas, setVistas] = useState(0);
  const [quieto] = useState(() => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => {
    if (quieto || vistas >= palabras.length) return;
    const t = window.setTimeout(() => setVistas((v) => v + 1), 35);
    return () => window.clearTimeout(t);
  }, [quieto, vistas, palabras.length]);
  return <>{quieto ? texto : palabras.slice(0, Math.max(vistas, 1)).join(" ")}</>;
}

// Mientras suena el teléfono: un teléfono con ondas, no los puntos de "escribiendo".
function Sonando({ nombre }: { nombre: string }) {
  return (
    <div className="burbuja-entra flex flex-col items-center py-8 text-center">
      <span className="relative flex size-20 items-center justify-center">
        <span className="onda-llamada absolute inset-0 rounded-full bg-[#19C7E6]/30" />
        <span className="onda-llamada absolute inset-0 rounded-full bg-[#19C7E6]/30" style={{ animationDelay: "0.8s" }} />
        <span className="relative flex size-16 items-center justify-center rounded-full bg-gradient-to-br from-[#013DCE] to-[#1D72F1] shadow-lg">
          <PhoneCall className="telefono-suena size-7 text-white" />
        </span>
      </span>
      <p className="mt-5 text-base font-semibold text-[#081D5D]">Contesta tu celular, {nombre}</p>
      <p className="mt-1 max-w-xs text-sm text-[#6C727E]">
        En cuanto hables con {MARCA.asistente}, aquí vas a ver la conversación.
      </p>
    </div>
  );
}

// Tres puntos mientras alguien habla.
function Escribiendo({ kai }: { kai: boolean }) {
  return (
    <span
      className={
        "inline-flex items-center gap-1 rounded-2xl px-4 py-3 " +
        (kai ? "rounded-tl-md bg-[#013DCE]/10" : "rounded-tr-md bg-[#F0F7FF]")
      }
      aria-label="Hablando"
    >
      {[0, 1, 2].map((i) => (
        <span key={i} className="punto-escribe size-1.5 rounded-full bg-[#1D72F1]" style={{ animationDelay: `${i * 0.18}s` }} />
      ))}
    </span>
  );
}

// --- cómo funciona -------------------------------------------------------

function ComoFunciona() {
  const pasos = [
    { icono: Upload, titulo: "Subes tus contactos", texto: "Una lista con nombre, teléfono y lo que hay que confirmar. Eliges el guion y lanzas la campaña." },
    { icono: PhoneCall, titulo: `${MARCA.asistente} llama a todos`, texto: "Hasta 20 a la vez, saludando a cada quien por su nombre y conversando como alguien de tu equipo." },
    { icono: BarChart3, titulo: "Ves el resultado al momento", texto: "Al colgar queda registrado: confirmado, no confirmado o a quién hay que darle seguimiento." },
  ];
  return (
    <section id="como-funciona" className="scroll-mt-16 bg-gradient-to-b from-[#FEFEFE] to-[#F0F7FF]">
      <div className="mx-auto max-w-6xl px-6 py-20">
        <Aparece>
          <p className="text-sm font-semibold uppercase tracking-wider text-[#1D72F1]">Así funciona</p>
          <h2 className="mt-2 max-w-2xl text-3xl font-bold tracking-tight text-[#081D5D] sm:text-4xl">
            De tu lista de contactos a resultados, en minutos
          </h2>
        </Aparece>
        <div className="relative mt-12 grid gap-6 md:grid-cols-3">
          <div aria-hidden className="absolute left-[16%] right-[16%] top-[46px] hidden h-0.5 bg-gradient-to-r from-[#1D72F1]/0 via-[#1D72F1]/30 to-[#1D72F1]/0 md:block" />
          {pasos.map((p, i) => (
            <Aparece key={p.titulo} retraso={i * 150}>
              <div className="group relative h-full rounded-2xl border border-[#D2D6DB]/70 bg-white p-6 shadow-sm transition duration-300 hover:-translate-y-1 hover:border-[#1D72F1]/40 hover:shadow-xl">
                <div className="flex items-center gap-3">
                  <span className="flex size-12 items-center justify-center rounded-xl bg-[#F0F7FF] text-[#013DCE] transition group-hover:bg-[#013DCE] group-hover:text-white">
                    <p.icono className="size-5" />
                  </span>
                  <span className="text-sm font-semibold text-[#9DA4AE]">Paso {i + 1}</span>
                </div>
                <h3 className="mt-5 text-lg font-semibold text-[#081D5D]">{p.titulo}</h3>
                <p className="mt-2 text-[15px] leading-relaxed">{p.texto}</p>
              </div>
            </Aparece>
          ))}
        </div>
      </div>
    </section>
  );
}

// --- por qué Konfirma -------------------------------------------------------

function Ventajas() {
  const ventajas = [
    { icono: Zap, titulo: "Hasta 20 llamadas a la vez", texto: "Mientras tu equipo hace una llamada, Kai hace veinte. Sin crecer la plantilla." },
    { icono: RefreshCw, titulo: "Reintentos a tu medida", texto: "Si no contestan, vuelve a llamar solo. Tú decides cuántas veces, cada cuánto y en qué horario." },
    { icono: ShieldCheck, titulo: "Sabe cuándo pasar el caso", texto: "Si alguien pide hablar con una persona, la transfiere a tu equipo o la deja en tu CRM para seguimiento." },
    { icono: Mic, titulo: "Grabado y transcrito", texto: "Cada llamada se graba y se transcribe para que veas qué se dijo." },
    { icono: BarChart3, titulo: "Métricas y reportes", texto: "Resultados por campaña al momento y reportes listos para descargar." },
    { icono: Sparkles, titulo: "Hecho a tu medida", texto: "Tu guion, tus datos y tu forma de hablar. Konfront lo implementa contigo." },
  ];
  return (
    <section className="mx-auto max-w-6xl px-6 py-20">
      <Aparece>
        <p className="text-sm font-semibold uppercase tracking-wider text-[#1D72F1]">Por qué {MARCA.producto}</p>
        <h2 className="mt-2 max-w-2xl text-3xl font-bold tracking-tight text-[#081D5D] sm:text-4xl">
          Todo lo que tu equipo haría por teléfono, sin la fila de pendientes
        </h2>
      </Aparece>
      <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {ventajas.map((v, i) => (
          <Aparece key={v.titulo} retraso={(i % 3) * 120}>
            <div className="group h-full rounded-2xl border border-[#D2D6DB]/70 bg-white p-6 transition duration-300 hover:-translate-y-1 hover:border-[#8FE9D4] hover:shadow-xl">
              <span className="flex size-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#8FE9D4]/40 to-[#19C7E6]/20 text-[#0B4D4D] transition group-hover:scale-110">
                <v.icono className="size-5" />
              </span>
              <h3 className="mt-4 font-semibold text-[#081D5D]">{v.titulo}</h3>
              <p className="mt-1.5 text-[15px] leading-relaxed">{v.texto}</p>
            </div>
          </Aparece>
        ))}
      </div>
    </section>
  );
}

// --- pie con el aviso de privacidad ----------------------------------------

function Pie() {
  return (
    <footer className="bg-[#081D5D] text-white/75">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <LogoKonfirma oscuro tamano="sm" />
        <p className="mt-3 text-sm">
          Un producto de {MARCA.empresa}. Your business moves fast. So does our technology.
        </p>
        <div id="privacidad" className="mt-8 max-w-3xl border-t border-white/15 pt-6 text-xs leading-relaxed">
          <p className="font-semibold text-white">Aviso de privacidad simplificado</p>
          <p className="mt-2">
            Konfront usa tu nombre, el de tu empresa y tu teléfono para hacerte la llamada de
            demostración que pediste y los conserva para contactarte después sobre nuestros
            servicios. La llamada se graba y se transcribe para mostrar su resultado. No
            compartimos tus datos con terceros con fines comerciales. Para ejercer tus derechos de
            acceso, rectificación, cancelación u oposición, escríbenos por los medios de contacto de
            Konfront.
          </p>
        </div>
      </div>
    </footer>
  );
}
