import type { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

import { marcarLeida, obtenerCarta } from "./lib/cartas.js";
import { leerCarta } from "./lib/vision.js";

/**
 * Servidor MCP (Streamable HTTP, sin estado) con una única herramienta:
 * leer_carta. Es lo mismo que POST /api/santa/leer, pero hablando MCP,
 * que es lo que Copilot Studio admite en "Agregar → Model Context Protocol".
 */
function crearServidor(): McpServer {
  const server = new McpServer({ name: "santa-claus", version: "1.0.0" });

  server.registerTool(
    "leer_carta",
    {
      title: "Leer carta de Santa",
      description:
        "Lee una carta ya subida (por su cartaId) y devuelve la respuesta de Santa Claus, lista para decir en voz alta.",
      inputSchema: {
        cartaId: z
          .string()
          .describe("Identificador de la carta, el que aparece tras 'cartaId='"),
      },
    },
    async ({ cartaId }) => {
      const carta = obtenerCarta(cartaId);
      if (!carta) {
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: "Carta no encontrada o caducada. Hay que subirla otra vez.",
            },
          ],
        };
      }
      try {
        const { texto } = await leerCarta(carta);
        marcarLeida(cartaId);
        return { content: [{ type: "text" as const, text: texto }] };
      } catch (err) {
        console.error(err);
        return {
          isError: true,
          content: [
            {
              type: "text" as const,
              text: err instanceof Error ? err.message : "Error desconocido",
            },
          ],
        };
      }
    }
  );

  return server;
}

/** POST /mcp: un servidor y un transporte nuevos por petición (modo sin estado). */
export async function manejarMcp(req: Request, res: Response): Promise<void> {
  const server = crearServidor();
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: "2.0",
        error: { code: -32603, message: "Error interno del servidor MCP" },
        id: null,
      });
    }
  }
}

/** En modo sin estado, GET y DELETE no se admiten. */
export function metodoNoPermitido(_req: Request, res: Response): void {
  res.status(405).set("Allow", "POST").json({
    jsonrpc: "2.0",
    error: { code: -32000, message: "Método no permitido" },
    id: null,
  });
}
