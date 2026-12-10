// La landing de la demo: tipografía y metadatos propios (identidad Konfront).

import type { Metadata } from "next";
import { Inter_Tight } from "next/font/google";

const interTight = Inter_Tight({ subsets: ["latin"], weight: ["400", "500", "600", "700"] });

export const metadata: Metadata = {
  title: "Konfront · Prueba nuestro asistente de voz",
  description: "Deja tus datos y Kai, el asistente de voz de Konfront, te llama en un minuto.",
};

export default function DemoLayout({ children }: { children: React.ReactNode }) {
  return <div className={interTight.className}>{children}</div>;
}
