import { CategorisationService } from "../application/categorisation";
import { GeminiBatchClient, GeminiError } from "../integrations/gemini";
import { GeminiChatClient } from "../integrations/gemini-chat";
import { InsightsService } from "../application/insights-service";
import { runEnduteSchedule, type EnduteSyncEvent } from "../application/endute-scheduler";
import { EnduteTransactionsService } from "../application/endute-transactions";
import { EnduteService } from "../application/endute-service";
import { ScheduledBalances } from "../application/balance-refresh";
import { EnduteClient } from "../integrations/endute";
import { MonzoService } from "../application/monzo-service";
import { MonzoTransactionImporter } from "../application/monzo-transactions";
import { MonzoClient } from "../integrations/monzo";
import { hash } from "../auth/tokens";
import { WealthStore } from "../storage/records";
import { WealthService } from "../application/wealth-service";
import { SnapshotService } from "../application/snapshot-service";
import { ConnectionService } from "../application/connection-service";
import { LocalCredentialCipher } from "../auth/encryption";
import { Trading212Client } from "../integrations/trading212";
import { createServer } from "node:http";
import { DynamoDBDocumentClient } from "@aws-sdk/lib-dynamodb";
import { createHTTPHandler } from "@trpc/server/adapters/standalone";
import { createRouter } from "../router";
import { readLocalConfig } from "./config";
import { createLocalDatabase, isTableReady } from "./database";
import { DynamoAuthStore } from "../auth/store";
import { GoogleIdentityProvider } from "../auth/google";
import { AuthService } from "../auth/service";
import { AccessTokenService, DynamoAccessTokenStore } from "../auth/access-tokens";
import { createMcpRequestHandler } from "../mcp/request";
import { createMcpHandler } from "../mcp/node";
import { createAuthHandler } from "../http/auth-routes";
import { readCookies, sessionCookie, setCookie } from "../http/cookies";

const config = readLocalConfig(process.env);
const database = createLocalDatabase(config.databaseEndpoint);
const documents = DynamoDBDocumentClient.from(database, {
  marshallOptions: { removeUndefinedValues: true },
});
if (!config.googleClientId || !config.googleClientSecret)
  throw new Error(
    "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in the root .env to enable real Google sign-in.",
  );
const auth = new AuthService(
  new DynamoAuthStore(documents, config.tableName),
  new GoogleIdentityProvider(
    config.googleClientId,
    config.googleClientSecret,
    `${config.appOrigin}/auth/google/callback`,
  ),
);

if (!config.encryptionKey)
  throw new Error("Set LOCAL_ENCRYPTION_KEY in .env before storing connections.");
const wealthStore = new WealthStore(documents, config.tableName);
const cipher = new LocalCredentialCipher(config.encryptionKey);
const provider = new Trading212Client();
const monzoClient = new MonzoClient();
const monzo = new MonzoService(wealthStore, monzoClient, cipher, config.appOrigin);
const enduteClient = new EnduteClient();
const analysis = new EnduteTransactionsService(
  wealthStore,
  enduteClient,
  cipher,
  undefined,
  new MonzoTransactionImporter(wealthStore, monzoClient, monzo),
);
const readGeminiKey = async () => {
  if (!process.env.GEMINI_API_KEY) throw new GeminiError("Set GEMINI_API_KEY on the local server.");
  return process.env.GEMINI_API_KEY;
};
const gemini = new GeminiBatchClient(readGeminiKey, process.env.GEMINI_MODEL);
const categorisation = new CategorisationService(
  wealthStore,
  gemini,
  !!process.env.GEMINI_API_KEY,
  process.env.GEMINI_MODEL,
);
const endute = new EnduteService(wealthStore, enduteClient, cipher);
const wealth = new WealthService(wealthStore);
const connections = new ConnectionService(wealthStore, provider, cipher);
const balances = new ScheduledBalances(wealthStore, monzo, endute, connections);
const insights: InsightsService = new InsightsService(
  wealthStore.insights,
  wealth,
  categorisation,
  new GeminiChatClient(readGeminiKey, process.env.GEMINI_INSIGHTS_MODEL || "gemini-3.8-flash"),
  !!process.env.GEMINI_API_KEY,
  // There is no separate worker locally: the generation runs on in this process.
  async (owner) => {
    void insights.run(owner).catch(() => console.error("Insights generation could not finish."));
  },
);
const handleAuth = createAuthHandler(auth, config.appOrigin, monzo);
const tokens = new AccessTokenService(new DynamoAccessTokenStore(documents, config.tableName));
const appRouter = createRouter({
  tokens,
  monzo,
  endute,
  analysis,
  categorisation,
  insights,
  wealth,
  connections,
  snapshots: new SnapshotService(wealthStore, provider, cipher, undefined, monzo, endute),
  isDatabaseReady: () => isTableReady(database, config.tableName),
});
const handleMcp = createMcpHandler(createMcpRequestHandler(appRouter, tokens), config.appOrigin);
const handleApi = createHTTPHandler({
  router: appRouter,
  basePath: "/api/trpc/",
  createContext: async ({ req, res }) => {
    const cookies = readCookies(req.headers.cookie);
    const authenticated = await auth.authenticate(
      cookies[sessionCookie],
      req.headers["x-wealth-activity"] === "foreground",
    );
    if (authenticated && cookies[sessionCookie])
      setCookie(
        res,
        sessionCookie,
        cookies[sessionCookie],
        authenticated.expiresAt - Math.floor(Date.now() / 1000),
        false,
      );
    else if (cookies[sessionCookie]) setCookie(res, sessionCookie, "", 0, false);
    return {
      user: authenticated ? { userId: authenticated.userId, profile: authenticated.profile } : null,
      sessionHash: hash(cookies[sessionCookie] ?? ""),
      trustedOrigin: req.headers.origin === config.appOrigin,
    };
  },
});
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    if (await handleAuth(req, res)) return;
    if (await handleMcp(req, res)) return;
    if (req.url?.startsWith("/api/trpc/")) {
      await handleApi(req, res);
      return;
    }
    res.writeHead(404);
    res.end();
  } catch {
    if (!res.headersSent) res.writeHead(503, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Service temporarily unavailable." }));
  }
});
server.listen(config.apiPort, "127.0.0.1", () =>
  console.log(`Local API ready. Open ${config.appOrigin}`),
);
function shutdown() {
  server.close(() => {
    database.destroy();
    process.exit(0);
  });
  server.closeIdleConnections();
  setTimeout(() => process.exit(1), 5000).unref();
}
process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

let syncingTransactions = false;
async function syncLocalTransactions() {
  if (syncingTransactions) return;
  syncingTransactions = true;
  const run = async (event: EnduteSyncEvent): Promise<void> => {
    await runEnduteSchedule(
      event,
      wealthStore.transactions,
      analysis,
      run,
      (owner) => categorisation.work(owner),
      (after) => wealthStore.categorisation.jobs(after),
      undefined,
      (owner) => balances.run(owner),
    );
  };
  try {
    await run({ kind: "dispatch" });
  } catch {
    console.error("Scheduled transaction sync could not finish.");
  } finally {
    syncingTransactions = false;
  }
}
setInterval(() => void syncLocalTransactions(), 300000).unref();
void syncLocalTransactions();
