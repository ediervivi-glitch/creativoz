// Cada 15 minutos: a partir de las 17:00 (Madrid) pasa al archivo las visitas de ujieres anteriores
import { archivarUjieres } from "../lib/comun.mjs";
export default async () => new Response("archivadas " + (await archivarUjieres()));
export const config = { schedule: "*/15 * * * *" };
