import type { Plugin } from "vite";
import { handleSessionRequest, hasApiKey } from "./session";

export function geminiSessionPlugin(): Plugin {
  return {
    name: "gemini-live-session-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const url = req.url?.split("?")[0] ?? "";
        if (req.method === "GET" && url === "/api/health") {
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ ok: true, liveConfigured: hasApiKey(), mode: hasApiKey() ? "live" : "mock" }));
          return;
        }
        if (req.method === "POST" && url === "/api/session") {
          const result = await handleSessionRequest(process.env);
          res.statusCode = result.status;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(result.body));
          return;
        }
        next();
      });
    },
  };
}
