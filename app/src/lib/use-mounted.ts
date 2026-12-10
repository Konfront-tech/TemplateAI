"use client";

import { useSyncExternalStore } from "react";

const sinSuscripcion = () => () => {};

// Evita desajustes de hidratación: el estado persistido en localStorage
// solo está disponible en el cliente. En el servidor (y al hidratar) da
// false; en el navegador, true. Al navegar entre pantallas ya da true desde
// el primer dibujado, sin un segundo render.
export function useMounted() {
  return useSyncExternalStore(
    sinSuscripcion,
    () => true,
    () => false,
  );
}
