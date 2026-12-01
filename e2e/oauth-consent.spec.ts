import { createHash, randomBytes } from "node:crypto";
import http from "node:http";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const EMAIL = "owner@example.com";
const PASSWORD = "correct-horse-battery";

async function resetDb() {
  await prisma.$executeRawUnsafe(
    'TRUNCATE "ApiToken", "OauthGrant", "OauthCode", "OauthClient" CASCADE',
  );
}

function pkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

type Sink = {
  redirectUri: string;
  next: () => Promise<URL>;
  close: () => Promise<void>;
};

function startSink(): Promise<Sink> {
  const queue: URL[] = [];
  let pending: ((url: URL) => void) | null = null;
  const server = http.createServer((req, res) => {
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    res.writeHead(200, { "content-type": "text/plain" });
    res.end("ok");
    if (pending) {
      pending(url);
      pending = null;
    } else {
      queue.push(url);
    }
  });
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("loopback sink did not bind a port"));
        return;
      }
      resolve({
        redirectUri: `http://127.0.0.1:${addr.port}/callback`,
        next: () =>
          queue.length > 0
            ? Promise.resolve(queue.shift() as URL)
            : new Promise<URL>((ok) => {
                pending = ok;
              }),
        close: () =>
          new Promise((ok, err) => {
            server.close((e) => (e ? err(e) : ok()));
          }),
      });
    });
  });
}

async function registerClient(request: APIRequestContext, redirectUri: string): Promise<string> {
  const res = await request.post("/oauth/register", {
    data: {
      client_name: "Playwright MCP",
      redirect_uris: [redirectUri],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    },
  });
  const body = (await res.json()) as { client_id?: string };
  expect(res.status(), JSON.stringify(body)).toBe(201);
  expect(body.client_id).toBeTruthy();
  return body.client_id as string;
}

function authorizePath(opts: {
  clientId: string;
  redirectUri: string;
  challenge: string;
  resource: string;
  state: string;
}): string {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: opts.clientId,
    redirect_uri: opts.redirectUri,
    code_challenge: opts.challenge,
    code_challenge_method: "S256",
    resource: opts.resource,
    scope: "mcp",
    state: opts.state,
  });
  return `/oauth/authorize?${q}`;
}


async function authenticate(page: import("@playwright/test").Page) {
  await expect(page).toHaveURL(/\/login/);
  await page.locator('input[type="email"]').fill(EMAIL);
  await page.locator('input[type="password"]').fill(PASSWORD);
  const signup = page.getByRole("button", { name: "Créer le compte propriétaire", exact: true });
  const signin = page.getByRole("button", { name: "Se connecter", exact: true });
  if (await signup.isVisible()) await signup.click();
  else await signin.click();
}

test.describe.configure({ mode: "serial" });

test.describe("OAuth MCP consent in Chromium", () => {
  let sink: Sink;
  let clientId: string;
  let resource: string;

  test.beforeAll(async ({ request, baseURL }) => {
    await resetDb();
    sink = await startSink();
    clientId = await registerClient(request, sink.redirectUri);
    resource = `${baseURL}/api/mcp`;
  });

  test.afterAll(async () => {
    await sink?.close();
    await prisma.$disconnect();
  });

  test("signup, allow consent, exchange the code, and call /api/mcp", async ({ page, request }) => {
    const { verifier, challenge } = pkce();
    const state = randomBytes(16).toString("hex");
    const path = authorizePath({ clientId, redirectUri: sink.redirectUri, challenge, resource, state });

    const loginResponse = await page.goto(path);
    await expect(page).toHaveURL(/\/login/);
    const loginCsp = loginResponse?.headers()["content-security-policy"] ?? "";
    expect(loginCsp).toContain("form-action 'self'");

    await authenticate(page);

    await expect(page).toHaveURL(/\/oauth\/authorize/);
    await expect(page.getByRole("heading", { name: "Autoriser l'accès" })).toBeVisible();
    const consentCsp = await page.evaluate(() =>
      fetch(location.pathname + location.search, { method: "GET", credentials: "include" }).then((r) =>
        r.headers.get("content-security-policy"),
      ),
    );
    expect(consentCsp).toBeTruthy();
    expect(consentCsp).not.toMatch(/form-action/);

    const returned = sink.next();
    await page.getByRole("button", { name: "Autoriser" }).click();
    const callback = await returned;
    expect(callback.searchParams.get("state")).toBe(state);
    expect(callback.searchParams.get("error")).toBeNull();
    const code = callback.searchParams.get("code");
    expect(code).toBeTruthy();

    const tokenRes = await request.post("/oauth/token", {
      form: {
        grant_type: "authorization_code",
        client_id: clientId,
        code: code as string,
        redirect_uri: sink.redirectUri,
        code_verifier: verifier,
        resource,
      },
    });
    const tokenBody = (await tokenRes.json()) as { access_token?: string };
    expect(tokenRes.status(), JSON.stringify(tokenBody)).toBe(200);
    expect(tokenBody.access_token).toBeTruthy();

    const mcpRes = await request.post("/api/mcp", {
      headers: { authorization: `Bearer ${tokenBody.access_token}`, "content-type": "application/json" },
      data: { jsonrpc: "2.0", id: 1, method: "tools/list" },
    });
    const mcpBody = await mcpRes.json();
    expect(mcpRes.status(), JSON.stringify(mcpBody)).toBe(200);

    expect(page.url()).toContain("/callback");
  });

  test("deny consent returns to the client with access_denied", async ({ page }) => {
    const { challenge } = pkce();
    const state = randomBytes(16).toString("hex");
    const path = authorizePath({ clientId, redirectUri: sink.redirectUri, challenge, resource, state });

    await page.goto(path);
    if (page.url().includes("/login")) {
      await authenticate(page);
    }
    await expect(page).toHaveURL(/\/oauth\/authorize/);
    await expect(page.getByRole("button", { name: "Refuser" })).toBeVisible();

    const returned = sink.next();
    await page.getByRole("button", { name: "Refuser" }).click();
    const callback = await returned;
    expect(callback.searchParams.get("state")).toBe(state);
    expect(callback.searchParams.get("error")).toBe("access_denied");
    expect(callback.searchParams.get("code")).toBeNull();
  });
});
