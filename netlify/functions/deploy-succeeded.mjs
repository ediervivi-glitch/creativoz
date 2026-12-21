// Se ejecuta sola cada vez que Netlify publica una versión nueva.
// Si cambió el número de versión (public/version.json), avisa a todos los usuarios registrados.
import { store, notificar, telsTodos } from "../lib/comun.mjs";

export default async () => {
  try {
    const base = process.env.URL || "https://creativoz.netlify.app";
    const v = await (await fetch(base + "/version.json?t=" + Date.now(), { cache: "no-store" })).json();
    const s = store();
    if ((await s.get("version", { type: "text" })) === v.v) return new Response("sin cambios de versión");
    await s.set("version", v.v);
    const notas = (v.notas || []).slice(0, 3).join(" · ");
    const n = await notificar(await telsTodos(), {
      title: `✨ Nueva actualización de CreatiVoz (v${v.v})`,
      body: notas ? `Novedades: ${notas}` : "Abre la app para ver las novedades.",
      url: "/", tag: "actualizacion", caduca: 120,
    });
    return new Response("avisos enviados: " + n);
  } catch (e) {
    return new Response("error: " + e.message, { status: 500 });
  }
};
