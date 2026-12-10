"use client";

// Peticiones de las pantallas a la API de la app. Agrega el token de la
// sesión para que el servidor sepa que quien pide los datos inició sesión
// (ver lib/sesion-servidor.ts). Todas las llamadas a /api/... desde el
// navegador deben pasar por aquí.

import { supabaseBrowser } from "./auth";

export async function fetchApi(url: string, init: RequestInit = {}): Promise<Response> {
  const sb = supabaseBrowser();
  // getSession renueva el token si ya venció.
  const token = sb ? (await sb.auth.getSession()).data.session?.access_token : null;
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(url, { ...init, headers });
}
