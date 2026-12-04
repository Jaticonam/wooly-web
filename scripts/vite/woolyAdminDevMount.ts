import path from "node:path";
import { z } from "zod";

import { createServer } from "vite";
import type { Connect, Plugin, ViteDevServer } from "vite";

import { REPO_ROOT } from "./woolyViteShared";

/*
 * W12-03A · Punto de acceso único de desarrollo.
 *
 * Wooly Admin (admin/ui) se ejecuta como una segunda instancia Vite
 * en modo middleware DENTRO del mismo proceso y del mismo servidor
 * HTTP de Wooly Público (puerto 8000). No abre ningún puerto propio.
 *
 *   http://localhost:8000/          → Wooly Público (ui/)
 *   http://localhost:8000/admin/... → Wooly Admin   (admin/ui/, base /admin/)
 *
 * Cada aplicación conserva su configuración, su grafo de módulos,
 * su HTML y su HMR. El WebSocket de HMR de Admin se monta sobre el
 * mismo servidor HTTP en la ruta /admin/ (Vite distingue ambos
 * canales por ruta: "/" para Público y "/admin/" para Admin).
 *
 * Las peticiones a /jung-core y /jung-core-shadow las sigue
 * atendiendo el proxy único de JUNG CORE de la instancia pública.
 */

const ADMIN_CONFIG_FILE = path.resolve(REPO_ROOT, "admin/ui/vite.config.ts");
const ADMIN_BASE = "/admin/";

/* /admin, /admin/..., /admin?x — pero no /admin-auth ni /administrar. */
const ADMIN_PATH = /^\/admin(?:[/?#]|$)/;


/* WOOLY-SYNC-01: lectura dual local, sin proxy genérico ni escrituras. */
const CORE_SYNC_PATH = "/wooly-core-sync/snapshot";
const TEST_CORE = "http://127.0.0.1:3100";
const PROD_CORE = "https://core.jungnegocios.com";

const envelope = <T extends z.ZodTypeAny>(data: T) =>
  z.object({ success: z.literal(true), data });

const syncSession = z.object({
  authenticated: z.literal(true),
  accesses: z.array(z.object({
    brand: z.object({ id: z.string().min(1), slug: z.string() }),
  })),
});
const syncCategory = z.object({
  id: z.string().min(1), code: z.string().min(1),
  name: z.string(), slug: z.string(), status: z.string(),
});
const syncProduct = z.object({
  id: z.string().min(1), code: z.string().nullable(),
  name: z.string(), slug: z.string(), status: z.string(),
  description: z.string().nullable(),
  category: z.object({ id: z.string(), code: z.string() }).nullable(),
});

class CoreSyncReadError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

async function readSyncJson<T extends z.ZodTypeAny>(
  origin: string, endpoint: string, headers: Record<string, string>, schema: T,
): Promise<z.infer<T>> {
  const response = await fetch(origin + endpoint, {
    method: "GET", headers: { Accept: "application/json", ...headers },
    redirect: "error", signal: AbortSignal.timeout(15000), cache: "no-store",
  });
  if (!response.ok) {
    throw new CoreSyncReadError(502, "CORE_READ_HTTP_" + response.status);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new CoreSyncReadError(502, "CORE_EMPTY_RESPONSE");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let body = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 8 * 1024 * 1024) {
        await reader.cancel();
        throw new CoreSyncReadError(502, "CORE_RESPONSE_TOO_LARGE");
      }
      body += decoder.decode(value, { stream: true });
    }
    body += decoder.decode();
    return schema.parse(JSON.parse(body));
  } finally {
    reader.releaseLock();
  }
}

async function readSyncBrand(
  origin: string, brandId: string, headers: Record<string, string>,
) {
  const base = "/catalog-commercial/brands/" + encodeURIComponent(brandId);
  const [config, products] = await Promise.all([
    readSyncJson(origin, base + "/admin-configuration", headers,
      envelope(z.object({ brandId: z.string(), categories: z.array(syncCategory) }))),
    readSyncJson(origin, base + "/products", headers, envelope(z.array(syncProduct))),
  ]);
  if (config.data.brandId !== brandId) {
    throw new CoreSyncReadError(502, "CORE_BRAND_MISMATCH");
  }
  return { brandId, categories: config.data.categories, products: products.data };
}

const PROD_LOGIN_PATH = "/wooly-core-sync/login";
const PROD_SESSION_COOKIE = "wooly_core_prod_session";
const CORE_SESSION_COOKIE = "jung_admin_session";

function syncCookie(header: string | undefined, name: string): string | undefined {
  const matches = (header ?? "").split(";").map(part => part.trim())
    .filter(part => part.startsWith(name + "="));
  if (matches.length !== 1) return undefined;
  const value = matches[0].slice(name.length + 1);
  return value && /^[A-Za-z0-9._~%+-]+$/.test(value) ? value : undefined;
}

const loginInput = z.object({
  documentNumber: z.string().regex(/^\d{8}$/),
  password: z.string().min(1).max(512),
}).strict();

function coreSyncReadMiddleware(): Connect.NextHandleFunction {
  return (req, res, next) => {
    const url = req.url ?? "";
    const route = url.split("?")[0];
    if (route !== CORE_SYNC_PATH && route !== PROD_LOGIN_PATH) return next();
    const send = (status: number, data: unknown) => {
      res.statusCode = status;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.end(JSON.stringify(data));
    };
    const peer = req.socket.remoteAddress;
    const host = req.headers.host;
    const origin = req.headers.origin;
    if (
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(peer ?? "") ||
      !["localhost:8000", "127.0.0.1:8000"].includes(host ?? "") ||
      (origin !== undefined && origin !== "http://" + host) ||
      req.headers["sec-fetch-site"] === "cross-site" ||
      req.headers["x-wooly-sync"] !== "1"
    ) return send(403, { success: false, code: "CORE_SYNC_LOCAL_ONLY" });
    const isLogin = route === PROD_LOGIN_PATH;
    if (url !== route || req.method !== (isLogin ? "POST" : "GET") ||
        (isLogin && origin !== "http://" + host)) {
      return send(405, { success: false, code: "CORE_SYNC_METHOD_NOT_ALLOWED" });
    }
    const testToken = syncCookie(req.headers.cookie, CORE_SESSION_COOKIE);
    if (!testToken) return send(401, { success: false, code: "ADMIN_SESSION_REQUIRED" });
    void (async () => {
      try {
        const testHeaders = { Cookie: CORE_SESSION_COOKIE + "=" + testToken };
        const session = await readSyncJson(TEST_CORE, "/admin-auth/me", testHeaders, syncSession);
        const access = session.accesses.find(item => item.brand.slug === "wooly");
        if (!access) throw new CoreSyncReadError(403, "WOOLY_ACCESS_REQUIRED");
        if (isLogin) {
          if (!/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")) {
            throw new CoreSyncReadError(415, "CORE_SYNC_JSON_REQUIRED");
          }
          let body = "";
          for await (const chunk of req) {
            body += String(chunk);
            if (Buffer.byteLength(body) > 4096) throw new CoreSyncReadError(413, "CORE_SYNC_LOGIN_TOO_LARGE");
          }
          const parsed = loginInput.safeParse(JSON.parse(body));
          if (!parsed.success) throw new CoreSyncReadError(400, "CORE_SYNC_LOGIN_INVALID");
          const response = await fetch(PROD_CORE + "/admin-auth/login", {
            method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
            headers: { Accept: "application/json", "Content-Type": "application/json", Origin: origin! },
            body: JSON.stringify({ documentType: "DNI", ...parsed.data }),
          });
          if (!response.ok) throw new CoreSyncReadError(response.status === 429 ? 429 : 401, "CORE_PROD_LOGIN_REJECTED");
          const token = syncCookie(response.headers.get("set-cookie") ?? undefined, CORE_SESSION_COOKIE);
          await response.body?.cancel();
          if (!token) throw new CoreSyncReadError(502, "CORE_PROD_SESSION_MISSING");
          const prodSession = await readSyncJson(PROD_CORE, "/admin-auth/me",
            { Cookie: CORE_SESSION_COOKIE + "=" + token }, syncSession);
          if (!prodSession.accesses.some(item => item.brand.slug === "wooly")) {
            throw new CoreSyncReadError(403, "CORE_PROD_WOOLY_ACCESS_REQUIRED");
          }
          // Separate HttpOnly cookie: never replace the existing TEST session.
          res.setHeader("Set-Cookie", PROD_SESSION_COOKIE + "=" + token +
            "; Path=/wooly-core-sync; HttpOnly; SameSite=Strict; Max-Age=1800");
          return send(200, { success: true });
        }
        const prodToken = syncCookie(req.headers.cookie, PROD_SESSION_COOKIE);
        if (!prodToken) return send(401, { success: false, code: "CORE_PROD_LOGIN_REQUIRED" });
        const prodHeaders = { Cookie: CORE_SESSION_COOKIE + "=" + prodToken };
        const prodSession = await readSyncJson(PROD_CORE, "/admin-auth/me", prodHeaders, syncSession);
        const prodAccess = prodSession.accesses.find(item => item.brand.slug === "wooly");
        if (!prodAccess) throw new CoreSyncReadError(403, "CORE_PROD_WOOLY_ACCESS_REQUIRED");
        const [test, production] = await Promise.all([
          readSyncBrand(TEST_CORE, access.brand.id, testHeaders),
          readSyncBrand(PROD_CORE, prodAccess.brand.id, prodHeaders),
        ]);
        send(200, { success: true, contract: "wooly-core-sync.read.v1",
          readOnly: true, brand: "wooly", test, production });
      } catch (error) {
        const safe = error instanceof CoreSyncReadError ? error :
          new CoreSyncReadError(502, "CORE_SYNC_READ_FAILED");
        send(safe.status, { success: false, code: safe.code });
      }
    })();
  };
}

export function woolyAdminDevMount(): Plugin {
  let admin: ViteDevServer | undefined;

  return {
    name: "wooly:admin-dev-mount",

    /* Solo `vite` (dev). Nunca en build, preview ni Vitest. */
    apply(_config, env) {
      return env.command === "serve" && !env.isPreview && env.mode !== "test" && !process.env.VITEST;
    },

    async configureServer(server) {
      const httpServer = server.httpServer;

      if (!httpServer) {
        throw new Error("[wooly] Wooly Admin requiere el servidor HTTP de Wooly Público (no compatible con middlewareMode).");
      }

      admin = await createServer({
        configFile: ADMIN_CONFIG_FILE,
        mode: server.config.mode,
        logLevel: server.config.logLevel,
        clearScreen: false,
        server: {
          middlewareMode: true,
          hmr: {
            server: httpServer,
            overlay: false,
          },
        },
      });

      const adminMiddleware: Connect.NextHandleFunction = (req, res, next) => {
        const url = req.url ?? "/";

        if (!admin || !ADMIN_PATH.test(url)) {
          return next();
        }

        /* "/admin" y "/admin?x" se resuelven como la raíz de la base "/admin/". */
        if (url === "/admin" || url.startsWith("/admin?") || url.startsWith("/admin#")) {
          req.url = ADMIN_BASE + url.slice("/admin".length);
        }

        return admin.middlewares(req, res, next);
      };

      /* Registrado antes de los middlewares internos de Público (incluido su fallback SPA). */
      server.middlewares.use(coreSyncReadMiddleware());
      server.middlewares.use(adminMiddleware);

      httpServer.once("close", () => {
        void admin?.close();
      });

      server.config.logger.info("  ➜  Wooly Admin: montado en /admin (mismo puerto, HMR propio)", {
        timestamp: true,
      });
    },
  };
}
