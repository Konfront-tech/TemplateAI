"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Plus, Megaphone, Users, ChevronRight } from "lucide-react";
import { useCampanas, useDatosJivi } from "@/lib/store";
import { useMounted } from "@/lib/use-mounted";
import { resumirCampana } from "@/lib/stats";
import { formatFecha, porcentaje } from "@/lib/format";
import { Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { EstadoCampanaBadge, TipoCampanaBadge } from "@/components/badges";

export default function CampanasPage() {
  const mounted = useMounted();
  const campanas = useCampanas((s) => s.campanas);
  const { cargado, recargar } = useDatosJivi();

  // Mientras haya una campaña viva, la lista se refresca sola: si no, hay
  // que recargar la página para ver que algo avanzó.
  const hayActivas = campanas.some(
    (c) => c.estado === "en_progreso" || c.estado === "en_espera",
  );
  useEffect(() => {
    if (!hayActivas) return;
    // Con la pestaña oculta no se refresca: nadie la está viendo.
    const iv = window.setInterval(() => {
      if (!document.hidden) void recargar();
    }, 8000);
    return () => window.clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hayActivas]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campañas"
        description="Cada campaña parte de un archivo de pacientes y agrupa sus llamadas."
        actions={
          <>
            <LinkButton href="/campanas/nueva" variant="primary" size="sm">
              <Plus className="size-4" />
              Nueva campaña
            </LinkButton>
          </>
        }
      />

      {!mounted || !cargado ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-44 animate-pulse rounded-xl border border-border bg-surface"
            />
          ))}
        </div>
      ) : campanas.length === 0 ? (
        <EmptyState
          icon={<Megaphone className="size-8" />}
          title="Aún no hay campañas"
          description="Crea la primera campaña cargando un Excel con la lista de pacientes."
          action={
            <LinkButton href="/campanas/nueva" variant="primary" size="sm">
              <Plus className="size-4" />
              Nueva campaña
            </LinkButton>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {campanas.map((c) => {
            const r = resumirCampana(c);
            return (
              <Link key={c.id} href={`/campanas/${c.id}`} className="group">
                <Card className="flex h-full flex-col p-4 transition-shadow group-hover:shadow-md">
                  <div className="flex items-start justify-between gap-2">
                    <h2 className="text-sm font-semibold text-fg">{c.nombre}</h2>
                    <div className="flex shrink-0 flex-wrap justify-end gap-1">
                      <TipoCampanaBadge tipo={c.tipo} />
                      <EstadoCampanaBadge estado={c.estado} />
                    </div>
                  </div>
                  <p className="mt-1 line-clamp-2 text-xs text-muted">
                    {c.descripcion || "Sin descripción"}
                  </p>

                  <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-black/[0.02] py-2">
                      <p className="text-base font-semibold text-fg">{r.total}</p>
                      <p className="text-[11px] text-muted">Pacientes</p>
                    </div>
                    <div className="rounded-lg bg-ok-50 py-2">
                      <p className="text-base font-semibold text-ok-700">
                        {r.confirmados}
                      </p>
                      <p className="text-[11px] text-ok-700">Confirmados</p>
                    </div>
                    <div className="rounded-lg bg-warn-50 py-2">
                      <p className="text-base font-semibold text-warn-700">
                        {r.pendientes + r.requierenReintento}
                      </p>
                      <p className="text-[11px] text-warn-700">Por marcar</p>
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-border pt-3 text-xs text-muted">
                    <span className="flex items-center gap-1">
                      <Users className="size-3.5" />
                      {c.creadaPor}
                    </span>
                    <span>{formatFecha(c.creadaEn)}</span>
                  </div>

                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span className="text-muted">
                      Contacto {porcentaje(r.contactados, r.total)}
                    </span>
                    <span className="flex items-center gap-0.5 font-medium text-brand-700 group-hover:gap-1.5 transition-all">
                      Abrir
                      <ChevronRight className="size-3.5" />
                    </span>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
