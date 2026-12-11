"use client";

// Piezas de la landing (app/demo/page.tsx): la barra de arriba, la palabra que
// cambia en el titular, los casos de uso, las preguntas frecuentes, la
// invitación final y la animación al aparecer cada sección.
//
// Los diálogos de los casos de uso son ejemplos ficticios.

import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  CalendarCheck,
  ChevronDown,
  GraduationCap,
  Menu,
  PhoneCall,
  PhoneIncoming,
  PhoneOutgoing,
  Target,
  Truck,
  Zap,
  Wallet,
  X,
} from "lucide-react";
import { MARCA } from "@/config/marca";
import { LogoKonfirma } from "@/components/marca";

// --- aparece al bajar ---------------------------------------------------------

export function Aparece({
  children,
  className = "",
  retraso = 0,
}: {
  children: React.ReactNode;
  className?: string;
  retraso?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visto, setVisto] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([e]) => {
        if (e.isIntersecting) {
          setVisto(true);
          obs.disconnect();
        }
      },
      { threshold: 0.15 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return (
    <div
      ref={ref}
      className={`transition-all duration-700 ease-out motion-reduce:transition-none ${visto ? "translate-y-0 opacity-100" : "translate-y-6 opacity-0"} ${className}`}
      style={{ transitionDelay: `${retraso}ms` }}
    >
      {children}
    </div>
  );
}

// --- barra de arriba ------------------------------------------------------------

const ENLACES = [
  { href: "#como-funciona", texto: "Cómo funciona" },
  { href: "#casos", texto: "Casos de uso" },
  { href: "#entrantes-y-salientes", texto: "Entrantes y salientes" },
  { href: "#preguntas", texto: "Preguntas" },
];

export function Navegacion() {
  const [abajo, setAbajo] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    const revisar = () => setAbajo(window.scrollY > 40);
    revisar();
    window.addEventListener("scroll", revisar, { passive: true });
    return () => window.removeEventListener("scroll", revisar);
  }, []);
  const claro = abajo || menu;
  return (
    <header
      className={
        "fixed inset-x-0 top-0 z-50 transition-all duration-300 " +
        (claro ? "border-b border-[#D2D6DB]/60 bg-white/85 shadow-sm backdrop-blur-md" : "bg-transparent")
      }
    >
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <a href="#inicio" aria-label={`${MARCA.producto}, inicio`}>
          <LogoKonfirma oscuro={!claro} tamano="sm" />
        </a>
        <nav className="hidden items-center gap-8 md:flex">
          {ENLACES.map((e) => (
            <a
              key={e.href}
              href={e.href}
              className={"text-sm font-medium transition " + (claro ? "text-[#4D5761] hover:text-[#013DCE]" : "text-white/80 hover:text-white")}
            >
              {e.texto}
            </a>
          ))}
          <a
            href="#probar"
            className={
              "inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition " +
              (claro ? "bg-[#013DCE] text-white hover:bg-[#1D72F1]" : "bg-white text-[#013DCE] hover:bg-[#F0F7FF]")
            }
          >
            <PhoneCall className="size-4" />
            Probar a {MARCA.asistente}
          </a>
        </nav>
        <button
          type="button"
          className={"md:hidden " + (claro ? "text-[#081D5D]" : "text-white")}
          onClick={() => setMenu((m) => !m)}
          aria-label={menu ? "Cerrar menú" : "Abrir menú"}
        >
          {menu ? <X className="size-6" /> : <Menu className="size-6" />}
        </button>
      </div>
      {menu && (
        <div className="burbuja-entra border-t border-[#D2D6DB]/60 bg-white px-6 py-4 md:hidden">
          {ENLACES.map((e) => (
            <a key={e.href} href={e.href} onClick={() => setMenu(false)} className="block py-2.5 font-medium text-[#081D5D]">
              {e.texto}
            </a>
          ))}
          <a
            href="#probar"
            onClick={() => setMenu(false)}
            className="mt-2 flex items-center justify-center gap-2 rounded-xl bg-[#013DCE] py-3 font-semibold text-white"
          >
            <PhoneCall className="size-4" />
            Probar a {MARCA.asistente}
          </a>
        </div>
      )}
    </header>
  );
}

// --- la palabra que cambia en el titular ----------------------------------------

const PALABRAS = ["citas", "entregas", "pagos", "asistencias", "pedidos"];

export function PalabraRotativa() {
  const [i, setI] = useState(0);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => setI((n) => (n + 1) % PALABRAS.length), 2200);
    return () => window.clearInterval(t);
  }, []);
  return (
    <span className="relative inline-block">
      <span key={PALABRAS[i]} className="palabra-entra inline-block bg-gradient-to-r from-[#8FE9D4] to-[#19C7E6] bg-clip-text text-transparent">
        {PALABRAS[i]}
      </span>
    </span>
  );
}

// --- casos de uso ----------------------------------------------------------------

type Caso = {
  id: string;
  icono: typeof CalendarCheck;
  sector: string;
  titulo: string;
  texto: string;
  dialogo: { quien: "kai" | "cliente"; texto: string }[];
  datos: [string, string][];
};

const CASOS: Caso[] = [
  {
    id: "citas",
    icono: CalendarCheck,
    sector: "Clínicas y consultorios",
    titulo: "Confirmar citas",
    texto: "Llama un día antes, confirma la cita y reagenda si el paciente no puede. Menos lugares vacíos en la agenda.",
    dialogo: [
      { quien: "kai", texto: "Hola, ¿hablo con Laura? Le llamo para confirmar su cita de mañana a las 10." },
      { quien: "cliente", texto: "Uy, mañana no puedo. ¿Tienen el viernes?" },
      { quien: "kai", texto: "Claro. Le paso el cambio al equipo para el viernes por la mañana." },
    ],
    datos: [
      ["Asistirá", "No, pidió cambio"],
      ["Nueva fecha", "Viernes, mañana"],
    ],
  },
  {
    id: "entregas",
    icono: Truck,
    sector: "Logística y paquetería",
    titulo: "Confirmar entregas",
    texto: "Antes de salir a ruta confirma dirección, horario y quién recibe. Menos vueltas perdidas.",
    dialogo: [
      { quien: "kai", texto: "Hola, ¿Jorge? Su pedido llega mañana entre 9 y 2. ¿Habrá alguien para recibirlo?" },
      { quien: "cliente", texto: "Sí, lo recibe mi hermana." },
      { quien: "kai", texto: "Perfecto, queda anotado. ¡Gracias!" },
    ],
    datos: [
      ["Entrega", "Confirmada"],
      ["Quién recibe", "Su hermana"],
    ],
  },
  {
    id: "cobranza",
    icono: Wallet,
    sector: "Créditos y servicios",
    titulo: "Recordar pagos",
    texto: "Recuerda el pago con amabilidad y registra la promesa de pago con fecha.",
    dialogo: [
      { quien: "kai", texto: "Hola, ¿Marta? Le recuerdo que su pago vence este viernes." },
      { quien: "cliente", texto: "Sí, lo hago el lunes sin falta." },
      { quien: "kai", texto: "Gracias, anoto su pago para el lunes." },
    ],
    datos: [
      ["Promesa de pago", "Sí"],
      ["Fecha", "Lunes"],
    ],
  },
  {
    id: "ventas",
    icono: Target,
    sector: "Ventas",
    titulo: "Calificar prospectos",
    texto: "Llama a quien dejó sus datos, pregunta qué necesita y agenda con tu equipo solo a los interesados.",
    dialogo: [
      { quien: "kai", texto: "Hola, ¿Ricardo? Vi que pidió información de nuestros planes. ¿Para cuántas personas sería?" },
      { quien: "cliente", texto: "Para unas veinte, y me urge." },
      { quien: "kai", texto: "Entendido. ¿Le parece que un asesor le llame hoy en la tarde?" },
    ],
    datos: [
      ["Interés", "Alto"],
      ["Siguiente paso", "Llamada hoy en la tarde"],
    ],
  },
  {
    id: "eventos",
    icono: GraduationCap,
    sector: "Escuelas y eventos",
    titulo: "Confirmar asistencia",
    texto: "Confirma quién va a un curso, junta o evento, y cuántos acompañantes lleva.",
    dialogo: [
      { quien: "kai", texto: "Hola, ¿Sofía? ¿Nos confirma su asistencia al taller del sábado?" },
      { quien: "cliente", texto: "Sí, voy con una amiga." },
      { quien: "kai", texto: "¡Excelente! Las esperamos a las dos." },
    ],
    datos: [
      ["Asistirá", "Sí"],
      ["Acompañantes", "1"],
    ],
  },
];

export function CasosDeUso() {
  const [activo, setActivo] = useState(CASOS[0].id);
  const caso = CASOS.find((c) => c.id === activo) ?? CASOS[0];
  return (
    <section id="casos" className="scroll-mt-20 bg-[#081D5D] text-white">
      <div className="mx-auto max-w-6xl px-6 py-20">
        <Aparece>
          <p className="text-sm font-semibold uppercase tracking-wider text-[#8FE9D4]">Casos de uso</p>
          <h2 className="mt-2 max-w-2xl text-3xl font-bold tracking-tight sm:text-4xl">
            Una llamada para cada momento de tu operación
          </h2>
          <p className="mt-4 max-w-2xl text-white/70">
            {MARCA.asistente} se adapta al guion, los datos y la forma de hablar de tu empresa. Elige un caso para ver cómo suena.
          </p>
        </Aparece>

        <div className="mt-10 flex gap-2 overflow-x-auto pb-2" role="tablist">
          {CASOS.map((c) => (
            <button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={c.id === activo}
              onClick={() => setActivo(c.id)}
              className={
                "flex shrink-0 items-center gap-2 rounded-full border px-4 py-2.5 text-sm font-medium transition " +
                (c.id === activo
                  ? "border-[#8FE9D4] bg-[#8FE9D4] text-[#0B4D4D]"
                  : "border-white/20 text-white/80 hover:border-white/50 hover:text-white")
              }
            >
              <c.icono className="size-4" />
              {c.titulo}
            </button>
          ))}
        </div>

        <div key={caso.id} className="mt-8 grid gap-8 lg:grid-cols-[1fr_1.1fr] lg:items-start">
          <div className="burbuja-entra">
            <span className="text-sm font-medium text-[#8FE9D4]">{caso.sector}</span>
            <h3 className="mt-2 text-2xl font-bold">{caso.titulo}</h3>
            <p className="mt-3 text-[17px] leading-relaxed text-white/75">{caso.texto}</p>
            <div className="mt-6 rounded-2xl border border-white/15 bg-white/5 p-5">
              <p className="text-xs font-semibold uppercase tracking-wider text-white/50">Lo que llega al panel</p>
              <dl className="mt-3 space-y-2 text-sm">
                {caso.datos.map(([k, v], i) => (
                  <div
                    key={k}
                    className="burbuja-entra flex justify-between gap-4 border-b border-white/10 pb-2 last:border-0 last:pb-0"
                    style={{ animationDelay: `${1.4 + i * 0.25}s` }}
                  >
                    <dt className="text-white/60">{k}</dt>
                    <dd className="font-semibold text-[#8FE9D4]">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
          <div className="rounded-3xl bg-white p-6 text-[#1F2A37] shadow-2xl sm:p-7">
            <div className="flex items-center justify-between border-b border-[#D2D6DB]/60 pb-3 text-sm">
              <span className="flex items-center gap-2 font-semibold text-[#081D5D]">
                <span className="size-2.5 rounded-full bg-[#19C7E6]" />
                {MARCA.asistente} · {caso.titulo.toLowerCase()}
              </span>
              <span className="text-xs text-[#9DA4AE]">Ejemplo</span>
            </div>
            <div className="mt-4 space-y-3">
              {caso.dialogo.map((d, i) => (
                <div
                  key={i}
                  className={"burbuja-entra " + (d.quien === "kai" ? "flex" : "flex justify-end")}
                  style={{ animationDelay: `${0.15 + i * 0.45}s` }}
                >
                  <p
                    className={
                      "max-w-[85%] rounded-2xl px-4 py-2.5 text-[15px] leading-snug " +
                      (d.quien === "kai"
                        ? "rounded-tl-md bg-gradient-to-br from-[#013DCE] to-[#1D72F1] text-white"
                        : "rounded-tr-md bg-[#F0F7FF]")
                    }
                  >
                    {d.texto}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// --- salientes y entrantes, y qué detona la llamada ---------------------------------

const MODOS = {
  saliente: {
    icono: PhoneOutgoing,
    nombre: "Llamadas salientes",
    corto: "Kai llama",
    texto: `${MARCA.asistente} llama a tus clientes en el momento justo: confirma, recuerda y da seguimiento sin que nadie de tu equipo marque.`,
    titulo: "Qué puede detonar la llamada",
    puntos: [
      "Se agenda una cita (te llama un día antes)",
      "Un pedido sale a ruta",
      "Un pago está por vencer",
      "Un prospecto llena un formulario",
      "Un cliente abandona su carrito",
      "Subes una lista de contactos",
    ],
    pie: "Se conecta con tu sistema o CRM: cuando pasa el evento, Kai llama. Tú defines el horario y los reintentos.",
  },
  entrante: {
    icono: PhoneIncoming,
    nombre: "Llamadas entrantes",
    corto: "Kai contesta",
    texto: `${MARCA.asistente} contesta las llamadas que entran a tu número, a cualquier hora y sin tiempos de espera.`,
    titulo: "Qué resuelve cuando te llaman",
    puntos: [
      "Responde dudas frecuentes",
      "Agenda, confirma o cambia citas",
      "Da el estado de un pedido",
      "Toma los datos de un prospecto",
      "Transfiere a tu equipo cuando hace falta",
      "Registra todo en tu CRM",
    ],
    pie: "Cada llamada queda grabada, transcrita y con su resultado, igual que las salientes.",
  },
} as const;

export function EntradaYSalida() {
  const [modo, setModo] = useState<keyof typeof MODOS>("saliente");
  const m = MODOS[modo];
  return (
    <section id="entrantes-y-salientes" className="scroll-mt-20 bg-gradient-to-b from-[#F0F7FF] to-[#FEFEFE]">
      <div className="mx-auto max-w-6xl px-6 py-20">
        <Aparece>
          <p className="text-sm font-semibold uppercase tracking-wider text-[#1D72F1]">Entrantes y salientes</p>
          <h2 className="mt-2 max-w-2xl text-3xl font-bold tracking-tight text-[#081D5D] sm:text-4xl">
            {MARCA.asistente} llama y también contesta
          </h2>
        </Aparece>

        <div className="mt-10 inline-flex rounded-full border border-[#D2D6DB] bg-white p-1 shadow-sm" role="tablist">
          {(Object.keys(MODOS) as (keyof typeof MODOS)[]).map((k) => {
            const x = MODOS[k];
            const activo = k === modo;
            return (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={activo}
                onClick={() => setModo(k)}
                className={
                  "flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-semibold transition " +
                  (activo ? "bg-[#013DCE] text-white shadow" : "text-[#4D5761] hover:text-[#013DCE]")
                }
              >
                <x.icono className="size-4" />
                {x.nombre}
              </button>
            );
          })}
        </div>

        <div key={modo} className="mt-8 grid gap-8 lg:grid-cols-[0.9fr_1.1fr] lg:items-start">
          <div className="burbuja-entra">
            <span className="inline-flex items-center gap-2 rounded-full bg-[#8FE9D4]/30 px-3 py-1 text-sm font-semibold text-[#0B4D4D]">
              <m.icono className="size-4" />
              {m.corto}
            </span>
            <p className="mt-4 text-xl font-semibold leading-snug text-[#081D5D]">{m.texto}</p>
            <p className="mt-4 text-[15px] leading-relaxed">{m.pie}</p>
          </div>
          <div className="rounded-3xl border border-[#D2D6DB]/70 bg-white p-6 shadow-sm sm:p-7">
            <p className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-[#9DA4AE]">
              <Zap className="size-4 text-[#1D72F1]" />
              {m.titulo}
            </p>
            <ul className="mt-4 grid gap-3 sm:grid-cols-2">
              {m.puntos.map((t, i) => (
                <li
                  key={t}
                  className="burbuja-entra flex items-start gap-3 rounded-2xl bg-[#F9FAFB] px-4 py-3 text-[15px] text-[#1F2A37]"
                  style={{ animationDelay: `${0.1 + i * 0.08}s` }}
                >
                  <span className="mt-1.5 size-2 shrink-0 rounded-full bg-[#1D72F1]" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

// --- preguntas frecuentes ----------------------------------------------------------

const PREGUNTAS: [string, string][] = [
  [
    "¿Suena como un robot?",
    `No. ${MARCA.asistente} habla en español natural, entiende respuestas libres ("mejor el viernes", "ahorita no puedo") y no obliga a marcar opciones. Pruébalo con tu teléfono arriba.`,
  ],
  [
    "¿Se adapta a mi empresa?",
    "Sí. Se configura para cada empresa: su guion, los datos que hay que confirmar y su forma de hablar. Konfront lo implementa y lo adapta a tu operación.",
  ],
  [
    "¿Qué pasa si no contestan?",
    "Vuelve a llamar solo, y los reintentos los defines tú: cuántas veces, cada cuánto tiempo (por ejemplo, 3 intentos cada 2 horas) y en qué horario. Si el contacto tiene otro teléfono, también lo intenta ahí. Tú no tienes que estar pendiente.",
  ],
  [
    "¿Y si la persona quiere hablar con alguien?",
    `Tú eliges cómo: ${MARCA.asistente} puede transferir la llamada en ese momento a alguien de tu equipo (al número que definas), o registrar el caso directo en tu CRM para que una persona le dé seguimiento.`,
  ],
  [
    "¿Solo hace llamadas o también contesta?",
    `Las dos. En llamadas salientes, ${MARCA.asistente} llama a tus clientes (confirmar, recordar, dar seguimiento). En llamadas entrantes, contesta en tu número: atiende, resuelve dudas frecuentes, toma datos y transfiere a tu equipo si hace falta.`,
  ],
  [
    "¿Qué hace que Kai llame?",
    "Un evento de tu operación: una cita agendada, un pedido que sale a ruta, un pago por vencer, un prospecto que llena un formulario, un carrito abandonado o una lista que subes. Se conecta con tu sistema o CRM para llamar en el momento justo.",
  ],
  [
    "¿Dónde veo los resultados?",
    "En un panel con el resultado de cada llamada, métricas por campaña y reportes descargables, o directo en tu CRM. Cada llamada se graba y se transcribe para que veas qué pasó.",
  ],
  [
    "¿Cuántas llamadas puede hacer?",
    "Hasta 20 al mismo tiempo. Subes tu lista de contactos, lanzas la campaña y Kai va llamando a todos, de 20 en 20.",
  ],
];

export function Preguntas() {
  const [abierta, setAbierta] = useState<number | null>(0);
  return (
    <section id="preguntas" className="scroll-mt-20 mx-auto max-w-3xl px-6 py-20">
      <Aparece>
        <p className="text-center text-sm font-semibold uppercase tracking-wider text-[#1D72F1]">Preguntas frecuentes</p>
        <h2 className="mt-2 text-center text-3xl font-bold tracking-tight text-[#081D5D]">Lo que nos preguntan</h2>
      </Aparece>
      <div className="mt-10 space-y-3">
        {PREGUNTAS.map(([p, r], i) => {
          const abierto = abierta === i;
          return (
            <Aparece key={p} retraso={i * 60}>
              <div className={"rounded-2xl border bg-white transition " + (abierto ? "border-[#1D72F1]/40 shadow-md" : "border-[#D2D6DB]/70")}>
                <button
                  type="button"
                  onClick={() => setAbierta(abierto ? null : i)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left font-semibold text-[#081D5D]"
                  aria-expanded={abierto}
                >
                  {p}
                  <ChevronDown className={"size-5 shrink-0 text-[#1D72F1] transition-transform duration-300 " + (abierto ? "rotate-180" : "")} />
                </button>
                <div className={"grid transition-all duration-300 " + (abierto ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0")}>
                  <p className="overflow-hidden px-5 text-[15px] leading-relaxed text-[#4D5761]">
                    <span className="block pb-5">{r}</span>
                  </p>
                </div>
              </div>
            </Aparece>
          );
        })}
      </div>
    </section>
  );
}

// --- invitación final --------------------------------------------------------------

export function LlamadaFinal() {
  return (
    <section className="px-6 pb-20">
      <Aparece>
        <div className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl bg-gradient-to-br from-[#013DCE] to-[#1D72F1] px-8 py-14 text-center text-white sm:px-14">
          <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 size-80 rounded-full bg-[#8FE9D4]/25 blur-3xl" />
          <div aria-hidden className="pointer-events-none absolute -bottom-24 -left-16 size-72 rounded-full bg-[#9747FF]/25 blur-3xl" />
          <h2 className="relative text-3xl font-bold tracking-tight sm:text-4xl">Escúchalo tú mismo</h2>
          <p className="relative mx-auto mt-4 max-w-xl text-lg text-white/85">
            Deja tus datos y {MARCA.asistente} te llama en menos de un minuto. Así de fácil se siente para tus clientes.
          </p>
          <a
            href="#probar"
            className="relative mt-8 inline-flex items-center gap-2 rounded-full bg-white px-6 py-3.5 font-semibold text-[#013DCE] shadow-lg transition hover:-translate-y-0.5 hover:shadow-xl"
          >
            Recibir mi llamada de prueba
            <ArrowRight className="size-5" />
          </a>
        </div>
      </Aparece>
    </section>
  );
}
