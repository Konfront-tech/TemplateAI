// El minutero del motor. Next llama a `register()` una vez, cuando arranca
// el servidor.
//
// Se prende con MOTOR_ACTIVO=1. Apagado por omisión a propósito: que un
// `npm run dev` en la máquina de alguien empiece a llamarle a pacientes
// reales sería el peor accidente posible de este proyecto.

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.MOTOR_ACTIVO !== "1") return;

  const { tick } = await import("./lib/motor");
  const { describirHorario } = await import("./lib/motor-horario");
  const { maxSimultaneas, esSimulado, intervaloSeg } = await import(
    "./lib/motor"
  );

  console.log(
    `[motor] encendido · ${maxSimultaneas()} simultáneas · ${describirHorario()}` +
      (esSimulado() ? " · MODO SIMULADO (no se marca a nadie)" : ""),
  );


  const correr = async () => {
    try {
      const r = await tick();
      if (r.corrio && (r.cerradas || r.marcadas)) {
        console.log(
          `[motor] cerradas ${r.cerradas} · marcadas ${r.marcadas} · activas ${r.activas}`,
        );
        for (const l of r.logs) console.log(`[motor]   ${l}`);
      }
    } catch (e) {
      console.error("[motor] error en el tick:", e);
    }
  };

  // El reloj es la RED DE SEGURIDAD, no el motor de la reacción. De lo que
  // acaba de pasar se encargan los avisos (campaña lanzada, llamada colgada);
  // el reloj existe para lo que nadie puede avisar: que llegó la hora de un
  // reintento agendado, rescatar atorados y arrancar la campaña en espera.
  // Para eso, 60 segundos de precisión sobran.
  setInterval(correr, intervaloSeg() * 1000);
  void correr();
}
