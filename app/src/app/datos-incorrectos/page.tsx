"use client";

// Datos incorrectos: teléfonos que dijeron estar equivocados, o personas que no
// entendían de qué se les hablaba. El motor ya no marca esos teléfonos; aquí se
// corrigen o se reactivan.

import { useCallback, useEffect, useMemo, useState } from "react";
import { PhoneOff } from "lucide-react";
import Link from "next/link";
import { useJivi } from "@/lib/store";
import { useSesion } from "@/lib/sesion";
import { fetchApi } from "@/lib/api";
import { useMounted } from "@/lib/use-mounted";
import { MOTIVO_NO_CONFIRMADA_LABEL } from "@/lib/types";
import { Button, Card, EmptyState, PageHeader } from "@/components/ui";

interface Fila {
  id: string;
  crm_id: string;
  telefono: string;
  tipo: "numero_equivocado" | "no_reconoce";
  frase: string | null;
  campana_id: string | null;
  detectado_en: string;
  resuelto_en: string | null;
  resolucion: "corregido" | "es_correcto" | null;
}

const soloDigitos = (t: string) => t.replace(/\D/g, "").slice(-10);

export default function DatosIncorrectosPage() {
  const mounted = useMounted();
  const maestro = useJivi((s) => s.pacientesMaestro);
  const campanas = useJivi((s) => s.campanas);
  const editarPaciente = useJivi((s) => s.editarPaciente);
  const representante = useSesion((s) => s.representante);

  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [verResueltos, setVerResueltos] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [nuevoTel, setNuevoTel] = useState("");
  const [trabajando, setTrabajando] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const r = await fetchApi(`/api/datos-incorrectos${verResueltos ? "?resueltos=1" : ""}`);
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "No se pudo cargar");
      setFilas(j.filas);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, [verResueltos]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void cargar();
  }, [cargar]);

  const campanaDe = useMemo(() => new Map(campanas.map((c) => [c.id, c])), [campanas]);

  const resolver = async (f: Fila, resolucion: "corregido" | "es_correcto") => {
    setTrabajando(true);
    try {
      const r = await fetchApi("/api/datos-incorrectos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: f.id, resolucion, quien: representante }),
      });
      if (!r.ok) throw new Error((await r.json()).error ?? "No se pudo guardar");
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setTrabajando(false);
    }
  };

  const corregir = async (f: Fila) => {
    const m = maestro[f.crm_id];
    const d = soloDigitos(nuevoTel);
    if (!m || d.length !== 10) {
      setError("Escribe el teléfono de 10 dígitos.");
      return;
    }
    // Se cambia el campo que tenía el número malo.
    const campo =
      soloDigitos(m.telefonoPrincipal) === soloDigitos(f.telefono)
        ? "telefonoPrincipal"
        : soloDigitos(m.telefono2) === soloDigitos(f.telefono)
          ? "telefono2"
          : soloDigitos(m.telefono3) === soloDigitos(f.telefono)
            ? "telefono3"
            : "telefonoPrincipal";
    setTrabajando(true);
    try {
      await editarPaciente({ crmId: f.crm_id, [campo]: d });
      await resolver(f, "corregido");
      setEditando(null);
      setNuevoTel("");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setTrabajando(false);
    }
  };

  if (!mounted) return <div className="h-64 animate-pulse rounded-xl border border-border" />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Datos incorrectos"
        description="Teléfonos que alguien dijo que estaban equivocados, o personas que no entendían de qué se les hablaba. El sistema ya no marca esos teléfonos: corrígelos aquí, o reactívalos si el teléfono sí era correcto."
        actions={
          <label className="flex items-center gap-2 text-sm text-muted">
            <input type="checkbox" checked={verResueltos} onChange={(e) => setVerResueltos(e.target.checked)} />
            Ver también los resueltos
          </label>
        }
      />

      {error && <Card className="border-bad-500 p-4 text-sm text-bad-700">{error}</Card>}

      {filas && filas.length === 0 ? (
        <EmptyState
          icon={<PhoneOff className="h-8 w-8" />}
          title="No hay datos incorrectos sin resolver"
          description="Cuando alguien diga que el número está mal, aparecerá aquí."
        />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs uppercase text-muted">
              <tr>
                <th className="px-4 py-3">Paciente</th>
                <th className="px-4 py-3">Teléfono marcado</th>
                <th className="px-4 py-3">Tipo</th>
                <th className="px-4 py-3">Lo que dijo</th>
                <th className="px-4 py-3">Campaña</th>
                <th className="px-4 py-3">Fecha</th>
                <th className="px-4 py-3">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {(filas ?? []).map((f) => {
                const c = f.campana_id ? campanaDe.get(f.campana_id) : undefined;
                const pc = c?.pacientes.find((p) => p.crmId === f.crm_id);
                const m = maestro[f.crm_id];
                return (
                  <tr key={f.id} className="border-b border-border last:border-0 align-top">
                    <td className="px-4 py-3">
                      <div className="font-medium">{m?.nombreCompleto ?? pc?.nombre ?? f.crm_id}</div>
                      <div className="text-xs text-muted">{f.crm_id}</div>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{f.telefono.replace("+52", "")}</td>
                    <td className="px-4 py-3">
                      {MOTIVO_NO_CONFIRMADA_LABEL[f.tipo]}
                      {f.resuelto_en && (
                        <div className="text-xs text-muted">
                          {f.resolucion === "corregido" ? "Corregido" : "El teléfono sí era correcto"}
                        </div>
                      )}
                    </td>
                    <td className="max-w-xs px-4 py-3 text-muted">{f.frase ? `«${f.frase}»` : "—"}</td>
                    <td className="px-4 py-3">
                      {c ? (
                        <Link
                          className="underline"
                          href={`/campanas/${c.id}${pc ? `?paciente=${pc.id}` : ""}`}
                        >
                          {c.nombre}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted">
                      {new Date(f.detectado_en).toLocaleString("es-MX", { timeZone: "America/Mexico_City" })}
                    </td>
                    <td className="px-4 py-3">
                      {f.resuelto_en ? null : editando === f.id ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            value={nuevoTel}
                            onChange={(e) => setNuevoTel(e.target.value)}
                            placeholder="Teléfono nuevo (10 dígitos)"
                            className="h-8 w-48 rounded-lg border border-border bg-surface px-2 text-sm"
                          />
                          <Button size="sm" variant="primary" disabled={trabajando} onClick={() => void corregir(f)}>
                            Guardar
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setEditando(null)}>
                            Cancelar
                          </Button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <Button size="sm" variant="primary" disabled={trabajando} onClick={() => { setEditando(f.id); setNuevoTel(""); }}>
                            Corregir teléfono
                          </Button>
                          <Button size="sm" disabled={trabajando} onClick={() => void resolver(f, "es_correcto")}>
                            El teléfono sí es correcto
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
