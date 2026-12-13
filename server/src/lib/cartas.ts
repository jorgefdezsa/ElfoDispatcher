import { randomUUID } from "node:crypto";

/** Una carta puede llegar como imagen o como texto pegado. */
export type Carta =
  | { tipo: "imagen"; buffer: Buffer; mimeType: string }
  | { tipo: "texto"; texto: string };

interface CartaGuardada {
  carta: Carta;
  expira: number;
  /** true cuando alguien (el agente o la web) ya ha pedido leerla */
  leida: boolean;
}

// Las cartas se guardan SOLO en memoria y caducan a los 10 minutos.
// No se escribe nada en disco.
const TTL_MS = 10 * 60 * 1000;
const MAX_CARTAS = 200; // tope para que no se pueda agotar la memoria
const cartas = new Map<string, CartaGuardada>();

export class CartasLlenas extends Error {
  constructor() {
    super("Demasiadas cartas en memoria");
  }
}

export function guardarCarta(carta: Carta): string {
  if (cartas.size >= MAX_CARTAS) {
    purgarCaducadas();
    if (cartas.size >= MAX_CARTAS) throw new CartasLlenas();
  }
  const id = randomUUID();
  cartas.set(id, { carta, expira: Date.now() + TTL_MS, leida: false });
  return id;
}

export function marcarLeida(id: unknown): void {
  if (typeof id !== "string") return;
  const c = cartas.get(id);
  if (c) c.leida = true;
}

/** Sirve para que la web sepa que el agente ya ejecutó la herramienta. */
export function cartaLeida(id: string): boolean {
  const c = cartas.get(id);
  return Boolean(c && c.expira >= Date.now() && c.leida);
}

export function obtenerCarta(id: unknown): Carta | null {
  if (typeof id !== "string") return null;
  const c = cartas.get(id);
  if (!c) return null;
  if (c.expira < Date.now()) {
    cartas.delete(id);
    return null;
  }
  return c.carta;
}

function purgarCaducadas(): void {
  const ahora = Date.now();
  for (const [id, c] of cartas) if (c.expira < ahora) cartas.delete(id);
}

setInterval(purgarCaducadas, 60 * 1000).unref();
