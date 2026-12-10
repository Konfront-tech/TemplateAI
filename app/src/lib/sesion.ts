"use client";

import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

// Identidad ligera del representante que está usando la interfaz.
// Se usa para firmar las notas de seguimiento. Se reemplaza por la
// sesión real cuando exista autenticación.
interface SesionState {
  representante: string;
  setRepresentante: (nombre: string) => void;
}

export const useSesion = create<SesionState>()(
  persist(
    (set) => ({
      representante: "",
      setRepresentante: (nombre) => set({ representante: nombre }),
    }),
    {
      name: "konfirma-sesion",
      storage: createJSONStorage(() => localStorage),
    },
  ),
);
