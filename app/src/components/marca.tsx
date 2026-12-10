// La identidad del producto: el isotipo y el logo de Konfirma, y el orbe de
// Kai (el asistente de voz). Los nombres salen de config/marca.ts.
//
// Konfirma usa los azules de Konfront (#013DCE, #081D5D) con su propio acento
// cian (#19C7E6): se nota que es de la familia, pero tiene cara propia. Kai
// lleva cian → violeta (#9747FF): la voz, lo que habla.

import { MARCA } from "@/config/marca";

// Un globo de conversación con una palomita: hablar y confirmar.
export function IsotipoKonfirma({ className = "size-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden>
      <defs>
        <linearGradient id="kfm-fondo" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#013DCE" />
          <stop offset="100%" stopColor="#19C7E6" />
        </linearGradient>
      </defs>
      <path
        d="M20 3C10.1 3 3 9.6 3 18c0 4.4 2 8.3 5.2 11.1L7 36.2c-.2 1 .8 1.7 1.7 1.2l7.1-3.9c1.3.3 2.8.5 4.2.5 9.9 0 17-6.6 17-15S29.9 3 20 3Z"
        fill="url(#kfm-fondo)"
      />
      <path d="M12.5 18.5l5 5L28 13" fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function LogoKonfirma({
  oscuro = false,
  tamano = "md",
  conEmpresa = false,
}: {
  oscuro?: boolean;
  tamano?: "sm" | "md" | "lg";
  conEmpresa?: boolean;
}) {
  const iso = { sm: "size-7", md: "size-9", lg: "size-14" }[tamano];
  const texto = { sm: "text-lg", md: "text-2xl", lg: "text-5xl" }[tamano];
  return (
    <span className="inline-flex items-center gap-2.5">
      <IsotipoKonfirma className={iso} />
      <span className="flex flex-col leading-none">
        <span className={`${texto} font-bold tracking-tight ${oscuro ? "text-white" : "text-[#081D5D]"}`}>
          {MARCA.producto}
        </span>
        {conEmpresa && (
          <span className={`mt-1 text-[11px] font-medium ${oscuro ? "text-white/60" : "text-[#6C727E]"}`}>
            by {MARCA.empresa}
          </span>
        )}
      </span>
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
