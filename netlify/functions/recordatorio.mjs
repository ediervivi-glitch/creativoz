// Cada día a las 18:00 (hora de Madrid) avisa a quien está apuntado al culto de mañana
import { store, notificar, cuando, RN, inicioCulto } from "../lib/comun.mjs";

const fechaMadrid = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid" }).format(d);
const hora = () => +new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", hour12: false }).format(new Date());

export default async () => {
  // Se programa a las 16:00 y 17:00 UTC; solo actúa cuando en Madrid son las 18:00 (vale en invierno y en verano)
  if (hora() !== 18) return new Response("fuera de hora");
  const s = store();
  const manana = fechaMadrid(new Date(Date.now() + 864e5));
  if ((await s.get("recordado", { type: "text" })) === manana) return new Response("ya enviado");
  const estado = (await s.get("estado", { type: "json" })) || {};
  const dia = (estado.disp || {})[manana];
  if (!dia) { await s.set("recordado", manana); return new Response("sin culto mañana"); }

  const usuarios = (await s.get("usuarios", { type: "json" })) || {};
  const lista = Object.values(usuarios);
  const telDe = (n) => {
    const u = lista.find((x) => x.nombre.toLowerCase() === String(n).toLowerCase());
    return (u && u.tel) || (estado.tel || {})[String(n).toLowerCase()] || "";
  };
  const roles = {};
  for (const r of ["p", "s"]) for (const n of dia[r] || []) { const t = telDe(n); if (t) (roles[t] = roles[t] || { n, r: [] }).r.push(RN[r]); }
  let enviadas = 0;
  for (const [tel, x] of Object.entries(roles)) {
    enviadas += await notificar([tel], {
      title: "🔔 Mañana tienes culto",
      body: `${x.n}, mañana ${cuando(manana, estado.horas)} estás en ${x.r.join(" y ")}. ¡Gracias por servir!`,
      url: "/", tag: "recordatorio-" + manana, caducaEn: inicioCulto(manana, estado.horas),
    });
  }
  await s.set("recordado", manana);
  return new Response("avisos enviados: " + enviadas);
};

export const config = { schedule: "0 16,17 * * *" };
