const assert = require("node:assert/strict");
const { spawn, spawnSync } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs/promises");
const { DatabaseSync } = require("node:sqlite");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

async function availablePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => listener.listen(0, "127.0.0.1", resolve).once("error", reject));
  const { port } = listener.address();
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

class ApiClient {
  cookie = "";
  csrf = "";
  constructor(baseUrl) { this.baseUrl = baseUrl; }
  async call(route, method = "GET", body, extraHeaders = {}) {
    const headers = { ...extraHeaders };
    if (this.cookie) headers.cookie = this.cookie;
    if (method !== "GET") headers["x-csrf-token"] = this.csrf;
    if (body !== undefined) {
      headers["content-type"] = "application/json";
    }
    const response = await fetch(`${this.baseUrl}/api${route}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const cookies = response.headers.getSetCookie?.() || [response.headers.get("set-cookie")].filter(Boolean);
    if (cookies.length) this.cookie = cookies.map((cookie) => cookie.split(";")[0]).join("; ");
    return { status: response.status, data: await response.json() };
  }
  async register(email, username, displayName = username) {
    const bootstrap = await this.call("/bootstrap");
    this.csrf = bootstrap.data.csrfToken;
    const result = await this.call("/auth/register", "POST", {
      email, username, displayName, password: "A-strong-password-123"
    });
    assert.equal(result.status, 201);
    this.csrf = result.data.csrfToken;
    return result.data.user;
  }
  async login(email, password = "A-strong-password-123") {
    const bootstrap = await this.call("/bootstrap");
    this.csrf = bootstrap.data.csrfToken;
    const result = await this.call("/auth/login", "POST", { email, password });
    assert.equal(result.status, 200);
    this.csrf = result.data.csrfToken;
    return result.data.user;
  }
}

test("TradeGuard supports organic listings, seller inquiries and verified middleman transactions", async () => {
  const dataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "tradeguard-test-"));
  const seedEnvironment = {
    ...process.env,
    TRADEGUARD_DATA_DIR: dataDirectory,
    TRADEGUARD_PUBLIC_DIR: path.join(dataDirectory, "public")
  };
  const seed = spawnSync(process.execPath, [path.join(__dirname, "..", "scripts", "seed-demo-content.js")], {
    env: seedEnvironment,
    encoding: "utf8"
  });
  assert.equal(seed.status, 0, `Demo seed failed: ${seed.stderr}`);
  const preservationCheck = new DatabaseSync(path.join(dataDirectory, "tradeguard.sqlite"));
  preservationCheck.prepare("UPDATE demo_listings SET image=?,created_at=? WHERE public_id=?")
    .run("/existing-catalog-artwork.svg", "2020-01-02 03:04:05", "DEMO-LISTING-000001");
  preservationCheck.prepare("UPDATE demo_reviews SET created_at=? WHERE public_id=?")
    .run("2020-02-03 04:05:06", "DEMO-REVIEW-000001");
  preservationCheck.close();
  const seedAgain = spawnSync(process.execPath, [path.join(__dirname, "..", "scripts", "seed-demo-content.js")], {
    env: seedEnvironment,
    encoding: "utf8"
  });
  assert.equal(seedAgain.status, 0, `Idempotent demo seed failed: ${seedAgain.stderr}`);
  const demoDatabase = new DatabaseSync(path.join(dataDirectory, "tradeguard.sqlite"), { readOnly: true });
  assert.equal(demoDatabase.prepare("SELECT COUNT(*) count FROM demo_sellers").get().count, 50);
  assert.equal(demoDatabase.prepare("SELECT COUNT(*) count FROM demo_listings").get().count, 500);
  assert.equal(demoDatabase.prepare("SELECT COUNT(*) count FROM demo_reviews").get().count, 300);
  assert.equal(demoDatabase.prepare("SELECT COUNT(*) count FROM demo_members").get().count, 7542);
  assert.equal(demoDatabase.prepare("SELECT COUNT(DISTINCT username) count FROM demo_members").get().count, 7542);
  assert.equal(demoDatabase.prepare("SELECT COUNT(DISTINCT display_name) count FROM demo_members").get().count, 7542);
  assert.equal(demoDatabase.prepare("SELECT COUNT(DISTINCT public_id) count FROM demo_members").get().count, 7542);
  assert.equal(demoDatabase.prepare("SELECT COUNT(DISTINCT avatar) count FROM demo_members").get().count, 300);
  assert.equal(demoDatabase.prepare("SELECT COUNT(*) count FROM demo_members WHERE status!='active'").get().count, 0);
  assert.equal(demoDatabase.prepare("SELECT COUNT(DISTINCT username) count FROM demo_sellers").get().count, 50);
  assert.equal(demoDatabase.prepare("SELECT COUNT(DISTINCT reviewer_display_name) count FROM demo_reviews").get().count, 300);
  assert.equal(demoDatabase.prepare("SELECT COUNT(DISTINCT reviewer_username) count FROM demo_reviews").get().count, 300);
  assert.equal(demoDatabase.prepare("SELECT COUNT(DISTINCT reviewer_avatar) count FROM demo_reviews").get().count, 300);
  assert.equal(demoDatabase.prepare("SELECT COUNT(DISTINCT title) count FROM demo_listings").get().count, 500);
  assert.equal(demoDatabase.prepare("SELECT COUNT(DISTINCT description) count FROM demo_listings").get().count, 500);
  assert.equal(demoDatabase.prepare("SELECT COUNT(DISTINCT body) count FROM demo_reviews").get().count, 300);
  assert.equal(demoDatabase.prepare("SELECT COUNT(DISTINCT transaction_reference) count FROM demo_reviews").get().count, 300);
  assert.equal(demoDatabase.prepare("SELECT COUNT(*) count FROM demo_reviews WHERE transaction_reference LIKE 'SIM-TXN-%' AND sample_label='DEMO'").get().count, 300);
  assert.equal(demoDatabase.prepare("SELECT COUNT(*) count FROM sqlite_master WHERE type='table' AND name='users'").get().count, 0);
  const preservedListing = demoDatabase.prepare("SELECT image,created_at FROM demo_listings WHERE public_id=?")
    .get("DEMO-LISTING-000001");
  assert.equal(preservedListing.image, "/existing-catalog-artwork.svg");
  assert.equal(preservedListing.created_at, "2020-01-02 03:04:05");
  assert.equal(
    demoDatabase.prepare("SELECT created_at FROM demo_reviews WHERE public_id=?").get("DEMO-REVIEW-000001").created_at,
    "2020-02-03 04:05:06"
  );
  assert.deepEqual(
    demoDatabase.prepare("SELECT DISTINCT rating FROM demo_reviews ORDER BY rating").all().map(({ rating }) => rating),
    [1, 2, 3, 4, 5]
  );
  assert.deepEqual(
    demoDatabase.prepare("SELECT DISTINCT game FROM demo_reviews ORDER BY game").all().map(({ game }) => game),
    ["Counter-Strike 2", "Dota 2", "Fortnite", "Genshin Impact", "League of Legends", "Minecraft", "Mobile Legends", "Other Games", "PUBG", "Roblox", "Steam", "Valorant"]
  );
  demoDatabase.close();
  const frontendSource = await fs.readFile(path.join(__dirname, "..", "public", "app.js"), "utf8");
  assert.doesNotMatch(frontendSource, /DEMO SAMPLE|SAMPLE LISTING PREVIEW|DEMO PREVIEW DATA|\/demo\/(listings|reviews|sellers)/i);
  assert.match(frontendSource, /async function marketplacePage\(\)\s*\{\s*await schoolPreviewPage\(\);\s*\}/);
  assert.match(frontendSource, /Simulated Marketplace Reviews/);
  assert.match(frontendSource, /not genuine customer reviews or verified transactions/);
  assert.doesNotMatch(frontendSource, /SIMULATED\s*·\s*NOT VERIFIED/);
  assert.doesNotMatch(frontendSource, /COMMUNITY SPOTLIGHT|MEET THE TRADEGUARD COMMUNITY|home-middlemen|home-sellers|home-members|Meet everyone|Seller directory|View community/);
  const homepageSource = frontendSource.match(/function homePage\(\) \{([\s\S]*?)\n\}/)?.[1];
  assert.ok(homepageSource, "homepage markup should be available");
  assert.doesNotMatch(homepageSource, /home-statistics|GAME LISTINGS|CUSTOMER REVIEWS|COMMUNITY MEMBERS|PLAYER STORIES|Feedback, with context|home-reviews|No verified reviews yet|catalog-note/);
  assert.match(frontendSource, /async function reviewsPage\(\)/);
  assert.match(frontendSource, /\["reviews", "Reviews"\]/);
  const previewArtwork = await fs.readFile(path.join(dataDirectory, "public", "demo-assets", "listings", "valorant.svg"), "utf8");
  assert.doesNotMatch(previewArtwork, /TRADEGUARD\s*[·-]\s*DEMO|SAMPLE LISTING PREVIEW/i);
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: {
      ...process.env,
      PORT: String(port),
      TRADEGUARD_DATA_DIR: dataDirectory,
      SESSION_SECRET: "integration-test-session-secret",
      ADMIN_EMAIL: "admin@example.test",
      ADMIN_USERNAME: "realadmin",
      ADMIN_DISPLAY_NAME: "Platform Admin",
      ADMIN_PASSWORD: "A-strong-admin-password-123"
    },
    stdio: ["ignore", "ignore", "pipe"]
  });
  let serverOutput = "";
  server.stderr.on("data", (chunk) => { serverOutput += chunk.toString(); });

  try {
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (server.exitCode !== null) throw new Error(`Server exited during startup: ${serverOutput}`);
      try {
        const response = await fetch(`${baseUrl}/api/bootstrap`);
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(ready, `Server did not start: ${serverOutput}`);

    const guest = new ApiClient(baseUrl);
    guest.csrf = (await guest.call("/bootstrap")).data.csrfToken;
    assert.equal((await guest.call("/bootstrap")).data.schoolPreviewEnabled, true);
    const invalidSupportTicket = await guest.call("/support-tickets", "POST", {
      fullName: "Guest Player",
      username: "guestplayer",
      email: "not-an-email",
      category: "Unknown category",
      subject: "Help please",
      message: "Please help with a support request."
    });
    assert.equal(invalidSupportTicket.status, 400);
    const forwardedLogin = await guest.call("/auth/login", "POST", {
      email: "unknown@example.test", password: "A-strong-password-123"
    }, { "x-forwarded-for": "198.51.100.10" });
    assert.equal(forwardedLogin.status, 401);
    const catalog = await guest.call("/listings");
    assert.equal(catalog.status, 200);
    assert.equal(catalog.data.total, 0);
    assert.deepEqual(catalog.data.listings, []);
    const liveStats = await guest.call("/stats");
    assert.deepEqual(liveStats.data.stats, { listings: 0, members: 1, reviews: 0, middlemen: 0 });
    assert.equal("sampleStats" in liveStats.data, false);
    const publicReviews = await guest.call("/reviews");
    assert.equal(publicReviews.data.total, 0);
    assert.deepEqual(publicReviews.data.reviews, []);
    const schoolPreview = await guest.call("/school-preview");
    assert.equal(schoolPreview.data.listingCount, 500);
    assert.equal(schoolPreview.data.memberCount, 7542);
    assert.equal(schoolPreview.data.reviewCount, 300);
    assert.equal(schoolPreview.data.featuredListings.length, 6);
    assert.equal(schoolPreview.data.recentListings.length, 6);
    assert.deepEqual(schoolPreview.data.listings, []);
    assert.ok(schoolPreview.data.featuredListings.every((listing) =>
      listing.sample_label === "DEMO" && listing.status === "active" && listing.image.startsWith("/demo-assets/listings/")
    ));
    assert.ok(schoolPreview.data.recentListings.every((listing) =>
      listing.sample_label === "DEMO" && listing.status === "active"
    ));
    assert.ok(schoolPreview.data.members.length > 0);
    assert.ok(schoolPreview.data.reviews.every((review) =>
      review.sample_label === "DEMO" &&
      review.simulated === 1 &&
      review.verified_transaction === 0 &&
      review.transaction_reference.startsWith("SIM-TXN-")
    ));
    assert.ok(schoolPreview.data.members.every((member) => member.sample_label === "DEMO" && member.status === "active"));
    const listingPageOne = await guest.call("/school-preview?allListings=true&listingPage=1");
    const listingPageTwo = await guest.call("/school-preview?allListings=true&listingPage=2");
    assert.equal(listingPageOne.data.listings.length, 20);
    assert.equal(listingPageOne.data.listingTotalPages, 25);
    assert.equal(listingPageTwo.data.listingPage, 2);
    assert.equal(listingPageTwo.data.listings.length, 20);
    assert.ok(listingPageOne.data.listings[0].created_at >= listingPageOne.data.listings.at(-1).created_at);
    assert.equal(
      new Set([...listingPageOne.data.listings, ...listingPageTwo.data.listings].map((listing) => listing.public_id)).size,
      40
    );
    const imageResponse = await fetch(new URL(schoolPreview.data.featuredListings[0].image, baseUrl));
    assert.equal(imageResponse.status, 200);
    assert.match(imageResponse.headers.get("content-type"), /image\/svg\+xml/);
    const reviewPageTwo = await guest.call("/school-preview?reviewPage=2");
    assert.equal(reviewPageTwo.data.reviewPage, 2);
    assert.equal(reviewPageTwo.data.reviews.length, 12);
    assert.notEqual(reviewPageTwo.data.reviews[0].public_id, schoolPreview.data.reviews[0].public_id);
    const memberPageTwo = await guest.call("/school-preview?memberPage=2");
    assert.equal(memberPageTwo.data.memberPage, 2);
    assert.equal(memberPageTwo.data.members.length, 12);
    assert.notEqual(memberPageTwo.data.members[0].public_id, schoolPreview.data.members[0].public_id);
    for (const route of ["/api/demo/listings", "/api/demo/reviews", "/api/demo/sellers/seller-01"]) {
      assert.equal((await fetch(`${baseUrl}${route}`)).status, 404);
    }
    const categories = await guest.call("/categories");
    for (const name of ["Valorant Accounts", "Counter-Strike 2", "Dota 2", "PUBG", "Minecraft", "Other Games"]) {
      assert.ok(categories.data.categories.some((category) => category.name === name), `missing category ${name}`);
    }
    assert.equal((await guest.call("/reviews")).data.summary.verified.total, 0);
    const community = await guest.call("/community");
    assert.deepEqual(community.data.members, []);
    assert.deepEqual(community.data.sellers, []);
    assert.deepEqual(community.data.middlemen, []);
    const defaultDemoLogin = await guest.call("/auth/login", "POST", {
      email: "demo.admin@tradeguard.test", password: "TradeGuard-Demo-2026"
    });
    assert.equal(defaultDemoLogin.status, 401);

    const guestTicketResponse = await guest.call("/support-tickets", "POST", {
      fullName: "Guest Player",
      username: "guestplayer",
      email: "guest@example.test",
      category: "Privacy request",
      subject: "Question about account information",
      message: "Please explain how I can ask about account information stored by the platform."
    });
    assert.equal(guestTicketResponse.status, 201);
    assert.match(guestTicketResponse.data.ticket.public_id, /^TG-/);
    assert.ok(guestTicketResponse.data.accessKey);
    assert.equal((await guest.call("/support-tickets/access", "POST", {
      ticketId: guestTicketResponse.data.ticket.public_id, accessKey: "wrong-key"
    })).status, 403);

    const admin = new ApiClient(baseUrl);
    const adminUser = await admin.login("admin@example.test", "A-strong-admin-password-123");
    assert.equal(adminUser.role, "admin");
    const supportTickets = await admin.call("/admin/support-tickets");
    assert.equal(supportTickets.data.tickets.length, 1);
    assert.equal(supportTickets.data.tickets[0].email, "guest@example.test");
    assert.equal("access_key_hash" in supportTickets.data.tickets[0], false);
    assert.ok((await admin.call("/dashboard")).data.notifications.some((item) => item.type === "support"));
    assert.equal((await admin.call(`/admin/support-tickets/${guestTicketResponse.data.ticket.public_id}/messages`, "POST", {
      message: "We reviewed your question. Your ticket is ready for more details."
    })).status, 201);
    const guestTicket = await guest.call("/support-tickets/access", "POST", {
      ticketId: guestTicketResponse.data.ticket.public_id, accessKey: guestTicketResponse.data.accessKey
    });
    assert.equal(guestTicket.status, 200);
    assert.equal("access_key_hash" in guestTicket.data.ticket, false);
    assert.equal(guestTicket.data.messages.length, 2);
    assert.equal((await guest.call(`/support-tickets/${guestTicketResponse.data.ticket.public_id}/messages`, "POST", {
      message: "Thank you. I have added a little more context.", accessKey: guestTicketResponse.data.accessKey
    })).status, 201);

    const seller = new ApiClient(baseUrl);
    const sellerUser = await seller.register("seller@example.test", "sellerone", "Seller One");
    const buyer = new ApiClient(baseUrl);
    const buyerUser = await buyer.register("buyer@example.test", "buyerone", "Buyer One");
    const accountTicket = await buyer.call("/support-tickets", "POST", {
      fullName: "Buyer One",
      username: buyerUser.username,
      email: "buyer@example.test",
      category: "Account and login",
      subject: "Need help with account settings",
      message: "I would like help understanding the available account settings."
    });
    assert.equal(accountTicket.status, 201);
    assert.equal(accountTicket.data.accessKey, null);
    assert.equal((await buyer.call("/support-tickets")).data.tickets.length, 1);
    assert.equal((await buyer.call(`/admin/support-tickets/${accountTicket.data.ticket.public_id}`)).status, 403);
    assert.equal((await admin.call(`/admin/support-tickets/${accountTicket.data.ticket.public_id}/messages`, "POST", {
      message: "Your account settings are available from the dashboard."
    })).status, 201);
    assert.equal((await buyer.call(`/support-tickets/${accountTicket.data.ticket.public_id}`)).data.messages.length, 2);
    assert.ok((await buyer.call("/dashboard")).data.notifications.some((item) => item.type === "support"));
    const middleman = new ApiClient(baseUrl);
    const middlemanUser = await middleman.register("middleman@example.test", "guardone", "Guard One");
    const secondMiddleman = new ApiClient(baseUrl);
    const secondMiddlemanUser = await secondMiddleman.register("middleman2@example.test", "guardtwo", "Guard Two");
    assert.equal((await buyer.call("/admin/overview")).status, 403);
    assert.equal((await buyer.call("/staff/requests")).status, 403);
    await admin.call(`/admin/users/${middlemanUser.id}`, "PATCH", { role: "middleman" });
    await admin.call(`/admin/users/${secondMiddlemanUser.id}`, "PATCH", { role: "middleman" });
    await middleman.login("middleman@example.test");
    await secondMiddleman.login("middleman2@example.test");

    const validListing = {
      title: "Test Valorant coaching listing",
      game: "Valorant",
      description: "Seller-created listing for integration testing only.",
      price: 18.5,
      condition: "Digital service",
      images: ["https://example.test/valorant-one.jpg", "https://example.test/valorant-two.jpg"],
      termsConfirmed: true
    };
    const invalidListing = await seller.call("/listings", "POST", { ...validListing, images: ["http://insecure.example/image.jpg"] });
    assert.equal(invalidListing.status, 400);
    assert.ok(invalidListing.data.fieldErrors.images);
    const createdListingIds = [];
    for (let index = 0; index < 25; index += 1) {
      const created = await seller.call("/listings", "POST", {
        ...validListing,
        title: `Test Valorant service ${String(index + 1).padStart(2, "0")}`
      });
      assert.equal(created.status, 201);
      assert.equal(created.data.listing.simulated, false);
      createdListingIds.push(created.data.listing.id);
    }
    const pageOne = await guest.call("/listings?game=Valorant&minPrice=10&maxPrice=20&page=1");
    const pageTwo = await guest.call("/listings?game=Valorant&minPrice=10&maxPrice=20&page=2");
    assert.equal(pageOne.data.total, 25);
    assert.equal(pageOne.data.listings.length, 20);
    assert.equal(pageOne.data.totalPages, 2);
    assert.equal(pageTwo.data.listings.length, 5);
    assert.ok(pageOne.data.listings.every((item) => item.game === "Valorant" && item.price >= 10 && item.price <= 20));
    assert.equal((await guest.call("/categories")).data.categories.find((category) => category.name === "Valorant").listing_count, 25);
    assert.deepEqual((await guest.call("/stats")).data.stats, { listings: 25, members: 5, reviews: 0, middlemen: 2 });
    const featuredListings = await guest.call("/listings/featured");
    assert.deepEqual(featuredListings.data.listings.map((item) => item.id), createdListingIds.slice(-6).reverse());
    assert.ok(featuredListings.data.listings.every((item) =>
      item.status === "active" && item.simulated === false && item.seller_name === "Seller One"
    ));
    const recentListings = await guest.call("/listings?sort=newest&page=1");
    assert.equal(recentListings.data.listings[0].id, createdListingIds.at(-1));
    const listingId = createdListingIds[0];
    const details = await guest.call(`/listings/${listingId}`);
    assert.deepEqual(details.data.listing.images, validListing.images);
    assert.equal(details.data.listing.seller_username, "sellerone");
    assert.equal((await buyer.call(`/listings/${listingId}`, "PATCH", validListing)).status, 404);
    assert.equal((await seller.call(`/listings/${listingId}`, "PATCH", { ...validListing, title: "Updated Valorant listing" })).status, 200);
    assert.equal((await seller.call(`/favorites/${listingId}`, "POST", {})).status, 200);
    assert.equal((await seller.call("/dashboard")).data.favorites.length, 1);

    const inquiry = await buyer.call(`/listings/${listingId}/inquiries`, "POST", { message: "Is this service currently available?" });
    assert.equal(inquiry.status, 201);
    const inquiryId = inquiry.data.inquiry.id;
    assert.equal((await seller.call(`/listing-inquiries/${inquiryId}`)).status, 200);
    assert.equal((await seller.call(`/listing-inquiries/${inquiryId}/messages`, "POST", { message: "Yes, I can answer questions here." })).status, 201);
    assert.equal((await buyer.call(`/listing-inquiries/${inquiryId}`)).data.messages.length, 2);
    const unauthorizedInquiry = new ApiClient(baseUrl);
    await unauthorizedInquiry.register("outsider@example.test", "outsider", "Outsider");
    assert.equal((await unauthorizedInquiry.call(`/listing-inquiries/${inquiryId}`)).status, 403);
    assert.ok((await seller.call("/listing-inquiries")).data.inquiries.some((item) => item.id === inquiryId));

    const invalidRequest = await buyer.call("/requests", "POST", {
      title: "x", game: "Invalid game", transactionType: "In-game items", buyerUsername: "x",
      sellerUsername: "seller", description: "Short", amount: 0, contact: "a"
    });
    assert.equal(invalidRequest.status, 400);
    assert.ok(invalidRequest.data.fieldErrors.title);
    const requestResponse = await buyer.call("/requests", "POST", {
      title: "Integration verification trade",
      game: "Valorant",
      transactionType: "In-game items",
      buyerUsername: buyerUser.username,
      sellerUsername: sellerUser.username,
      description: "A genuine test request for a coordinated trade.",
      amount: 12.5,
      contact: "buyer#test"
    });
    assert.equal(requestResponse.status, 201);
    const request = requestResponse.data.request;
    const acceptanceRace = await Promise.all([
      middleman.call(`/staff/requests/${request.id}`, "PATCH", { action: "accept" }),
      secondMiddleman.call(`/staff/requests/${request.id}`, "PATCH", { action: "accept" })
    ]);
    assert.deepEqual(acceptanceRace.map((result) => result.status).sort(), [200, 409]);
    const accepted = acceptanceRace.find((result) => result.status === 200).data;
    assert.equal(accepted.request.status, "Accepted");
    const conversationId = accepted.conversation.id;
    const transaction = accepted.transaction;
    assert.ok((await buyer.call("/conversations")).data.conversations.some((item) => item.id === conversationId));
    assert.ok((await middleman.call("/conversations")).data.conversations.some((item) => item.id === conversationId));
    assert.equal((await unauthorizedInquiry.call(`/conversations/${conversationId}`)).status, 403);
    assert.equal((await buyer.call(`/conversations/${conversationId}/messages`, "POST", { body: "Hello from the buyer." })).status, 201);
    assert.ok((await middleman.call(`/conversations/${conversationId}`)).data.messages.some((item) => item.body === "Hello from the buyer."));
    assert.equal((await middleman.call(`/conversations/${conversationId}/messages`, "POST", { body: "The trade steps are clear." })).status, 201);
    assert.ok((await buyer.call(`/conversations/${conversationId}`)).data.messages.some((item) => item.body === "The trade steps are clear."));

    const invitedSearch = await middleman.call(`/conversations/${conversationId}/participants/search`, "POST", { username: "outsider" });
    assert.equal(invitedSearch.status, 200);
    assert.equal((await middleman.call(`/conversations/${conversationId}/participants`, "POST", { username: "outsider" })).status, 201);
    assert.ok((await unauthorizedInquiry.call("/conversations")).data.conversations.some((item) => item.id === conversationId));
    assert.equal((await middleman.call(`/staff/requests/${request.id}`, "PATCH", { action: "status", status: "Completed" })).status, 200);
    const middlemanReview = await buyer.call(`/transactions/${transaction.id}/reviews`, "POST", {
      rating: 5, body: "Helpful, clear, and professional.", revieweeId: middlemanUser.id
    });
    assert.equal(middlemanReview.status, 201);
    assert.equal((await buyer.call(`/transactions/${transaction.id}/reviews`, "POST", {
      rating: 5, body: "Duplicate review attempt.", revieweeId: middlemanUser.id
    })).status, 409);
    const sellerReview = await buyer.call(`/transactions/${transaction.id}/reviews`, "POST", {
      rating: 4, body: "A verified seller review.", revieweeId: sellerUser.id
    });
    assert.equal(sellerReview.status, 201);
    assert.equal((await buyer.call(`/reviews/${sellerReview.data.review.id}/response`, "PATCH", {
      response: "Thank you for taking the time to share this feedback."
    })).status, 404);
    assert.equal((await seller.call(`/reviews/${sellerReview.data.review.id}/response`, "PATCH", {
      response: "Thank you for taking the time to share this feedback."
    })).status, 200);
    const sellerProfile = await guest.call("/sellers/sellerone");
    assert.equal(sellerProfile.data.stats.total, 1);
    assert.equal(sellerProfile.data.listings.length, 25);
    assert.equal(sellerProfile.data.reviews[0].seller_response, "Thank you for taking the time to share this feedback.");
    assert.equal(sellerProfile.data.reviews[0].verified_transaction, 1);
    const reviewPage = await guest.call("/reviews?game=Valorant&rating=5&sort=highest");
    assert.ok(reviewPage.data.reviews.some((review) => review.reviewee_name === "guardone"));
    assert.ok(reviewPage.data.reviews.every((review) => review.verified_transaction === 1));
    const sellerResponseReview = await guest.call(`/reviews?page=1`);
    assert.ok(sellerResponseReview.data.reviews.some((review) => review.seller_response === "Thank you for taking the time to share this feedback."));
    assert.equal(sellerResponseReview.data.total, 2);
    assert.equal((await guest.call("/stats")).data.stats.reviews, 2);
    const adminReviews = await admin.call("/admin/reviews");
    assert.ok(adminReviews.data.reviews.every((review) => review.verified_transaction === 1));
    assert.equal((await guest.call(`/listings/${createdListingIds[1]}`)).data.reviews[0].request_id, request.public_id);

    const edited = await seller.call(`/listings/${listingId}`, "PATCH", { ...validListing, title: "Edited listing", price: 21 });
    assert.equal(edited.status, 200);
    assert.equal((await buyer.call(`/listings/${listingId}`)).data.listing.title, "Edited listing");
    assert.equal((await seller.call(`/listings/${listingId}`, "PATCH", { status: "paused" })).status, 200);
    assert.equal((await guest.call(`/listings/${listingId}`)).status, 404);
    assert.equal((await buyer.call(`/listings/${listingId}/inquiries`, "POST", { message: "Can I still contact you?" })).status, 404);
    assert.equal((await seller.call(`/listings/${listingId}`, "DELETE")).status, 200);
    assert.equal((await seller.call("/listings/mine")).data.listings.find((item) => item.id === listingId).status, "removed");
    assert.equal((await guest.call("/stats")).data.stats.listings, 24);
    const adminOverview = await admin.call("/admin/overview");
    assert.equal(adminOverview.status, 200);
    assert.equal(adminOverview.data.stats.listings, 24);
    assert.equal((await admin.call("/admin/listings")).data.listings.length, 25);
  } finally {
    if (server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
    await fs.rm(dataDirectory, { recursive: true, force: true });
  }
});

test("school-project preview is disabled in production unless explicitly enabled", async () => {
  const dataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "tradeguard-production-preview-test-"));
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(port),
      TRADEGUARD_DATA_DIR: dataDirectory,
      TRADEGUARD_SCHOOL_PREVIEW: "0",
      VERCEL: "0",
      SESSION_SECRET: "production-test-session-secret-with-more-than-32-characters"
    },
    stdio: ["ignore", "ignore", "pipe"]
  });

  let serverOutput = "";
  server.stderr.on("data", (chunk) => { serverOutput += chunk.toString(); });
  try {
    let bootstrap;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (server.exitCode !== null) throw new Error(`Server exited during startup: ${serverOutput}`);
      try {
        const response = await fetch(`${baseUrl}/api/bootstrap`);
        if (response.ok) { bootstrap = await response.json(); break; }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(bootstrap, `Server did not start: ${serverOutput}`);
    assert.equal(bootstrap.schoolPreviewEnabled, false);
    assert.equal((await fetch(`${baseUrl}/api/school-preview`)).status, 404);
  } finally {
    if (server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
    await fs.rm(dataDirectory, { recursive: true, force: true });
  }
});

test("the Express app can be imported as a Vercel serverless handler", async () => {
  const dataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "tradeguard-vercel-handler-test-"));
  try {
    const vercelConfig = JSON.parse(await fs.readFile(path.join(__dirname, "..", "vercel.json"), "utf8"));
    assert.equal(vercelConfig.framework, "express");
    const probe = spawnSync(process.execPath, ["-e", "const app=require('./server'); if (typeof app !== 'function' || typeof app.handle !== 'function') process.exit(1); console.log('express-handler-ready');"], {
      cwd: path.join(__dirname, ".."),
      env: {
        ...process.env,
        NODE_ENV: "test",
        VERCEL: "1",
        TRADEGUARD_DATA_DIR: dataDirectory,
        SESSION_SECRET: "vercel-handler-test-session-secret-with-more-than-32-characters"
      },
      encoding: "utf8",
      timeout: 5000
    });
    assert.equal(probe.status, 0, `Serverless import failed: ${probe.stderr}`);
    assert.match(probe.stdout, /express-handler-ready/);
  } finally {
    await fs.rm(dataDirectory, { recursive: true, force: true });
  }
});

test("Vercel enables and seeds the simulated catalog without mixing it into genuine records", async () => {
  const dataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "tradeguard-vercel-preview-test-"));
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      VERCEL: "1",
      PORT: String(port),
      TRADEGUARD_DATA_DIR: dataDirectory,
      TRADEGUARD_SCHOOL_PREVIEW: "",
      SESSION_SECRET: "vercel-preview-test-session-secret-with-more-than-32-characters"
    },
    stdio: ["ignore", "ignore", "pipe"]
  });
  let serverOutput = "";
  server.stderr.on("data", (chunk) => { serverOutput += chunk.toString(); });

  try {
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (server.exitCode !== null) throw new Error(`Server exited during startup: ${serverOutput}`);
      try {
        const response = await fetch(`${baseUrl}/api/bootstrap`);
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(ready, `Server did not start: ${serverOutput}`);
    const bootstrap = await (await fetch(`${baseUrl}/api/bootstrap`)).json();
    assert.equal(bootstrap.schoolPreviewEnabled, true);

    const preview = await (await fetch(`${baseUrl}/api/school-preview`)).json();
    assert.equal(preview.listingCount, 500);
    assert.equal(preview.reviewCount, 300);
    assert.equal(preview.memberCount, 7542);
    assert.equal(preview.featuredListings.length, 6);
    assert.ok(preview.reviews.every((review) => review.simulated === 1 && review.verified_transaction === 0));

    const genuineListings = await (await fetch(`${baseUrl}/api/listings`)).json();
    const genuineReviews = await (await fetch(`${baseUrl}/api/reviews`)).json();
    assert.equal(genuineListings.total, 0);
    assert.equal(genuineReviews.total, 0);
  } finally {
    if (server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
    await fs.rm(dataDirectory, { recursive: true, force: true });
  }
});

test("Vercel login cookies work across independent function instances", async () => {
  const dataDirectories = await Promise.all([
    fs.mkdtemp(path.join(os.tmpdir(), "tradeguard-vercel-session-a-")),
    fs.mkdtemp(path.join(os.tmpdir(), "tradeguard-vercel-session-b-"))
  ]);
  const ports = await Promise.all([availablePort(), availablePort()]);
  const baseUrls = ports.map((port) => `http://127.0.0.1:${port}`);
  const servers = dataDirectories.map((dataDirectory, index) => spawn(process.execPath, [
    path.join(__dirname, "..", "server.js")
  ], {
    env: {
      ...process.env,
      NODE_ENV: "production",
      VERCEL: "1",
      PORT: String(ports[index]),
      TRADEGUARD_DATA_DIR: dataDirectory,
      SESSION_SECRET: "vercel-multi-instance-session-secret-with-more-than-32-characters",
      ADMIN_EMAIL: "admin@example.test",
      ADMIN_USERNAME: "multiinstanceadmin",
      ADMIN_DISPLAY_NAME: "Multi Instance Admin",
      ADMIN_PASSWORD: "multi-instance-admin-password-123"
    },
    stdio: ["ignore", "ignore", "pipe"]
  }));
  const serverOutputs = servers.map(() => "");
  servers.forEach((server, index) => server.stderr.on("data", (chunk) => {
    serverOutputs[index] += chunk.toString();
  }));

  try {
    for (let index = 0; index < servers.length; index += 1) {
      let ready = false;
      for (let attempt = 0; attempt < 50; attempt += 1) {
        if (servers[index].exitCode !== null) {
          throw new Error(`Server ${index} exited during startup: ${serverOutputs[index]}`);
        }
        try {
          const response = await fetch(`${baseUrls[index]}/api/bootstrap`);
          if (response.ok) { ready = true; break; }
        } catch {}
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      assert.ok(ready, `Server ${index} did not start: ${serverOutputs[index]}`);
    }

    const bootstrapResponse = await fetch(`${baseUrls[0]}/api/bootstrap`, {
      headers: { "x-forwarded-proto": "https" }
    });
    const bootstrapCookies = bootstrapResponse.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
    const bootstrap = await bootstrapResponse.json();
    const resumedBootstrap = await fetch(`${baseUrls[0]}/api/bootstrap`, {
      headers: { cookie: bootstrapCookies, "x-forwarded-proto": "https" }
    });
    const resumedBootstrapData = await resumedBootstrap.json();
    assert.equal(resumedBootstrapData.csrfToken, bootstrap.csrfToken, bootstrapCookies);
    const loginResponse = await fetch(`${baseUrls[0]}/api/auth/login`, {
      method: "POST",
      headers: {
        cookie: bootstrapCookies,
        "content-type": "application/json",
        "x-csrf-token": bootstrap.csrfToken,
        "x-forwarded-proto": "https"
      },
      body: JSON.stringify({ email: "admin@example.test", password: "multi-instance-admin-password-123" })
    });
    const loginBody = await loginResponse.text();
    assert.equal(loginResponse.status, 200, loginBody);
    const loginCookies = loginResponse.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
    const adminOverview = await fetch(`${baseUrls[1]}/api/admin/overview`, {
      headers: { cookie: loginCookies, "x-forwarded-proto": "https" }
    });
    const adminOverviewBody = await adminOverview.text();
    assert.equal(adminOverview.status, 200, adminOverviewBody);
  } finally {
    for (const server of servers) {
      if (server.exitCode === null) {
        server.kill();
        await once(server, "exit");
      }
    }
    await Promise.all(dataDirectories.map((dataDirectory) =>
      fs.rm(dataDirectory, { recursive: true, force: true })));
  }
});

test("page routes fall back to the app while unknown API routes return JSON 404s", async () => {
  const dataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "tradeguard-vercel-routing-test-"));
  const port = await availablePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const server = spawn(process.execPath, [path.join(__dirname, "..", "server.js")], {
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(port),
      TRADEGUARD_DATA_DIR: dataDirectory
    },
    stdio: ["ignore", "ignore", "pipe"]
  });
  let serverOutput = "";
  server.stderr.on("data", (chunk) => { serverOutput += chunk.toString(); });

  try {
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (server.exitCode !== null) throw new Error(`Server exited during startup: ${serverOutput}`);
      try {
        const response = await fetch(`${baseUrl}/api/bootstrap`);
        if (response.ok) { ready = true; break; }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(ready, `Server did not start: ${serverOutput}`);

    for (const route of ["/", "/community", "/reviews", "/games", "/catalog"]) {
      const response = await fetch(`${baseUrl}${route}`);
      assert.equal(response.status, 200, `${route} should serve the app`);
      assert.match(response.headers.get("content-type") || "", /text\/html/);
    }
    const unknownApi = await fetch(`${baseUrl}/api/route-that-does-not-exist`);
    assert.equal(unknownApi.status, 404);
    assert.match(unknownApi.headers.get("content-type") || "", /application\/json/);
    assert.deepEqual(await unknownApi.json(), { error: "API endpoint not found." });
  } finally {
    if (server.exitCode === null) {
      server.kill();
      await once(server, "exit");
    }
    await fs.rm(dataDirectory, { recursive: true, force: true });
  }
});
