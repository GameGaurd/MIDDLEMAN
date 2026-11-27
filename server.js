const crypto = require("node:crypto");
const path = require("node:path");
const fs = require("node:fs");
const { DatabaseSync } = require("node:sqlite");
const express = require("express");
const session = require("express-session");
const cookieSession = require("cookie-session");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const { seedDemoContent } = require("./scripts/seed-demo-content");

const app = express();
app.set("trust proxy", 1);
const port = Number(process.env.PORT) || 3000;
const isVercel = process.env.VERCEL === "1";
const schoolPreviewEnabled = process.env.NODE_ENV !== "production" ||
  process.env.TRADEGUARD_SCHOOL_PREVIEW === "1" ||
  (isVercel && process.env.TRADEGUARD_SCHOOL_PREVIEW !== "0");
if ((process.env.NODE_ENV === "production" || isVercel) &&
  (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32)) {
  throw new Error("A SESSION_SECRET of at least 32 characters must be set in production and on Vercel.");
}
const defaultDataDirectory = isVercel ? path.join("/tmp", "tradeguard-data") : path.join(__dirname, "data");
const dataDirectory = path.resolve(process.env.TRADEGUARD_DATA_DIR || defaultDataDirectory);
fs.mkdirSync(dataDirectory, { recursive: true });
const databasePath = path.join(dataDirectory, "tradeguard.sqlite");
if (isVercel && schoolPreviewEnabled) {
  let hasCompletePreviewData = false;
  if (fs.existsSync(databasePath)) {
    const seedCheck = new DatabaseSync(databasePath, { readOnly: true });
    try {
      const tables = seedCheck.prepare(`SELECT COUNT(*) count FROM sqlite_master
        WHERE type='table' AND name IN ('demo_sellers','demo_listings','demo_reviews','demo_members')`).get().count;
      if (tables === 4) {
        const counts = seedCheck.prepare(`SELECT
          (SELECT COUNT(*) FROM demo_sellers WHERE sample_label='DEMO') sellers,
          (SELECT COUNT(*) FROM demo_listings WHERE sample_label='DEMO') listings,
          (SELECT COUNT(*) FROM demo_reviews WHERE sample_label='DEMO') reviews,
          (SELECT COUNT(*) FROM demo_members WHERE sample_label='DEMO') members`).get();
        hasCompletePreviewData = counts.sellers >= 50 && counts.listings >= 500 &&
          counts.reviews >= 300 && counts.members >= 7542;
      }
    } finally {
      seedCheck.close();
    }
  }
  if (!hasCompletePreviewData) {
    seedDemoContent({
      dataDirectory,
      publicDirectory: path.join(__dirname, "public"),
      generateAssets: false
    });
  }
}
const db = new DatabaseSync(databasePath);
db.exec("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'user' CHECK(role IN ('user','middleman','admin')),
    avatar TEXT,
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended','banned')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    slug TEXT NOT NULL UNIQUE
  );
  CREATE TABLE IF NOT EXISTS listings (
    id INTEGER PRIMARY KEY,
    seller_id INTEGER REFERENCES users(id),
    title TEXT NOT NULL,
    game TEXT NOT NULL,
    description TEXT NOT NULL,
    price REAL NOT NULL,
    image TEXT NOT NULL,
    rating REAL NOT NULL DEFAULT 0,
    review_count INTEGER NOT NULL DEFAULT 0,
    condition TEXT NOT NULL DEFAULT 'Not specified',
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','paused','removed')),
    simulated INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS requests (
    id INTEGER PRIMARY KEY,
    public_id TEXT NOT NULL UNIQUE,
    requester_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    game TEXT NOT NULL,
    transaction_type TEXT NOT NULL,
    buyer_username TEXT NOT NULL,
    seller_username TEXT NOT NULL,
    description TEXT NOT NULL,
    amount REAL NOT NULL,
    preferred_middleman INTEGER REFERENCES users(id),
    contact TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'Pending',
    assigned_middleman INTEGER REFERENCES users(id),
    simulated INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY,
    request_id INTEGER NOT NULL UNIQUE REFERENCES requests(id),
    middleman_id INTEGER REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'Middleman Assigned',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    completed_at TEXT
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY,
    transaction_id INTEGER NOT NULL REFERENCES transactions(id),
    sender_id INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS reviews (
    id INTEGER PRIMARY KEY,
    transaction_id INTEGER NOT NULL REFERENCES transactions(id),
    reviewer_id INTEGER NOT NULL REFERENCES users(id),
    reviewee_id INTEGER NOT NULL REFERENCES users(id),
    rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
    body TEXT NOT NULL,
    image TEXT,
    seller_response TEXT,
    seller_response_at TEXT,
    status TEXT NOT NULL DEFAULT 'visible' CHECK(status IN ('visible','hidden','removed')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(transaction_id, reviewer_id, reviewee_id)
  );
  CREATE TABLE IF NOT EXISTS favorites (
    user_id INTEGER NOT NULL REFERENCES users(id),
    listing_id INTEGER NOT NULL REFERENCES listings(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(user_id, listing_id)
  );
  CREATE TABLE IF NOT EXISTS listing_images (
    id INTEGER PRIMARY KEY,
    listing_id INTEGER NOT NULL REFERENCES listings(id),
    image_url TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(listing_id,image_url)
  );
  CREATE TABLE IF NOT EXISTS listing_inquiries (
    id INTEGER PRIMARY KEY,
    listing_id INTEGER NOT NULL REFERENCES listings(id),
    buyer_id INTEGER NOT NULL REFERENCES users(id),
    seller_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS listing_inquiry_messages (
    id INTEGER PRIMARY KEY,
    inquiry_id INTEGER NOT NULL REFERENCES listing_inquiries(id),
    sender_id INTEGER NOT NULL REFERENCES users(id),
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    href TEXT NOT NULL DEFAULT '#dashboard',
    read_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY,
    reporter_id INTEGER NOT NULL REFERENCES users(id),
    target_type TEXT NOT NULL,
    target_id INTEGER NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS support_tickets (
    id INTEGER PRIMARY KEY,
    public_id TEXT NOT NULL UNIQUE,
    access_key_hash TEXT,
    user_id INTEGER REFERENCES users(id),
    full_name TEXT NOT NULL,
    username TEXT NOT NULL,
    email TEXT NOT NULL,
    category TEXT NOT NULL,
    subject TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','answered','closed')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS support_ticket_messages (
    id INTEGER PRIMARY KEY,
    ticket_id INTEGER NOT NULL REFERENCES support_tickets(id),
    sender_id INTEGER REFERENCES users(id),
    sender_name TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS admin_logs (
    id INTEGER PRIMARY KEY,
    admin_id INTEGER NOT NULL REFERENCES users(id),
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS applications (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    experience TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    sid TEXT PRIMARY KEY,
    sess TEXT NOT NULL,
    expire INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY,
    request_id INTEGER NOT NULL UNIQUE REFERENCES requests(id),
    transaction_id INTEGER UNIQUE REFERENCES transactions(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS conversation_participants (
    id INTEGER PRIMARY KEY,
    conversation_id INTEGER NOT NULL REFERENCES conversations(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    role TEXT NOT NULL,
    added_by INTEGER REFERENCES users(id),
    joined_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    left_at TEXT,
    UNIQUE(conversation_id,user_id)
  );
  CREATE TABLE IF NOT EXISTS message_reads (
    message_id INTEGER NOT NULL REFERENCES messages(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    read_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(message_id,user_id)
  );
  CREATE TABLE IF NOT EXISTS request_events (
    id INTEGER PRIMARY KEY,
    request_id INTEGER NOT NULL REFERENCES requests(id),
    actor_id INTEGER REFERENCES users(id),
    action TEXT NOT NULL,
    previous_status TEXT,
    new_status TEXT,
    details TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS user_presence (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    last_seen_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);
const userColumns = db.prepare("PRAGMA table_info(users)").all().map(({ name }) => name);
if (!userColumns.includes("is_demo")) db.exec("ALTER TABLE users ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0");
const listingColumns = db.prepare("PRAGMA table_info(listings)").all().map(({ name }) => name);
if (!listingColumns.includes("condition")) db.exec("ALTER TABLE listings ADD COLUMN condition TEXT NOT NULL DEFAULT 'Not specified'");
const messageColumns = db.prepare("PRAGMA table_info(messages)").all().map(({ name }) => name);
if (!messageColumns.includes("conversation_id")) db.exec("ALTER TABLE messages ADD COLUMN conversation_id INTEGER REFERENCES conversations(id)");
if (!messageColumns.includes("attachment_url")) db.exec("ALTER TABLE messages ADD COLUMN attachment_url TEXT");
if (!messageColumns.includes("read_at")) db.exec("ALTER TABLE messages ADD COLUMN read_at TEXT");
if (!messageColumns.includes("is_system")) db.exec("ALTER TABLE messages ADD COLUMN is_system INTEGER NOT NULL DEFAULT 0");
const reviewColumns = db.prepare("PRAGMA table_info(reviews)").all().map(({ name }) => name);
if (!reviewColumns.includes("seller_response")) db.exec("ALTER TABLE reviews ADD COLUMN seller_response TEXT");
if (!reviewColumns.includes("seller_response_at")) db.exec("ALTER TABLE reviews ADD COLUMN seller_response_at TEXT");
const notificationColumns = db.prepare("PRAGMA table_info(notifications)").all().map(({ name }) => name);
if (!notificationColumns.includes("type")) db.exec("ALTER TABLE notifications ADD COLUMN type TEXT NOT NULL DEFAULT 'general'");
if (!notificationColumns.includes("conversation_id")) db.exec("ALTER TABLE notifications ADD COLUMN conversation_id INTEGER REFERENCES conversations(id)");
class SQLiteSessionStore extends session.Store {
  get(sid, callback) {
    try {
      const row = db.prepare("SELECT sess, expire FROM sessions WHERE sid = ?").get(sid);
      if (!row) return callback(null, null);
      if (row.expire <= Date.now()) {
        db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
        return callback(null, null);
      }
      callback(null, JSON.parse(row.sess));
    } catch (error) { callback(error); }
  }
  set(sid, sess, callback = () => {}) {
    try {
      const expiry = sess.cookie?.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 86400000;
      db.prepare("INSERT INTO sessions(sid,sess,expire) VALUES(?,?,?) ON CONFLICT(sid) DO UPDATE SET sess=excluded.sess, expire=excluded.expire")
        .run(sid, JSON.stringify(sess), expiry);
      callback(null);
    } catch (error) { callback(error); }
  }
  destroy(sid, callback = () => {}) {
    try { db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid); callback(null); }
    catch (error) { callback(error); }
  }
  touch(sid, sess, callback = () => {}) { this.set(sid, sess, callback); }
}

app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "250kb" }));
if (isVercel) {
  app.use(cookieSession({
    name: "tradeguard.sid",
    keys: [process.env.SESSION_SECRET],
    maxAge: 86400000,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production"
  }));
} else {
  app.use(session({
    name: "tradeguard.sid",
    secret: process.env.SESSION_SECRET || crypto.randomBytes(48).toString("hex"),
    store: new SQLiteSessionStore(),
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 86400000 }
  }));
}
app.use(express.static(path.join(__dirname, "public")));
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });
const supportLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 8, standardHeaders: true, legacyHeaders: false });
const supportCategories = ["Account and login", "Middleman request", "Transaction communication", "Marketplace listing", "Suspicious activity", "Reviews and feedback", "Privacy request", "General question"];
const hashSupportKey = (key) => crypto.createHash("sha256").update(key).digest("hex");
function validSupportKey(ticket, key) {
  if (!ticket.access_key_hash || typeof key !== "string" || key.length !== 32) return false;
  const expected = Buffer.from(ticket.access_key_hash, "hex");
  const actual = Buffer.from(hashSupportKey(key), "hex");
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}
const supportTicketView = (ticket) => ({
  id: ticket.id, public_id: ticket.public_id, user_id: ticket.user_id, full_name: ticket.full_name,
  username: ticket.username, email: ticket.email, category: ticket.category, subject: ticket.subject,
  status: ticket.status, created_at: ticket.created_at, updated_at: ticket.updated_at
});

const requestGames = ["Valorant", "Roblox", "Mobile Legends", "Fortnite", "Steam", "League of Legends", "Genshin Impact", "Counter-Strike 2", "Dota 2", "PUBG", "Minecraft", "Other Games"];
const defaultMarketplaceCategories = [
  ...requestGames,
  "Valorant Accounts", "Roblox Accounts", "Mobile Legends Accounts", "Fortnite Accounts",
  "Steam Accounts", "League of Legends Accounts", "Genshin Impact Accounts"
];
let marketplaceCategories = [];
const select = (sql, ...args) => db.prepare(sql).all(...args);
const one = (sql, ...args) => db.prepare(sql).get(...args);
const run = (sql, ...args) => db.prepare(sql).run(...args);
function atomic(callback) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = callback();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
const publicUser = (user) => user && ({ id: user.id, username: user.username, display_name: user.display_name, role: user.role, avatar: user.avatar, created_at: user.created_at, is_demo: Boolean(user.is_demo) });
const clean = (value, max = 1200) => typeof value === "string" ? value.trim().slice(0, max) : "";
const validId = (value) => Number.isInteger(Number(value)) && Number(value) > 0;
function notify(userId, title, body, href = "#dashboard", type = "general", conversationId = null) {
  if (userId) run("INSERT INTO notifications(user_id,title,body,href,type,conversation_id) VALUES(?,?,?,?,?,?)", userId, title, body, href, type, conversationId);
}
function logAdmin(adminId, action, target) {
  run("INSERT INTO admin_logs(admin_id,action,target) VALUES(?,?,?)", adminId, action, target);
}
function requireAuth(req, res, next) {
  if (!req.session.userId) return res.status(401).json({ error: "Please sign in to continue." });
  const user = one("SELECT * FROM users WHERE id = ?", req.session.userId);
  if (!user || user.is_demo || user.status !== "active") {
    destroySession(req, () => {});
    return res.status(403).json({ error: "This account is unavailable." });
  }
  req.user = user;
  next();
}
function optionalAuth(req, res, next) {
  const user = req.session.userId ? one("SELECT * FROM users WHERE id=?", req.session.userId) : null;
  if (user && !user.is_demo && user.status === "active") req.user = user;
  next();
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) return res.status(403).json({ error: "You don't have permission to do that." });
    next();
  };
}
function csrf(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const token = req.get("x-csrf-token");
  if (!req.session.csrfToken || token !== req.session.csrfToken) return res.status(403).json({ error: "Your session expired. Refresh and try again." });
  next();
}
function establishSession(req, userId, callback) {
  const csrfToken = crypto.randomBytes(24).toString("hex");
  if (isVercel) {
    req.session = null;
    req.session = { userId, csrfToken };
    callback(null, csrfToken);
    return;
  }
  req.session.regenerate((error) => {
    if (error) return callback(error);
    req.session.userId = userId;
    req.session.csrfToken = csrfToken;
    callback(null, csrfToken);
  });
}
function destroySession(req, callback) {
  if (isVercel) {
    req.session = null;
    callback(null);
    return;
  }
  req.session.destroy(callback);
}
app.use("/api", (req, res, next) => {
  if (!req.session.csrfToken) req.session.csrfToken = crypto.randomBytes(24).toString("hex");
  next();
});
app.use("/api", csrf);

for (const [name, slug] of defaultMarketplaceCategories.map((name) => [name, name.toLowerCase().replace(/[^a-z0-9]+/g, "-")])) {
  run("INSERT OR IGNORE INTO categories(name,slug) VALUES(?,?)", name, slug);
}
run("INSERT OR IGNORE INTO settings(key,value) VALUES('platform_name','TradeGuard')");
marketplaceCategories = select("SELECT name FROM categories ORDER BY name").map(({ name }) => name);

function marketplaceCategoryStats() {
  return select(`SELECT c.id,c.name,c.slug,
    (SELECT COUNT(*) FROM listings l JOIN users u ON u.id=l.seller_id
      WHERE l.game=c.name AND l.status='active' AND l.simulated=0 AND u.status='active' AND u.is_demo=0) listing_count
    FROM categories c ORDER BY listing_count DESC,c.name`);
}

run(`INSERT OR IGNORE INTO listing_images(listing_id,image_url,position)
  SELECT id,image,0 FROM listings WHERE image IS NOT NULL AND image<>''`);
const adminConfig = [process.env.ADMIN_EMAIL, process.env.ADMIN_USERNAME, process.env.ADMIN_DISPLAY_NAME, process.env.ADMIN_PASSWORD];
if (adminConfig.some(Boolean) && adminConfig.some((value) => !value)) {
  throw new Error("Set ADMIN_EMAIL, ADMIN_USERNAME, ADMIN_DISPLAY_NAME, and ADMIN_PASSWORD together to provision an administrator.");
}
if (adminConfig.every(Boolean)) {
  if (process.env.ADMIN_PASSWORD.length < 16) throw new Error("ADMIN_PASSWORD must be at least 16 characters.");
  run("INSERT OR IGNORE INTO users(email,username,display_name,password_hash,role,is_demo) VALUES(?,?,?,?, 'admin',0)",
    process.env.ADMIN_EMAIL.trim().toLowerCase(), process.env.ADMIN_USERNAME.trim(), process.env.ADMIN_DISPLAY_NAME.trim(),
    bcrypt.hashSync(process.env.ADMIN_PASSWORD, 12));
}

function addConversationParticipant(conversationId, userId, role, addedBy) {
  run("INSERT OR IGNORE INTO conversation_participants(conversation_id,user_id,role,added_by) VALUES(?,?,?,?)", conversationId, userId, role, addedBy || null);
}
function activateConversationParticipant(conversationId, userId, role, addedBy) {
  run(`INSERT INTO conversation_participants(conversation_id,user_id,role,added_by) VALUES(?,?,?,?)
    ON CONFLICT(conversation_id,user_id) DO UPDATE SET role=excluded.role,added_by=excluded.added_by,joined_at=CURRENT_TIMESTAMP,left_at=NULL`,
    conversationId, userId, role, addedBy || null);
}
function ensureConversation(transaction, request) {
  run("INSERT OR IGNORE INTO conversations(request_id,transaction_id) VALUES(?,?)", request.id, transaction.id);
  const conversation = one("SELECT * FROM conversations WHERE request_id=?", request.id);
  if (!conversation) throw new Error(`Unable to create conversation for request ${request.id}.`);
  const created = one("SELECT id FROM conversation_participants WHERE conversation_id=? LIMIT 1", conversation.id);
  if (!created) {
    const assignedMiddleman = transaction.middleman_id || request.assigned_middleman;
    const participants = [
      [request.requester_id, "customer"],
      [assignedMiddleman, "middleman"],
      [one("SELECT id FROM users WHERE username=? COLLATE NOCASE AND status='active'", request.buyer_username)?.id, "buyer"],
      [one("SELECT id FROM users WHERE username=? COLLATE NOCASE AND status='active'", request.seller_username)?.id, "seller"],
      ...select("SELECT DISTINCT sender_id FROM messages WHERE transaction_id=?", transaction.id).map(({ sender_id }) => [sender_id, "participant"])
    ];
    for (const [userId, role] of participants) {
      if (userId) addConversationParticipant(conversation.id, userId, role, assignedMiddleman);
    }
  }
  run("UPDATE messages SET conversation_id=? WHERE transaction_id=? AND conversation_id IS NULL", conversation.id, transaction.id);
  run("UPDATE conversations SET updated_at=COALESCE((SELECT MAX(created_at) FROM messages WHERE conversation_id=?),updated_at) WHERE id=?", conversation.id, conversation.id);
  return conversation;
}
function recordRequestEvent(requestId, actorId, action, previousStatus, newStatus, details = "") {
  run("INSERT INTO request_events(request_id,actor_id,action,previous_status,new_status,details) VALUES(?,?,?,?,?,?)",
    requestId, actorId || null, action, previousStatus || null, newStatus || null, details);
}
function touchPresence(userId) {
  run("INSERT INTO user_presence(user_id,last_seen_at) VALUES(?,CURRENT_TIMESTAMP) ON CONFLICT(user_id) DO UPDATE SET last_seen_at=CURRENT_TIMESTAMP", userId);
}
for (const transaction of select("SELECT t.*,r.id request_id FROM transactions t JOIN requests r ON r.id=t.request_id")) {
  const request = one("SELECT * FROM requests WHERE id=?", transaction.request_id);
  ensureConversation(transaction, request);
}

app.get("/api/bootstrap", (req, res) => {
  const user = req.session.userId ? one("SELECT * FROM users WHERE id=?", req.session.userId) : null;
  const platformName = one("SELECT value FROM settings WHERE key='platform_name'")?.value || "TradeGuard";
  res.json({ user: user && !user.is_demo ? publicUser(user) : null, csrfToken: req.session.csrfToken, games: requestGames, marketplaceCategories: marketplaceCategoryStats(), platformName, schoolPreviewEnabled });
});
app.post("/api/auth/register", authLimiter, (req, res) => {
  const email = clean(req.body.email, 254).toLowerCase();
  const username = clean(req.body.username, 24).replace(/[^a-zA-Z0-9_.-]/g, "");
  const displayName = clean(req.body.displayName, 48);
  const password = typeof req.body.password === "string" ? req.body.password : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || username.length < 3 || displayName.length < 2 || password.length < 10) {
    return res.status(400).json({ error: "Use a valid email, username and display name. Passwords must be at least 10 characters." });
  }
  try {
    const result = run("INSERT INTO users(email,username,display_name,password_hash) VALUES(?,?,?,?)", email, username, displayName, bcrypt.hashSync(password, 12));
    const userId = Number(result.lastInsertRowid);
    establishSession(req, userId, (error, csrfToken) => {
      if (error) return res.status(500).json({ error: "Unable to start a secure session." });
      notify(userId, "Welcome to TradeGuard", "Your account is ready. Complete your profile or explore current marketplace listings.");
      res.status(201).json({ user: publicUser(one("SELECT * FROM users WHERE id=?", userId)), csrfToken });
    });
  } catch (error) {
    if (String(error.message).includes("UNIQUE")) return res.status(409).json({ error: "That email or username is already registered." });
    throw error;
  }
});
app.post("/api/auth/login", authLimiter, (req, res) => {
  const email = clean(req.body.email, 254);
  const password = typeof req.body.password === "string" ? req.body.password : "";
  const user = one("SELECT * FROM users WHERE email=? COLLATE NOCASE", email);
  if (!user || user.is_demo || user.status !== "active" || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: "Email or password is incorrect." });
  }
  establishSession(req, user.id, (error, csrfToken) => {
    if (error) return res.status(500).json({ error: "Unable to start a secure session." });
    res.json({ user: publicUser(user), csrfToken });
  });
});
app.post("/api/auth/logout", requireAuth, (req, res) => destroySession(req, (error) => {
  if (error) return res.status(500).json({ error: "Unable to sign out." });
  res.clearCookie("tradeguard.sid", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" });
  res.json({ ok: true });
}));

const listingConditions = ["New", "Like new", "Good", "Fair", "Digital service", "Other"];
function listingImages(listingId) {
  return select("SELECT image_url FROM listing_images WHERE listing_id=? ORDER BY position,id", listingId).map(({ image_url }) => image_url);
}
function listingData(listing) {
  return { ...listing, images: listingImages(listing.id), simulated: false };
}
function listingInput(body) {
  const title = clean(body.title, 100);
  const game = clean(body.game, 40);
  const description = clean(body.description, 2000);
  const condition = clean(body.condition, 32);
  const price = Number(body.price);
  const images = Array.isArray(body.images) ? [...new Set(body.images.map((image) => clean(image, 1000)).filter(Boolean))] : [];
  const errors = {};
  if (title.length < 4) errors.title = "Enter a title with at least 4 characters.";
  if (!marketplaceCategories.includes(game)) errors.game = "Choose a valid marketplace category.";
  if (description.length < 10) errors.description = "Enter at least 10 characters.";
  if (!Number.isFinite(price) || price <= 0 || price > 1000000) errors.price = "Enter a price greater than 0 and no more than 1,000,000.";
  if (!listingConditions.includes(condition)) errors.condition = "Choose a valid listing condition.";
  if (images.length < 1 || images.length > 5 || images.some((image) => {
    try { const url = new URL(image); return url.protocol !== "https:" || !url.hostname || Boolean(url.username || url.password); }
    catch { return true; }
  })) errors.images = "Add 1–5 valid HTTPS image URLs.";
  if (body.termsConfirmed !== true) errors.termsConfirmed = "Confirm that this listing complies with the game's terms and applicable policies.";
  return { listing: { title, game, description, condition, price, images }, errors };
}
const listingRatingJoin = `LEFT JOIN (
  SELECT r.reviewee_id,COUNT(*) total,AVG(r.rating) average FROM reviews r
  JOIN transactions t ON t.id=r.transaction_id JOIN requests req ON req.id=t.request_id
  JOIN users reviewer ON reviewer.id=r.reviewer_id
  WHERE r.status='visible' AND t.status='Completed' AND req.simulated=0 AND reviewer.is_demo=0
  GROUP BY r.reviewee_id
) rv ON rv.reviewee_id=l.seller_id`;
function publicListingFilters(query) {
  const filters = ["l.status='active'", "l.simulated=0", "u.status='active'", "u.is_demo=0"];
  const values = [];
  const search = clean(query.search, 80);
  if (search) {
    filters.push("(l.title LIKE ? OR l.description LIKE ? OR l.game LIKE ? OR u.username LIKE ?)");
    values.push(...Array(4).fill(`%${search}%`));
  }
  if (marketplaceCategories.includes(query.game)) { filters.push("l.game=?"); values.push(query.game); }
  const minPrice = Number(query.minPrice), maxPrice = Number(query.maxPrice);
  if (query.minPrice !== undefined && query.minPrice !== "" && Number.isFinite(minPrice) && minPrice >= 0) { filters.push("l.price>=?"); values.push(minPrice); }
  if (query.maxPrice !== undefined && query.maxPrice !== "" && Number.isFinite(maxPrice) && maxPrice >= 0) { filters.push("l.price<=?"); values.push(maxPrice); }
  const rating = Number(query.minRating);
  if (Number.isFinite(rating) && rating >= 1 && rating <= 5) { filters.push("COALESCE(rv.average,0)>=?"); values.push(rating); }
  return { filters, values };
}
function listPublicListings(query, userId, { page = 1, limit = 24 } = {}) {
  const { filters, values } = publicListingFilters(query);
  const sortBy = {
    newest: "l.created_at DESC,l.id DESC", oldest: "l.created_at ASC,l.id ASC",
    lowest: "l.price ASC,l.id DESC", highest: "l.price DESC,l.id DESC",
    rating: "COALESCE(rv.average,0) DESC,COALESCE(rv.total,0) DESC,l.created_at DESC",
    featured: "COALESCE(rv.average,0) DESC,COALESCE(rv.total,0) DESC,favorite_count DESC,l.created_at DESC,l.id DESC"
  }[query.sort] || "l.created_at DESC,l.id DESC";
  const total = one(`SELECT COUNT(*) total FROM listings l JOIN users u ON u.id=l.seller_id ${listingRatingJoin}
    WHERE ${filters.join(" AND ")}`, ...values).total;
  const listings = select(`SELECT l.*,u.username seller_username,u.display_name seller_name,u.avatar seller_avatar,u.created_at seller_joined,
    COALESCE(rv.average,0) rating,COALESCE(rv.total,0) verified_review_count,
    (SELECT COUNT(*) FROM favorites f JOIN users favoriter ON favoriter.id=f.user_id
      WHERE f.listing_id=l.id AND favoriter.status='active' AND favoriter.is_demo=0) favorite_count,
    EXISTS(SELECT 1 FROM favorites f WHERE f.user_id=? AND f.listing_id=l.id) favorited
    FROM listings l JOIN users u ON u.id=l.seller_id ${listingRatingJoin}
    WHERE ${filters.join(" AND ")} ORDER BY ${sortBy} LIMIT ? OFFSET ?`,
  userId || 0, ...values, limit, (page - 1) * limit).map(listingData);
  return { listings, page, pageSize: limit, total, totalPages: Math.ceil(total / limit) };
}
app.get("/api/listings/featured", (req, res) => {
  const result = listPublicListings({ sort: "featured" }, req.session.userId || 0, { page: 1, limit: 6 });
  res.json({ listings: result.listings });
});
app.get("/api/listings", (req, res) => {
  const page = Math.max(1, Math.min(100000, Math.floor(Number(req.query.page) || 1)));
  res.json(listPublicListings(req.query, req.session.userId || 0, { page, limit: 20 }));
});
app.post("/api/listings", requireAuth, requireRole("user"), (req, res) => {
  const { listing, errors } = listingInput(req.body);
  if (Object.keys(errors).length) return res.status(400).json({ error: "Check the listing details.", fieldErrors: errors });
  const result = atomic(() => {
    const insert = run(`INSERT INTO listings(seller_id,title,game,description,price,image,condition,simulated)
      VALUES(?,?,?,?,?,?,?,0)`, req.user.id, listing.title, listing.game, listing.description, listing.price, listing.images[0], listing.condition);
    const id = Number(insert.lastInsertRowid);
    listing.images.forEach((image, position) => run("INSERT INTO listing_images(listing_id,image_url,position) VALUES(?,?,?)", id, image, position));
    return id;
  });
  res.status(201).json({ listing: listingData(one("SELECT * FROM listings WHERE id=?", result)) });
});
app.get("/api/listings/mine", requireAuth, requireRole("user"), (req, res) => {
  const listings = select("SELECT * FROM listings WHERE seller_id=? ORDER BY created_at DESC,id DESC", req.user.id).map(listingData);
  res.json({ listings });
});
app.patch("/api/listings/:id", requireAuth, requireRole("user"), (req, res) => {
  const current = one("SELECT * FROM listings WHERE id=? AND seller_id=?", Number(req.params.id), req.user.id);
  if (!current) return res.status(404).json({ error: "Listing not found." });
  if (req.body.status !== undefined) {
    const status = clean(req.body.status, 16);
    if (!["active", "paused", "removed"].includes(status)) return res.status(400).json({ error: "Choose active, paused, or removed." });
    run("UPDATE listings SET status=? WHERE id=?", status, current.id);
    return res.json({ listing: listingData(one("SELECT * FROM listings WHERE id=?", current.id)) });
  }
  const { listing, errors } = listingInput(req.body);
  if (Object.keys(errors).length) return res.status(400).json({ error: "Check the listing details.", fieldErrors: errors });
  atomic(() => {
    run("UPDATE listings SET title=?,game=?,description=?,price=?,condition=?,image=? WHERE id=? AND seller_id=?",
      listing.title, listing.game, listing.description, listing.price, listing.condition, listing.images[0], current.id, req.user.id);
    run("DELETE FROM listing_images WHERE listing_id=?", current.id);
    listing.images.forEach((image, position) => run("INSERT INTO listing_images(listing_id,image_url,position) VALUES(?,?,?)", current.id, image, position));
  });
  res.json({ listing: listingData(one("SELECT * FROM listings WHERE id=?", current.id)) });
});
app.delete("/api/listings/:id", requireAuth, requireRole("user"), (req, res) => {
  const result = run("UPDATE listings SET status='removed' WHERE id=? AND seller_id=?", Number(req.params.id), req.user.id);
  if (!result.changes) return res.status(404).json({ error: "Listing not found." });
  res.json({ ok: true });
});
app.get("/api/listings/:id", (req, res) => {
  const listing = one(`SELECT l.*,u.username seller_username,u.display_name seller_name,u.avatar seller_avatar,u.created_at seller_joined,
    COALESCE(rv.average,0) rating,COALESCE(rv.total,0) verified_review_count,
    EXISTS(SELECT 1 FROM favorites f WHERE f.user_id=? AND f.listing_id=l.id) favorited
    FROM listings l JOIN users u ON u.id=l.seller_id ${listingRatingJoin}
    WHERE l.id=? AND l.status='active' AND l.simulated=0 AND u.is_demo=0 AND u.status='active'`, req.session.userId || 0, Number(req.params.id));
  if (!listing) return res.status(404).json({ error: "Listing not found." });
  const reviews = select(`SELECT r.*,u.username reviewer_name,u.display_name reviewer_display_name,u.avatar reviewer_avatar,
    req.public_id request_id,req.game,1 AS verified_transaction
    FROM reviews r JOIN users u ON u.id=r.reviewer_id JOIN transactions t ON t.id=r.transaction_id
    JOIN requests req ON req.id=t.request_id WHERE r.reviewee_id=? AND r.status='visible'
    AND req.simulated=0 AND t.status='Completed' AND u.is_demo=0 ORDER BY r.created_at DESC LIMIT 10`, listing.seller_id);
  res.json({ listing: listingData(listing), reviews });
});
app.get("/api/sellers/:username", (req, res) => {
  const user = one("SELECT id,username,display_name,avatar,role,created_at FROM users WHERE username=? COLLATE NOCASE AND is_demo=0 AND status='active'", clean(req.params.username, 24));
  if (!user) return res.status(404).json({ error: "Seller not found." });
  const reviews = select(`SELECT r.id,r.reviewee_id,r.rating,r.body,r.image,r.seller_response,r.seller_response_at,r.created_at,req.public_id request_id,
    u.username reviewer_name,u.display_name reviewer_display_name,u.avatar reviewer_avatar,req.game,1 AS verified_transaction
    FROM reviews r JOIN users u ON u.id=r.reviewer_id JOIN transactions t ON t.id=r.transaction_id
    JOIN requests req ON req.id=t.request_id WHERE r.reviewee_id=? AND r.status='visible'
    AND req.simulated=0 AND t.status='Completed' AND u.is_demo=0 ORDER BY r.created_at DESC LIMIT 20`, user.id);
  const stats = one(`SELECT COUNT(*) total,ROUND(AVG(r.rating),1) average,
    ROUND(100.0*SUM(CASE WHEN r.rating>=4 THEN 1 ELSE 0 END)/COUNT(*)) positive
    FROM reviews r JOIN transactions t ON t.id=r.transaction_id JOIN requests req ON req.id=t.request_id
    JOIN users reviewer ON reviewer.id=r.reviewer_id
    WHERE r.reviewee_id=? AND r.status='visible' AND t.status='Completed' AND req.simulated=0 AND reviewer.is_demo=0`, user.id);
  const completed = one(`SELECT COUNT(DISTINCT t.id) total FROM transactions t JOIN requests r ON r.id=t.request_id
    LEFT JOIN users m ON m.id=t.middleman_id WHERE t.status='Completed' AND r.simulated=0 AND m.is_demo=0
    AND (r.requester_id=? OR r.buyer_username=? COLLATE NOCASE OR r.seller_username=? COLLATE NOCASE OR t.middleman_id=?)`,
  user.id, user.username, user.username, user.id).total;
  const listings = select(`SELECT * FROM listings WHERE seller_id=? AND status='active' AND simulated=0
    ORDER BY created_at DESC,id DESC LIMIT 100`, user.id).map(listingData);
  res.json({ seller: publicUser(user), stats, reviews, listings, completed });
});
app.get("/api/categories", (req, res) => res.json({ categories: marketplaceCategoryStats() }));
app.get("/api/stats", (req, res) => {
  const stats = {
    listings: one(`SELECT COUNT(*) total FROM listings l JOIN users u ON u.id=l.seller_id
      WHERE l.status='active' AND l.simulated=0 AND u.status='active' AND u.is_demo=0`).total,
    members: one("SELECT COUNT(*) total FROM users WHERE status='active' AND is_demo=0").total,
    reviews: one(`SELECT COUNT(*) total FROM reviews r JOIN transactions t ON t.id=r.transaction_id
      JOIN requests req ON req.id=t.request_id JOIN users reviewer ON reviewer.id=r.reviewer_id
      JOIN users reviewee ON reviewee.id=r.reviewee_id
      WHERE r.status='visible' AND t.status='Completed' AND req.simulated=0
      AND reviewer.is_demo=0 AND reviewee.is_demo=0`).total,
    middlemen: one("SELECT COUNT(*) total FROM users WHERE role='middleman' AND status='active' AND is_demo=0").total
  };
  res.json({ stats });
});
app.get("/api/reviews", (req, res) => {
  const filters = ["r.status='visible'", "t.status='Completed'", "req.simulated=0", "reviewer.is_demo=0", "reviewee.is_demo=0"];
  const values = [];
  if (requestGames.includes(req.query.game)) {
    filters.push("req.game=?");
    values.push(req.query.game);
  }
  const rating = Number(req.query.rating);
  if (Number.isInteger(rating) && rating >= 1 && rating <= 5) {
    filters.push("r.rating=?");
    values.push(rating);
  }
  const order = req.query.sort === "highest" ? "r.rating DESC,r.created_at DESC,r.id DESC" : "r.created_at DESC,r.id DESC";
  const page = Math.max(1, Math.min(100000, Math.floor(Number(req.query.page) || 1)));
  const pageSize = 24;
  const total = one(`SELECT COUNT(*) total
  FROM reviews r JOIN users reviewer ON reviewer.id=r.reviewer_id JOIN users reviewee ON reviewee.id=r.reviewee_id
  JOIN transactions t ON t.id=r.transaction_id JOIN requests req ON req.id=t.request_id
  WHERE ${filters.join(" AND ")}`, ...values).total;
  const reviews = select(`SELECT r.*,reviewer.username reviewer_name,reviewer.display_name reviewer_display_name,reviewer.avatar reviewer_avatar,
    reviewee.username reviewee_name,reviewee.role reviewee_role,req.public_id request_id,req.game,0 simulated,1 AS verified_transaction
    FROM reviews r JOIN users reviewer ON reviewer.id=r.reviewer_id JOIN users reviewee ON reviewee.id=r.reviewee_id
    JOIN transactions t ON t.id=r.transaction_id JOIN requests req ON req.id=t.request_id
  WHERE ${filters.join(" AND ")} ORDER BY ${order} LIMIT ? OFFSET ?`, ...values, pageSize, (page - 1) * pageSize);
  const verified = one(`SELECT COUNT(*) total,ROUND(AVG(r.rating),1) average,
    ROUND(100.0*SUM(CASE WHEN r.rating>=4 THEN 1 ELSE 0 END)/COUNT(*)) positive
    FROM reviews r JOIN transactions t ON t.id=r.transaction_id JOIN requests req ON req.id=t.request_id
    JOIN users reviewer ON reviewer.id=r.reviewer_id JOIN users reviewee ON reviewee.id=r.reviewee_id
    WHERE r.status='visible' AND t.status='Completed' AND req.simulated=0 AND reviewer.is_demo=0 AND reviewee.is_demo=0`);
  res.json({ reviews, page, pageSize, total, totalPages: Math.ceil(total / pageSize), summary: { verified } });
});
app.get("/api/school-preview", (req, res) => {
  if (!schoolPreviewEnabled) return res.status(404).json({ error: "Not found." });
  const demoTables = select(`SELECT name FROM sqlite_master WHERE type='table'
    AND name IN ('demo_listings','demo_reviews','demo_members','demo_sellers')`);
  if (demoTables.length !== 4) {
    return res.json({
      enabled: true, listingCount: 0, reviewCount: 0, memberCount: 0,
      featuredListings: [], recentListings: [], listings: [], reviews: [], members: [],
      listingPage: 1, listingPageSize: 20, listingTotalPages: 1,
      reviewPage: 1, reviewPageSize: 12, reviewTotalPages: 1,
      memberPage: 1, memberPageSize: 12, memberTotalPages: 1
    });
  }
  const listingCount = one("SELECT COUNT(*) total FROM demo_listings WHERE sample_label='DEMO' AND status='active'").total;
  const reviewCount = one("SELECT COUNT(*) total FROM demo_reviews WHERE sample_label='DEMO'").total;
  const memberCount = one("SELECT COUNT(*) total FROM demo_members WHERE sample_label='DEMO' AND status='active'").total;
  const pageInfo = (queryValue, count, pageSize) => {
    const totalPages = Math.max(1, Math.ceil(count / pageSize));
    const requestedPage = Math.max(1, Math.floor(Number(queryValue) || 1));
    return { page: Math.min(requestedPage, totalPages), totalPages };
  };
  const listingPageSize = 20;
  const reviewPageSize = 12;
  const memberPageSize = 12;
  const listingPage = pageInfo(req.query.listingPage, listingCount, listingPageSize);
  const reviewPage = pageInfo(req.query.reviewPage, reviewCount, reviewPageSize);
  const memberPage = pageInfo(req.query.memberPage, memberCount, memberPageSize);
  const listingSelect = `SELECT l.public_id,l.title,l.game,l.description,l.price_php,l.image,l.status,l.created_at,
    l.sample_label,s.username seller_username,s.display_name seller_name,s.avatar seller_avatar
    FROM demo_listings l JOIN demo_sellers s ON s.id=l.seller_id
    WHERE l.sample_label='DEMO' AND l.status='active'`;
  const featuredListings = select(`${listingSelect} AND l.id IN (
      SELECT MAX(id) FROM demo_listings WHERE sample_label='DEMO' AND status='active' GROUP BY game
    ) ORDER BY l.created_at DESC,l.id DESC LIMIT 6`);
  const recentListings = select(`${listingSelect} ORDER BY l.created_at DESC,l.id DESC LIMIT 6`);
  const listings = req.query.allListings === "true"
    ? select(`${listingSelect} ORDER BY l.created_at DESC,l.id DESC LIMIT ? OFFSET ?`,
      listingPageSize, (listingPage.page - 1) * listingPageSize)
    : [];
  const reviews = select(`SELECT r.public_id,r.reviewer_username,r.reviewer_display_name,r.reviewer_avatar,
    r.game,r.rating,r.body,r.created_at,r.transaction_reference,r.sample_label,
    s.username seller_username,s.display_name seller_display_name,1 simulated,0 verified_transaction
    FROM demo_reviews r JOIN demo_sellers s ON s.id=r.seller_id
    WHERE r.sample_label='DEMO' ORDER BY r.created_at DESC,r.id DESC LIMIT ? OFFSET ?`,
  reviewPageSize, (reviewPage.page - 1) * reviewPageSize);
  const members = select(`SELECT public_id,username,display_name,avatar,status,created_at,sample_label
    FROM demo_members WHERE sample_label='DEMO' AND status='active'
    ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,
  memberPageSize, (memberPage.page - 1) * memberPageSize);
  res.json({
    enabled: true, listingCount, reviewCount, memberCount, featuredListings, recentListings, listings, reviews, members,
    listingPage: listingPage.page, listingPageSize, listingTotalPages: listingPage.totalPages,
    reviewPage: reviewPage.page, reviewPageSize, reviewTotalPages: reviewPage.totalPages,
    memberPage: memberPage.page, memberPageSize, memberTotalPages: memberPage.totalPages
  });
});
app.get("/api/community", (req, res) => {
  const people = select(`SELECT u.id,u.username,u.display_name,u.avatar,u.role,u.created_at,
    (SELECT COUNT(*) FROM transactions t JOIN requests r ON r.id=t.request_id
      WHERE t.status='Completed' AND r.simulated=0 AND
      (r.requester_id=u.id OR r.buyer_username=u.username COLLATE NOCASE OR r.seller_username=u.username COLLATE NOCASE OR t.middleman_id=u.id)) completed_transactions,
    (SELECT COUNT(*) FROM reviews rv JOIN transactions t ON t.id=rv.transaction_id JOIN requests r ON r.id=t.request_id
      JOIN users reviewer ON reviewer.id=rv.reviewer_id
      WHERE rv.reviewee_id=u.id AND rv.status='visible' AND t.status='Completed' AND r.simulated=0 AND reviewer.is_demo=0) review_count,
    (SELECT ROUND(AVG(rv.rating),1) FROM reviews rv JOIN transactions t ON t.id=rv.transaction_id JOIN requests r ON r.id=t.request_id
      JOIN users reviewer ON reviewer.id=rv.reviewer_id
      WHERE rv.reviewee_id=u.id AND rv.status='visible' AND t.status='Completed' AND r.simulated=0 AND reviewer.is_demo=0) rating,
    EXISTS(SELECT 1 FROM listings l WHERE l.seller_id=u.id AND l.status='active') is_seller
    FROM users u WHERE u.is_demo=0 AND u.role IN ('user','middleman') AND u.status='active'
    ORDER BY u.created_at DESC,u.id DESC`);
  const middlemen = people.filter((person) => person.role === "middleman");
  const sellers = people.filter((person) => person.is_seller);
  const members = people.filter((person) => person.role === "user" && !person.is_seller);
  res.json({ middlemen, sellers, members, recentMembers: people.slice(0, 8) });
});
app.get("/api/listing-inquiries", requireAuth, requireRole("user"), (req, res) => {
  const inquiries = select(`SELECT i.id,i.listing_id,i.buyer_id,i.seller_id,i.status,i.created_at,i.updated_at,
    l.title listing_title,l.game,l.status listing_status,l.image,
    buyer.username buyer_username,buyer.display_name buyer_name,buyer.avatar buyer_avatar,
    seller.username seller_username,seller.display_name seller_name,seller.avatar seller_avatar,
    (SELECT body FROM listing_inquiry_messages WHERE inquiry_id=i.id ORDER BY id DESC LIMIT 1) last_message,
    (SELECT created_at FROM listing_inquiry_messages WHERE inquiry_id=i.id ORDER BY id DESC LIMIT 1) last_message_at
    FROM listing_inquiries i JOIN listings l ON l.id=i.listing_id
    JOIN users buyer ON buyer.id=i.buyer_id JOIN users seller ON seller.id=i.seller_id
    WHERE (i.buyer_id=? OR i.seller_id=?) AND buyer.is_demo=0 AND seller.is_demo=0
    ORDER BY COALESCE(last_message_at,i.updated_at) DESC,i.id DESC`, req.user.id, req.user.id);
  res.json({ inquiries });
});
app.post("/api/listings/:id/inquiries", requireAuth, requireRole("user"), (req, res) => {
  const listing = one(`SELECT l.* FROM listings l JOIN users u ON u.id=l.seller_id
    WHERE l.id=? AND l.status='active' AND l.simulated=0 AND u.status='active' AND u.is_demo=0`, Number(req.params.id));
  const message = clean(req.body.message, 1200);
  if (!listing) return res.status(404).json({ error: "Listing not found." });
  if (listing.seller_id === req.user.id) return res.status(400).json({ error: "You cannot inquire about your own listing." });
  if (message.length < 5) return res.status(400).json({ error: "Enter at least 5 characters for your inquiry." });
  const inquiryId = atomic(() => {
    let inquiry = one("SELECT * FROM listing_inquiries WHERE listing_id=? AND buyer_id=? AND status='open'", listing.id, req.user.id);
    if (!inquiry) {
      const result = run("INSERT INTO listing_inquiries(listing_id,buyer_id,seller_id) VALUES(?,?,?)", listing.id, req.user.id, listing.seller_id);
      inquiry = one("SELECT * FROM listing_inquiries WHERE id=?", result.lastInsertRowid);
    }
    run("INSERT INTO listing_inquiry_messages(inquiry_id,sender_id,body) VALUES(?,?,?)", inquiry.id, req.user.id, message);
    run("UPDATE listing_inquiries SET updated_at=CURRENT_TIMESTAMP WHERE id=?", inquiry.id);
    return inquiry.id;
  });
  notify(listing.seller_id, "New listing inquiry", `@${req.user.username} sent you a message about "${listing.title}".`, "#dashboard?section=marketplace");
  res.status(201).json({ inquiry: one("SELECT * FROM listing_inquiries WHERE id=?", inquiryId) });
});
app.get("/api/listing-inquiries/:id", requireAuth, requireRole("user"), (req, res) => {
  const inquiry = one(`SELECT i.*,l.title listing_title,l.game,l.image,l.price,l.condition,
    buyer.username buyer_username,buyer.display_name buyer_name,buyer.avatar buyer_avatar,
    seller.username seller_username,seller.display_name seller_name,seller.avatar seller_avatar
    FROM listing_inquiries i JOIN listings l ON l.id=i.listing_id
    JOIN users buyer ON buyer.id=i.buyer_id JOIN users seller ON seller.id=i.seller_id WHERE i.id=?`,
  Number(req.params.id));
  if (!inquiry) return res.status(404).json({ error: "Inquiry not found." });
  if (inquiry.buyer_id !== req.user.id && inquiry.seller_id !== req.user.id) return res.status(403).json({ error: "You don't have access to this inquiry." });
  const messages = select(`SELECT m.*,u.username sender_username,u.display_name sender_name,u.avatar sender_avatar
    FROM listing_inquiry_messages m JOIN users u ON u.id=m.sender_id
    WHERE m.inquiry_id=? ORDER BY m.id`, inquiry.id);
  res.json({ inquiry, messages });
});
app.post("/api/listing-inquiries/:id/messages", requireAuth, requireRole("user"), (req, res) => {
  const inquiry = one("SELECT * FROM listing_inquiries WHERE id=?", Number(req.params.id));
  if (!inquiry) return res.status(404).json({ error: "Inquiry not found." });
  if (![inquiry.buyer_id, inquiry.seller_id].includes(req.user.id)) return res.status(403).json({ error: "You don't have access to this inquiry." });
  if (inquiry.status !== "open") return res.status(409).json({ error: "This inquiry is closed." });
  const body = clean(req.body.message, 1200);
  if (body.length < 1) return res.status(400).json({ error: "Enter a message before sending." });
  const result = atomic(() => {
    const inserted = run("INSERT INTO listing_inquiry_messages(inquiry_id,sender_id,body) VALUES(?,?,?)", inquiry.id, req.user.id, body);
    run("UPDATE listing_inquiries SET updated_at=CURRENT_TIMESTAMP WHERE id=?", inquiry.id);
    return inserted.lastInsertRowid;
  });
  const recipientId = req.user.id === inquiry.buyer_id ? inquiry.seller_id : inquiry.buyer_id;
  notify(recipientId, "New listing inquiry message", `@${req.user.username} replied to your listing inquiry.`, "#dashboard?section=marketplace");
  res.status(201).json({ message: one(`SELECT m.*,u.username sender_username,u.display_name sender_name,u.avatar sender_avatar
    FROM listing_inquiry_messages m JOIN users u ON u.id=m.sender_id WHERE m.id=?`, result) });
});
app.post("/api/favorites/:listingId", requireAuth, (req, res) => {
  const id = Number(req.params.listingId);
  if (!one(`SELECT l.id FROM listings l JOIN users u ON u.id=l.seller_id
    WHERE l.id=? AND l.status='active' AND l.simulated=0 AND u.status='active' AND u.is_demo=0`, id)) {
    return res.status(404).json({ error: "Listing not found." });
  }
  if (one("SELECT user_id FROM favorites WHERE user_id=? AND listing_id=?", req.user.id, id)) {
    run("DELETE FROM favorites WHERE user_id=? AND listing_id=?", req.user.id, id);
    return res.json({ favorited: false });
  }
  run("INSERT INTO favorites(user_id,listing_id) VALUES(?,?)", req.user.id, id);
  res.json({ favorited: true });
});
app.post("/api/reports", requireAuth, (req, res) => {
  const type = clean(req.body.targetType, 16);
  const id = Number(req.body.targetId);
  const reason = clean(req.body.reason, 500);
  if (!["listing", "review", "message"].includes(type) || !validId(id) || reason.length < 5) return res.status(400).json({ error: "Choose an item and provide a short report reason." });
  if (type === "listing" && !one("SELECT id FROM listings WHERE id=?", id) ||
      type === "review" && !one("SELECT id FROM reviews WHERE id=?", id)) return res.status(404).json({ error: "Reported content was not found." });
  if (type === "message") {
    const message = one("SELECT conversation_id FROM messages WHERE id=?", id);
    if (!message || !message.conversation_id) return res.status(404).json({ error: "Reported message was not found." });
    if (!canAccessConversation(req.user, message.conversation_id) || !isConversationParticipant(message.conversation_id, req.user.id)) {
      return res.status(403).json({ error: "You don't have access to report this message." });
    }
  }
  run("INSERT INTO reports(reporter_id,target_type,target_id,reason) VALUES(?,?,?,?)", req.user.id, type, id, reason);
  res.status(201).json({ ok: true });
});

app.post("/api/support-tickets", supportLimiter, optionalAuth, (req, res) => {
  const fullName = clean(req.body.fullName, 80);
  const username = clean(req.body.username, 24);
  const email = clean(req.body.email, 254).toLowerCase();
  const category = clean(req.body.category, 40);
  const subject = clean(req.body.subject, 120);
  const body = clean(req.body.message, 4000);
  if (fullName.length < 2 || username.length < 3 || !/^[a-zA-Z0-9_.-]+$/.test(username) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !supportCategories.includes(category) ||
      subject.length < 5 || body.length < 20) {
    return res.status(400).json({ error: "Complete each field with valid contact details and a message of at least 20 characters." });
  }
  if (req.user && username.toLowerCase() !== req.user.username.toLowerCase()) {
    return res.status(400).json({ error: "Use the username on your signed-in account." });
  }
  const publicId = `TG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
  const accessKey = req.user ? null : crypto.randomBytes(24).toString("base64url");
  const ticketId = atomic(() => {
    const inserted = run(`INSERT INTO support_tickets(public_id,access_key_hash,user_id,full_name,username,email,category,subject)
      VALUES(?,?,?,?,?,?,?,?)`, publicId, accessKey ? hashSupportKey(accessKey) : null, req.user?.id || null, fullName, username, email, category, subject);
    const id = Number(inserted.lastInsertRowid);
    run("INSERT INTO support_ticket_messages(ticket_id,sender_id,sender_name,body) VALUES(?,?,?,?)",
      id, req.user?.id || null, req.user?.display_name || fullName, body);
    for (const { id: adminId } of select("SELECT id FROM users WHERE role='admin' AND status='active' AND is_demo=0")) {
      notify(adminId, "New support ticket", `${publicId} · ${category}: ${subject}`, "#admin/support", "support");
    }
    return id;
  });
  res.status(201).json({ ticket: { public_id: publicId, status: "open" }, accessKey });
});
app.get("/api/support-tickets", requireAuth, (req, res) => {
  res.json({ tickets: select(`SELECT public_id,category,subject,status,created_at,updated_at
    FROM support_tickets WHERE user_id=? ORDER BY updated_at DESC`, req.user.id) });
});
app.get("/api/support-tickets/:publicId", requireAuth, (req, res) => {
  const ticket = one("SELECT * FROM support_tickets WHERE public_id=?", clean(req.params.publicId, 40));
  if (!ticket) return res.status(404).json({ error: "Support ticket not found." });
  if (ticket.user_id !== req.user.id) return res.status(403).json({ error: "You don't have access to this support ticket." });
  res.json({
    ticket: supportTicketView(ticket),
    messages: select("SELECT id,sender_id,sender_name,body,created_at FROM support_ticket_messages WHERE ticket_id=? ORDER BY id", ticket.id)
  });
});
app.post("/api/support-tickets/access", supportLimiter, (req, res) => {
  const publicId = clean(req.body.ticketId, 40);
  const accessKey = typeof req.body.accessKey === "string" ? req.body.accessKey : "";
  const ticket = one("SELECT * FROM support_tickets WHERE public_id=? AND user_id IS NULL", publicId);
  if (!ticket || !validSupportKey(ticket, accessKey)) {
    return res.status(403).json({ error: "Ticket number or access key is incorrect." });
  }
  res.json({
    ticket: supportTicketView(ticket),
    messages: select("SELECT id,sender_id,sender_name,body,created_at FROM support_ticket_messages WHERE ticket_id=? ORDER BY id", ticket.id)
  });
});
app.post("/api/support-tickets/:publicId/messages", supportLimiter, optionalAuth, (req, res) => {
  const ticket = one("SELECT * FROM support_tickets WHERE public_id=?", clean(req.params.publicId, 40));
  if (!ticket) return res.status(404).json({ error: "Support ticket not found." });
  if (ticket.user_id ? ticket.user_id !== req.user?.id :
      !validSupportKey(ticket, req.body.accessKey)) {
    return res.status(403).json({ error: "You don't have access to this support ticket." });
  }
  if (ticket.status === "closed") return res.status(409).json({ error: "This support ticket is closed." });
  const body = clean(req.body.message, 4000);
  if (body.length < 5) return res.status(400).json({ error: "Enter a message of at least 5 characters." });
  atomic(() => {
    run("INSERT INTO support_ticket_messages(ticket_id,sender_id,sender_name,body) VALUES(?,?,?,?)",
      ticket.id, req.user?.id || null, req.user?.display_name || ticket.full_name, body);
    run("UPDATE support_tickets SET status='open',updated_at=CURRENT_TIMESTAMP WHERE id=?", ticket.id);
    for (const { id: adminId } of select("SELECT id FROM users WHERE role='admin' AND status='active' AND is_demo=0")) {
      notify(adminId, "Support ticket reply", `${ticket.public_id} received a new reply.`, "#admin/support", "support");
    }
  });
  res.status(201).json({ ok: true });
});
app.get("/api/admin/support-tickets", requireAuth, requireRole("admin"), (req, res) => {
  const status = clean(req.query.status, 16);
  const tickets = status && ["open", "answered", "closed"].includes(status)
    ? select("SELECT id,public_id,user_id,full_name,username,email,category,subject,status,created_at,updated_at FROM support_tickets WHERE status=? ORDER BY updated_at DESC", status)
    : select("SELECT id,public_id,user_id,full_name,username,email,category,subject,status,created_at,updated_at FROM support_tickets ORDER BY updated_at DESC");
  res.json({ tickets });
});
app.get("/api/admin/support-tickets/:publicId", requireAuth, requireRole("admin"), (req, res) => {
  const ticket = one("SELECT * FROM support_tickets WHERE public_id=?", clean(req.params.publicId, 40));
  if (!ticket) return res.status(404).json({ error: "Support ticket not found." });
  res.json({
    ticket: supportTicketView(ticket),
    messages: select("SELECT id,sender_id,sender_name,body,created_at FROM support_ticket_messages WHERE ticket_id=? ORDER BY id", ticket.id)
  });
});
app.post("/api/admin/support-tickets/:publicId/messages", requireAuth, requireRole("admin"), (req, res) => {
  const ticket = one("SELECT * FROM support_tickets WHERE public_id=?", clean(req.params.publicId, 40));
  if (!ticket) return res.status(404).json({ error: "Support ticket not found." });
  const body = clean(req.body.message, 4000);
  if (body.length < 5) return res.status(400).json({ error: "Enter a response of at least 5 characters." });
  atomic(() => {
    run("INSERT INTO support_ticket_messages(ticket_id,sender_id,sender_name,body) VALUES(?,?,?,?)",
      ticket.id, req.user.id, req.user.display_name, body);
    run("UPDATE support_tickets SET status='answered',updated_at=CURRENT_TIMESTAMP WHERE id=?", ticket.id);
    if (ticket.user_id) notify(ticket.user_id, "Support replied", `There is a reply to support ticket ${ticket.public_id}.`, "#contact", "support");
  });
  logAdmin(req.user.id, `Replied to support ticket ${ticket.public_id}`, `support-ticket:${ticket.public_id}`);
  res.status(201).json({ ok: true });
});
app.patch("/api/admin/support-tickets/:publicId", requireAuth, requireRole("admin"), (req, res) => {
  const status = clean(req.body.status, 16);
  if (!["open", "answered", "closed"].includes(status)) return res.status(400).json({ error: "Invalid support ticket status." });
  const ticket = one("SELECT id FROM support_tickets WHERE public_id=?", clean(req.params.publicId, 40));
  if (!ticket) return res.status(404).json({ error: "Support ticket not found." });
  run("UPDATE support_tickets SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", status, ticket.id);
  logAdmin(req.user.id, `Set support ticket ${req.params.publicId} to ${status}`, `support-ticket:${req.params.publicId}`);
  res.json({ ok: true });
});

app.get("/api/dashboard", requireAuth, (req, res) => {
  const requests = select("SELECT r.*,u.username middleman_username FROM requests r LEFT JOIN users u ON u.id=r.assigned_middleman WHERE r.requester_id=? AND r.simulated=0 ORDER BY r.created_at DESC", req.user.id);
  const transactions = select("SELECT t.*,r.public_id,r.title,r.game,r.amount,r.requester_id,r.buyer_username,r.seller_username,r.simulated,CASE WHEN u.is_demo=1 THEN NULL ELSE u.username END middleman_username FROM transactions t JOIN requests r ON r.id=t.request_id LEFT JOIN users u ON u.id=t.middleman_id WHERE r.simulated=0 AND (r.requester_id=? OR t.middleman_id=? OR r.buyer_username=? COLLATE NOCASE OR r.seller_username=? COLLATE NOCASE) ORDER BY t.created_at DESC", req.user.id, req.user.id, req.user.username, req.user.username);
  const notifications = select("SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 20", req.user.id);
  const reviews = select(`SELECT r.*,u.username reviewee_username,t.status transaction_status,req.public_id,req.simulated,
    CASE WHEN t.status='Completed' AND req.simulated=0 AND u.is_demo=0 THEN 1 ELSE 0 END verified_transaction
    FROM reviews r JOIN users u ON u.id=r.reviewee_id JOIN transactions t ON t.id=r.transaction_id
    JOIN requests req ON req.id=t.request_id WHERE r.reviewer_id=? AND req.simulated=0 AND u.is_demo=0
    ORDER BY r.created_at DESC`, req.user.id);
  const favorites = select("SELECT l.id,l.title,l.game,l.price,l.image,l.description,l.rating,l.review_count,u.username seller_username,u.avatar seller_avatar FROM favorites f JOIN listings l ON l.id=f.listing_id JOIN users u ON u.id=l.seller_id WHERE f.user_id=? AND l.status='active' AND u.is_demo=0 AND u.status='active'", req.user.id);
  res.json({ user: publicUser(req.user), requests, transactions, notifications, reviews, favorites });
});
app.patch("/api/profile", requireAuth, (req, res) => {
  const displayName = clean(req.body.displayName, 48);
  const avatar = clean(req.body.avatar, 500);
  if (displayName.length < 2) return res.status(400).json({ error: "Display name must be at least 2 characters." });
  if (avatar && !/^https:\/\/[a-z0-9.-]+\//i.test(avatar)) return res.status(400).json({ error: "Profile images must use a secure HTTPS URL." });
  run("UPDATE users SET display_name=?,avatar=? WHERE id=?", displayName, avatar || null, req.user.id);
  res.json({ user: publicUser(one("SELECT * FROM users WHERE id=?", req.user.id)) });
});
app.post("/api/notifications/:id/read", requireAuth, (req, res) => {
  run("UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE id=? AND user_id=?", Number(req.params.id), req.user.id);
  res.json({ ok: true });
});

app.post("/api/requests", requireAuth, (req, res) => {
  const title = clean(req.body.title, 100), game = clean(req.body.game, 40);
  const type = clean(req.body.transactionType, 60), buyer = clean(req.body.buyerUsername, 48);
  const seller = clean(req.body.sellerUsername, 48), description = clean(req.body.description, 1200);
  const contact = clean(req.body.contact, 120), notes = clean(req.body.notes, 1000);
  const amount = Number(req.body.amount);
  const fieldErrors = {};
  if (title.length < 4) fieldErrors.title = "Enter at least 4 characters.";
  if (!requestGames.includes(game)) fieldErrors.game = "Choose a listed game category.";
  if (type.length < 2) fieldErrors.transactionType = "Choose a transaction type.";
  if (buyer.length < 2) fieldErrors.buyerUsername = "Enter at least 2 characters.";
  if (seller.length < 2) fieldErrors.sellerUsername = "Enter at least 2 characters.";
  if (description.length < 10) fieldErrors.description = "Enter at least 10 characters.";
  if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) fieldErrors.amount = "Enter an amount greater than 0 and no more than 100,000.";
  if (contact.length < 3) fieldErrors.contact = "Enter at least 3 characters.";
  const preferredValue = req.body.preferredMiddleman;
  const preferred = preferredValue ? (validId(preferredValue) ? Number(preferredValue) : -1) : null;
  if (preferred === -1 || preferred && !one("SELECT id FROM users WHERE id=? AND role='middleman' AND status='active' AND is_demo=0", preferred)) {
    fieldErrors.preferredMiddleman = "Choose an available middleman or select No preference.";
  }
  if (Object.keys(fieldErrors).length) {
    return res.status(400).json({ error: "Please check the highlighted fields.", fieldErrors });
  }
  const publicId = `TG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
  const result = run("INSERT INTO requests(public_id,requester_id,title,game,transaction_type,buyer_username,seller_username,description,amount,preferred_middleman,contact,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
    publicId, req.user.id, title, game, type, buyer, seller, description, amount, preferred, contact, notes);
  notify(req.user.id, "Request received", `Your request ${publicId} is now pending staff review.`, "#dashboard");
  const admins = select("SELECT id FROM users WHERE role='admin' AND status='active'");
  admins.forEach(({ id }) => notify(id, "New middleman request", `${publicId} is ready for review.`, "#staff"));
  res.status(201).json({ request: one("SELECT * FROM requests WHERE id=?", result.lastInsertRowid) });
});
app.get("/api/requests/:id", requireAuth, (req, res) => {
  const request = one(`SELECT r.*,u.username requester_username,u.display_name requester_name,
    CASE WHEN m.is_demo=1 THEN NULL ELSE m.username END middleman_username
    FROM requests r JOIN users u ON u.id=r.requester_id LEFT JOIN users m ON m.id=r.assigned_middleman
    WHERE (r.id=? OR r.public_id=?) AND r.simulated=0 AND u.is_demo=0`,
  isNaN(Number(req.params.id)) ? -1 : Number(req.params.id), req.params.id);
  if (!request) return res.status(404).json({ error: "Request not found." });
  const availableToMiddleman = req.user.role === "middleman" && ["Pending", "Under Review"].includes(request.status) &&
    !request.assigned_middleman && (!request.preferred_middleman || request.preferred_middleman === req.user.id) &&
    !one("SELECT id FROM request_events WHERE request_id=? AND actor_id=? AND action='declined'", request.id, req.user.id);
  const conversation = one("SELECT id FROM conversations WHERE request_id=?", request.id);
  const isParticipant = conversation && isConversationParticipant(conversation.id, req.user.id);
  if (req.user.role !== "admin" && request.requester_id !== req.user.id &&
      !isParticipant && !availableToMiddleman) {
    return res.status(403).json({ error: "You don't have access to this request." });
  }
  const transaction = one("SELECT t.*,u.username middleman_username FROM transactions t LEFT JOIN users u ON u.id=t.middleman_id WHERE t.request_id=?", request.id);
  res.json({ request, transaction, conversation });
});
app.patch("/api/requests/:id/cancel", requireAuth, (req, res) => {
  const request = one("SELECT * FROM requests WHERE id=? AND simulated=0", Number(req.params.id));
  if (!request || request.requester_id !== req.user.id) return res.status(404).json({ error: "Request not found." });
  if (!["Pending", "Under Review"].includes(request.status)) return res.status(409).json({ error: "This request can no longer be cancelled from your dashboard." });
  atomic(() => {
    run("UPDATE requests SET status='Cancelled',updated_at=CURRENT_TIMESTAMP WHERE id=?", request.id);
    run("UPDATE transactions SET status='Cancelled' WHERE request_id=? AND status NOT IN ('Completed','Cancelled')", request.id);
  });
  notify(request.requester_id, "Request cancelled", `Request ${request.public_id} was cancelled.`, "#dashboard");
  res.json({ ok: true });
});
app.get("/api/middlemen", requireAuth, (req, res) => {
  res.json({ middlemen: select("SELECT id,username,display_name,avatar FROM users WHERE role='middleman' AND status='active' AND is_demo=0 ORDER BY username") });
});

function getConversation(conversationId) {
  return one(`SELECT c.*,r.public_id,r.title,r.game,r.transaction_type,r.amount,r.description,r.status request_status,
    r.requester_id,r.buyer_username,r.seller_username,r.simulated,t.status transaction_status,t.middleman_id,
    requester.username customer_username,requester.display_name customer_name,requester.avatar customer_avatar,
    CASE WHEN middleman.is_demo=1 THEN NULL ELSE middleman.username END middleman_username,
    CASE WHEN middleman.is_demo=1 THEN NULL ELSE middleman.display_name END middleman_name,
    CASE WHEN middleman.is_demo=1 THEN NULL ELSE middleman.avatar END middleman_avatar
    FROM conversations c JOIN requests r ON r.id=c.request_id
    LEFT JOIN transactions t ON t.id=c.transaction_id
    LEFT JOIN users requester ON requester.id=r.requester_id
    LEFT JOIN users middleman ON middleman.id=t.middleman_id
    WHERE c.id=? AND r.simulated=0 AND requester.is_demo=0`, conversationId);
}
function conversationParticipants(conversationId, includeRemoved = false) {
  return select(`SELECT cp.id,cp.user_id,cp.role,cp.added_by,cp.joined_at,cp.left_at,
    CASE WHEN u.is_demo=1 THEN 'legacy-account' ELSE u.username END username,
    CASE WHEN u.is_demo=1 THEN 'Inactive legacy account' ELSE u.display_name END display_name,
    CASE WHEN u.is_demo=1 THEN NULL ELSE u.avatar END avatar,
    CASE WHEN u.is_demo=1 THEN 'inactive' ELSE u.role END account_role,
    CASE WHEN added.is_demo=1 THEN 'legacy-account' ELSE added.username END added_by_username,u.is_demo,
    CASE WHEN u.is_demo=0 AND presence.last_seen_at>=datetime('now','-90 seconds') THEN 1 ELSE 0 END online
    FROM conversation_participants cp JOIN users u ON u.id=cp.user_id
    LEFT JOIN users added ON added.id=cp.added_by
    LEFT JOIN user_presence presence ON presence.user_id=u.id
    WHERE cp.conversation_id=? ${includeRemoved ? "" : "AND cp.left_at IS NULL"}
    ORDER BY cp.joined_at,cp.id`, conversationId);
}
function notifyConversationParticipants(conversationId, actorId, title, body) {
  for (const participant of conversationParticipants(conversationId)) {
    if (participant.user_id !== actorId) {
     notify(participant.user_id, title, body, `#conversation/${conversationId}`, "conversation", conversationId);
    }
  }
}
function isConversationParticipant(conversationId, userId) {
  return Boolean(one("SELECT id FROM conversation_participants WHERE conversation_id=? AND user_id=? AND left_at IS NULL", conversationId, userId));
}
function canAccessConversation(user, conversationId) {
  return user.role === "admin" || isConversationParticipant(conversationId, user.id);
}
function canManageConversationParticipants(user, conversation) {
  return user.role === "admin" || user.role === "middleman" && conversation.middleman_id === user.id;
}
function conversationUnreadCount(conversationId, userId) {
  return one(`SELECT COUNT(*) total FROM messages m
    WHERE m.conversation_id=? AND m.sender_id<>?
    AND NOT EXISTS(SELECT 1 FROM message_reads mr WHERE mr.message_id=m.id AND mr.user_id=?)`, conversationId, userId, userId).total;
}
function messagePayload(conversationId, userId) {
  return select(`SELECT m.id,m.transaction_id,m.conversation_id,m.sender_id,m.body,m.attachment_url,m.is_system,m.created_at,
    CASE WHEN u.is_demo=1 THEN 'legacy-account' ELSE u.username END sender_username,
    CASE WHEN u.is_demo=1 THEN 'Inactive legacy account' ELSE u.display_name END sender_name,
    CASE WHEN u.is_demo=1 THEN NULL ELSE u.avatar END sender_avatar,u.is_demo sender_is_legacy,
    EXISTS(SELECT 1 FROM message_reads mr WHERE mr.message_id=m.id AND mr.user_id=?) read_by_me,
    (SELECT COUNT(*) FROM message_reads mr WHERE mr.message_id=m.id AND mr.user_id<>m.sender_id) read_by_count
    FROM messages m JOIN users u ON u.id=m.sender_id
    WHERE m.conversation_id=? ORDER BY m.id DESC LIMIT 300`, userId, conversationId).reverse();
}
app.get("/api/conversations", requireAuth, (req, res) => {
  touchPresence(req.user.id);
  const conversations = req.user.role === "admin"
    ? select(`SELECT c.id,c.request_id,c.transaction_id,c.updated_at,r.public_id,r.title,r.game,r.status request_status,r.simulated,
        t.status transaction_status,t.middleman_id,
        CASE WHEN m.is_demo=1 THEN NULL ELSE m.username END middleman_username,
        CASE WHEN m.is_demo=1 THEN NULL ELSE m.display_name END middleman_name,
        CASE WHEN m.is_demo=1 THEN NULL ELSE m.avatar END middleman_avatar,
        requester.username customer_username,requester.display_name customer_name,requester.avatar customer_avatar,
        (SELECT body FROM messages WHERE conversation_id=c.id ORDER BY id DESC LIMIT 1) last_message,
        (SELECT created_at FROM messages WHERE conversation_id=c.id ORDER BY id DESC LIMIT 1) last_message_at
        FROM conversations c JOIN requests r ON r.id=c.request_id LEFT JOIN transactions t ON t.id=c.transaction_id
        LEFT JOIN users m ON m.id=t.middleman_id LEFT JOIN users requester ON requester.id=r.requester_id
        WHERE r.simulated=0 AND requester.is_demo=0 ORDER BY c.updated_at DESC`)
    : select(`SELECT c.id,c.request_id,c.transaction_id,c.updated_at,r.public_id,r.title,r.game,r.status request_status,r.simulated,
        t.status transaction_status,t.middleman_id,
        CASE WHEN m.is_demo=1 THEN NULL ELSE m.username END middleman_username,
        CASE WHEN m.is_demo=1 THEN NULL ELSE m.display_name END middleman_name,
        CASE WHEN m.is_demo=1 THEN NULL ELSE m.avatar END middleman_avatar,
        requester.username customer_username,requester.display_name customer_name,requester.avatar customer_avatar,
        (SELECT body FROM messages WHERE conversation_id=c.id ORDER BY id DESC LIMIT 1) last_message,
        (SELECT created_at FROM messages WHERE conversation_id=c.id ORDER BY id DESC LIMIT 1) last_message_at
        FROM conversations c JOIN requests r ON r.id=c.request_id LEFT JOIN transactions t ON t.id=c.transaction_id
        LEFT JOIN users m ON m.id=t.middleman_id LEFT JOIN users requester ON requester.id=r.requester_id
        WHERE r.simulated=0 AND requester.is_demo=0
        AND EXISTS(SELECT 1 FROM conversation_participants cp WHERE cp.conversation_id=c.id AND cp.user_id=? AND cp.left_at IS NULL)
        ORDER BY c.updated_at DESC`, req.user.id);
  res.json({ conversations: conversations.map((conversation) => ({
    ...conversation,
    unread_count: req.user.role === "admin" && !isConversationParticipant(conversation.id, req.user.id) ? 0 : conversationUnreadCount(conversation.id, req.user.id),
    participants: conversationParticipants(conversation.id)
  })) });
});
app.get("/api/conversations/:id", requireAuth, (req, res) => {
  const conversation = getConversation(Number(req.params.id));
  if (!conversation) return res.status(404).json({ error: "Conversation not found." });
  if (!canAccessConversation(req.user, conversation.id)) return res.status(403).json({ error: "You don't have access to this conversation." });
  touchPresence(req.user.id);
  if (isConversationParticipant(conversation.id, req.user.id)) {
    run(`INSERT OR IGNORE INTO message_reads(message_id,user_id)
      SELECT id,? FROM messages WHERE conversation_id=? AND sender_id<>?`, req.user.id, conversation.id, req.user.id);
    run("UPDATE notifications SET read_at=CURRENT_TIMESTAMP WHERE user_id=? AND conversation_id=? AND read_at IS NULL", req.user.id, conversation.id);
  }
  const participants = conversationParticipants(conversation.id, req.user.role === "admin");
  const events = req.user.role === "admin"
    ? select("SELECT e.*,u.username actor_username FROM request_events e LEFT JOIN users u ON u.id=e.actor_id WHERE e.request_id=? ORDER BY e.created_at,e.id", conversation.request_id)
    : [];
  res.json({
    conversation,
    participants,
    messages: messagePayload(conversation.id, req.user.id),
    unread_count: isConversationParticipant(conversation.id, req.user.id) ? conversationUnreadCount(conversation.id, req.user.id) : 0,
    can_manage_participants: canManageConversationParticipants(req.user, conversation),
    events
  });
});
app.post("/api/conversations/:id/messages", requireAuth, (req, res) => {
  const conversation = getConversation(Number(req.params.id));
  if (!conversation || !canAccessConversation(req.user, conversation.id) || !isConversationParticipant(conversation.id, req.user.id)) {
    return res.status(403).json({ error: "You don't have permission to message this conversation." });
  }
  const body = clean(req.body.body, 1200);
  const attachment = typeof req.body.attachment === "string" ? req.body.attachment : "";
  if (body.length < 1 && !attachment) return res.status(400).json({ error: "Write a message or attach an image." });
  if (attachment.length > 205 * 1024 || attachment && !/^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/]+=*$/i.test(attachment)) {
    return res.status(400).json({ error: "Attachments must be JPG, PNG or WebP images no larger than 150 KB." });
  }
  const result = run("INSERT INTO messages(transaction_id,conversation_id,sender_id,body,attachment_url) VALUES(?,?,?,?,?)",
    conversation.transaction_id, conversation.id, req.user.id, body, attachment || null);
  run("UPDATE conversations SET updated_at=CURRENT_TIMESTAMP WHERE id=?", conversation.id);
  for (const participant of conversationParticipants(conversation.id)) {
    if (participant.user_id !== req.user.id) {
      notify(participant.user_id, "New conversation message", `${req.user.display_name} sent a message in request ${conversation.public_id}.`,
        `#conversation/${conversation.id}`, "message", conversation.id);
    }
  }
  res.status(201).json({ message: one("SELECT * FROM messages WHERE id=?", result.lastInsertRowid) });
});
app.post("/api/conversations/:id/participants/search", requireAuth, requireRole("middleman", "admin"), (req, res) => {
  const conversation = getConversation(Number(req.params.id));
  if (!conversation || !canManageConversationParticipants(req.user, conversation)) {
    return res.status(403).json({ error: "Only the assigned middleman or an administrator can manage participants." });
  }
  const username = clean(req.body.username, 24).replace(/^@/, "");
  if (!/^[a-zA-Z0-9_.-]{3,24}$/.test(username)) return res.status(400).json({ error: "Enter a valid TradeGuard username." });
  const user = one("SELECT id,username,display_name,avatar,role,status FROM users WHERE username=? COLLATE NOCASE", username);
  if (!user || user.status !== "active" || user.role !== "user") return res.status(404).json({ error: "No eligible active user was found with that username." });
  if (isConversationParticipant(conversation.id, user.id)) return res.status(409).json({ error: "That user is already a participant." });
  res.json({ user: { id: user.id, username: user.username, display_name: user.display_name, avatar: user.avatar, role: user.role } });
});
app.post("/api/conversations/:id/participants", requireAuth, requireRole("middleman", "admin"), (req, res) => {
  const conversation = getConversation(Number(req.params.id));
  if (!conversation || !canManageConversationParticipants(req.user, conversation)) {
    return res.status(403).json({ error: "Only the assigned middleman or an administrator can add participants." });
  }
  const username = clean(req.body.username, 24).replace(/^@/, "");
  const user = one("SELECT id,username,display_name,role,status FROM users WHERE username=? COLLATE NOCASE", username);
  if (!user || user.role !== "user" || user.status !== "active") return res.status(404).json({ error: "No eligible active user was found with that username." });
  if (isConversationParticipant(conversation.id, user.id)) return res.status(409).json({ error: "That user is already a participant." });
  const systemBody = `${req.user.username} added ${user.username} to the conversation.`;
  const added = atomic(() => {
    if (isConversationParticipant(conversation.id, user.id)) return false;
    const formerParticipant = one("SELECT id FROM conversation_participants WHERE conversation_id=? AND user_id=?", conversation.id, user.id);
    if (formerParticipant) {
      run("UPDATE conversation_participants SET role='participant',added_by=?,joined_at=CURRENT_TIMESTAMP,left_at=NULL WHERE id=?",
        req.user.id, formerParticipant.id);
    } else {
      run("INSERT INTO conversation_participants(conversation_id,user_id,role,added_by) VALUES(?,?,?,?)",
        conversation.id, user.id, "participant", req.user.id);
    }
    run("INSERT INTO messages(transaction_id,conversation_id,sender_id,body,is_system) VALUES(?,?,?,?,1)",
      conversation.transaction_id, conversation.id, req.user.id, systemBody);
    run("UPDATE conversations SET updated_at=CURRENT_TIMESTAMP WHERE id=?", conversation.id);
    recordRequestEvent(conversation.request_id, req.user.id, "participant_added", conversation.request_status, conversation.request_status, user.username);
    return true;
  });
  if (!added) return res.status(409).json({ error: "That user is already a participant." });
  notify(user.id, "Added to a conversation", `You were added to request ${conversation.public_id}.`, `#conversation/${conversation.id}`, "conversation", conversation.id);
  for (const participant of conversationParticipants(conversation.id)) {
    if (participant.user_id !== user.id && participant.user_id !== req.user.id) {
      notify(participant.user_id, "Conversation participant added", `${req.user.username} added ${user.username} to request ${conversation.public_id}.`,
        `#conversation/${conversation.id}`, "conversation", conversation.id);
    }
  }
  if (req.user.role === "admin") logAdmin(req.user.id, `Added ${user.username} to conversation`, `conversation:${conversation.id}`);
  res.status(201).json({ ok: true, conversationId: conversation.id, user: { id: user.id, username: user.username, display_name: user.display_name } });
});
app.delete("/api/conversations/:id/participants/:userId", requireAuth, requireRole("admin"), (req, res) => {
  const conversation = getConversation(Number(req.params.id));
  const userId = Number(req.params.userId);
  const participant = conversation && one(`SELECT cp.*,u.username FROM conversation_participants cp JOIN users u ON u.id=cp.user_id
    WHERE cp.conversation_id=? AND cp.user_id=? AND cp.left_at IS NULL`, conversation.id, userId);
  if (!conversation || !participant) return res.status(404).json({ error: "Active conversation participant not found." });
  if (["customer", "middleman"].includes(participant.role) || userId === conversation.requester_id || userId === conversation.middleman_id) {
    return res.status(400).json({ error: "The requester and assigned middleman cannot be removed from their transaction conversation." });
  }
  atomic(() => {
    run("UPDATE conversation_participants SET left_at=CURRENT_TIMESTAMP WHERE id=?", participant.id);
    run("INSERT INTO messages(transaction_id,conversation_id,sender_id,body,is_system) VALUES(?,?,?,?,1)",
      conversation.transaction_id, conversation.id, req.user.id, `${participant.username} was removed from the conversation by an administrator.`);
    run("UPDATE conversations SET updated_at=CURRENT_TIMESTAMP WHERE id=?", conversation.id);
    recordRequestEvent(conversation.request_id, req.user.id, "participant_removed", conversation.request_status, conversation.request_status, participant.username);
  });
  notify(userId, "Conversation access removed", `Your access to request ${conversation.public_id} was removed by an administrator.`, "#inbox", "conversation", conversation.id);
  logAdmin(req.user.id, `Removed ${participant.username} from conversation`, `conversation:${conversation.id}`);
  res.json({ ok: true });
});
app.get("/api/admin/conversations", requireAuth, requireRole("admin"), (req, res) => {
  res.json({ conversations: select(`SELECT c.id FROM conversations c JOIN requests r ON r.id=c.request_id
    JOIN users u ON u.id=r.requester_id WHERE r.simulated=0 AND u.is_demo=0 ORDER BY c.updated_at DESC`).map(({ id }) => {
    const conversation = getConversation(id);
    return { ...conversation, participants: conversationParticipants(id, true), unread_count: 0 };
  }) });
});

function staffCanAccessTransaction(user, transaction) {
  const conversation = one("SELECT id FROM conversations WHERE transaction_id=?", transaction.id);
  return Boolean(conversation && canAccessConversation(user, conversation.id));
}
app.get("/api/transactions/:id", requireAuth, (req, res) => {
  const transaction = one(`SELECT t.*,r.public_id,r.title,r.game,r.amount,r.requester_id,r.buyer_username,r.seller_username,
    r.description,r.contact,r.notes,r.simulated,CASE WHEN u.is_demo=1 THEN NULL ELSE u.username END middleman_username,
    CASE WHEN seller.is_demo=1 THEN NULL ELSE seller.id END seller_user_id FROM transactions t JOIN requests r ON r.id=t.request_id
    LEFT JOIN users u ON u.id=t.middleman_id LEFT JOIN users seller ON seller.username=r.seller_username COLLATE NOCASE
    WHERE t.id=? AND r.simulated=0`, Number(req.params.id));
  if (!transaction) return res.status(404).json({ error: "Transaction not found." });
  if (!staffCanAccessTransaction(req.user, transaction)) return res.status(403).json({ error: "You don't have access to this transaction." });
  const conversation = one("SELECT * FROM conversations WHERE transaction_id=?", transaction.id);
  const messages = select("SELECT m.*,u.username sender_username,u.display_name sender_name,u.avatar sender_avatar FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.transaction_id=? ORDER BY m.created_at", transaction.id);
  const reviews = select("SELECT * FROM reviews WHERE transaction_id=? AND reviewer_id=?", transaction.id, req.user.id);
  res.json({ transaction, conversation, messages, reviews });
});
app.post("/api/transactions/:id/messages", requireAuth, (req, res) => {
  const transaction = one("SELECT t.*,r.requester_id,r.buyer_username,r.seller_username,r.simulated,seller.id seller_id FROM transactions t JOIN requests r ON r.id=t.request_id LEFT JOIN users seller ON seller.username=r.seller_username COLLATE NOCASE WHERE t.id=? AND r.simulated=0", Number(req.params.id));
  const conversation = transaction && one("SELECT * FROM conversations WHERE transaction_id=?", transaction.id);
  if (!transaction || !conversation || transaction.simulated || !staffCanAccessTransaction(req.user, transaction) || !isConversationParticipant(conversation.id, req.user.id)) {
    return res.status(403).json({ error: "You don't have access to this transaction conversation." });
  }
  const body = clean(req.body.body, 1200);
  if (body.length < 1) return res.status(400).json({ error: "Message cannot be empty." });
  const result = run("INSERT INTO messages(transaction_id,conversation_id,sender_id,body) VALUES(?,?,?,?)", transaction.id, conversation.id, req.user.id, body);
  run("UPDATE conversations SET updated_at=CURRENT_TIMESTAMP WHERE id=?", conversation.id);
  for (const participant of conversationParticipants(conversation.id)) {
    if (participant.user_id !== req.user.id) {
      notify(participant.user_id, "New conversation message", `${req.user.display_name} sent a message in request ${conversation.request_id}.`,
        `#conversation/${conversation.id}`, "message", conversation.id);
    }
  }
  res.status(201).json({ message: one("SELECT m.*,u.username sender_username,u.display_name sender_name FROM messages m JOIN users u ON u.id=m.sender_id WHERE m.id=?", result.lastInsertRowid) });
});
app.post("/api/transactions/:id/reviews", requireAuth, (req, res) => {
  const transaction = one("SELECT t.*,r.requester_id,r.public_id,r.buyer_username,r.seller_username,r.simulated,CASE WHEN seller.is_demo=1 THEN NULL ELSE seller.id END seller_user_id FROM transactions t JOIN requests r ON r.id=t.request_id LEFT JOIN users seller ON seller.username=r.seller_username COLLATE NOCASE WHERE t.id=?", Number(req.params.id));
  const isParticipant = transaction && (transaction.requester_id === req.user.id || req.user.username.toLowerCase() === transaction.buyer_username.toLowerCase() || req.user.username.toLowerCase() === transaction.seller_username.toLowerCase());
  if (!transaction || transaction.simulated || transaction.status !== "Completed" || !isParticipant) return res.status(403).json({ error: "Only a participant in a completed, verified transaction can leave a review." });
  const rating = Number(req.body.rating);
  const body = clean(req.body.body, 1000);
  const revieweeId = Number(req.body.revieweeId);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || body.length < 5 ||
      ![transaction.middleman_id, transaction.seller_user_id].includes(revieweeId) || revieweeId === req.user.id ||
      !one("SELECT id FROM users WHERE id=? AND status='active' AND is_demo=0", revieweeId)) {
    return res.status(400).json({ error: "Provide a 1–5 star rating and feedback for the transaction's middleman or registered seller." });
  }
  const image = typeof req.body.image === "string" ? req.body.image : "";
  if (image.length > 205 * 1024) return res.status(400).json({ error: "Review images must be no larger than 150 KB." });
  if (image && !/^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/]+=*$/i.test(image)) return res.status(400).json({ error: "Review image must be an uploaded JPG, PNG or WebP file." });
  try {
    const result = run("INSERT INTO reviews(transaction_id,reviewer_id,reviewee_id,rating,body,image) VALUES(?,?,?,?,?,?)", transaction.id, req.user.id, revieweeId, rating, body, image || null);
    notify(revieweeId, "New verified review", `A review was posted for transaction ${transaction.public_id}.`, "#reviews");
    res.status(201).json({ review: one("SELECT * FROM reviews WHERE id=?", result.lastInsertRowid) });
  } catch (error) {
    if (String(error.message).includes("UNIQUE")) return res.status(409).json({ error: "You have already reviewed this transaction." });
    throw error;
  }
});
app.patch("/api/reviews/:id", requireAuth, (req, res) => {
  const review = one(`SELECT r.* FROM reviews r JOIN transactions t ON t.id=r.transaction_id
    JOIN requests req ON req.id=t.request_id WHERE r.id=? AND r.reviewer_id=? AND req.simulated=0`, Number(req.params.id), req.user.id);
  if (!review) return res.status(404).json({ error: "Review not found." });
  const rating = Number(req.body.rating), body = clean(req.body.body, 1000);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || body.length < 5) return res.status(400).json({ error: "Provide a 1–5 star rating and at least 5 characters of feedback." });
  run("UPDATE reviews SET rating=?,body=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", rating, body, review.id);
  res.json({ ok: true });
});
app.patch("/api/reviews/:id/response", requireAuth, (req, res) => {
  const review = one(`SELECT r.id,r.reviewee_id,r.reviewer_id FROM reviews r
    JOIN transactions t ON t.id=r.transaction_id JOIN requests req ON req.id=t.request_id
    JOIN users reviewee ON reviewee.id=r.reviewee_id
    JOIN users reviewer ON reviewer.id=r.reviewer_id AND reviewer.is_demo=0
    WHERE r.id=? AND r.status='visible' AND t.status='Completed' AND req.simulated=0 AND reviewee.is_demo=0`,
  Number(req.params.id));
  if (!review || review.reviewee_id !== req.user.id) return res.status(404).json({ error: "Review not found for your account." });
  const response = clean(req.body.response, 1000);
  if (response.length < 5) return res.status(400).json({ error: "Enter a response with at least 5 characters." });
  run("UPDATE reviews SET seller_response=?,seller_response_at=CURRENT_TIMESTAMP WHERE id=?", response, review.id);
  notify(review.reviewer_id, "A response was added to your review", "The reviewed account replied to your feedback.", "#reviews", "review");
  res.json({ ok: true, response });
});
app.delete("/api/reviews/:id", requireAuth, (req, res) => {
  const result = run(`DELETE FROM reviews WHERE id=? AND reviewer_id=? AND transaction_id IN
    (SELECT t.id FROM transactions t JOIN requests req ON req.id=t.request_id WHERE req.simulated=0)`, Number(req.params.id), req.user.id);
  if (!result.changes) return res.status(404).json({ error: "Review not found." });
  res.json({ ok: true });
});

app.get("/api/staff/requests", requireAuth, requireRole("middleman", "admin"), (req, res) => {
  const requests = req.user.role === "admin"
    ? select("SELECT r.*,u.username requester_username FROM requests r JOIN users u ON u.id=r.requester_id WHERE r.simulated=0 AND u.is_demo=0 ORDER BY r.created_at DESC")
    : select(`SELECT r.*,u.username requester_username FROM requests r JOIN users u ON u.id=r.requester_id
      WHERE ((r.status IN ('Pending','Under Review') AND (r.preferred_middleman IS NULL OR r.preferred_middleman=?)
        AND NOT EXISTS(SELECT 1 FROM request_events e WHERE e.request_id=r.id AND e.actor_id=? AND e.action='declined'))
        OR r.assigned_middleman=?
        OR (r.status='Rejected' AND EXISTS(SELECT 1 FROM request_events e WHERE e.request_id=r.id AND e.actor_id=? AND e.action='declined')))
        AND r.simulated=0 AND u.is_demo=0
      ORDER BY r.created_at DESC`, req.user.id, req.user.id, req.user.id, req.user.id);
  res.json({ requests });
});
app.patch("/api/staff/requests/:id", requireAuth, requireRole("middleman", "admin"), (req, res) => {
  const request = one("SELECT * FROM requests WHERE id=?", Number(req.params.id));
  if (!request || request.simulated || one("SELECT id FROM users WHERE id=? AND is_demo=1", request.requester_id)) {
    return res.status(404).json({ error: "Request not found." });
  }
  const action = clean(req.body.action, 20);
  if (req.user.role === "middleman") {
    if (action === "accept") {
      if (request.status !== "Pending" || request.assigned_middleman || request.preferred_middleman && request.preferred_middleman !== req.user.id) {
        return res.status(409).json({ error: "This request is no longer available to you." });
      }
      const accepted = atomic(() => {
        const update = run(`UPDATE requests SET status='Accepted',assigned_middleman=?,updated_at=CURRENT_TIMESTAMP
          WHERE id=? AND status='Pending' AND assigned_middleman IS NULL AND (preferred_middleman IS NULL OR preferred_middleman=?)`,
          req.user.id, request.id, req.user.id);
        if (!update.changes) return null;
        let transaction = one("SELECT * FROM transactions WHERE request_id=?", request.id);
        if (transaction) {
          run("UPDATE transactions SET middleman_id=?,status='Middleman Assigned' WHERE id=?", req.user.id, transaction.id);
          transaction = one("SELECT * FROM transactions WHERE id=?", transaction.id);
        } else {
          const transactionId = run("INSERT INTO transactions(request_id,middleman_id,status) VALUES(?,?,?)", request.id, req.user.id, "Middleman Assigned").lastInsertRowid;
          transaction = one("SELECT * FROM transactions WHERE id=?", transactionId);
        }
        const updatedRequest = one("SELECT * FROM requests WHERE id=?", request.id);
        const conversation = ensureConversation(transaction, updatedRequest);
        activateConversationParticipant(conversation.id, req.user.id, "middleman", req.user.id);
        recordRequestEvent(request.id, req.user.id, "accepted", request.status, "Accepted", `conversation:${conversation.id}`);
        return { transaction, conversation, request: updatedRequest };
      });
      if (!accepted) return res.status(409).json({ error: "Another middleman has already accepted this request." });
      notifyConversationParticipants(accepted.conversation.id, req.user.id, "Middleman accepted your request",
        `${req.user.display_name} accepted request ${request.public_id}.`);
      return res.json(accepted);
    } else if (action === "decline") {
      if (request.status !== "Pending" || request.assigned_middleman || request.preferred_middleman && request.preferred_middleman !== req.user.id) {
        return res.status(409).json({ error: "This request is no longer available to you." });
      }
      const nextStatus = request.preferred_middleman ? "Rejected" : "Pending";
      const declined = atomic(() => {
        const update = run(`UPDATE requests SET status=?,updated_at=CURRENT_TIMESTAMP
          WHERE id=? AND status='Pending' AND assigned_middleman IS NULL AND (preferred_middleman IS NULL OR preferred_middleman=?)`,
          nextStatus, request.id, req.user.id);
        if (!update.changes) return false;
        recordRequestEvent(request.id, req.user.id, "declined", request.status, nextStatus, "");
        return true;
      });
      if (!declined) return res.status(409).json({ error: "Another middleman has already updated this request." });
      notify(request.requester_id, "Request update",
        request.preferred_middleman
          ? `${req.user.display_name} declined your request. Please submit another request if you still need assistance.`
          : `${req.user.display_name} declined this request; it remains available to other middlemen.`,
        "#dashboard", "request_declined");
      return res.json({ request: one("SELECT * FROM requests WHERE id=?", request.id) });
    } else if (action === "status") {
      const transaction = one("SELECT * FROM transactions WHERE request_id=? AND middleman_id=?", request.id, req.user.id);
      const status = clean(req.body.status, 32);
      const allowed = ["In Progress", "Completed", "Cancelled"];
      if (!transaction || !allowed.includes(status) || ["Completed", "Cancelled"].includes(transaction.status)) return res.status(400).json({ error: "That transaction status is not available." });
      atomic(() => {
        run("UPDATE transactions SET status=?,completed_at=CASE WHEN ?='Completed' THEN CURRENT_TIMESTAMP ELSE completed_at END WHERE id=?", status, status, transaction.id);
        run("UPDATE requests SET status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", status, request.id);
        recordRequestEvent(request.id, req.user.id, "status_updated", request.status, status, "");
      });
      const conversation = one("SELECT id FROM conversations WHERE transaction_id=?", transaction.id);
      if (conversation) notifyConversationParticipants(conversation.id, req.user.id, "Transaction status updated", `Request ${request.public_id} is now ${status}.`);
    } else return res.status(400).json({ error: "Unknown request action." });
  } else {
    if (action !== "update") return res.status(400).json({ error: "Unknown request action." });
    const status = clean(req.body.status, 32);
    const middlemanId = req.body.middlemanId === null || req.body.middlemanId === "" ? null : Number(req.body.middlemanId);
    const allStatuses = ["Pending", "Under Review", "Accepted", "Middleman Assigned", "In Progress", "Completed", "Cancelled", "Rejected"];
    if (!allStatuses.includes(status) || middlemanId && !one("SELECT id FROM users WHERE id=? AND role='middleman' AND status='active' AND is_demo=0", middlemanId)) return res.status(400).json({ error: "Choose a valid status and middleman." });
    const updatedStatus = middlemanId && ["Pending", "Under Review"].includes(status) ? "Middleman Assigned" : status;
    let transaction = one("SELECT * FROM transactions WHERE request_id=?", request.id);
    if (["Accepted", "Middleman Assigned", "In Progress", "Completed"].includes(updatedStatus) && !middlemanId) {
      return res.status(400).json({ error: "Assign an active middleman before setting this status." });
    }
    const transactionStatus = updatedStatus === "Accepted" ? "Middleman Assigned" : updatedStatus;
    atomic(() => {
      run("UPDATE requests SET status=?,assigned_middleman=?,updated_at=CURRENT_TIMESTAMP WHERE id=?", updatedStatus, middlemanId, request.id);
      if (transaction?.middleman_id && transaction.middleman_id !== middlemanId) {
        const conversation = one("SELECT id FROM conversations WHERE transaction_id=?", transaction.id);
        if (conversation) run("UPDATE conversation_participants SET left_at=CURRENT_TIMESTAMP WHERE conversation_id=? AND user_id=? AND left_at IS NULL", conversation.id, transaction.middleman_id);
      }
      if (middlemanId) {
        if (transaction) run("UPDATE transactions SET middleman_id=?,status=?,completed_at=CASE WHEN ?='Completed' THEN CURRENT_TIMESTAMP ELSE completed_at END WHERE id=?", middlemanId, transactionStatus, transactionStatus, transaction.id);
        else run("INSERT INTO transactions(request_id,middleman_id,status,completed_at) VALUES(?,?,?,CASE WHEN ?='Completed' THEN CURRENT_TIMESTAMP ELSE NULL END)", request.id, middlemanId, transactionStatus, transactionStatus);
        transaction = one("SELECT * FROM transactions WHERE request_id=?", request.id);
        const updatedRequest = one("SELECT * FROM requests WHERE id=?", request.id);
        const conversation = ensureConversation(transaction, updatedRequest);
        activateConversationParticipant(conversation.id, middlemanId, "middleman", req.user.id);
      } else if (transaction) run("UPDATE transactions SET middleman_id=NULL,status=?,completed_at=CASE WHEN ?='Completed' THEN CURRENT_TIMESTAMP ELSE completed_at END WHERE id=?", updatedStatus, updatedStatus, transaction.id);
      recordRequestEvent(request.id, req.user.id, "admin_updated", request.status, updatedStatus, `middleman:${middlemanId || "unassigned"}`);
    });
    const conversation = transaction && one("SELECT id FROM conversations WHERE transaction_id=?", transaction.id);
    if (conversation) {
      notifyConversationParticipants(conversation.id, req.user.id, "Request updated", `An administrator changed request ${request.public_id} to ${updatedStatus}.`);
    } else {
      notify(request.requester_id, "Request updated", `An administrator changed request ${request.public_id} to ${updatedStatus}.`, "#dashboard", "request_status");
    }
    logAdmin(req.user.id, `Updated request to ${updatedStatus}`, request.public_id);
  }
  res.json({ request: one("SELECT * FROM requests WHERE id=?", request.id) });
});
app.get("/api/staff/overview", requireAuth, requireRole("middleman", "admin"), (req, res) => {
  const myTransactions = select("SELECT t.*,r.public_id,r.title,r.game,r.amount,r.requester_id,r.buyer_username,r.seller_username,r.simulated FROM transactions t JOIN requests r ON r.id=t.request_id WHERE t.middleman_id=? AND r.simulated=0 ORDER BY t.created_at DESC", req.user.id);
  const reviews = select("SELECT r.*,u.username reviewer_name,req.simulated,1 AS verified_transaction FROM reviews r JOIN users u ON u.id=r.reviewer_id JOIN transactions t ON t.id=r.transaction_id JOIN requests req ON req.id=t.request_id WHERE r.reviewee_id=? AND r.status='visible' AND t.status='Completed' AND req.simulated=0 AND u.is_demo=0 ORDER BY r.created_at DESC", req.user.id);
  const rating = one("SELECT ROUND(AVG(r.rating),1) rating,COUNT(*) review_count FROM reviews r JOIN transactions t ON t.id=r.transaction_id JOIN requests req ON req.id=t.request_id JOIN users reviewer ON reviewer.id=r.reviewer_id WHERE r.reviewee_id=? AND r.status='visible' AND t.status='Completed' AND req.simulated=0 AND reviewer.is_demo=0", req.user.id);
  const requests = req.user.role === "admin"
    ? select("SELECT r.*,u.username requester_username FROM requests r JOIN users u ON u.id=r.requester_id WHERE r.simulated=0 AND u.is_demo=0 ORDER BY r.created_at DESC")
    : select(`SELECT r.*,u.username requester_username FROM requests r JOIN users u ON u.id=r.requester_id
      WHERE ((r.status IN ('Pending','Under Review') AND (r.preferred_middleman IS NULL OR r.preferred_middleman=?)
        AND NOT EXISTS(SELECT 1 FROM request_events e WHERE e.request_id=r.id AND e.actor_id=? AND e.action='declined'))
        OR r.assigned_middleman=?
        OR (r.status='Rejected' AND EXISTS(SELECT 1 FROM request_events e WHERE e.request_id=r.id AND e.actor_id=? AND e.action='declined')))
        AND r.simulated=0 AND u.is_demo=0
      ORDER BY r.created_at DESC`, req.user.id, req.user.id, req.user.id, req.user.id);
  res.json({ user: publicUser(req.user), requests, transactions: myTransactions, reviews, rating });
});

app.get("/api/admin/overview", requireAuth, requireRole("admin"), (req, res) => {
  const stats = {
    users: one("SELECT COUNT(*) total FROM users WHERE role='user' AND is_demo=0").total,
    middlemen: one("SELECT COUNT(*) total FROM users WHERE role='middleman' AND is_demo=0").total,
    pending: one("SELECT COUNT(*) total FROM requests WHERE status IN ('Pending','Under Review') AND simulated=0").total,
    active: one("SELECT COUNT(*) total FROM transactions t JOIN requests r ON r.id=t.request_id WHERE t.status IN ('Middleman Assigned','In Progress') AND r.simulated=0").total,
    completed: one("SELECT COUNT(*) total FROM transactions t JOIN requests r ON r.id=t.request_id WHERE t.status='Completed' AND r.simulated=0").total,
    cancelled: one("SELECT COUNT(*) total FROM transactions t JOIN requests r ON r.id=t.request_id WHERE t.status='Cancelled' AND r.simulated=0").total,
    listings: one("SELECT COUNT(*) total FROM listings l JOIN users u ON u.id=l.seller_id WHERE l.status='active' AND u.is_demo=0").total,
    reports: one("SELECT COUNT(*) total FROM reports WHERE status='open'").total,
  };
  const activity = select("SELECT a.*,u.username admin_username FROM admin_logs a JOIN users u ON u.id=a.admin_id WHERE u.is_demo=0 ORDER BY a.created_at DESC LIMIT 12");
  res.json({ stats, activity });
});
app.get("/api/admin/users", requireAuth, requireRole("admin"), (req, res) => {
  res.json({ users: select("SELECT id,email,username,display_name,role,status,is_demo,created_at FROM users WHERE is_demo=0 ORDER BY created_at DESC") });
});
app.patch("/api/admin/users/:id", requireAuth, requireRole("admin"), (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.id) return res.status(400).json({ error: "You can't change your own account status or role here." });
  const user = one("SELECT * FROM users WHERE id=?", id);
  if (!user || user.is_demo) return res.status(404).json({ error: "User not found." });
  const role = req.body.role;
  const status = req.body.status;
  if (role && !["user", "middleman", "admin"].includes(role) || status && !["active", "suspended", "banned"].includes(status)) return res.status(400).json({ error: "Invalid role or account status." });
  run("UPDATE users SET role=COALESCE(?,role),status=COALESCE(?,status) WHERE id=?", role || null, status || null, id);
  logAdmin(req.user.id, `Updated ${user.username} (${role || user.role}, ${status || user.status})`, `user:${id}`);
  res.json({ ok: true });
});
app.get("/api/admin/listings", requireAuth, requireRole("admin"), (req, res) => res.json({ listings: select(`SELECT l.*,u.username seller_username FROM listings l
  JOIN users u ON u.id=l.seller_id WHERE u.is_demo=0 ORDER BY l.created_at DESC`) }));
app.get("/api/admin/reviews", requireAuth, requireRole("admin"), (req, res) => res.json({ reviews: select(`SELECT r.*,reviewer.username reviewer_name,reviewee.username reviewee_name,req.public_id request_id,req.simulated,
  CASE WHEN t.status='Completed' AND req.simulated=0 AND reviewer.is_demo=0 AND reviewee.is_demo=0 THEN 1 ELSE 0 END verified_transaction
  FROM reviews r JOIN users reviewer ON reviewer.id=r.reviewer_id JOIN users reviewee ON reviewee.id=r.reviewee_id
  JOIN transactions t ON t.id=r.transaction_id JOIN requests req ON req.id=t.request_id
  WHERE reviewer.is_demo=0 AND reviewee.is_demo=0 AND req.simulated=0 ORDER BY r.created_at DESC`) }));
app.get("/api/admin/transactions", requireAuth, requireRole("admin"), (req, res) => res.json({ transactions: select("SELECT t.*,r.public_id,r.title,r.game,r.amount,r.requester_id,r.buyer_username,r.seller_username,r.simulated,CASE WHEN m.is_demo=1 THEN NULL ELSE m.username END middleman_username FROM transactions t JOIN requests r ON r.id=t.request_id LEFT JOIN users m ON m.id=t.middleman_id WHERE r.simulated=0 ORDER BY t.created_at DESC") }));
app.patch("/api/admin/listings/:id", requireAuth, requireRole("admin"), (req, res) => {
  const status = clean(req.body.status, 16);
  if (!["active", "paused", "removed"].includes(status)) return res.status(400).json({ error: "Invalid listing status." });
  const listing = one(`SELECT l.id FROM listings l JOIN users u ON u.id=l.seller_id
    WHERE l.id=? AND u.is_demo=0`, Number(req.params.id));
  if (!listing) return res.status(404).json({ error: "Listing not found." });
  run("UPDATE listings SET status=? WHERE id=?", status, listing.id);
  logAdmin(req.user.id, `Set listing ${req.params.id} to ${status}`, `listing:${req.params.id}`);
  res.json({ ok: true });
});
app.post("/api/admin/categories", requireAuth, requireRole("admin"), (req, res) => {
  const name = clean(req.body.name, 40);
  if (name.length < 2) return res.status(400).json({ error: "Category name must contain at least 2 characters." });
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  try {
    run("INSERT INTO categories(name,slug) VALUES(?,?)", name, slug);
  } catch (error) {
    if (String(error.message).includes("UNIQUE")) return res.status(409).json({ error: "That category already exists." });
    throw error;
  }
  marketplaceCategories = select("SELECT name FROM categories ORDER BY name").map(({ name: categoryName }) => categoryName);
  logAdmin(req.user.id, `Added category ${name}`, "categories");
  res.status(201).json({ ok: true });
});
app.delete("/api/admin/categories/:id", requireAuth, requireRole("admin"), (req, res) => {
  const category = one("SELECT * FROM categories WHERE id=?", Number(req.params.id));
  if (!category) return res.status(404).json({ error: "Category not found." });
  if (marketplaceCategories.length <= 1) return res.status(400).json({ error: "At least one game category must remain." });
  run("DELETE FROM categories WHERE id=?", category.id);
  marketplaceCategories = select("SELECT name FROM categories ORDER BY name").map(({ name }) => name);
  logAdmin(req.user.id, `Removed category ${category.name}`, "categories");
  res.json({ ok: true });
});
app.get("/api/admin/reports", requireAuth, requireRole("admin"), (req, res) => res.json({ reports: select(`SELECT r.*,u.username reporter_username,m.conversation_id
  FROM reports r JOIN users u ON u.id=r.reporter_id
  LEFT JOIN messages m ON r.target_type='message' AND m.id=r.target_id
  WHERE u.is_demo=0 ORDER BY r.created_at DESC`) }));
app.patch("/api/admin/reports/:id", requireAuth, requireRole("admin"), (req, res) => {
  const status = clean(req.body.status, 16);
  if (!["reviewed", "dismissed"].includes(status)) return res.status(400).json({ error: "Invalid report status." });
  run("UPDATE reports SET status=? WHERE id=?", status, Number(req.params.id));
  logAdmin(req.user.id, `Marked report ${req.params.id} ${status}`, `report:${req.params.id}`);
  res.json({ ok: true });
});
app.patch("/api/admin/reviews/:id", requireAuth, requireRole("admin"), (req, res) => {
  const status = clean(req.body.status, 16);
  if (!["visible", "hidden", "removed"].includes(status)) return res.status(400).json({ error: "Invalid review status." });
  const review = one(`SELECT r.id FROM reviews r JOIN users reviewer ON reviewer.id=r.reviewer_id
    JOIN users reviewee ON reviewee.id=r.reviewee_id JOIN transactions t ON t.id=r.transaction_id
    JOIN requests req ON req.id=t.request_id
    WHERE r.id=? AND reviewer.is_demo=0 AND reviewee.is_demo=0 AND req.simulated=0`, Number(req.params.id));
  if (!review) return res.status(404).json({ error: "Review not found." });
  run("UPDATE reviews SET status=? WHERE id=?", status, review.id);
  logAdmin(req.user.id, `Moderated review ${req.params.id}: ${status}`, `review:${req.params.id}`);
  res.json({ ok: true });
});
app.get("/api/admin/settings", requireAuth, requireRole("admin"), (req, res) => res.json({ settings: select("SELECT key,value FROM settings") }));
app.patch("/api/admin/settings", requireAuth, requireRole("admin"), (req, res) => {
  const name = clean(req.body.platformName, 60);
  if (name.length < 2) return res.status(400).json({ error: "Platform name must be at least 2 characters." });
  run("INSERT INTO settings(key,value) VALUES('platform_name',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", name);
  logAdmin(req.user.id, "Updated platform settings", "settings");
  res.json({ ok: true, platformName: name });
});
app.get("/api/admin/applications", requireAuth, requireRole("admin"), (req, res) => res.json({ applications: select("SELECT a.*,u.username,u.email FROM applications a JOIN users u ON u.id=a.user_id WHERE u.is_demo=0 ORDER BY a.created_at DESC") }));
app.post("/api/middleman-applications", requireAuth, (req, res) => {
  if (req.user.role !== "user") return res.status(400).json({ error: "Only standard users can apply." });
  const experience = clean(req.body.experience, 1200);
  if (experience.length < 30) return res.status(400).json({ error: "Please share at least 30 characters about your experience." });
  if (one("SELECT id FROM applications WHERE user_id=? AND status='pending'", req.user.id)) return res.status(409).json({ error: "You already have a pending application." });
  const result = run("INSERT INTO applications(user_id,experience) VALUES(?,?)", req.user.id, experience);
  select("SELECT id FROM users WHERE role='admin'").forEach(({ id }) => notify(id, "Middleman application", `${req.user.username} applied to become a middleman.`, "#staff"));
  res.status(201).json({ applicationId: result.lastInsertRowid });
});
app.patch("/api/admin/applications/:id", requireAuth, requireRole("admin"), (req, res) => {
  const status = clean(req.body.status, 16);
  const application = one("SELECT * FROM applications WHERE id=?", Number(req.params.id));
  if (!application || !["approved", "rejected"].includes(status)) return res.status(400).json({ error: "Application or decision is invalid." });
  atomic(() => {
    run("UPDATE applications SET status=? WHERE id=?", status, application.id);
    if (status === "approved") run("UPDATE users SET role='middleman' WHERE id=?", application.user_id);
  });
  notify(application.user_id, "Application reviewed", `Your middleman application was ${status}.`);
  logAdmin(req.user.id, `${status} middleman application ${application.id}`, `user:${application.user_id}`);
  res.json({ ok: true });
});

app.use("/api", (error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});
app.use("/api", (req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});
app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next();
  res.sendFile(path.join(__dirname, "public", "index.html"));
});
if (require.main === module) {
  app.listen(port, () => {
    console.log(`TradeGuard is running at http://localhost:${port}`);
    console.log("Seller listings are community-created; TradeGuard does not process payments.");
  });
}

module.exports = app;
