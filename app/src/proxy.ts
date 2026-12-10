import { NextResponse, type NextRequest } from "next/server";

// Rama demo: el dominio es solo la landing que promociona el producto. Todas
// las pantallas del panel (inicio de sesión, dashboard, campañas…) llevan a
// /demo. La API queda como está: el formulario usa /api/demo y Supabase llama
// al motor en /api/motor/tick.
export function proxy(request: NextRequest) {
  return NextResponse.redirect(new URL("/demo", request.url));
}

export const config = {
  // Todo menos la landing, la API, los archivos de Next y el ícono.
  matcher: ["/((?!demo|api|_next|icon\\.svg|favicon\\.ico).*)"],
};
