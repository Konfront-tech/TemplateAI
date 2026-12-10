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

import { useEffect, useRef, useState } from "react";
import {
  BarChart3,
  CalendarCheck,
  CheckCircle2,
  Loader2,
  PhoneCall,
  RefreshCw,
  Repeat,
  ShieldCheck,
  Truck,
  Wallet,
} from "lucide-react";
import { MARCA } from "@/config/marca";
import { LogoKonfirma, OrbeKai } from "@/components/marca";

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

export default function DemoPage() {
  return (
    <main className="min-h-screen bg-[#FCFCFD] text-[#4D5761]">
      <Hero />
      <ConoceAKai />
      <ComoFunciona />
      <Usos />
      <Pie />
    </main>
  );
}

// --- portada con el formulario --------------------------------------------

function Hero() {
  return (
    <section className="relative overflow-hidden bg-gradient-to-br from-[#081D5D] via-[#013DCE] to-[#1D72F1] text-white">
      <div aria-hidden className="pointer-events-none absolute -right-32 -top-40 size-[560px] rounded-full bg-[#19C7E6]/25 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-56 -left-32 size-[460px] rounded-full bg-[#9747FF]/20 blur-3xl" />
      <div className="relative mx-auto max-w-6xl px-6 pt-8">
        <LogoKonfirma oscuro conEmpresa />
      </div>
      <div className="relative mx-auto grid max-w-6xl gap-12 px-6 pb-20 pt-12 lg:grid-cols-[1.1fr_1fr] lg:items-center lg:pb-28">
        <div>
          <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-sm font-medium text-white/90">
            <span className="size-2 rounded-full bg-[#19C7E6]" />
            Agentes de voz con IA
          </span>
          <h1 className="mt-6 text-4xl font-bold leading-[1.1] tracking-tight sm:text-5xl">
            Confirma con cada cliente.{" "}
            <span className="bg-gradient-to-r from-[#19C7E6] to-[#C9B5FF] bg-clip-text text-transparent">
              Todos al mismo tiempo.
            </span>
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
                <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-[#19C7E6]" />
                {t}
              </li>
            ))}
          </ul>
        </div>
        <Formulario />
      </div>
    </section>
  );
}

function Formulario() {
  const [nombre, setNombre] = useState("");
  const [empresa, setEmpresa] = useState("");
  const [telefono, setTelefono] = useState("");
  const [acepta, setAcepta] = useState(false);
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
        body: JSON.stringify({ nombre, empresa, telefono: digitos, acepta, captcha }),
      });
      const d = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(d.error ?? "No pudimos programar la llamada.");
      setEstado({ tipo: "enviado", nombre: nombre.trim().split(" ")[0] });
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

function ConoceAKai() {
  const dialogo: { quien: "kai" | "cliente"; texto: string }[] = [
    { quien: "kai", texto: "Hola, ¿hablo con Laura Méndez?" },
    { quien: "cliente", texto: "Sí, ella habla." },
    { quien: "kai", texto: "Le llamo para confirmar su cita del jueves a las 10 de la mañana. ¿Sigue en pie?" },
    { quien: "cliente", texto: "Mejor el viernes, ¿se puede?" },
    { quien: "kai", texto: "Claro. Le paso el cambio al equipo para que se lo confirmen. ¡Gracias!" },
  ];
  return (
    <section className="mx-auto max-w-6xl px-6 py-20">
      <div className="grid items-center gap-12 lg:grid-cols-[0.9fr_1.1fr]">
        <div className="flex flex-col items-center text-center lg:items-start lg:text-left">
          <OrbeKai className="size-36" />
          <p className="mt-8 text-sm font-semibold uppercase tracking-wider text-[#9747FF]">Conoce a {MARCA.asistente}</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-[#081D5D]">
            Suena como alguien de tu equipo
          </h2>
          <p className="mt-4 max-w-md text-[17px] leading-relaxed">
            {MARCA.asistente} habla en español natural, entiende cuando le cambian los planes y sabe
            cuándo pasarle el caso a una persona. Tú decides qué dice y qué confirma.
          </p>
        </div>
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
      </div>
    </section>
  );
}

// --- cómo funciona -------------------------------------------------------

function ComoFunciona() {
  const pasos = [
    { icono: PhoneCall, titulo: `${MARCA.asistente} te llama`, texto: "Te saluda por tu nombre y te explica para qué llama, como lo haría alguien de tu equipo." },
    { icono: CalendarCheck, titulo: "Confirma contigo", texto: "Conversa, resuelve dudas sencillas y confirma lo que necesitas: una cita, una entrega, un pago." },
    { icono: BarChart3, titulo: "Tu equipo ve el resultado", texto: "Al colgar queda registrado: confirmado, no confirmado o a quién hay que darle seguimiento." },
  ];
  return (
    <section className="bg-gradient-to-b from-[#FEFEFE] to-[#F0F7FF]">
      <div className="mx-auto max-w-6xl px-6 py-20">
        <p className="text-sm font-semibold uppercase tracking-wider text-[#1D72F1]">Así funciona</p>
        <h2 className="mt-2 max-w-2xl text-3xl font-bold tracking-tight text-[#081D5D]">
          Una conversación real, de principio a fin
        </h2>
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {pasos.map((p, i) => (
            <div key={p.titulo} className="rounded-2xl border border-[#D2D6DB]/70 bg-white p-6 shadow-sm">
              <div className="flex items-center gap-3">
                <span className="flex size-11 items-center justify-center rounded-xl bg-[#F0F7FF] text-[#013DCE]">
                  <p.icono className="size-5" />
                </span>
                <span className="text-sm font-semibold text-[#9DA4AE]">0{i + 1}</span>
              </div>
              <h3 className="mt-5 text-lg font-semibold text-[#081D5D]">{p.titulo}</h3>
              <p className="mt-2 text-[15px] leading-relaxed">{p.texto}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

// --- para qué sirve --------------------------------------------------------

function Usos() {
  const usos = [
    { icono: CalendarCheck, titulo: "Citas", texto: "Confirma, reagenda y reduce las inasistencias." },
    { icono: Truck, titulo: "Entregas", texto: "Verifica fecha, horario y quién recibe antes de salir a ruta." },
    { icono: Wallet, titulo: "Cobranza", texto: "Recuerda pagos y registra promesas de pago." },
    { icono: Repeat, titulo: "Seguimiento", texto: "Retoma carritos abandonados, encuestas y renovaciones." },
  ];
  const ventajas = [
    { icono: RefreshCw, texto: "Reintenta solo, a otra hora y en otro teléfono, si no le contestan." },
    { icono: ShieldCheck, texto: "Escala a una persona cuando la conversación lo necesita." },
    { icono: BarChart3, texto: "Métricas y reportes de cada campaña, listos para descargar." },
  ];
  return (
    <section className="mx-auto max-w-6xl px-6 py-20">
      <div className="grid gap-12 lg:grid-cols-2">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wider text-[#1D72F1]">Para tu operación</p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-[#081D5D]">
            Cientos de llamadas al día, sin crecer el equipo
          </h2>
          <ul className="mt-8 space-y-4">
            {ventajas.map((v) => (
              <li key={v.texto} className="flex items-start gap-3">
                <v.icono className="mt-0.5 size-5 shrink-0 text-[#013DCE]" />
                {v.texto}
              </li>
            ))}
          </ul>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {usos.map((u) => (
            <div key={u.titulo} className="rounded-2xl border border-[#D2D6DB]/70 bg-white p-5">
              <u.icono className="size-6 text-[#1D72F1]" />
              <h3 className="mt-3 font-semibold text-[#081D5D]">{u.titulo}</h3>
              <p className="mt-1 text-sm leading-relaxed">{u.texto}</p>
            </div>
          ))}
        </div>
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
