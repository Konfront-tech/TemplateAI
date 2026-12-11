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

// --- Konfront (la empresa) ------------------------------------------------------
// Imagotipo oficial (isotipo + KONFRONT), sacado del PDF del logo primario.
// Usa currentColor: azul de marca (#2157A7) en fondo claro, blanco en fondo oscuro;
// el manual no permite otros colores ni deformarlo. Mínimo digital: 180 px de ancho.

const TRAZOS_KONFRONT: [string, string][] = [
    ["matrix(1,0,0,-1,142.1127,5.5409967)", "M0 0H-22.481L-45.674-23.045V-8.385L-59.571 5.541-59.572-36.936C-59.574-43.647-59.577-55.236-59.575-59.703L-42.281-42.252-23.909-60.785-.377-60.798-30.61-30.611Z"],
    ["matrix(1,0,0,-1,180.2254,14.7827)", "M0 0C-2.57 0-5.008-.496-7.313-1.489-9.621-2.482-11.636-3.884-13.357-5.693-15.081-7.504-16.438-9.606-17.431-12-18.425-14.395-18.92-16.992-18.92-19.796-18.92-22.599-18.425-25.213-17.431-27.635-16.438-30.059-15.065-32.189-13.314-34.029-11.563-35.868-9.548-37.3-7.271-38.321-4.993-39.344-2.57-39.854 0-39.854 2.568-39.854 4.978-39.344 7.227-38.321 9.474-37.3 11.444-35.868 13.139-34.029 14.832-32.189 16.16-30.059 17.124-27.635 18.088-25.213 18.569-22.599 18.569-19.796 18.569-16.992 18.088-14.395 17.124-12 16.16-9.606 14.832-7.504 13.139-5.693 11.444-3.884 9.474-2.482 7.227-1.489 4.978-.496 2.568 0 0 0M-.175 11.649C4.496 11.649 8.832 10.861 12.832 9.285 16.831 7.708 20.321 5.488 23.299 2.628 26.277-.233 28.599-3.563 30.263-7.357 31.927-11.154 32.759-15.3 32.759-19.796 32.759-24.233 31.927-28.38 30.263-32.233 28.599-36.088 26.277-39.46 23.299-42.351 20.321-45.241 16.831-47.489 12.832-49.095 8.832-50.7 4.496-51.504-.175-51.504-4.848-51.504-9.184-50.7-13.183-49.095-17.183-47.489-20.672-45.241-23.649-42.351-26.628-39.46-28.949-36.088-30.613-32.233-32.277-28.38-33.109-24.233-33.109-19.796-33.109-15.3-32.277-11.139-30.613-7.313-28.949-3.489-26.628-.161-23.649 2.672-20.672 5.504-17.183 7.708-13.183 9.285-9.184 10.861-4.848 11.649-.175 11.649"],
    ["matrix(1,0,0,-1,273.2469,4.008297)", "M0 0V-40.177L-29.781 0H-42.395V-61.314H-29.168V-21.333L.525-61.314H13.051V0Z"],
    ["matrix(1,0,0,-1,308.6336,4.008297)", "M0 0H44.059V-11.125H13.84V-26.628H41.519V-37.752H13.84V-61.314H0Z"],
    ["matrix(1,0,0,-1,383.3475,15.133297)", "M0 0H12.788C16.584 0 19.547-.875 21.679-2.627 23.81-4.379 24.876-7.007 24.876-10.511 24.876-14.132 23.81-16.832 21.679-18.612 19.547-20.395 16.584-21.284 12.788-21.284H0ZM39.504-50.189 26.284-29.893C28.19-29.01 29.907-27.919 31.401-26.584 35.81-22.642 38.015-17.139 38.015-10.072 38.015-3.358 35.81 1.854 31.401 5.562 26.992 9.271 20.788 11.125 12.788 11.125H-13.84V-50.189H0V-32.496H12.788C13.195-32.496 13.577-32.469 13.974-32.458L23.825-50.189Z"],
    ["matrix(1,0,0,-1,470.4129,14.7827)", "M0 0C-2.57 0-5.008-.496-7.313-1.489-9.621-2.482-11.636-3.884-13.357-5.693-15.081-7.504-16.438-9.606-17.431-12-18.425-14.395-18.92-16.992-18.92-19.796-18.92-22.599-18.425-25.213-17.431-27.635-16.438-30.059-15.065-32.189-13.314-34.029-11.563-35.868-9.548-37.3-7.271-38.321-4.993-39.344-2.57-39.854 0-39.854 2.568-39.854 4.978-39.344 7.227-38.321 9.474-37.3 11.444-35.868 13.139-34.029 14.832-32.189 16.16-30.059 17.124-27.635 18.088-25.213 18.569-22.599 18.569-19.796 18.569-16.992 18.088-14.395 17.124-12 16.16-9.606 14.832-7.504 13.139-5.693 11.444-3.884 9.474-2.482 7.227-1.489 4.978-.496 2.568 0 0 0M-.175 11.649C4.496 11.649 8.832 10.861 12.832 9.285 16.831 7.708 20.321 5.488 23.299 2.628 26.277-.233 28.599-3.563 30.263-7.357 31.927-11.154 32.759-15.3 32.759-19.796 32.759-24.233 31.927-28.38 30.263-32.233 28.599-36.088 26.277-39.46 23.299-42.351 20.321-45.241 16.831-47.489 12.832-49.095 8.832-50.7 4.496-51.504-.175-51.504-4.848-51.504-9.184-50.7-13.183-49.095-17.183-47.489-20.672-45.241-23.649-42.351-26.628-39.46-28.949-36.088-30.613-32.233-32.277-28.38-33.109-24.233-33.109-19.796-33.109-15.3-32.277-11.139-30.613-7.313-28.949-3.489-26.628-.161-23.649 2.672-20.672 5.504-17.183 7.708-13.183 9.285-9.184 10.861-4.848 11.649-.175 11.649"],
    ["matrix(1,0,0,-1,563.4354,4.008297)", "M0 0V-40.177L-29.781 0H-42.395V-61.314H-29.168V-21.333L.525-61.314H13.051V0Z"],
    ["matrix(1,0,0,-1,592.7782,4.008297)", "M0 0H51.24V-11.388H32.496V-61.314H18.656V-11.388H0Z"],
    ["matrix(1,0,0,-1,3.1468,50.599599)", "M0 0C-.509 0-1.025 .124-1.504 .384-3.031 1.216-3.594 3.129-2.763 4.656 .149 10.001 8.68 23.771 24.961 36.164 48.276 53.915 54.534 51.524 57.212 48.183 62.643 41.406 53.201 27.328 42.13 17.115 40.851 15.934 38.859 16.016 37.68 17.294 36.501 18.573 36.581 20.564 37.86 21.743 50.024 32.966 53.478 42.428 52.343 44.183 51.062 44.64 44.559 43.169 28.776 31.154 13.461 19.496 5.486 6.633 2.768 1.643 2.197 .595 1.116 0 0 0"],
    ["matrix(1,0,0,-1,13.2801,66.2919)", "M0 0C-1.429 0-2.784 .337-3.885 1.245-4.78 1.982-6.189 3.71-5.563 6.996-4.697 11.54-1.574 15.722 .935 19.081 1.268 19.527 1.593 19.963 1.904 20.386 4.87 24.435 8.331 28.722 12.797 33.88 12.893 33.991 13.244 34.36 13.718 34.852 14.058 35.204 14.669 35.838 15.25 36.454 12.089 40.521 4.87 49.809 .35 55.624L-2.703 44.004C-3.145 42.322-4.865 41.313-6.549 41.758-8.231 42.2-9.236 43.922-8.795 45.603L-4.121 63.389C-3.816 64.548-2.88 65.434-1.706 65.674-.533 65.914 .676 65.468 1.411 64.522 17.654 43.623 21.073 39.225 21.861 38.162L21.883 38.177C23.482 35.905 22.269 34.648 18.252 30.481 17.905 30.12 17.637 29.844 17.536 29.733 13.207 24.732 9.846 20.571 6.983 16.664 6.662 16.226 6.325 15.775 5.981 15.314 3.878 12.497 1.511 9.329 .747 6.364 1.426 6.478 2.508 6.756 4.145 7.411 11.444 10.332 18.877 15.026 25.641 20.986 26.946 22.137 28.936 22.01 30.085 20.706 31.235 19.401 31.11 17.411 29.805 16.261 22.508 9.831 14.444 4.749 6.485 1.564 4.597 .808 2.21 0 0 0"],
    ["matrix(1,0,0,-1,56.9982,64.955898)", "M0 0C-.923 0-1.822 .407-2.432 1.148L-21.328 24.104C-22.433 25.447-22.24 27.431-20.898 28.536-19.554 29.644-17.571 29.45-16.465 28.107L-3.13 11.906-3.104 23.645C-3.1 25.383-1.691 26.788 .045 26.788H.052C1.791 26.784 3.197 25.371 3.194 23.632L3.148 3.142C3.146 1.814 2.31 .63 1.059 .184 .712 .059 .354 0 0 0"],
];

export function LogoKonfront({ className = "h-[18.5px] w-[180px]", oscuro = false }: { className?: string; oscuro?: boolean }) {
  return (
    <svg viewBox="0 0 644.018 66.339" role="img" aria-label="Konfront" className={className} style={{ color: oscuro ? "#FFFFFF" : "#2157A7" }}>
      {TRAZOS_KONFRONT.map(([t, d], i) => (
        <path key={i} transform={t} d={d} fill="currentColor" />
      ))}
    </svg>
  );
}

// "Una solución de KONFRONT": la firma de la empresa junto a Konfirma (en lugar de "by").
export function FirmaKonfront({ oscuro = false, className = "" }: { oscuro?: boolean; className?: string }) {
  return (
    <span className={`inline-flex flex-col items-start gap-1.5 ${className}`}>
      <span className={`text-[11px] font-semibold uppercase tracking-[0.18em] ${oscuro ? "text-white/60" : "text-[#6C727E]"}`}>
        Una solución de
      </span>
      <LogoKonfront oscuro={oscuro} />
    </span>
  );
}
