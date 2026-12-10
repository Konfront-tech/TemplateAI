import { redirect } from "next/navigation";

// Los resultados ya viven en la página de la campaña ("Mostrar gráficas").
// Esta dirección se conserva para los enlaces viejos.
export default async function ResultadosPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/campanas/${id}?graficas=1`);
}
