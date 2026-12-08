/**
 * Cliente mínimo de Direct Line 3.0 para hablar con un agente de Copilot Studio.
 *
 * Flujo:
 *  1. Pide un token al "Token endpoint" del agente (Canales → Sitio web
 *     personalizado/Móvil en Copilot Studio).
 *  2. Abre una conversación y envía "Carta cartaId=<id>".
 *  3. Espera la respuesta del agente (que habrá llamado a la herramienta
 *     leer_carta del backend) y devuelve su texto.
 */

export interface CopilotConfig {
  /** URL del "Token endpoint" que da Copilot Studio */
  tokenEndpoint: string;
  /** Base de Direct Line (por defecto la global) */
  directLineUrl?: string;
  /** Tiempo máximo esperando al agente */
  timeoutMs?: number;
  /** Silencio tras el último mensaje del agente para darlo por terminado */
  silencioMs?: number;
  /** Cada cuánto se consulta si hay mensajes nuevos */
  pollMs?: number;
  /**
   * Indica si el backend ya ejecutó la herramienta leer_carta. Evita dar por
   * buena una respuesta intermedia ("un momento…") del agente: solo se acepta
   * un mensaje recibido DESPUÉS de que la herramienta se haya ejecutado.
   */
  herramientaEjecutada?: () => Promise<boolean>;
}

interface TokenResponse {
  token: string;
  conversationId?: string;
}

interface ConversationResponse {
  conversationId: string;
  token?: string;
}

interface Activity {
  type: string;
  text?: string;
  from?: { id?: string; role?: string };
}

interface ActivitySet {
  activities: Activity[];
  watermark?: string;
}

const USUARIO = "usuario-santa";

/**
 * Copilot Studio añade marcas de cita ([CIT:...]) a los resultados de las
 * herramientas, y el agente puede colar emojis. La voz los leería en alto,
 * así que se quitan antes de pasar el texto al TTS.
 */
export function limpiarRespuesta(texto: string): string {
  return texto
    .replace(/\[CIT:[^\]]*\]/g, "")
    .replace(/¡?\s*\bj[oó],?\s*j[oó],?\s*j[oó]\b\s*[!.,]*\s*/gi, " ")
    .replace(/[\p{Extended_Pictographic}️‍]/gu, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/[*`~]+/g, "")
    .replace(/(^|\s)_+|_+(?=\s|$)/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([!?.,])/g, "$1")
    .trim();
}
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ok<T>(res: Response, que: string): Promise<T> {
  if (!res.ok) {
    throw new Error(`${que} falló (${res.status}). ${await res.text().catch(() => "")}`.trim());
  }
  return (await res.json()) as T;
}

export async function pedirAlAgente(
  cartaId: string,
  cfg: CopilotConfig
): Promise<string> {
  const base = (cfg.directLineUrl ?? "https://directline.botframework.com/v3/directline").replace(/\/+$/, "");
  const timeoutMs = cfg.timeoutMs ?? 60_000;
  const silencioMs = cfg.silencioMs ?? 2_500;
  const pollMs = cfg.pollMs ?? 1_000;

  // 1) Token
  const tk = await ok<TokenResponse>(await fetch(cfg.tokenEndpoint), "Pedir el token del agente");
  if (!tk.token) throw new Error("El token endpoint no devolvió 'token'");
  let token = tk.token;
  const auth = () => ({ Authorization: `Bearer ${token}` });

  // 2) Conversación
  const conv = await ok<ConversationResponse>(
    await fetch(`${base}/conversations`, { method: "POST", headers: auth() }),
    "Abrir la conversación"
  );
  if (conv.token) token = conv.token;
  const conversationId = conv.conversationId || tk.conversationId;
  if (!conversationId) throw new Error("No se obtuvo conversationId");

  // 3) Mensaje con el cartaId
  await ok(
    await fetch(`${base}/conversations/${conversationId}/activities`, {
      method: "POST",
      headers: { ...auth(), "Content-Type": "application/json" },
      body: JSON.stringify({
        type: "message",
        from: { id: USUARIO },
        locale: "es-ES",
        text: `Carta cartaId=${cartaId}`,
      }),
    }),
    "Enviar la carta al agente"
  );

  // 4) Esperar la respuesta: el agente puede mandar varios mensajes
  //    ("un momento…" y luego el texto). Solo valen los recibidos tras
  //    ejecutarse la herramienta; de ellos, el último cuando deja de escribir.
  const inicio = Date.now();
  let watermark: string | undefined;
  let ultimo = "";
  let ultimoEn = 0;
  // Sin forma de saber si la herramienta corrió, se acepta cualquier mensaje
  let herramientaEn = cfg.herramientaEjecutada ? 0 : inicio;

  while (Date.now() - inicio < timeoutMs) {
    await dormir(pollMs);
    if (!herramientaEn && cfg.herramientaEjecutada) {
      if (await cfg.herramientaEjecutada().catch(() => false)) {
        herramientaEn = Date.now();
      }
    }
    const url = `${base}/conversations/${conversationId}/activities${
      watermark ? `?watermark=${encodeURIComponent(watermark)}` : ""
    }`;
    const set = await ok<ActivitySet>(await fetch(url, { headers: auth() }), "Leer la respuesta");
    watermark = set.watermark ?? watermark;

    for (const a of set.activities ?? []) {
      const esDelAgente = a.from?.id !== USUARIO && a.from?.role !== "user";
      if (a.type === "message" && esDelAgente && a.text?.trim()) {
        ultimo = a.text.trim();
        ultimoEn = Date.now();
      }
    }
    const valido = herramientaEn > 0 && ultimoEn >= herramientaEn;
    if (valido && Date.now() - ultimoEn >= silencioMs) {
      return limpiarRespuesta(ultimo);
    }
  }

  if (herramientaEn === 0) {
    const dijo = ultimo ? ` El agente respondió: "${ultimo.slice(0, 220)}".` : "";
    throw new Error(
      `El agente no llamó a la herramienta leer_carta.${dijo} Revisa sus instrucciones, las credenciales de la herramienta y que el agente esté publicado.`
    );
  }
  if (ultimo && ultimoEn >= herramientaEn) return limpiarRespuesta(ultimo);
  throw new Error("El agente de Copilot Studio no respondió a tiempo");
}
