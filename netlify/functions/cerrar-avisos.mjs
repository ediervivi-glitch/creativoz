// Cada 15 minutos: cuando empieza el culto de hoy, quita de los móviles el recordatorio
// y los avisos de "falta gente" de ese día.
import { store, cerrarEnMoviles, inicioCulto } from "../lib/comun.mjs";

export default async () => {
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(new Date());
  const s = store();
  if ((await s.get("cerrado", { type: "text" })) === hoy) return new Response("ya cerrado hoy");
  const estado = (await s.get("estado", { type: "json" })) || {};
  const [y, m, d] = hoy.split("-").map(Number), dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (![0, 2, 4, 6].includes(dow)) return new Response("hoy no hay culto");
  const inicio = inicioCulto(hoy, estado.horas);
  if (Date.now() < inicio) return new Response("el culto aún no ha empezado");
  await s.set("cerrado", hoy);
  const subs = (await s.get("subs", { type: "json" })) || {};
  const n = await cerrarEnMoviles(Object.keys(subs), ["recordatorio-" + hoy, "faltan-" + hoy]);
  return new Response("avisos retirados en " + n + " dispositivos");
};

export const config = { schedule: "*/15 * * * *" };
