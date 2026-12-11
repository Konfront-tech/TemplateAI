// La identidad del producto: el isotipo y el logo de Konfirma, y el orbe de
// Kai (el asistente de voz). Los nombres salen de config/marca.ts.
//
// El logo de Konfirma va en tinta verde azulado (#0B4D4D) con menta
// (#8FE9D4); la página usa los azules de Konfront, así que se nota que es de
// la familia. Kai lleva cian → violeta (#9747FF): la voz, lo que habla.

import { Nunito } from "next/font/google";
import { MARCA } from "@/config/marca";

// Letra redondeada solo para el logo.
const fuenteLogo = Nunito({ subsets: ["latin"], weight: ["800"] });

// Colores propios de Konfirma: tinta verde azulado y menta.
export const COLOR_TINTA = "#0B4D4D";
export const COLOR_MENTA = "#8FE9D4";

// El símbolo: un globo de conversación con una palomita (hablar y confirmar)
// y tres ondas de voz arriba. En el logo ocupa el lugar de la "o".
export function GloboKonfirma({
  className = "size-9",
  color = COLOR_TINTA,
  palomita = COLOR_MENTA,
}: {
  className?: string;
  color?: string;
  palomita?: string;
}) {
  return (
    <svg viewBox="0 0 48 56" className={className} aria-hidden>
      {/* ondas de voz */}
      <rect x="26" y="5" width="4.6" height="9" rx="2.3" fill={color} />
      <rect x="33" y="0" width="4.6" height="14" rx="2.3" fill={color} />
      <rect x="40" y="3" width="4.6" height="11" rx="2.3" fill={color} />
      {/* globo con su colita abajo a la izquierda */}
      <path
        d="M23 18c9.4 0 17 7.2 17 16.2S32.4 50.4 23 50.4c-2.2 0-4.3-.4-6.2-1.1L9.4 55c-1.1.8-2.6-.1-2.4-1.5l1-8.3C6.9 42.4 6 38.4 6 34.2 6 25.2 13.6 18 23 18Z"
        fill={color}
      />
      <path d="M15.5 34.5l5.2 5.2L31 29.2" fill="none" stroke={palomita} strokeWidth="4.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Para lugares chicos (menú del panel, favicon): el símbolo en un cuadro menta.
export function IsotipoKonfirma({ className = "size-9" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center justify-center rounded-[28%] bg-[#8FE9D4] ${className}`} aria-hidden>
      <GloboKonfirma className="h-[78%] w-[78%]" />
    </span>
  );
}

// El logo: "K" + el globo en lugar de la "o" + "nfirma", en letra redondeada.
export function LogoKonfirma({
  oscuro = false,
  tamano = "md",
  conEmpresa = false,
}: {
  oscuro?: boolean;
  tamano?: "sm" | "md" | "lg";
  conEmpresa?: boolean;
}) {
  const texto = { sm: "text-2xl", md: "text-[32px]", lg: "text-5xl" }[tamano];
  const tinta = oscuro ? "#FFFFFF" : COLOR_TINTA;
  const resto = MARCA.producto.slice(2); // "nfirma"
  return (
    <span className="inline-flex flex-col leading-none" aria-label={MARCA.producto}>
      <span className={`${fuenteLogo.className} ${texto} inline-flex items-end font-extrabold tracking-tight`} style={{ color: tinta }} aria-hidden>
        <span>{MARCA.producto.charAt(0)}</span>
        <GloboKonfirma
          className="mb-[-0.1em] ml-[-0.08em] mr-[-0.14em] h-[1.5em] w-[1.29em]"
          color={tinta}
          palomita={oscuro ? COLOR_TINTA : COLOR_MENTA}
        />
        <span>{resto}</span>
      </span>
      {conEmpresa && (
        <span className={`mt-1.5 text-[11px] font-medium ${oscuro ? "text-white/60" : "text-[#6C727E]"}`}>
          by {MARCA.empresa}
        </span>
      )}
    </span>
  );
}

// Kai: un orbe con ondas de voz. `hablando` anima las ondas.
export function OrbeKai({ className = "size-40", hablando = true }: { className?: string; hablando?: boolean }) {
  const barras = [0.45, 0.75, 1, 0.7, 0.4];
  return (
    <div className={`relative ${className}`} aria-hidden>
      <div className="absolute inset-0 rounded-full bg-gradient-to-br from-[#19C7E6] via-[#1D72F1] to-[#9747FF] opacity-40 blur-2xl" />
      <div className="absolute inset-[8%] rounded-full bg-gradient-to-br from-[#19C7E6] via-[#1D72F1] to-[#9747FF] shadow-[inset_0_-12px_30px_rgba(8,29,93,0.45),inset_0_10px_24px_rgba(255,255,255,0.35)]" />
      <div className="absolute inset-0 flex items-center justify-center gap-[6%]">
        {barras.map((h, i) => (
          <span
            key={i}
            className={`w-[6%] rounded-full bg-white/90 ${hablando ? "kai-onda" : ""}`}
            style={{ height: `${h * 38}%`, animationDelay: `${i * 0.12}s` }}
          />
        ))}
      </div>
    </div>
  );
}
