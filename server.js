const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const http = require("node:http");
const { URL } = require("node:url");

const PORT = Number(process.env.PORT || 3000);
const configuredDataDir = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, "data");
const DATA_DIR = path.isAbsolute(configuredDataDir)
  ? configuredDataDir
  : path.resolve(__dirname, configuredDataDir);
const DB_FILE = path.join(DATA_DIR, "users.json");
const STATIC_DIR = __dirname;
const sessions = new Map();
const queue = [];
const activeMatches = new Map();

function emptyDb() {
  return { users: [], matches: [] };
}

async function readDb() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(DB_FILE, "utf8");
    const parsed = JSON.parse(raw);
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      matches: Array.isArray(parsed.matches) ? parsed.matches : [],
    };
  } catch (error) {
    if (error.code === "ENOENT") {
      const db = emptyDb();
      await writeDb(db);
      return db;
    }
    throw error;
  }
}

async function writeDb(db) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(DB_FILE, JSON.stringify(db, null, 2), "utf8");
}

function cleanUsername(value) {
  return String(value || "").trim().replace(/\s+/g, " ").slice(0, 24);
}

function cleanHex(value, fallback = "#2dd4bf") {
  const normalized = String(value || "").trim().toLowerCase();
  return /^#[0-9a-f]{6}$/.test(normalized) ? normalized : fallback;
}

function cleanSymbol(value) {
  return String(value || "X").trim().slice(0, 4) || "X";
}

function defaultStats() {
  return {
    matchesPlayed: 0,
    matchesWon: 0,
    matchesLost: 0,
    roundsWon: 0,
    pointsWon: 0,
    boxesCaptured: 0,
    elo: 1000,
    peakElo: 1000,
  };
}

function defaultCustomization() {
  return { color: "#2dd4bf", symbol: "X", title: "Local arcade player", avatar: "" };
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.pbkdf2Sync(String(password), salt, 120000, 32, "sha256").toString("hex");
  return { salt, hash };
}

function verifyPassword(password, user) {
  const candidate = hashPassword(password, user.passwordSalt);
  return crypto.timingSafeEqual(Buffer.from(candidate.hash, "hex"), Buffer.from(user.passwordHash, "hex"));
}

function publicUser(user) {
  if (!user) return null;
  const stats = ensureStats(user);
  return {
    id: user.id,
    username: user.username,
    provider: user.provider || "local",
    createdAt: user.createdAt,
    online: isUserOnline(user.id),
    stats,
    customization: user.customization || defaultCustomization(),
  };
}

function ensureStats(user) {
  user.stats = { ...defaultStats(), ...(user.stats || {}) };
  user.stats.pointsWon = user.stats.pointsWon || user.stats.boxesCaptured || 0;
  user.stats.peakElo = Math.max(user.stats.peakElo || 1000, user.stats.elo || 1000);
  return user.stats;
}

function isUserOnline(userId) {
  const now = Date.now();
  return [...sessions.values()].some((session) => session.userId === userId && session.expiresAt > now);
}

function eloHistoryForUser(db, user) {
  const matches = db.matches
    .filter((match) => match.userId === user.id)
    .slice()
    .reverse();
  const points = [{ label: "Départ", elo: 1000 }];
  matches.forEach((match, index) => {
    points.push({
      label: `M${index + 1}`,
      elo: match.eloAfter || user.stats?.elo || 1000,
      won: Boolean(match.userWon),
    });
  });
  if (points.length === 1) {
    points.push({ label: "Actuel", elo: ensureStats(user).elo });
  }
  return points.slice(-12);
}

function publicQueueUser(user) {
  const stats = ensureStats(user);
  return {
    id: user.id,
    username: user.username,
    online: isUserOnline(user.id),
    elo: stats.elo,
    customization: user.customization || defaultCustomization(),
  };
}

function calculateElo(playerElo, opponentElo, score) {
  const expected = 1 / (1 + (10 ** ((opponentElo - playerElo) / 400)));
  return Math.round(playerElo + 32 * (score - expected));
}

function removeFromQueue(userId) {
  const index = queue.findIndex((entry) => entry.userId === userId);
  if (index >= 0) queue.splice(index, 1);
}

function findActiveMatchForUser(userId) {
  return [...activeMatches.values()].find((match) => match.playerIds.includes(userId) && match.status !== "finished") || null;
}

async function queuePayload(db, user = null) {
  const waiting = queue
    .map((entry) => db.users.find((item) => item.id === entry.userId))
    .filter(Boolean)
    .map(publicQueueUser);
  return {
    user: publicUser(user),
    waiting,
    activeMatch: user ? publicMatch(findActiveMatchForUser(user.id), db) : null,
  };
}

function publicMatch(match, db) {
  if (!match) return null;
  return {
    id: match.id,
    status: match.status,
    createdAt: match.createdAt,
    players: match.playerIds
      .map((id) => db.users.find((user) => user.id === id))
      .filter(Boolean)
      .map(publicQueueUser),
  };
}

function createQueuedMatch(firstUserId, secondUserId) {
  const match = {
    id: crypto.randomUUID(),
    playerIds: [firstUserId, secondUserId],
    status: "ready",
    createdAt: new Date().toISOString(),
  };
  activeMatches.set(match.id, match);
  return match;
}

function json(res, status, data, headers = {}) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(JSON.stringify(data));
}

function getCookie(req, name) {
  const cookie = req.headers.cookie || "";
  return cookie
    .split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

function createSession(userId) {
  const id = crypto.randomUUID();
  sessions.set(id, { userId, expiresAt: Date.now() + 1000 * 60 * 60 * 24 * 14 });
  return id;
}

function getSessionUserId(req) {
  const sid = getCookie(req, "morpion.sid");
  const session = sid ? sessions.get(sid) : null;
  if (!session || session.expiresAt < Date.now()) return null;
  return session.userId;
}

async function readBody(req) {
  if (req.body && Object.keys(req.body).length > 0) return req.body;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

async function requireNativeUser(req, res) {
  const userId = getSessionUserId(req);
  if (!userId) {
    json(res, 401, { error: "Connexion requise." });
    return null;
  }
  const db = await readDb();
  const user = db.users.find((item) => item.id === userId);
  if (!user) {
    json(res, 401, { error: "Session expirée." });
    return null;
  }
  return { db, user };
}

async function handleApi(req, res, pathname) {
  const method = req.method || "GET";

  if (method === "GET" && pathname === "/api/health") {
    json(res, 200, {
      ok: true,
      service: "morpion-stick",
      dataDir: DATA_DIR,
      uptime: Math.round(process.uptime()),
    });
    return;
  }

  if (method === "POST" && pathname === "/api/auth/register") {
    const body = await readBody(req);
    const username = cleanUsername(body.username);
    const password = String(body.password || "");
    if (username.length < 3 || password.length < 4) {
      json(res, 400, { error: "Pseudo 3 caractères minimum et mot de passe 4 caractères minimum." });
      return;
    }
    const db = await readDb();
    if (db.users.some((user) => user.username.toLowerCase() === username.toLowerCase())) {
      json(res, 409, { error: "Ce pseudo existe déjà." });
      return;
    }
    const passwordData = hashPassword(password);
    const user = {
      id: crypto.randomUUID(),
      username,
      provider: "local",
      passwordSalt: passwordData.salt,
      passwordHash: passwordData.hash,
      createdAt: new Date().toISOString(),
      stats: defaultStats(),
      customization: defaultCustomization(),
    };
    db.users.push(user);
    await writeDb(db);
    const sid = createSession(user.id);
    json(res, 201, { user: publicUser(user) }, { "Set-Cookie": `morpion.sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=1209600` });
    return;
  }

  if (method === "POST" && pathname === "/api/auth/login") {
    const body = await readBody(req);
    const username = cleanUsername(body.username);
    const password = String(body.password || "");
    const db = await readDb();
    const user = db.users.find((item) => item.username.toLowerCase() === username.toLowerCase());
    if (!user || !verifyPassword(password, user)) {
      json(res, 401, { error: "Identifiants invalides." });
      return;
    }
    const sid = createSession(user.id);
    json(res, 200, { user: publicUser(user) }, { "Set-Cookie": `morpion.sid=${sid}; Path=/; HttpOnly; SameSite=Lax; Max-Age=1209600` });
    return;
  }

  if (method === "POST" && pathname === "/api/auth/logout") {
    const sid = getCookie(req, "morpion.sid");
    if (sid) sessions.delete(sid);
    json(res, 200, { ok: true }, { "Set-Cookie": "morpion.sid=; Path=/; Max-Age=0" });
    return;
  }

  if (method === "GET" && pathname === "/api/auth/discord") {
    json(res, 501, { error: "Discord OAuth est préparé, mais il manque encore les clés Discord." });
    return;
  }

  if (method === "GET" && pathname === "/api/me") {
    const userId = getSessionUserId(req);
    const db = await readDb();
    const user = db.users.find((item) => item.id === userId);
    json(res, 200, { user: publicUser(user), eloHistory: user ? eloHistoryForUser(db, user) : [] });
    return;
  }

  if (method === "GET" && pathname === "/api/me/history") {
    const context = await requireNativeUser(req, res);
    if (!context) return;
    const matches = context.db.matches
      .filter((match) => match.userId === context.user.id)
      .slice(0, 12);
    json(res, 200, {
      eloHistory: eloHistoryForUser(context.db, context.user),
      matches,
    });
    return;
  }

  if (method === "GET" && pathname === "/api/queue/status") {
    const userId = getSessionUserId(req);
    const db = await readDb();
    const user = db.users.find((item) => item.id === userId);
    json(res, 200, await queuePayload(db, user));
    return;
  }

  if (method === "POST" && pathname === "/api/queue/join") {
    const context = await requireNativeUser(req, res);
    if (!context) return;
    const existingMatch = findActiveMatchForUser(context.user.id);
    if (existingMatch) {
      json(res, 200, await queuePayload(context.db, context.user));
      return;
    }

    removeFromQueue(context.user.id);
    const opponentEntry = queue.find((entry) => entry.userId !== context.user.id);
    if (opponentEntry) {
      removeFromQueue(opponentEntry.userId);
      createQueuedMatch(opponentEntry.userId, context.user.id);
      json(res, 200, await queuePayload(context.db, context.user));
      return;
    }

    queue.push({ userId: context.user.id, joinedAt: Date.now() });
    json(res, 200, await queuePayload(context.db, context.user));
    return;
  }

  if (method === "POST" && pathname === "/api/queue/leave") {
    const context = await requireNativeUser(req, res);
    if (!context) return;
    removeFromQueue(context.user.id);
    json(res, 200, await queuePayload(context.db, context.user));
    return;
  }

  if (method === "PATCH" && pathname === "/api/me/customization") {
    const context = await requireNativeUser(req, res);
    if (!context) return;
    const body = await readBody(req);
    context.user.customization = {
      color: cleanHex(body.color, context.user.customization?.color),
      symbol: cleanSymbol(body.symbol || context.user.customization?.symbol),
      title: String(body.title || context.user.customization?.title || "Local arcade player").trim().slice(0, 40),
      avatar: String(body.avatar || context.user.customization?.avatar || "").trim().slice(0, 300),
    };
    await writeDb(context.db);
    json(res, 200, { user: publicUser(context.user) });
    return;
  }

  if (method === "GET" && pathname === "/api/players") {
    const db = await readDb();
    const players = db.users
      .map(publicUser)
      .sort((a, b) => b.stats.matchesWon - a.stats.matchesWon || b.stats.boxesCaptured - a.stats.boxesCaptured);
    json(res, 200, { players });
    return;
  }

  if (method === "GET" && pathname === "/api/leaderboard") {
    const db = await readDb();
    const players = db.users
      .map(publicUser)
      .sort((a, b) => b.stats.elo - a.stats.elo || b.stats.matchesWon - a.stats.matchesWon)
      .slice(0, 50);
    json(res, 200, { players });
    return;
  }

  if (method === "GET" && pathname.startsWith("/api/matches/")) {
    const matchId = decodeURIComponent(pathname.replace("/api/matches/", ""));
    const db = await readDb();
    const match = activeMatches.get(matchId);
    if (!match) {
      json(res, 404, { error: "Match introuvable." });
      return;
    }
    json(res, 200, { match: publicMatch(match, db) });
    return;
  }

  if (method === "POST" && pathname === "/api/matches") {
    const context = await requireNativeUser(req, res);
    if (!context) return;
    const body = await readBody(req);
    const userWon = Boolean(body.userWon);
    const boxesCaptured = Math.max(0, Number.parseInt(body.boxesCaptured, 10) || 0);
    const roundsWon = Math.max(0, Number.parseInt(body.roundsWon, 10) || 0);
    const matchId = String(body.matchId || "");
    const match = matchId ? activeMatches.get(matchId) : null;
    const opponentId = match?.playerIds.find((id) => id !== context.user.id);
    const opponent = opponentId ? context.db.users.find((user) => user.id === opponentId) : null;
    const userStats = ensureStats(context.user);
    const opponentStats = opponent ? ensureStats(opponent) : null;
    const oldUserElo = userStats.elo;
    const oldOpponentElo = opponentStats?.elo || 1000;

    userStats.elo = calculateElo(oldUserElo, oldOpponentElo, userWon ? 1 : 0);
    userStats.peakElo = Math.max(userStats.peakElo, userStats.elo);
    if (opponentStats) {
      opponentStats.elo = calculateElo(oldOpponentElo, oldUserElo, userWon ? 0 : 1);
      opponentStats.peakElo = Math.max(opponentStats.peakElo, opponentStats.elo);
      opponentStats.matchesPlayed += 1;
      opponentStats.matchesWon += userWon ? 0 : 1;
      opponentStats.matchesLost += userWon ? 1 : 0;
    }

    context.user.stats.matchesPlayed += 1;
    context.user.stats.matchesWon += userWon ? 1 : 0;
    context.user.stats.matchesLost += userWon ? 0 : 1;
    context.user.stats.roundsWon += roundsWon;
    context.user.stats.boxesCaptured += boxesCaptured;
    context.user.stats.pointsWon += boxesCaptured;
    context.db.matches.unshift({
      id: crypto.randomUUID(),
      userId: context.user.id,
      matchId: match?.id || null,
      userWon,
      boxesCaptured,
      roundsWon,
      eloBefore: oldUserElo,
      eloAfter: userStats.elo,
      opponent: opponent?.username || String(body.opponent || "Local").slice(0, 40),
      createdAt: new Date().toISOString(),
    });
    if (match) {
      match.status = "finished";
      match.finishedAt = new Date().toISOString();
    }
    context.db.matches = context.db.matches.slice(0, 250);
    await writeDb(context.db);
    json(res, 201, { user: publicUser(context.user) });
    return;
  }

  json(res, 404, { error: "Route introuvable." });
}

async function serveStatic(res, pathname) {
  const safePath = pathname === "/" ? "/index.html" : pathname;
  const resolved = path.normalize(path.join(STATIC_DIR, safePath));
  if (!resolved.startsWith(STATIC_DIR)) {
    json(res, 403, { error: "Accès refusé." });
    return;
  }
  try {
    const data = await fs.readFile(resolved);
    const ext = path.extname(resolved).toLowerCase();
    const types = {
      ".html": "text/html; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".json": "application/json; charset=utf-8",
    };
    res.writeHead(200, { "Content-Type": types[ext] || "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Page introuvable");
  }
}

function startNativeServer() {
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
      if (url.pathname.startsWith("/api/")) {
        await handleApi(req, res, url.pathname);
        return;
      }
      await serveStatic(res, decodeURIComponent(url.pathname));
    } catch (error) {
      json(res, 500, { error: error.message || "Erreur serveur." });
    }
  });

  server.listen(PORT, () => {
    console.log(`Morpion Stick lancé sur http://localhost:${PORT}`);
    console.log("Mode serveur: Node natif. Lance npm install plus tard pour activer Express.");
    console.log(`Data dir: ${DATA_DIR}`);
  });
  registerShutdown(server);
}

function startExpressServer(express, session) {
  const app = express();
  app.use(express.json({ limit: "100kb" }));
  app.use(session({
    name: "morpion.sid",
    secret: process.env.SESSION_SECRET || "morpion-stick-local-dev-secret",
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: "lax", maxAge: 1000 * 60 * 60 * 24 * 14 },
  }));
  app.use((req, res) => {
    const nativeRes = {
      writeHead(status, headers) {
        res.status(status);
        Object.entries(headers || {}).forEach(([key, value]) => res.setHeader(key, value));
      },
      end(data) {
        res.send(data);
      },
    };
    if (req.path.startsWith("/api/")) {
      handleApi(req, nativeRes, req.path).catch((error) => res.status(500).json({ error: error.message }));
    } else {
      serveStatic(nativeRes, req.path).catch((error) => res.status(500).json({ error: error.message }));
    }
  });
  const server = app.listen(PORT, () => {
    console.log(`Morpion Stick Express lancé sur http://localhost:${PORT}`);
    console.log(`Data dir: ${DATA_DIR}`);
  });
  registerShutdown(server);
}

function registerShutdown(server) {
  const shutdown = (signal) => {
    console.log(`${signal} reçu, fermeture du serveur...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 8000).unref();
  };
  process.once("SIGTERM", () => shutdown("SIGTERM"));
  process.once("SIGINT", () => shutdown("SIGINT"));
}

try {
  const express = require("express");
  const session = require("express-session");
  startExpressServer(express, session);
} catch {
  startNativeServer();
}
