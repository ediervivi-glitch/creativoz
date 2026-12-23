// Los días de culto, a las 9:00 y a las 15:00 (hora de Madrid), avisa a todo el equipo si falta gente.
// A las 15:00 solo se envía si sigue faltando alguien y el culto aún no ha empezado.
import { store, notificar, telsTodos, cuando, RN, inicioCulto } from "../lib/comun.mjs";

const DIAS_CULTO = [0, 2, 4, 6];
const partes = () => {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date());
  const g = (t) => f.find((x) => x.type === t).value;
  return { fecha: `${g("year")}-${g("month")}-${g("day")}`, hora: +g("hour") % 24, min: +g("minute") };
};

export default async () => {
  const { fecha, hora, min } = partes();
  if (hora !== 9 && hora !== 15) return new Response("fuera de hora");
  const [y, m, d] = fecha.split("-").map(Number), dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (!DIAS_CULTO.includes(dow)) return new Response("hoy no hay culto");

  const s = store(), marca = `faltan-${fecha}-${hora}`;
  if ((await s.get("faltan-enviado", { type: "text" })) === marca) return new Response("ya enviado");
  const estado = (await s.get("estado", { type: "json" })) || {};
  const horaCulto = (estado.horas || {})[dow] || "";
  if (horaCulto) { const [hh, mm] = horaCulto.split(":").map(Number); if (hora * 60 + min >= hh * 60 + mm) { await s.set("faltan-enviado", marca); return new Response("el culto ya empezó"); } }

  const dia = (estado.disp || {})[fecha] || {};
  const faltan = ["p", "s"].filter((r) => !(dia[r] || []).length).map((r) => RN[r]);
  await s.set("faltan-enviado", marca);
  if (!faltan.length) return new Response("todo cubierto");

  const n = await notificar(await telsTodos(), {
    title: hora === 9 ? "⚠️ Hoy hay culto y falta gente" : "⚠️ Último aviso: sigue faltando gente",
    body: `Hoy ${cuando(fecha, estado.horas)} falta ${faltan.join(" y ")}. ¿Puedes ayudar? Toca para apuntarte.`,
    url: "/", tag: "faltan-" + fecha, caducaEn: inicioCulto(fecha, estado.horas),
  });
  return new Response("avisos enviados: " + n);
};

// 7:00, 8:00, 13:00 y 14:00 UTC: cubre las 9:00 y las 15:00 de Madrid en invierno y en verano
export const config = { schedule: "0 7,8,13,14 * * *" };
