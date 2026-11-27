const appRoot = document.getElementById("app");
const navRoot = document.getElementById("primary-nav");
const actionsRoot = document.getElementById("top-actions");
const toastRoot = document.getElementById("toast");
const modalRoot = document.getElementById("modal-root");
const state = { user: null, csrf: "", games: [], marketplaceCategories: [], platformName: "TradeGuard", schoolPreviewEnabled: false, schoolPreview: { listingPage: 1, reviewPage: 1, memberPage: 1, allListings: false, requestId: 0, listings: [] }, dashSection: "overview", adminSection: "overview", communityFilter: "all", chatPoll: null, reviews: { game: "", rating: "", sort: "newest", page: 1, requestId: 0 } };
let schoolPreviewRequestId = 0;
const icons = { shield: "⬡", lock: "◈", bolt: "↗", overview: "▦", requests: "⇄", transactions: "◉", reviews: "☆", saved: "♡", notifications: "◌", settings: "⚙", users: "♙", listings: "▣", reports: "⚑", applications: "✧" };

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}
function avatar(user, size = "") {
  const name = user?.display_name || user?.username || "Player";
  const url = user?.avatar || `https://api.dicebear.com/9.x/avataaars/svg?seed=${encodeURIComponent(name)}`;
  return `<img class="avatar ${size}" src="${esc(url)}" alt="" loading="lazy" referrerpolicy="no-referrer">`;
}
function money(value) { return `$${Number(value || 0).toFixed(2)}`; }
function date(value) {
  if (!value) return "—";
  const parsed = new Date(value.includes("Z") ? value : `${value.replace(" ", "T")}Z`);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}
function statusBadge(value) {
  const normalized = String(value || "pending").toLowerCase().replaceAll(" ", "-");
  return `<span class="status status-${esc(normalized)}">${esc(value || "Pending")}</span>`;
}
function stars(rating) { return `<span class="stars" aria-label="${esc(rating)} out of 5">${"★".repeat(Math.max(0, Math.min(5, Math.round(Number(rating) || 0))))}${"☆".repeat(5 - Math.max(0, Math.min(5, Math.round(Number(rating) || 0))))}</span>`; }
function reviewImage(image) { return image ? `<img src="${esc(image)}" alt="Customer review attachment" style="display:block;max-width:180px;max-height:140px;margin-top:10px;border-radius:8px">` : ""; }
function setToast(message, kind = "") {
  toastRoot.textContent = message;
  toastRoot.className = `toast show ${kind}`;
  clearTimeout(setToast.timer);
  setToast.timer = setTimeout(() => { toastRoot.className = "toast"; }, 3300);
}
function openModal(title, content) {
  modalRoot.innerHTML = `<div class="modal-backdrop" data-action="close-modal"><section class="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title"><button class="modal-close" type="button" data-action="close-modal" aria-label="Close dialog">×</button><div class="eyebrow">TRADEGUARD</div><h2 id="modal-title">${esc(title)}</h2>${content}</section></div>`;
  document.body.classList.add("modal-open");
  modalRoot.querySelector('input:not([type="hidden"]),select,textarea,button')?.focus();
}
function closeModal() {
  modalRoot.innerHTML = "";
  document.body.classList.remove("modal-open");
}
function ratingChooser(rating = 5) {
  return `<div class="interactive-rating" role="radiogroup" aria-label="Review rating">${[1,2,3,4,5].map((value) => `<button type="button" role="radio" aria-label="${value} star${value === 1 ? "" : "s"}" aria-checked="${value === rating}" class="${value <= rating ? "is-selected" : ""}" data-action="select-rating" data-rating="${value}">★</button>`).join("")}<input type="hidden" name="rating" value="${rating}"></div>`;
}
async function api(url, options = {}) {
  const headers = { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.method && options.method !== "GET" ? { "X-CSRF-Token": state.csrf } : {}), ...options.headers };
  const response = await fetch(`/api${url}`, { credentials: "same-origin", ...options, headers, body: options.body ? JSON.stringify(options.body) : options.body });
  let payload = {};
  try { payload = await response.json(); } catch {}
  if (!response.ok) {
    const error = new Error(payload.error || `Request failed (${response.status}).`);
    error.fieldErrors = payload.fieldErrors || {};
    throw error;
  }
  return payload;
}
function go(route) {
  const newHash = `#${route}`;
  if (location.hash === newHash) render();
  else location.hash = route;
}
function route() { return decodeURIComponent(location.hash.replace(/^#\/?/, "")) || "home"; }
function updateHeader() {
  let current = route().split(/[/?]/)[0];
  if (current === "conversation") current = "inbox";
  const pageTitles = { about: "About TRADEGUARD", contact: "Contact TRADEGUARD", terms: "Terms of Service", privacy: "Privacy Policy", "school-preview": "TradeGuard Marketplace" };
  document.title = `${pageTitles[current] || state.platformName} — ${state.platformName}`;
  const footerCopy = document.getElementById("site-footer-copy");
  if (footerCopy) {
    const isSchoolMarketplace = current === "school-preview" || (current === "marketplace" && state.schoolPreviewEnabled);
    footerCopy.textContent = isSchoolMarketplace
      ? "Academic project: Some marketplace content is simulated."
      : "Built for better trades. Browse community listings and coordinate with trusted middlemen.";
    footerCopy.classList.toggle("simulation-disclosure", isSchoolMarketplace);
  }
  document.querySelectorAll(".brand > span:last-child").forEach((element, index) => {
    element.innerHTML = `${esc(state.platformName)}${index === 0 ? "<small>SECURE GAMING TRADES</small>" : ""}`;
  });
  const nav = [
    ["home", "Home"], ["marketplace", "Marketplace"], ["community", "Community"], ["reviews", "Reviews"], ["categories", "Games"],
    ...(state.schoolPreviewEnabled ? [["school-preview", "Catalog"]] : []),
    ...(state.user ? [["request", "Request a Middleman"], ["inbox", "My Inbox"], ["dashboard", "My Dashboard"]] : [])
  ];
  navRoot.innerHTML = nav.map(([href, label]) => `<a class="nav-link ${current === href ? "active" : ""}" href="#${href}">${label}</a>`).join("");
  actionsRoot.innerHTML = state.user
    ? `<a class="user-chip" href="#dashboard">${avatar(state.user, "avatar-sm")}<span>${esc(state.user.display_name)}</span></a><button class="btn btn-ghost btn-small" data-action="logout">Sign out</button>`
    : `<a class="btn btn-ghost btn-small" href="#login">Log in</a><a class="btn btn-primary btn-small" href="#register">Get started <span aria-hidden="true">↗</span></a>`;
  const staffVisible = state.user && ["middleman", "admin"].includes(state.user.role);
  const adminVisible = state.user?.role === "admin";
  if (staffVisible) navRoot.insertAdjacentHTML("beforeend", `<a class="nav-link ${current === "staff" || current === "admin" ? "active" : ""}" href="#${adminVisible ? "admin" : "staff"}">${adminVisible ? "Admin panel" : "Staff desk"}</a>`);
  navRoot.classList.remove("open");
}
function pageHeading(eyebrow, title, description = "") {
  return `<div class="eyebrow">${esc(eyebrow)}</div><h1 class="page-title">${title}</h1>${description ? `<p class="page-description">${description}</p>` : ""}`;
}
function listingCard(listing) {
  if (listing.is_demo || listing.simulated) return "";
  const image = listing.images?.[0] || listing.image;
  const reviewCount = Number(listing.verified_review_count) || 0;
  const listingHref = `#listing/${listing.id}`;
  const sellerHref = `#seller/${encodeURIComponent(listing.seller_username || "")}`;
  const status = String(listing.status || "active").toLowerCase().replaceAll(" ", "-");
  return `<article class="listing-card">
    <div class="listing-image-wrap"><img class="listing-image" src="${esc(image)}" alt="${esc(listing.title)}" loading="lazy"><span class="listing-status status-${esc(status)}">${esc(listing.status || "Active")}</span>${state.user ? `<button class="favorite-btn ${listing.favorited ? "is-favorite" : ""}" data-action="favorite" data-id="${listing.id}" aria-label="Save listing">${listing.favorited ? "♥" : "♡"}</button>` : ""}</div>
    <div class="listing-body"><div class="listing-game">${esc(listing.game)}</div>
    <a class="listing-title" href="${listingHref}"><h3>${esc(listing.title)}</h3></a>
    <p class="listing-description">${esc(listing.description)}</p>
    <div class="listing-meta">${reviewCount ? stars(listing.rating) : stars(0)} <span>${reviewCount ? Number(listing.rating).toFixed(1) : "No ratings"}</span><span class="muted-label">(${reviewCount} verified reviews)</span></div>
    <div class="listing-footer"><a class="seller-line" href="${sellerHref}">${avatar({ avatar: listing.seller_avatar, username: listing.seller_username }, "avatar-sm")}<span>${esc(listing.seller_name || listing.seller_username || "Seller")}<small>@${esc(listing.seller_username || "seller")}</small></span></a><span class="listing-price">${money(listing.price)}</span></div>
    <div class="listing-card-bottom"><time>${date(listing.created_at)}</time><a class="btn btn-secondary btn-small" href="${listingHref}">View listing <span aria-hidden="true">→</span></a></div></div></article>`;
}
function communityCard(person) {
  const isMiddleman = person.role === "middleman";
  const roleLabel = isMiddleman ? "Middleman" : person.is_seller ? "Seller" : "Community member";
  return `<article class="community-card"><div class="community-card-top">${avatar(person, "avatar-lg")}<span class="role-check">${esc(roleLabel)}</span></div>
    <div class="community-name">${esc(person.display_name)}</div><div class="community-handle">@${esc(person.username)}</div>
    <div class="community-role">${esc(roleLabel)}</div>
    <div class="community-metrics"><span><strong>${person.rating ? Number(person.rating).toFixed(1) : "—"}</strong> ${person.rating ? "★" : ""}<small>${person.review_count || 0} reviews</small></span><span><strong>${person.completed_transactions || 0}</strong><small>completed trades</small></span><span><strong>${date(person.created_at)}</strong><small>joined</small></span></div>
    <div class="community-joined">TradeGuard member</div><a class="btn btn-secondary btn-small" href="#seller/${encodeURIComponent(person.username)}">View profile <span>→</span></a></article>`;
}
function isVerifiedReview(review) {
  return !review.is_demo && !review.simulated && review.verified_transaction === 1;
}
function reviewCard(review) {
  if (!isVerifiedReview(review)) return "";
  const reviewer = { username: review.reviewer_name, display_name: review.reviewer_display_name || review.reviewer_name, avatar: review.reviewer_avatar };
  const verified = review.verified_transaction === true || review.verified_transaction === 1;
  return `<article class="review-card"><header class="review-card-head">${avatar(reviewer)}<div class="review-author"><strong>${esc(reviewer.display_name)}</strong><span>@${esc(review.reviewer_name)}</span></div><time>${date(review.created_at)}</time></header>
    <div class="review-card-rating">${stars(review.rating)} <strong>${review.rating}.0</strong></div>
    <p>“${esc(review.body)}”</p>${review.seller_response ? `<div class="seller-review-response"><strong>Response from @${esc(review.reviewee_name)}</strong><p>${esc(review.seller_response)}</p><time>${date(review.seller_response_at)}</time></div>` : ""}<footer><span class="review-game">${esc(review.game)}</span><span>Reviewed <a href="#seller/${encodeURIComponent(review.reviewee_name)}">@${esc(review.reviewee_name)}</a></span>${verified ? `<span>Transaction ${esc(review.request_id)}</span><span class="verified-badge">✓ Verified Transaction</span>` : ""}${state.user && review.reviewee_id === state.user.id ? `<button class="review-report" data-action="respond-review" data-id="${review.id}" data-response="${esc(review.seller_response || "")}">${review.seller_response ? "Edit response" : "Respond"}</button>` : ""}${state.user ? `<button class="review-report" data-action="report" data-type="review" data-id="${review.id}">Report</button>` : ""}</footer></article>`;
}
function emptyState(title, message, action = "") {
  return `<div class="empty-state"><strong>${esc(title)}</strong>${esc(message)}${action ? `<div style="margin-top:15px">${action}</div>` : ""}</div>`;
}
function homePage() {
  return `<section class="hero hero-premium"><div class="hero-grid"></div><div class="hero-content">
    <span class="hero-kicker"><i></i> MIDDLEMAN PROTECTION · PLAYER FIRST</span>
    <div class="hero-wordmark">TRADE<span>GUARD</span></div>
    <div class="hero-tagline">SECURE GAMING TRADES.</div>
    <h1>Your Games. Your Trades.<br><span class="gradient-text">Your Protection.</span></h1>
    <p>Connect with trusted middlemen, explore the gaming marketplace, and trade with greater confidence.</p>
    <div class="hero-actions"><a class="btn btn-primary btn-large" href="${state.user ? "#request" : "#register"}">Request a Middleman <span>↗</span></a><a class="btn btn-secondary btn-large" href="#marketplace">Explore Marketplace <span>⌁</span></a></div>
    <div class="hero-proof"><span class="proof-icon">◈</span><span>Private trade rooms</span><b></b><span>Verified transaction reviews</span></div>
  </div><div class="hero-orb orb-blue"></div><div class="hero-orb orb-purple"></div><div class="hero-signal"><span class="signal-line"></span><span>TRADE WITH CLARITY</span><span>EST. FOR GAMERS</span></div></section>
  <div class="section-heading"><div><span class="section-kicker">WHY TRADEGUARD</span><h2>Protection built around the way gamers trade.</h2><p>Clear steps, private coordination, and a community with trust at its core.</p></div><a class="text-link" href="#about">How it works <span>↗</span></a></div>
  <section class="feature-grid"><article class="feature-card"><span class="feature-index">01</span><span class="trust-icon">${icons.shield}</span><h3>Dedicated Protection</h3><p>A dedicated middleman for every assigned trade.</p></article><article class="feature-card"><span class="feature-index">02</span><span class="trust-icon">${icons.bolt}</span><h3>Always Available</h3><p>Submit middleman requests whenever you need assistance.</p></article><article class="feature-card"><span class="feature-index">03</span><span class="trust-icon">${icons.reviews}</span><h3>Verified Feedback</h3><p>Reviews connected to completed transactions.</p></article><article class="feature-card"><span class="feature-index">04</span><span class="trust-icon">${icons.users}</span><h3>Trusted Community</h3><p>Connect with a growing gaming community.</p></article></section>
  <div class="section-heading"><div><span class="section-kicker">THE TRADEGUARD MARKETPLACE</span><h2>Featured listings.</h2><p>Selection reflects live community engagement and eligible seller feedback.</p></div><a class="text-link" href="#marketplace">Explore marketplace <span>↗</span></a></div>
  <div id="home-featured" class="listing-grid"><div class="loading-skeleton"></div><div class="loading-skeleton"></div><div class="loading-skeleton"></div></div>
  <div class="section-heading"><div><span class="section-kicker">JUST POSTED</span><h2>Recently listed.</h2><p>New offers published by registered sellers.</p></div><a class="text-link" href="#marketplace">Browse all listings <span>↗</span></a></div>
  <div id="home-recent" class="listing-grid"><div class="loading-skeleton"></div><div class="loading-skeleton"></div><div class="loading-skeleton"></div></div>
  <div class="section-heading"><div><span class="section-kicker">PLAY WHAT YOU LOVE</span><h2>Find your game.</h2><p>Browse available listings by game category.</p></div><a class="text-link" href="#categories">All games <span>↗</span></a></div>
  <div class="category-grid">${state.marketplaceCategories.slice(0, 4).map((category, i) => `<a class="category-card" href="#marketplace?game=${encodeURIComponent(category.name)}"><span>${Number(category.listing_count || 0)} ACTIVE LISTINGS</span><strong>${esc(category.name)}</strong><i>↗</i></a>`).join("")}</div>`;
}
async function loadHome() {
  if (!document.getElementById("home-featured")) return;
  const [featuredTarget, recentTarget] = ["home-featured", "home-recent"].map((id) => document.getElementById(id));
  try {
    const data = await api("/listings/featured");
    if (featuredTarget) featuredTarget.innerHTML = data.listings.slice(0, 3).map(listingCard).join("") || emptyState("No featured listings yet", "Published active listings from registered sellers will appear here.");
  } catch (error) { if (featuredTarget) featuredTarget.innerHTML = emptyState("Featured listings unavailable", error.message); }
  try {
    const data = await api("/listings?sort=newest&page=1");
    if (recentTarget) recentTarget.innerHTML = data.listings.slice(0, 3).map(listingCard).join("") || emptyState("No listings yet", "Registered sellers can publish the first marketplace listings.");
  } catch (error) { if (recentTarget) recentTarget.innerHTML = emptyState("Recent listings unavailable", error.message); }
}
async function marketplacePage() {
  await schoolPreviewPage();
}
async function listingPage(id) {
  const data = await api(`/listings/${encodeURIComponent(id)}`);
  const listing = data.listing;
  const images = listing.images?.length ? listing.images : [listing.image];
  const own = state.user?.id === listing.seller_id;
  appRoot.innerHTML = `<div class="breadcrumb"><a href="#marketplace">Marketplace</a> / ${esc(listing.game)} / ${esc(listing.title)}</div><div class="detail-layout"><section><div class="listing-gallery"><img class="detail-image" id="detail-image" src="${esc(images[0])}" alt="${esc(listing.title)}">${images.length > 1 ? `<div class="gallery-thumbnails">${images.map((image, index) => `<button class="gallery-thumb ${index === 0 ? "active" : ""}" data-action="select-listing-image" data-image="${esc(image)}"><img src="${esc(image)}" alt="Listing image ${index + 1}"></button>`).join("")}</div>` : ""}</div><div class="panel" style="margin-top:14px"><h2>Listing details</h2><p class="detail-description">${esc(listing.description)}</p><div class="detail-stat"><span class="muted-label">Condition</span><strong>${esc(listing.condition || "Not specified")}</strong></div><div class="catalog-note" style="margin-top:15px"><span>ⓘ</span><span>TradeGuard does not process payments or deliver goods. Check the game publisher's terms for restrictions on transfers, accounts, services, and items.</span></div></div><div class="panel" style="margin-top:14px"><h2>Recent verified seller reviews</h2>${data.reviews.length ? data.reviews.map((review) => `<div class="review-row"><div class="review-heading"><span class="review-author">${avatar({ username: review.reviewer_name, display_name: review.reviewer_display_name, avatar: review.reviewer_avatar })}<strong>${esc(review.reviewer_display_name || review.reviewer_name)}</strong></span>${stars(review.rating)}</div><p class="review-body">${esc(review.body)} ${review.verified_transaction === 1 ? `<span class="verified-badge">✓ Verified Transaction</span>` : ""}</p>${reviewImage(review.image)}</div>`).join("") : `<p class="page-description">No verified reviews yet.</p>`}</div></section>
  <aside><div class="panel"><div class="listing-game">${esc(listing.game)}</div><h1 class="page-title" style="font-size:25px">${esc(listing.title)}</h1><div class="listing-meta">${Number(listing.verified_review_count) ? stars(listing.rating) : stars(0)} <span>${Number(listing.verified_review_count) ? Number(listing.rating).toFixed(1) : "No ratings"}</span><span class="muted-label">(${listing.verified_review_count || 0} verified reviews)</span></div><div style="margin-top:20px" class="detail-price">${money(listing.price)}</div><div class="product-seller">${avatar({ avatar: listing.seller_avatar, username: listing.seller_username }, "avatar")}<div><a href="#seller/${encodeURIComponent(listing.seller_username)}"><strong>${esc(listing.seller_name || listing.seller_username)}</strong></a><small>Registered seller · ${esc(listing.condition || "Condition not specified")}</small></div><a class="text-link" href="#seller/${encodeURIComponent(listing.seller_username)}">Profile →</a></div>${own ? `<button class="btn btn-secondary" style="width:100%;margin-top:12px" data-action="edit-listing" data-id="${listing.id}">Edit listing</button><button class="btn btn-ghost btn-small" style="width:100%;margin-top:8px" data-action="listing-status" data-id="${listing.id}" data-status="${listing.status === "active" ? "paused" : "active"}">${listing.status === "active" ? "Pause listing" : "Resume listing"}</button>` : `<button class="btn btn-primary" style="width:100%;margin-top:12px" data-action="inquire-listing" data-id="${listing.id}" data-title="${esc(listing.title)}">Message seller</button><button class="btn btn-secondary" style="width:100%;margin-top:9px" data-action="favorite" data-id="${listing.id}">${listing.favorited ? "♥ Saved listing" : "♡ Save listing"}</button>`}<button class="btn btn-ghost btn-small" style="width:100%;margin-top:8px" data-action="report" data-type="listing" data-id="${listing.id}">Report listing</button></div></aside></div>`;
}
async function sellerPage(username) {
  const data = await api(`/sellers/${encodeURIComponent(username)}`);
  const seller = data.seller;
  const verified = data.stats || {};
  const roleLabel = seller.role === "middleman" ? "Middleman" : seller.role === "admin" ? "Administrator" : "Community member";
  appRoot.innerHTML = `<div class="breadcrumb"><a href="#community">Community</a> / @${esc(seller.username)}</div><section class="panel profile-hero profile-hero-premium">${avatar(seller, "avatar-lg")}<div><span class="role-check">${esc(roleLabel)}</span><h1>${esc(seller.display_name)}</h1><p class="page-description" style="margin:0">@${esc(seller.username)} · Joined ${date(seller.created_at)}</p><p style="margin:7px 0 0">${verified.total ? `${stars(verified.average)} <span class="muted-label">${Number(verified.average).toFixed(1)} average</span>` : `<span class="muted-label">No verified reviews yet</span>`}</p></div></section>
  <div class="profile-stats"><div class="panel"><span class="muted-label">Average rating</span><strong>${verified.average ? `${Number(verified.average).toFixed(1)} ★` : "—"}</strong><small>Completed transactions only</small></div><div class="panel"><span class="muted-label">Reviews</span><strong>${verified.total || 0}</strong><small>Verified transaction reviews</small></div><div class="panel"><span class="muted-label">Positive feedback</span><strong>${verified.positive ?? "—"}${verified.total ? "%" : ""}</strong></div><div class="panel"><span class="muted-label">Completed transactions</span><strong>${data.completed || 0}</strong><small>Eligible platform history</small></div></div>
  <div class="section-heading"><div><h2>Active listings</h2><p>Items currently offered by this member.</p></div></div><div class="listing-grid">${data.listings.length ? data.listings.map(listingCard).join("") : emptyState("No active listings", "This member has no listings available right now.")}</div>
  <div class="detail-layout" style="margin-top:20px"><section class="panel"><h2>Recent verified reviews</h2>${data.reviews.length ? data.reviews.map((review) => `<div class="review-row"><div class="review-heading"><span class="review-author">${avatar({ username: review.reviewer_name, display_name: review.reviewer_display_name, avatar: review.reviewer_avatar })}<strong>${esc(review.reviewer_display_name || review.reviewer_name)}</strong></span><span>${stars(review.rating)} <span class="muted-label">${date(review.created_at)}</span></span></div><p class="review-body">${esc(review.body)}</p><p class="form-footnote">Transaction ${esc(review.request_id)} · ${esc(review.game)}</p>${reviewImage(review.image)}${review.seller_response ? `<div class="seller-review-response"><strong>Response from @${esc(seller.username)}</strong><p>${esc(review.seller_response)}</p><time>${date(review.seller_response_at)}</time></div>` : ""}${state.user?.id === seller.id ? `<button class="btn btn-secondary btn-small" data-action="respond-review" data-id="${review.id}" data-response="${esc(review.seller_response || "")}">${review.seller_response ? "Edit response" : "Respond"}</button>` : ""}</div>`).join("") : `<p class="page-description">Reviews will appear here after an eligible completed transaction.</p>`}</section><aside class="panel"><h2>Community profile</h2><p class="detail-description">Ratings are calculated only from eligible completed transactions. No payment or delivery is handled by TradeGuard.</p></aside></div>`;
}
async function reviewsPage() {
  appRoot.innerHTML = `${pageHeading("Player feedback", "Explore <span class='gradient-text'>community reviews.</span>", "Feedback from eligible completed transactions.")}<div class="review-summary" id="review-summary"><div class="summary-card"><span>VERIFIED REVIEWS</span><strong>—</strong><small>Completed transactions only</small></div><div class="summary-card"><span>AVERAGE RATING</span><strong>—</strong><small>Eligible transaction reviews</small></div><div class="summary-card"><span>POSITIVE FEEDBACK</span><strong>—</strong><small>Ratings of 4 or 5 stars</small></div></div>
    <div class="review-toolbar"><select class="field-control" id="review-game"><option value="">All games</option>${state.games.map((game) => `<option value="${esc(game)}" ${state.reviews.game === game ? "selected" : ""}>${esc(game)}</option>`).join("")}</select><select class="field-control" id="review-rating"><option value="">All ratings</option>${[5,4,3,2,1].map((rating) => `<option value="${rating}" ${state.reviews.rating === String(rating) ? "selected" : ""}>${rating} stars</option>`).join("")}</select><select class="field-control" id="review-sort"><option value="newest" ${state.reviews.sort === "newest" ? "selected" : ""}>Newest first</option><option value="highest" ${state.reviews.sort === "highest" ? "selected" : ""}>Highest rated</option></select></div>
    <div id="reviews-results" class="review-grid"><div class="loading-skeleton"></div><div class="loading-skeleton"></div><div class="loading-skeleton"></div></div><div id="review-pagination" class="pagination-controls"></div>
    ${state.schoolPreviewEnabled ? `<section class="community-section simulated-reviews-section"><div class="section-heading"><div><h2>Simulated Marketplace Reviews</h2><p>Separate sample content; these are not genuine customer reviews or verified transactions.</p></div><span class="simulation-review-tag">SIMULATED · <span id="simulated-review-count">—</span></span></div><div id="simulated-review-results" class="review-grid"><div class="loading-skeleton"></div></div><div id="simulated-review-pagination" class="pagination-controls"></div></section>` : ""}`;
  await loadReviewResults();
  if (state.schoolPreviewEnabled) await loadSimulatedReviewResults();
}
function schoolPreviewListingCard(listing) {
  const status = String(listing.status || "active").toLowerCase();
  return `<article class="listing-card">
    <div class="listing-image-wrap"><img class="listing-image" src="${esc(listing.image)}" alt="${esc(listing.title)}" loading="lazy"><span class="listing-status status-${esc(status)}">${esc(listing.status)}</span></div>
    <div class="listing-body"><div class="listing-game">${esc(listing.game)}</div>
    <a class="listing-title" href="#school-preview" data-action="school-preview-listing" data-id="${esc(listing.public_id)}"><h3>${esc(listing.title)}</h3></a>
    <p class="listing-description">${esc(listing.description)}</p>
    <div class="listing-footer"><span class="seller-line">${avatar({ avatar: listing.seller_avatar, username: listing.seller_username }, "avatar-sm")}<span>${esc(listing.seller_name)}<small>@${esc(listing.seller_username)}</small></span></span><span class="listing-price">₱${Number(listing.price_php).toLocaleString("en-PH")}</span></div>
    <div class="listing-card-bottom"><time>${date(listing.created_at)}</time><button class="btn btn-secondary btn-small" data-action="school-preview-listing" data-id="${esc(listing.public_id)}">View Listing <span aria-hidden="true">→</span></button></div></div></article>`;
}
function schoolPreviewReviewCard(review) {
  const reviewer = { username: review.reviewer_username, display_name: review.reviewer_display_name, avatar: review.reviewer_avatar };
  return `<article class="review-card"><header class="review-card-head">${avatar(reviewer)}<div class="review-author"><strong>${esc(reviewer.display_name)}</strong><span>@${esc(reviewer.username)}</span></div><time>${date(review.created_at)}</time></header>
    <div class="review-card-rating">${stars(review.rating)} <strong>${review.rating}.0</strong></div><p>“${esc(review.body)}”</p>
    <footer><span class="review-game">${esc(review.game)}</span><span>Seller ${esc(review.seller_display_name)} (@${esc(review.seller_username)})</span></footer></article>`;
}
function schoolPreviewMemberCard(member) {
  return `<article class="community-card"><div class="community-card-top">${avatar(member, "avatar-lg")}</div>
    <div class="community-name">${esc(member.display_name)}</div><div class="community-handle">@${esc(member.username)}</div>
    <div class="community-role">Community profile · ${esc(member.status)}</div>
    <div class="community-joined">Joined ${date(member.created_at)}</div></article>`;
}
async function schoolPreviewPage() {
  if (!state.schoolPreviewEnabled) {
    appRoot.innerHTML = `<section class="panel">${pageHeading("Marketplace", "Marketplace unavailable", "Marketplace listings are unavailable in this environment.")}</section>`;
    return;
  }
  state.schoolPreview = { listingPage: 1, reviewPage: 1, memberPage: 1, allListings: false, requestId: ++schoolPreviewRequestId, listings: [] };
  appRoot.innerHTML = `<h1 class="page-title">TradeGuard Marketplace</h1><p class="page-description">Discover gaming listings, connect with sellers, and explore the community.</p>
    <div class="school-preview-metrics"><article class="summary-card"><span>GAME LISTINGS</span><strong id="school-preview-listing-count">—</strong><small>Available listings</small></article><article class="summary-card"><span>COMMUNITY REVIEWS</span><strong id="school-preview-review-count">—</strong><small>Player feedback</small></article><article class="summary-card"><span>COMMUNITY MEMBERS</span><strong id="school-preview-member-count">—</strong><small>Member profiles</small></article></div>
    <section class="community-section"><div class="section-heading"><div><h2>Featured Listings</h2><p>Selected listings from across the game categories.</p></div></div><div id="school-preview-featured" class="listing-grid"><div class="loading-skeleton"></div></div><button class="btn btn-secondary btn-small" data-action="school-preview-all-listings">View All Listings</button></section>
    <section class="community-section"><div class="section-heading"><div><h2>Recently Listed</h2><p>Newest published listings first.</p></div></div><div id="school-preview-recent" class="listing-grid"><div class="loading-skeleton"></div></div></section>
    <section class="community-section" id="school-preview-all-section" hidden><div class="section-heading"><div><h2>All Game Listings</h2><p>Browse all listings, 20 per page.</p></div><span id="school-preview-listing-page-label"></span></div><div id="school-preview-all-listings" class="listing-grid"></div><div id="school-preview-listing-pagination" class="pagination-controls"></div></section>
    <section class="community-section"><div class="section-heading"><div><h2>Community Reviews</h2><p>Feedback from players across the community.</p></div><span id="school-preview-review-page-label"></span></div><div id="school-preview-reviews" class="review-grid"><div class="loading-skeleton"></div></div><div id="school-preview-review-pagination" class="pagination-controls"></div></section>
    <section class="community-section"><div class="section-heading"><div><h2>Community Members</h2><p>Meet players in the TradeGuard community.</p></div><span id="school-preview-member-page-label"></span></div><div id="school-preview-members" class="community-grid"><div class="loading-skeleton"></div></div><div id="school-preview-member-pagination" class="pagination-controls"></div></section>`;
  try {
    await loadSchoolPreviewData();
  } catch (error) { setToast(error.message); }
}
function schoolPreviewPager(kind, page, totalPages) {
  if (totalPages <= 1) return "";
  return `<button class="btn btn-secondary btn-small" data-action="school-preview-page" data-kind="${kind}" data-page="${page - 1}" ${page <= 1 ? "disabled" : ""}>Previous</button><span>Page ${page} of ${totalPages}</span><button class="btn btn-secondary btn-small" data-action="school-preview-page" data-kind="${kind}" data-page="${page + 1}" ${page >= totalPages ? "disabled" : ""}>Next</button>`;
}
async function loadSchoolPreviewData() {
  const requestId = ++schoolPreviewRequestId;
  state.schoolPreview.requestId = requestId;
  const params = new URLSearchParams({
    allListings: String(state.schoolPreview.allListings),
    listingPage: String(state.schoolPreview.listingPage),
    reviewPage: String(state.schoolPreview.reviewPage),
    memberPage: String(state.schoolPreview.memberPage)
  });
  const data = await api(`/school-preview?${params}`);
  if (requestId !== state.schoolPreview.requestId || !document.getElementById("school-preview-featured")) return;
  const setCount = (id, count) => {
    const target = document.getElementById(id);
    if (target) target.textContent = `${Number(count || 0).toLocaleString()}${Number(count) > 0 ? "+" : ""}`;
  };
  setCount("school-preview-listing-count", data.listingCount);
  setCount("school-preview-review-count", data.reviewCount);
  setCount("school-preview-member-count", data.memberCount);
  state.schoolPreview.listings = [...data.featuredListings, ...data.recentListings, ...data.listings];
  document.getElementById("school-preview-featured").innerHTML = data.featuredListings.length
    ? data.featuredListings.map(schoolPreviewListingCard).join("")
    : emptyState("No simulated listings available", "Run npm run seed:demo to create the school-project catalog.");
  document.getElementById("school-preview-recent").innerHTML = data.recentListings.length
    ? data.recentListings.map(schoolPreviewListingCard).join("")
    : emptyState("No simulated listings available", "Run npm run seed:demo to create the school-project catalog.");
  const allSection = document.getElementById("school-preview-all-section");
  const allButton = document.querySelector('[data-action="school-preview-all-listings"]');
  allSection.hidden = !state.schoolPreview.allListings;
  allButton.textContent = state.schoolPreview.allListings ? "Hide All Listings" : "View All Listings";
  if (state.schoolPreview.allListings) {
    document.getElementById("school-preview-all-listings").innerHTML = data.listings.length
      ? data.listings.map(schoolPreviewListingCard).join("")
      : emptyState("No simulated listings available", "Run npm run seed:demo to create the school-project catalog.");
    document.getElementById("school-preview-listing-page-label").textContent = `${data.listingCount.toLocaleString()} listings`;
    document.getElementById("school-preview-listing-pagination").innerHTML = schoolPreviewPager("listings", data.listingPage, data.listingTotalPages);
  }
  document.getElementById("school-preview-reviews").innerHTML = data.reviews.length
    ? data.reviews.map(schoolPreviewReviewCard).join("")
    : emptyState("No simulated reviews available", "Run npm run seed:demo to create the school-project reviews.");
  document.getElementById("school-preview-review-page-label").textContent = `${data.reviewCount.toLocaleString()} reviews`;
  document.getElementById("school-preview-review-pagination").innerHTML = schoolPreviewPager("reviews", data.reviewPage, data.reviewTotalPages);
  document.getElementById("school-preview-members").innerHTML = data.members.length
    ? data.members.map(schoolPreviewMemberCard).join("")
    : emptyState("No simulated profiles available", "Run npm run seed:demo to create the school-project members.");
  document.getElementById("school-preview-member-page-label").textContent = `${data.memberCount.toLocaleString()} members`;
  document.getElementById("school-preview-member-pagination").innerHTML = schoolPreviewPager("members", data.memberPage, data.memberTotalPages);
}
async function loadReviewResults() {
  const target = document.getElementById("reviews-results");
  if (!target) return;
  const requestId = ++state.reviews.requestId;
  const params = new URLSearchParams({ game: state.reviews.game, rating: state.reviews.rating, sort: state.reviews.sort, page: String(state.reviews.page) });
  try {
    const data = await api(`/reviews?${params}`);
    if (requestId !== state.reviews.requestId || !target.isConnected) return;
    const summary = document.getElementById("review-summary");
    const summaryData = data.summary.verified;
    summary.innerHTML = `<div class="summary-card"><span>VERIFIED REVIEWS</span><strong>${summaryData.total || 0}</strong><small>Completed transactions only</small></div><div class="summary-card"><span>AVERAGE RATING</span><strong>${summaryData.average ? `${Number(summaryData.average).toFixed(1)} / 5` : "—"}</strong><small>Eligible transaction reviews</small></div><div class="summary-card"><span>POSITIVE FEEDBACK</span><strong>${summaryData.positive ?? "—"}${summaryData.total ? "%" : ""}</strong><small>Ratings of 4 or 5 stars</small></div>`;
    const verifiedReviews = data.reviews.filter(isVerifiedReview);
    target.innerHTML = verifiedReviews.length ? verifiedReviews.map(reviewCard).join("") : emptyState("No reviews match these filters", "Try another game, rating, or sort order.");
    const pagination = document.getElementById("review-pagination");
    if (pagination) pagination.innerHTML = data.totalPages > 1 ? `<button class="btn btn-secondary btn-small" data-action="review-page" data-page="${data.page - 1}" ${data.page <= 1 ? "disabled" : ""}>Previous</button><span>Page ${data.page} / ${data.totalPages}</span><button class="btn btn-secondary btn-small" data-action="review-page" data-page="${data.page + 1}" ${data.page >= data.totalPages ? "disabled" : ""}>Next</button>` : "";
  } catch (error) { if (requestId === state.reviews.requestId) target.innerHTML = emptyState("Reviews unavailable", error.message); }
}
async function loadSimulatedReviewResults() {
  const target = document.getElementById("simulated-review-results");
  if (!target) return;
  const page = state.schoolPreview.reviewPage;
  try {
    const data = await api(`/school-preview?reviewPage=${page}`);
    if (!target.isConnected || page !== state.schoolPreview.reviewPage) return;
    target.innerHTML = data.reviews.length
      ? data.reviews.map(schoolPreviewReviewCard).join("")
      : emptyState("No simulated reviews available", "The separate sample review dataset is empty.");
    document.getElementById("simulated-review-count").textContent = `${data.reviewCount.toLocaleString()} total`;
    document.getElementById("simulated-review-pagination").innerHTML = schoolPreviewPager("simulated-reviews", data.reviewPage, data.reviewTotalPages);
  } catch (error) {
    if (target.isConnected) target.innerHTML = emptyState("Simulated reviews unavailable", error.message);
  }
}
async function communityPage() {
  const data = await api("/community");
  const filter = state.communityFilter;
  const sections = filter === "all" ? [
    ["Featured middlemen", "Authorized staff profiles.", data.middlemen],
    ["Top-rated sellers", "Ratings use eligible completed-transaction reviews.", [...data.sellers].sort((a,b) => (b.rating || 0) - (a.rating || 0))],
    ["Community members", "Registered players on TradeGuard.", data.members],
    ["Recently joined members", "Newest active community accounts.", data.recentMembers]
  ] : [[filter === "middlemen" ? "Middlemen" : filter === "sellers" ? "Sellers" : "Members", "Active registered community profiles.", data[filter === "middlemen" ? "middlemen" : filter === "sellers" ? "sellers" : "members"]]];
  appRoot.innerHTML = `${pageHeading("Community directory", "MEET THE <span class='gradient-text'>TRADEGUARD COMMUNITY</span>", "Discover registered players, sellers, and authorized middlemen.")}<div class="community-proof"><span class="proof-shield">◈</span><div><strong>REAL COMMUNITY PROFILES</strong><p>Profiles are drawn from active registered accounts. Ratings reflect eligible completed transactions.</p></div><a class="btn btn-primary btn-small" href="${state.user ? "#request" : "#register"}">Join TradeGuard ↗</a></div>
    <div class="community-filter">${[["all","All profiles"],["middlemen","Middlemen"],["sellers","Sellers"],["members","Members"]].map(([value,label]) => `<button class="filter-chip ${filter === value ? "active" : ""}" data-action="community-filter" data-filter="${value}">${label}</button>`).join("")}</div>
    ${sections.map(([title,subtitle,people]) => `<section class="community-section"><div class="section-heading"><div><h2>${title}</h2><p>${subtitle}</p></div><span class="profile-count">${people.length} ${people.length === 1 ? "PROFILE" : "PROFILES"}</span></div><div class="community-grid">${people.length ? people.map(communityCard).join("") : emptyState("No profiles here yet", "Registered accounts will appear here as the community grows.")}</div></section>`).join("")}`;
}
function categoriesPage() {
  return `${pageHeading("Game categories", "Your next game,<br><span class='gradient-text'>your next trade.</span>", "Browse active community listings by game.")}<div class="category-grid">${state.marketplaceCategories.map((category, i) => `<a class="category-card" href="#marketplace?game=${encodeURIComponent(category.name)}"><span>${Number(category.listing_count || 0)} ACTIVE LISTINGS</span><strong>${esc(category.name)}</strong></a>`).join("")}</div>`;
}

function authPage(mode) {
  const registering = mode === "register";
  appRoot.innerHTML = `<div class="auth-wrap"><section class="auth-card"><a class="brand auth-brand" href="#home"><span class="brand-mark"><img src="/favicon.svg" alt=""></span><span>TRADE<span class="brand-accent">GUARD</span><small>SECURE GAMING TRADES</small></span></a><div class="eyebrow">Welcome to TradeGuard</div><h1>${registering ? "Join the community." : "Welcome back."}</h1><p>${registering ? "Create your account to request a middleman, follow your trades and save listings." : "Sign in to see your requests, conversations and account dashboard."}</p>
    <form data-form="${registering ? "register" : "login"}">${registering ? `<div class="form-field"><label for="display-name">Display name</label><input id="display-name" name="displayName" required minlength="2" maxlength="48" autocomplete="name" placeholder="How players know you"></div><div class="form-field"><label for="username">Username</label><input id="username" name="username" required minlength="3" maxlength="24" autocomplete="username" placeholder="player_name"></div>` : ""}
      <div class="form-field"><label for="email">Email address</label><input id="email" name="email" required type="email" maxlength="254" autocomplete="email" placeholder="you@example.com"></div>
      <div class="form-field"><label for="password">Password${registering ? " · 10 characters minimum" : ""}</label><input id="password" name="password" required type="password" ${registering ? "minlength='10'" : ""} autocomplete="${registering ? "new-password" : "current-password"}" placeholder="${registering ? "Choose a secure password" : "Enter your password"}"></div>
      <button class="btn btn-primary" style="width:100%;margin-top:6px" type="submit">${registering ? "Create account" : "Sign in"} <span>→</span></button><div class="form-error" aria-live="polite"></div></form>
    <p class="auth-switch">${registering ? "Already have an account?" : "New to TradeGuard?"} <a href="#${registering ? "login" : "register"}">${registering ? "Sign in" : "Create an account"}</a></p>
    ${registering ? `<div class="account-note">New accounts start as regular users. Staff access is assigned by an administrator.</div>` : ""}
    </section></div>`;
}
function formError(form, error, fieldErrors = {}) {
  const element = form.querySelector(".form-error");
  form.querySelectorAll('[aria-invalid="true"]').forEach((control) => control.removeAttribute("aria-invalid"));
  if (!element) return;
  if (!error) { element.innerHTML = ""; return; }
  const rows = Object.entries(fieldErrors).map(([field, message]) => {
    const control = form.elements.namedItem(field);
    if (control && typeof control.setAttribute === "function") control.setAttribute("aria-invalid", "true");
    const label = control?.closest?.(".form-field")?.querySelector("label")?.textContent?.trim() || field;
    return `<li><strong>${esc(label)}:</strong> ${esc(message)}</li>`;
  });
  element.innerHTML = `<div class="inline-alert">${esc(error)}${rows.length ? `<ul class="field-error-list">${rows.join("")}</ul>` : ""}</div>`;
  form.querySelector('[aria-invalid="true"]')?.focus();
}
function formBusy(form, busy, label) {
  const button = form.querySelector('button[type="submit"]');
  if (!button) return;
  button.disabled = busy;
  if (busy) { button.dataset.original = button.innerHTML; button.textContent = label || "Please wait…"; }
  else if (button.dataset.original) { button.innerHTML = button.dataset.original; delete button.dataset.original; }
}
async function submitAuth(form, mode) {
  formError(form, "");
  formBusy(form, true, mode === "login" ? "Signing in…" : "Creating account…");
  const body = Object.fromEntries(new FormData(form).entries());
  try {
    const result = await api(`/auth/${mode}`, { method: "POST", body });
    state.user = result.user;
    if (result.csrfToken) state.csrf = result.csrfToken;
    updateHeader();
    setToast(mode === "register" ? "Your account is ready." : `Welcome back, ${result.user.display_name}.`);
    go("dashboard");
  } catch (error) { formError(form, error.message, error.fieldErrors); }
  finally { formBusy(form, false); }
}

function requestPage() {
  if (!state.user) { go("login"); return; }
  appRoot.innerHTML = `<div class="form-card">${pageHeading("TradeGuard service", "Request a <span class='gradient-text'>middleman.</span>", "Tell us about your trade. Your request is private to you and authorized staff.")}<section class="panel"><form data-form="request"><div class="form-grid">
    <div class="form-field"><label>Request title</label><input name="title" required minlength="4" maxlength="100" placeholder="e.g. Valorant skin collection exchange"></div>
    <div class="form-field"><label>Game</label><select name="game" required>${state.games.map((game) => `<option>${esc(game)}</option>`).join("")}</select></div>
    <div class="form-field"><label>Transaction type</label><select name="transactionType" required><option>In-game items</option><option>Account trade</option><option>Coaching or service</option><option>Gaming accessories</option><option>Other</option></select></div>
    <div class="form-field"><label>Transaction amount <span>(approximate USD value)</span></label><input name="amount" type="number" min="0.01" max="100000" step="0.01" required placeholder="0.00"></div>
    <div class="form-field"><label>Buyer username</label><input name="buyerUsername" required minlength="2" maxlength="48" placeholder="Buyer’s in-game username"></div>
    <div class="form-field"><label>Seller username</label><input name="sellerUsername" required minlength="2" maxlength="48" placeholder="Seller’s in-game username"></div>
    <div class="form-field"><label>Preferred middleman <span>(optional)</span></label><select name="preferredMiddleman" id="preferred-middleman"><option value="">No preference</option></select></div>
    <div class="form-field"><label>Discord or contact information</label><input name="contact" required minlength="3" maxlength="120" placeholder="Your Discord username or contact"></div></div>
    <div class="form-field"><label>Transaction description</label><textarea name="description" required minlength="10" maxlength="1200" placeholder="What is being traded? Include any agreed terms."></textarea></div>
    <div class="form-field"><label>Additional notes <span>(optional)</span></label><textarea name="notes" maxlength="1000" placeholder="Anything else your middleman should know?"></textarea></div>
    <p class="form-footnote">Submitting a request does not create a sale or move funds. TradeGuard does not hold items, accounts, or payments. Only share the contact information needed to coordinate this request.</p><div class="form-error"></div><button class="btn btn-primary" type="submit">Submit request <span>→</span></button></form></section></div>`;
  api("/middlemen").then(({ middlemen }) => {
    const select = document.getElementById("preferred-middleman");
    if (select) select.insertAdjacentHTML("beforeend", middlemen.map((person) => `<option value="${person.id}">${esc(person.display_name)} (@${esc(person.username)})</option>`).join(""));
  }).catch((error) => setToast(error.message));
}
async function requestDetails(id) {
  if (!state.user) { go("login"); return; }
  const data = await api(`/requests/${encodeURIComponent(id)}`);
  const request = data.request;
  const stages = ["Pending", "Under Review", "Accepted", "Middleman Assigned", "In Progress", "Completed"];
  const current = request.status === "Rejected" || request.status === "Cancelled" ? -1 : stages.indexOf(request.status);
  appRoot.innerHTML = `<div class="breadcrumb"><a href="#dashboard">My dashboard</a> / Request ${esc(request.public_id)}</div><div class="detail-layout"><section><div class="eyebrow">Middleman request</div><h1 class="page-title">${esc(request.title)}</h1><p class="page-description">${esc(request.game)} · Submitted ${date(request.created_at)}</p><div class="panel" style="margin-top:15px"><div style="display:flex;justify-content:space-between;align-items:center"><h2>Request progress</h2>${statusBadge(request.status)}</div>
    <div class="detail-stats">${stages.map((stage, index) => `<div class="detail-stat"><span class="muted-label">STEP 0${index + 1}</span><strong style="color:${index <= current ? "#c4b1ff" : "#6e7487"}">${esc(stage)}</strong></div>`).join("")}</div>
    ${["Rejected", "Cancelled"].includes(request.status) ? `<div class="inline-alert">This request is ${esc(request.status.toLowerCase())}. Contact support if you need help.</div>` : ""}
    <div class="detail-stats"><div class="detail-stat"><span class="muted-label">Request ID</span><strong>${esc(request.public_id)}</strong></div><div class="detail-stat"><span class="muted-label">Approx. value</span><strong>${money(request.amount)}</strong></div><div class="detail-stat"><span class="muted-label">Buyer</span><strong>${esc(request.buyer_username)}</strong></div><div class="detail-stat"><span class="muted-label">Seller</span><strong>${esc(request.seller_username)}</strong></div></div>
    <h3 style="font-size:12px">Trade details</h3><p class="detail-description">${esc(request.description)}</p><p class="muted-label">Contact: ${esc(request.contact)}</p></div>
    ${data.transaction ? `<div class="panel" style="margin-top:13px"><h2>Transaction workspace</h2><p class="page-description">A middleman is assigned. Continue the conversation in your private transaction room.</p><a class="btn btn-primary btn-small" href="${data.conversation ? `#conversation/${data.conversation.id}` : `#transaction/${data.transaction.id}`}">Open private conversation →</a></div>` : ""}</section>
    <aside class="panel"><h2>Request summary</h2><p class="detail-description">${request.transaction_type ? esc(request.transaction_type) : "Trade"} · ${esc(request.game)}</p><div class="detail-stat"><span class="muted-label">Assigned middleman</span><strong>${esc(request.middleman_username || "Waiting for assignment")}</strong></div><div class="detail-stat" style="margin-top:9px"><span class="muted-label">Last updated</span><strong>${date(request.updated_at)}</strong></div><p class="form-footnote" style="margin-top:14px">A TradeGuard middleman coordinates communication. The platform does not hold funds or items.</p>${request.requester_id === state.user.id && ["Pending", "Under Review"].includes(request.status) ? `<button class="btn btn-ghost btn-small" style="margin-top:14px" data-action="cancel-request" data-id="${request.id}">Cancel this request</button>` : ""}</aside></div>`;
}

const dashboardSections = [["overview", icons.overview, "Overview"], ["inbox", "✉", "My Inbox"], ["requests", icons.requests, "My requests"], ["transactions", icons.transactions, "My transactions"], ["reviews", icons.reviews, "My reviews"], ["saved", icons.saved, "Saved listings"], ["marketplace", icons.listings, "Marketplace activity"], ["notifications", icons.notifications, "Notifications"], ["settings", icons.settings, "Account settings"]];
async function dashboardPage() {
  if (!state.user) { go("login"); return; }
  const [data, inbox, listings, inquiries] = await Promise.all([
    api("/dashboard"), api("/conversations"), api("/listings/mine"), api("/listing-inquiries")
  ]);
  const section = dashboardSections.some(([key]) => key === state.dashSection) ? state.dashSection : "overview";
  const content = dashboardContent(data, section, inbox.conversations, { listings: listings.listings, inquiries: inquiries.inquiries });
  appRoot.innerHTML = `<div class="dashboard-layout"><aside class="dashboard-sidebar"><div class="dashboard-user">${avatar(state.user)}<strong>${esc(state.user.display_name)}</strong><small>@${esc(state.user.username)} · ${esc(state.user.role)}</small></div>${dashboardSections.map(([key, icon, label]) => `<button class="dash-tab ${section === key ? "active" : ""}" data-action="dash-section" data-section="${key}">${icon}<span>${label}</span></button>`).join("")}</aside><section class="dashboard-content"><div class="dashboard-welcome"><div><div class="eyebrow">Player dashboard</div><h1>${section === "overview" ? `Welcome, ${esc(state.user.display_name)}.` : esc(dashboardSections.find(([key]) => key === section)?.[2])}</h1><p>${section === "overview" ? "Your trade activity and account, all in one place." : "Your private TradeGuard account activity."}</p></div>${section === "overview" ? `<a class="btn btn-primary btn-small" href="#request">New request <span>+</span></a>` : ""}</div>${content}</section></div>`;
}
function requestTable(requests) {
  if (!requests.length) return emptyState("No requests yet", "When you submit a request, its progress will show here.", `<a class="btn btn-primary btn-small" href="#request">Request a middleman</a>`);
  return `<div class="table-wrap"><table><thead><tr><th>Request</th><th>Game</th><th>Amount</th><th>Status</th><th>Updated</th><th></th></tr></thead><tbody>${requests.map((request) => `<tr><td><strong>${esc(request.title)}</strong><br><span class="muted-label">${esc(request.public_id)}</span></td><td>${esc(request.game)}</td><td>${money(request.amount)}</td><td>${statusBadge(request.status)}</td><td>${date(request.updated_at)}</td><td><a class="text-link" href="#request/${request.id}">Details →</a></td></tr>`).join("")}</tbody></table></div>`;
}
function transactionTable(transactions) {
  if (!transactions.length) return emptyState("No transactions yet", "A transaction room appears after a middleman is assigned.");
  return `<div class="table-wrap"><table><thead><tr><th>Transaction</th><th>Game</th><th>Middleman</th><th>Status</th><th></th></tr></thead><tbody>${transactions.map((transaction) => `<tr><td><strong>${esc(transaction.title)}</strong><br><span class="muted-label">${esc(transaction.public_id)}</span></td><td>${esc(transaction.game)}</td><td>${esc(transaction.middleman_username || "Unassigned")}</td><td>${statusBadge(transaction.status)}</td><td><a class="text-link" href="#transaction/${transaction.id}">Open →</a></td></tr>`).join("")}</tbody></table></div>`;
}
function inboxList(conversations) {
  if (!conversations.length) return emptyState("Your inbox is quiet", "When a middleman accepts your request or you are added to a conversation, it will appear here.");
  return `<div class="inbox-list">${conversations.map((conversation) => {
    const others = conversation.participants.filter((person) => person.user_id !== state.user.id && !person.left_at);
    const counterpart = others.find((person) => person.role === "middleman") || others[0];
    return `<a class="inbox-card" href="#conversation/${conversation.id}"><div class="inbox-avatar">${avatar(counterpart || { username: "TradeGuard" }, "avatar-lg")}${conversation.unread_count ? `<span class="unread-dot"></span>` : ""}</div><div class="inbox-card-copy"><div class="inbox-card-heading"><strong>${esc(conversation.title)}</strong><span>${date(conversation.last_message_at || conversation.updated_at)}</span></div><div class="inbox-card-meta"><span>${esc(conversation.game)} · ${esc(conversation.public_id)}</span></div><p>${esc(conversation.last_message || `${others.length} conversation participant${others.length === 1 ? "" : "s"}`)}</p><div class="inbox-card-foot"><span>${others.map((person) => `@${esc(person.username)}`).join(" · ") || "No other active participants"}</span>${conversation.unread_count ? `<b>${conversation.unread_count} unread</b>` : ""}</div></div></a>`;
  }).join("")}</div>`;
}
function dashboardContent(data, section, conversations = [], marketplace = { listings: [], inquiries: [] }) {
  if (section === "overview") return `<div class="dashboard-stats"><div class="panel"><span class="muted-label">Middleman requests</span><strong>${data.requests.length}</strong></div><div class="panel"><span class="muted-label">Active transactions</span><strong>${data.transactions.filter((item) => !["Completed", "Cancelled"].includes(item.status)).length}</strong></div><div class="panel"><span class="muted-label">Completed transactions</span><strong>${data.transactions.filter((item) => item.status === "Completed").length}</strong></div><div class="panel"><span class="muted-label">Verified reviews</span><strong>${data.reviews.length}</strong></div><div class="panel"><span class="muted-label">Saved listings</span><strong>${data.favorites.length}</strong></div><div class="panel"><span class="muted-label">Open seller inquiries</span><strong>${marketplace.inquiries.filter((item) => item.status === "open").length}</strong></div></div><div class="section-heading"><div><h2>Recent requests</h2><p>Track your latest middleman requests.</p></div><button class="text-link" data-action="dash-section" data-section="requests">View all →</button></div>${requestTable(data.requests.slice(0, 4))}<div class="section-heading"><div><h2>Notifications</h2><p>Updates from your TradeGuard activity.</p></div><button class="text-link" data-action="dash-section" data-section="notifications">See all →</button></div>${notificationList(data.notifications.slice(0, 3))}`;
  if (section === "requests") return `<div class="section-heading"><div><h2>My middleman requests</h2><p>Open a request to see details and progress.</p></div><a class="btn btn-primary btn-small" href="#request">New request +</a></div>${requestTable(data.requests)}`;
  if (section === "transactions") return `<div class="section-heading"><div><h2>My transactions</h2><p>Your private transaction rooms and verified trade history.</p></div></div>${transactionTable(data.transactions)}`;
  if (section === "inbox") return inboxList(conversations);
  if (section === "reviews") return `<div class="section-heading"><div><h2>My reviews</h2><p>Reviews are linked to your completed transactions.</p></div></div>${data.reviews.length ? data.reviews.map((review) => `<div class="panel" style="margin-bottom:10px"><div class="review-heading"><strong>Review for @${esc(review.reviewee_username)}</strong>${stars(review.rating)}</div><p class="review-body">${esc(review.body)}</p>${review.verified_transaction === 1 ? `<span class="verified-badge">✓ Verified Transaction · ${esc(review.public_id)}</span>` : ""}<button class="btn btn-ghost btn-small" data-action="edit-review" data-id="${review.id}" data-rating="${review.rating}" data-body="${esc(review.body)}">Edit</button><button class="btn btn-ghost btn-small" data-action="delete-review" data-id="${review.id}">Delete</button></div>`).join("") : emptyState("No reviews yet", "After a completed TradeGuard transaction, you can leave verified feedback.")}`;
  if (section === "saved") return data.favorites.length ? `<div class="listing-grid">${data.favorites.map((listing) => listingCard({ ...listing, favorited: true })).join("")}</div>` : emptyState("No saved listings", "Save listings to find them here.", `<a class="btn btn-secondary btn-small" href="#marketplace">Browse marketplace</a>`);
  if (section === "marketplace") return `<div class="section-heading"><div><h2>Your listings</h2><p>Create and manage listings published from your account.</p></div><button class="btn btn-primary btn-small" data-action="new-own-listing">Create a listing</button></div>${sellerListingTable(marketplace.listings)}<div class="section-heading"><div><h2>Seller inquiries</h2><p>Private messages between registered buyers and sellers.</p></div></div>${inquiryList(marketplace.inquiries)}`;
  if (section === "notifications") return notificationList(data.notifications, true);
  if (section === "settings") return `<div class="panel"><h2>Profile settings</h2><form data-form="profile"><div class="form-field"><label>Display name</label><input name="displayName" value="${esc(state.user.display_name)}" maxlength="48" required></div><div class="form-field"><label>Profile picture URL <span>(secure HTTPS image URL)</span></label><input name="avatar" value="${esc(state.user.avatar || "")}" maxlength="500" placeholder="https://example.com/avatar.png"></div><div class="form-field"><label>Username</label><input value="${esc(state.user.username)}" disabled></div><div class="form-field"><label>Account role</label><input value="${esc(state.user.role)}" disabled></div><div class="form-error"></div><button class="btn btn-primary" type="submit">Save profile</button></form><hr style="border:0;border-top:1px solid var(--line);margin:22px 0"><h3 style="font-size:13px">Interested in becoming a middleman?</h3><p class="page-description">Share your experience for admin review. Staff access is not self-assigned.</p><form data-form="application"><div class="form-field"><textarea name="experience" minlength="30" required placeholder="Tell us about your trading experience, communication skills, and availability."></textarea></div><div class="form-error"></div><button class="btn btn-secondary btn-small" type="submit">Apply to become a middleman</button></form></div>`;
}
function sellerListingTable(listings) {
  if (!listings.length) return emptyState("No listings yet", "Create a listing to start receiving marketplace inquiries.");
  return `<div class="table-wrap"><table><thead><tr><th>Listing</th><th>Game</th><th>Price</th><th>Status</th><th>Manage</th></tr></thead><tbody>${listings.map((item) => `<tr><td><strong>${esc(item.title)}</strong><br><span class="muted-label">Updated ${date(item.created_at)}</span></td><td>${esc(item.game)}</td><td>${money(item.price)}</td><td>${statusBadge(item.status)}</td><td><div class="table-actions"><button class="btn btn-secondary btn-small" data-action="edit-listing" data-id="${item.id}">Edit</button><button class="btn btn-ghost btn-small" data-action="listing-status" data-id="${item.id}" data-status="${item.status === "active" ? "paused" : "active"}">${item.status === "active" ? "Pause" : "Resume"}</button><button class="btn btn-ghost btn-small" data-action="remove-listing" data-id="${item.id}">Remove</button></div></td></tr>`).join("")}</tbody></table></div>`;
}
function inquiryList(inquiries) {
  if (!inquiries.length) return emptyState("No marketplace inquiries", "Messages about your listings will appear here.");
  return `<div class="inbox-list">${inquiries.map((item) => {
    const counterpart = item.buyer_id === state.user.id ? { username: item.seller_username, display_name: item.seller_name, avatar: item.seller_avatar } : { username: item.buyer_username, display_name: item.buyer_name, avatar: item.buyer_avatar };
    return `<a class="inbox-card" href="#inquiry/${item.id}"><div class="inbox-avatar">${avatar(counterpart, "avatar-lg")}</div><div class="inbox-card-copy"><div class="inbox-card-heading"><strong>${esc(item.listing_title)}</strong><span>${date(item.last_message_at || item.updated_at)}</span></div><div class="inbox-card-meta"><span>${esc(item.game)} · ${statusBadge(item.status)}</span></div><p>${esc(item.last_message || "No messages yet")}</p><div class="inbox-card-foot"><span>@${esc(counterpart.username)}</span><span>Open conversation →</span></div></div></a>`;
  }).join("")}</div>`;
}
async function inquiryPage(id) {
  if (!state.user) { go("login"); return; }
  const data = await api(`/listing-inquiries/${encodeURIComponent(id)}`);
  const inquiry = data.inquiry;
  appRoot.innerHTML = `<div class="breadcrumb"><a href="#dashboard">My dashboard</a> / <a href="#dashboard">Marketplace activity</a> / Inquiry</div><div class="dashboard-welcome"><div><div class="eyebrow">LISTING INQUIRY</div><h1>${esc(inquiry.listing_title)}</h1><p>${esc(inquiry.game)} · ${money(inquiry.price)} · @${esc(inquiry.seller_username)}</p></div>${statusBadge(inquiry.status)}</div><div class="detail-layout"><section class="panel"><h2>Conversation</h2><div class="chat-box conversation-messages">${data.messages.map((message) => `<article class="chat-message ${message.sender_id === state.user.id ? "mine" : ""}">${avatar({ username: message.sender_username, display_name: message.sender_name, avatar: message.sender_avatar }, "avatar-sm")}<div class="chat-message-body"><header><strong>@${esc(message.sender_username)}</strong><time>${time(message.created_at)}</time></header><p>${esc(message.body)}</p></div></article>`).join("")}</div>${inquiry.status === "open" ? `<form data-form="inquiry-reply" data-id="${inquiry.id}" class="chat-form"><input class="field-control" name="message" maxlength="1200" required placeholder="Write a message…"><button class="btn btn-primary btn-small" type="submit">Send</button><div class="form-error"></div></form>` : emptyState("Inquiry closed", "This seller conversation is no longer accepting messages.")}</section><aside><div class="panel"><h2>Listing</h2><img class="detail-image" src="${esc(inquiry.image)}" alt="${esc(inquiry.listing_title)}"><p><a class="text-link" href="#listing/${inquiry.listing_id}">View listing →</a></p><div class="product-seller">${avatar({ username: inquiry.seller_username, display_name: inquiry.seller_name, avatar: inquiry.seller_avatar }, "avatar")}<div><strong>@${esc(inquiry.seller_username)}</strong><small>Seller</small></div></div></div><div class="panel" style="margin-top:13px"><h2>Participants</h2><p>@${esc(inquiry.buyer_username)} · Buyer</p><p>@${esc(inquiry.seller_username)} · Seller</p></div></aside></div>`;
}
function listingEditorMarkup(categories, listing = {}) {
  const images = listing.images || (listing.image ? [listing.image] : []);
  return `<p class="modal-copy">Publish real listing details from your account. Do not list services or transfers that violate a game's terms or applicable law. TradeGuard does not handle payments or delivery.</p><form data-form="listing-editor" ${listing.id ? `data-id="${listing.id}"` : ""}><div class="form-field"><label>Title</label><input name="title" maxlength="100" minlength="4" required value="${esc(listing.title || "")}"></div><div class="form-field"><label>Game</label><select name="game" required>${categories.map((item) => `<option ${listing.game === item.name ? "selected" : ""}>${esc(item.name)}</option>`).join("")}</select></div><div class="form-field"><label>Price (USD)</label><input name="price" type="number" min="0.01" max="1000000" step=".01" required value="${esc(listing.price || "")}"></div><div class="form-field"><label>Condition</label><select name="condition" required>${["New","Like new","Good","Fair","Digital service","Other"].map((item) => `<option ${listing.condition === item ? "selected" : ""}>${item}</option>`).join("")}</select></div><div class="form-field"><label>Image URLs <span>(one HTTPS URL per line; 1–5 images)</span></label><textarea name="images" required placeholder="https://example.com/image.jpg">${esc(images.join("\\n"))}</textarea></div><div class="form-field"><label>Description</label><textarea name="description" minlength="10" maxlength="2000" required>${esc(listing.description || "")}</textarea></div><div class="form-field"><label class="checkbox-label"><input type="checkbox" name="termsConfirmed" required> I confirm this listing complies with the game's terms, applicable law, and TradeGuard policies.</label></div><div class="form-error"></div><div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">${listing.id ? "Save changes" : "Publish listing"}</button></div></form>`;
}
function notificationList(notifications, all = false) {
  if (!notifications.length) return emptyState("You're all caught up", "New request and transaction updates will appear here.");
  return `<div class="panel">${notifications.map((notice) => `<div class="notification-item ${notice.read_at ? "read" : ""}"><span class="notification-dot"></span><div style="flex:1"><strong>${esc(notice.title)}</strong><p>${esc(notice.body)}</p><small>${date(notice.created_at)} · <a href="${esc(notice.href)}" class="text-link">Open</a></small></div>${all && !notice.read_at ? `<button class="btn btn-ghost btn-small" data-action="read-notification" data-id="${notice.id}">Mark read</button>` : ""}</div>`).join("")}</div>`;
}
function time(value) {
  if (!value) return "";
  const parsed = new Date(value.includes("Z") ? value : `${value.replace(" ", "T")}Z`);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
function conversationMessages(messages) {
  if (!messages.length) return `<div class="chat-empty">No messages yet. Start the conversation.</div>`;
  return messages.map((message) => `<article class="chat-message ${message.sender_id === state.user.id ? "mine" : ""} ${message.is_system ? "system" : ""}">
    ${!message.is_system ? avatar({ username: message.sender_username, display_name: message.sender_name, avatar: message.sender_avatar }, "avatar-sm") : `<span class="chat-system-icon">✦</span>`}
    <div class="chat-message-body"><header><strong>${message.is_system ? "TradeGuard system" : message.sender_is_legacy ? "Legacy message · inactive account" : `@${esc(message.sender_username)}`}</strong><time>${time(message.created_at)}</time></header>
    ${message.body ? `<p>${esc(message.body)}</p>` : ""}${message.attachment_url ? `<a href="${esc(message.attachment_url)}" target="_blank" rel="noopener"><img class="chat-attachment" src="${esc(message.attachment_url)}" alt="Shared image attachment" loading="lazy"></a>` : ""}
    ${message.sender_id === state.user.id && message.read_by_count ? `<small class="read-receipt">Seen by ${message.read_by_count}</small>` : ""}
    ${!message.is_system && state.user.role !== "admin" ? `<button class="message-report" data-action="report" data-type="message" data-id="${message.id}">Report</button>` : ""}</div></article>`).join("");
}
function conversationParticipants(participants, canManage, conversationId) {
  if (!participants.length) return emptyState("No participants", "This conversation has no active participants.");
  return `<div class="participant-list">${participants.map((person) => `<div class="participant-row">${avatar(person, "avatar-sm")}<div class="participant-copy"><strong>${person.is_demo ? "Inactive legacy account" : `@${esc(person.username)}`}</strong><small>${person.is_demo ? "Legacy historical participant · inactive" : `${esc(person.role)} · ${person.online ? "Online" : "Offline"}${person.added_by_username ? ` · added by @${esc(person.added_by_username)}` : ""}`}</small></div><span class="presence-dot ${person.online ? "online" : ""}" title="${person.is_demo ? "Inactive account" : person.online ? "Online" : "Offline"}"></span>${canManage && person.role === "participant" ? `<button class="btn btn-ghost btn-small" data-action="remove-participant" data-conversation="${conversationId}" data-user="${person.user_id}" title="Remove participant">Remove</button>` : ""}</div>`).join("")}</div>`;
}
async function inboxPage() {
  if (!state.user) { go("login"); return; }
  const { conversations } = await api("/conversations");
  appRoot.innerHTML = `<section class="page-section"><div class="dashboard-welcome"><div><div class="eyebrow">${["middleman", "admin"].includes(state.user.role) ? "STAFF COMMUNICATIONS" : "PRIVATE MESSAGES"}</div><h1>My Inbox.</h1><p>Your private TradeGuard conversations and transaction updates.</p></div></div>${inboxList(conversations)}</section>`;
}
async function conversationPage(id) {
  if (!state.user) { go("login"); return; }
  if (state.chatPoll) { clearInterval(state.chatPoll); state.chatPoll = null; }
  const data = await api(`/conversations/${encodeURIComponent(id)}`);
  const conversation = data.conversation;
  const canManage = data.can_manage_participants;
  const request = conversation;
  const events = data.events || [];
  appRoot.innerHTML = `<div class="breadcrumb"><a href="#inbox">My Inbox</a> / ${esc(request.public_id)}</div>
    <div class="dashboard-welcome"><div><div class="eyebrow">PRIVATE TRANSACTION CONVERSATION</div><h1>${esc(request.title)}</h1><p>${esc(request.game)} · ${esc(request.public_id)} · ${request.transaction_status || request.request_status}</p></div>${statusBadge(request.transaction_status || request.request_status)}</div>
    <div class="conversation-layout"><section class="conversation-main"><div class="panel chat-panel"><div class="chat-heading"><div><h2>Trade conversation</h2><p>Messages are private to active participants. Never share passwords or payment credentials.</p></div><span class="live-indicator"><i></i> Live</span></div>
      <div class="chat-box conversation-messages" id="chat-messages">${conversationMessages(data.messages)}</div>
      <form class="chat-form conversation-form" data-form="message" data-conversation="${conversation.id}"><label class="attachment-button" for="chat-attachment" title="Attach an image">＋</label><input id="chat-attachment" name="attachmentFile" type="file" accept="image/png,image/jpeg,image/webp" hidden><input class="field-control" name="body" maxlength="1200" placeholder="Write a message…"><button class="btn btn-primary btn-small" type="submit">Send</button><div class="form-error"></div></form><p class="form-footnote">Optional image attachments: JPG, PNG or WebP, up to 150 KB.</p>
    </div>${events.length ? `<div class="panel" style="margin-top:13px"><h2>Request history</h2>${events.map((item) => `<div class="notification-item"><span class="notification-dot"></span><div><strong>${esc(item.action.replaceAll("_", " "))}</strong><p>By ${item.actor_username ? `@${esc(item.actor_username)}` : "system"} · ${date(item.created_at)} ${item.details ? `· ${esc(item.details)}` : ""}</p></div></div>`).join("")}</div>` : ""}</section>
    <aside class="conversation-sidebar"><div class="panel"><div class="conversation-side-heading"><h2>Participants</h2>${canManage ? `<button class="btn btn-secondary btn-small" data-action="add-participant" data-id="${conversation.id}">+ Add participant</button>` : ""}</div><div id="participant-list">${conversationParticipants(data.participants, canManage, conversation.id)}</div></div>
      <div class="panel" style="margin-top:13px"><h2>Trade details</h2><div class="detail-stat"><span class="muted-label">Buyer</span><strong>${esc(request.buyer_username)}</strong></div><div class="detail-stat"><span class="muted-label">Seller</span><strong>${esc(request.seller_username)}</strong></div><div class="detail-stat"><span class="muted-label">Value</span><strong>${money(request.amount)}</strong></div><p class="detail-description">${esc(request.description)}</p><a class="text-link" href="#request/${request.request_id}">View request details →</a></div>
    </aside></div>`;
  const chatBox = document.getElementById("chat-messages");
  if (chatBox) chatBox.scrollTop = chatBox.scrollHeight;
  state.chatPoll = setInterval(() => refreshConversation(conversation.id), 5000);
}
async function refreshConversation(id) {
  if (!route().startsWith(`conversation/${id}`)) return;
  try {
    const data = await api(`/conversations/${id}`);
    const messages = document.getElementById("chat-messages");
    const participants = document.getElementById("participant-list");
    if (messages) {
      const wasNearBottom = messages.scrollHeight - messages.scrollTop - messages.clientHeight < 60;
      messages.innerHTML = conversationMessages(data.messages);
      if (wasNearBottom) messages.scrollTop = messages.scrollHeight;
    }
    if (participants) participants.innerHTML = conversationParticipants(data.participants, data.can_manage_participants, id);
  } catch (error) {
    clearInterval(state.chatPoll);
    state.chatPoll = null;
    if (error.message.includes("permission") || error.message.includes("access")) setToast(error.message);
  }
}
async function transactionPage(id) {
  if (!state.user) { go("login"); return; }
  const data = await api(`/transactions/${encodeURIComponent(id)}`);
  const transaction = data.transaction;
  const canManage = state.user.role === "admin" || state.user.role === "middleman" && transaction.middleman_id === state.user.id;
  const canUpdateStatus = canManage && (state.user.role === "admin" || !["Completed", "Cancelled"].includes(transaction.status));
  const editableStatuses = state.user.role === "admin" ? ["Middleman Assigned", "In Progress", "Completed", "Cancelled"] : ["In Progress", "Completed", "Cancelled"];
  const canReview = !transaction.simulated && transaction.status === "Completed" && (transaction.requester_id === state.user.id || state.user.username.toLowerCase() === transaction.buyer_username.toLowerCase() || state.user.username.toLowerCase() === transaction.seller_username.toLowerCase());
  const existingReviewees = new Set(data.reviews.map((review) => review.reviewee_id));
  const reviewTargets = [
    { id: transaction.middleman_id, label: `Middleman · @${transaction.middleman_username || "assigned"}` },
    ...(transaction.seller_user_id ? [{ id: transaction.seller_user_id, label: `Seller · @${transaction.seller_username}` }] : [])
  ].filter((target) => target.id && target.id !== state.user.id && !existingReviewees.has(target.id));
  appRoot.innerHTML = `<div class="breadcrumb"><a href="#dashboard">My dashboard</a> / Transaction ${esc(transaction.public_id)}</div><div class="dashboard-welcome"><div><div class="eyebrow">Private transaction room</div><h1>${esc(transaction.title)}</h1><p>${esc(transaction.game)} · ${esc(transaction.public_id)} · No payment handling</p></div>${statusBadge(transaction.status)}</div>
  <div class="detail-layout"><section><div class="panel"><h2>Trade information</h2><div class="detail-stats"><div class="detail-stat"><span class="muted-label">Buyer</span><strong>${esc(transaction.buyer_username)}</strong></div><div class="detail-stat"><span class="muted-label">Seller</span><strong>${esc(transaction.seller_username)}</strong></div><div class="detail-stat"><span class="muted-label">Assigned middleman</span><strong>${esc(transaction.middleman_username || "Unassigned")}</strong></div><div class="detail-stat"><span class="muted-label">Approx. value</span><strong>${money(transaction.amount)}</strong></div></div><p class="detail-description">${esc(transaction.description)}</p>${canUpdateStatus ? `<label class="muted-label" for="transaction-status">Update transaction status</label><div style="display:flex;gap:8px;margin-top:8px"><select class="field-control" id="transaction-status">${editableStatuses.map((value) => `<option ${transaction.status === value ? "selected" : ""}>${value}</option>`).join("")}</select><button class="btn btn-secondary btn-small" data-action="update-transaction" data-request="${transaction.request_id}" data-middleman="${transaction.middleman_id || ""}">Update</button></div>` : ""}</div>
  <div class="panel" style="margin-top:13px"><h2>Trade conversation</h2><p class="form-footnote">Your group conversation includes the requester, assigned middleman and any authorized participants.</p>${data.conversation ? `<a class="btn btn-primary btn-small" href="#conversation/${data.conversation.id}">Open private conversation →</a>` : `<p class="detail-description">The conversation is not available yet.</p>`}</div>
  ${canReview ? `<div class="panel" style="margin-top:13px"><h2>Leave verified feedback</h2>${reviewTargets.length === 0 ? `<p class="detail-description">Thanks for leaving your feedback for the available transaction participants.</p>` : `<form data-form="review" data-transaction="${transaction.id}"><div class="form-field"><label>Review</label><select name="revieweeId" required>${reviewTargets.map((target) => `<option value="${target.id}">${esc(target.label)}</option>`).join("")}</select></div><div class="form-field"><label>Rating</label>${ratingChooser()}</div><div class="form-field"><label>Your review</label><textarea name="body" minlength="5" required maxlength="1000" placeholder="How was your verified transaction experience?"></textarea></div><div class="form-field"><label>Optional review image <span>(JPG, PNG or WebP, up to 150 KB)</span></label><input name="image" type="file" accept="image/png,image/jpeg,image/webp"></div><div class="form-error"></div><button class="btn btn-primary btn-small" type="submit">Submit verified review</button></form>`}</div>` : ""}</section><aside><div class="panel"><h2>Transaction guidance</h2><p class="detail-description">TradeGuard coordinates communication only. Never share passwords, recovery codes, or payment credentials in chat. Do not send funds or items to the platform.</p><div class="verified-badge">✓ Reviews require a completed transaction</div></div></aside></div>`;
}

const staffTabs = [["overview", icons.overview, "My desk"], ["inbox", "✉", "My Inbox"], ["requests", icons.requests, "Requests"], ["transactions", icons.transactions, "Transactions"], ["reviews", icons.reviews, "My reviews"]];
async function staffPage() {
  if (!state.user || !["middleman", "admin"].includes(state.user.role)) { go("dashboard"); return; }
  const [data, inbox] = await Promise.all([api("/staff/overview"), api("/conversations")]);
  const section = staffTabs.some(([key]) => key === state.dashSection) ? state.dashSection : "overview";
  const myRequests = data.requests;
  const verifiedStaffReviews = data.reviews;
  const content = section === "overview" ? `<div class="dashboard-stats"><div class="panel"><span class="muted-label">Open requests</span><strong>${myRequests.filter((item) => ["Pending", "Under Review"].includes(item.status)).length}</strong></div><div class="panel"><span class="muted-label">Active trades</span><strong>${data.transactions.filter((item) => !["Completed", "Cancelled"].includes(item.status)).length}</strong></div><div class="panel"><span class="muted-label">Completed trades</span><strong>${data.transactions.filter((item) => item.status === "Completed").length}</strong></div><div class="panel"><span class="muted-label">Verified rating</span><strong>${data.rating.rating || "—"} ★</strong></div></div><div class="section-heading"><div><h2>${state.user.role === "admin" ? "All middleman requests" : "Available requests"}</h2><p>${state.user.role === "admin" ? "Review and assign incoming requests." : "Accept a request to open its private transaction room."}</p></div><button class="text-link" data-action="dash-section" data-section="requests">See all →</button></div>${staffRequestTable(myRequests.slice(0, 6), state.user.role)}<div class="section-heading"><div><h2>Assigned transactions</h2><p>Recent transaction history and active coordination.</p></div></div>${staffTransactionTable(data.transactions.slice(0, 5), state.user.role)}` :
    section === "requests" ? `<div class="section-heading"><div><h2>Incoming requests</h2><p>Review and coordinate requests in your queue.</p></div></div>${staffRequestTable(myRequests, state.user.role)}` :
    section === "inbox" ? inboxList(inbox.conversations) :
    section === "transactions" ? `<div class="section-heading"><div><h2>Assigned transactions</h2><p>Your active and completed transaction history.</p></div></div>${staffTransactionTable(data.transactions, state.user.role)}` :
    `<div class="section-heading"><div><h2>Your verified reviews</h2><p>Feedback from eligible completed transactions.</p></div></div>${verifiedStaffReviews.length ? verifiedStaffReviews.map((item) => `<div class="panel" style="margin-bottom:10px"><div class="review-heading"><strong>@${esc(item.reviewer_name)}</strong>${stars(item.rating)}</div><p class="review-body">${esc(item.body)}</p>${item.verified_transaction === 1 ? `<span class="verified-badge">✓ Verified Transaction</span>` : ""}</div>`).join("") : emptyState("No verified reviews yet", "Feedback from completed transactions will appear here.")}`;
  appRoot.innerHTML = `<div class="dashboard-layout"><aside class="dashboard-sidebar"><div class="dashboard-user">${avatar(state.user)}<strong>${esc(state.user.display_name)}</strong><small>Authorized ${esc(state.user.role)}</small></div>${staffTabs.map(([key, icon, label]) => `<button class="dash-tab ${section === key ? "active" : ""}" data-action="dash-section" data-section="${key}">${icon}<span>${label}</span></button>`).join("")}${state.user.role === "admin" ? `<a class="dash-tab" href="#admin">${icons.settings}<span>Admin control center</span></a>` : ""}</aside><section class="dashboard-content"><div class="dashboard-welcome"><div><div class="eyebrow">Authorized staff workspace</div><h1>${state.user.role === "admin" ? "Operations desk." : "Your middleman desk."}</h1><p>Private tools for safe, transparent trade coordination.</p></div></div>${content}</section></div>`;
}
function staffRequestTable(requests, role) {
  if (!requests.length) return emptyState("No requests in your queue", "New requests will appear here when players ask for help.");
  return `<div class="table-wrap"><table><thead><tr><th>Request</th><th>Requester</th><th>Game / Type / Value</th><th>Submitted</th><th>Status</th><th>Action</th></tr></thead><tbody>${requests.map((item) => `<tr><td><strong>${esc(item.title)}</strong><br><span class="muted-label">${esc(item.public_id)}</span><br><span class="request-row-description">${esc(item.description)}</span></td><td>@${esc(item.requester_username || item.buyer_username)}</td><td>${esc(item.game)}<br>${esc(item.transaction_type || "Trade")} · ${money(item.amount)}</td><td>${date(item.created_at)}</td><td>${statusBadge(item.status)}</td><td><div class="table-actions"><a class="text-link" href="#request/${item.id}">Details</a>${role === "admin" ? `<button class="btn btn-secondary btn-small" data-action="admin-assign" data-id="${item.id}" data-status="${esc(item.status)}" data-middleman="${item.assigned_middleman || ""}">Manage</button>` : item.status === "Pending" ? `<button class="btn btn-primary btn-small" data-action="accept-request" data-id="${item.id}">Accept</button><button class="btn btn-ghost btn-small" data-action="decline-request" data-id="${item.id}">Decline</button>` : ""}</div></td></tr>`).join("")}</tbody></table></div>`;
}
function staffTransactionTable(transactions, role) {
  if (!transactions.length) return emptyState("No assigned transactions", "Your accepted requests and completed work appear here.");
  return `<div class="table-wrap"><table><thead><tr><th>Transaction</th><th>Parties</th><th>Game</th><th>Status</th><th></th></tr></thead><tbody>${transactions.map((item) => `<tr><td><strong>${esc(item.title)}</strong><br><span class="muted-label">${esc(item.public_id)}</span></td><td>${esc(item.buyer_username)} ↔ ${esc(item.seller_username)}</td><td>${esc(item.game)}</td><td>${statusBadge(item.status)}</td><td><a class="text-link" href="#transaction/${item.id}">${role === "admin" ? "Inspect" : "Open"} →</a></td></tr>`).join("")}</tbody></table></div>`;
}

async function adminPage() {
  if (!state.user || state.user.role !== "admin") { go("dashboard"); return; }
  const [overview, users, requests, listings, reports, reviews, applications, categories, transactions, settings, conversations, supportTickets] = await Promise.all([
    api("/admin/overview"), api("/admin/users"), api("/staff/requests"), api("/admin/listings"), api("/admin/reports"), api("/admin/reviews"), api("/admin/applications"), api("/categories"), api("/admin/transactions"), api("/admin/settings"), api("/conversations"), api("/admin/support-tickets")
  ]);
  const section = state.adminSection;
  let content = "";
  if (section === "overview") content = `<div class="dashboard-stats">${Object.entries({ "Registered users": overview.stats.users, "Middlemen": overview.stats.middlemen, "Pending requests": overview.stats.pending, "Active trades": overview.stats.active, "Completed trades": overview.stats.completed, "Cancelled trades": overview.stats.cancelled, "Active listings": overview.stats.listings, "Open reports": overview.stats.reports, "Support tickets": supportTickets.tickets.filter((ticket) => ticket.status === "open").length }).map(([label, value]) => `<div class="panel"><span class="muted-label">${label}</span><strong>${value}</strong></div>`).join("")}</div><div class="section-heading"><div><h2>Recent admin activity</h2><p>Important actions are recorded in the platform audit log.</p></div></div>${overview.activity.length ? `<div class="panel">${overview.activity.map((item) => `<div class="notification-item"><span class="notification-dot"></span><div><strong>${esc(item.action)}</strong><p>By @${esc(item.admin_username)} · ${date(item.created_at)}</p></div></div>`).join("")}</div>` : emptyState("No admin activity yet", "Changes made in the admin center will be recorded here.")}`;
  if (section === "requests") content = `<div class="section-heading"><div><h2>Middleman request queue</h2><p>Assign a middleman and manage each request’s status.</p></div></div>${staffRequestTable(requests.requests, "admin")}`;
  if (section === "transactions") content = `<div class="section-heading"><div><h2>All transactions</h2><p>Review every active and completed transaction.</p></div></div>${staffTransactionTable(transactions.transactions, "admin")}`;
  if (section === "conversations") content = `<div class="section-heading"><div><h2>All conversations</h2><p>Moderate participant access and review request history. Message access is audited.</p></div></div>${inboxList(conversations.conversations)}`;
  if (section === "users") content = `<div class="section-heading"><div><h2>User management</h2><p>Manage account status and staff roles. New registrations are always standard users.</p></div></div>${userTable(users.users)}`;
  if (section === "listings") content = `<div class="section-heading"><div><h2>Marketplace listings</h2><p>Review and moderate seller-created listings.</p></div></div>${adminListingTable(listings.listings)}`;
  if (section === "reviews") content = `<div class="section-heading"><div><h2>Review moderation</h2><p>Reviews are tied to completed transactions and can be hidden or removed.</p></div></div>${adminReviewTable(reviews.reviews)}`;
  if (section === "reports") content = `<div class="section-heading"><div><h2>User reports</h2><p>Review reports submitted for listings, reviews, or conversation messages.</p></div></div>${adminReportTable(reports.reports)}`;
  if (section === "support") content = `<div class="section-heading"><div><h2>Support inbox</h2><p>Review and respond to contact requests. Replies are delivered in the platform for account holders or through their one-time access key for guests.</p></div></div>${adminSupportTicketTable(supportTickets.tickets)}`;
  if (section === "applications") content = `<div class="section-heading"><div><h2>Middleman applications</h2><p>Review applications before granting staff access.</p></div></div>${applicationTable(applications.applications)}`;
  if (section === "categories") content = `<div class="section-heading"><div><h2>Game categories</h2><p>Manage categories used for seller listings and marketplace filters.</p></div></div><div class="panel"><div class="category-grid">${categories.categories.map((cat) => `<div class="category-card"><span>GAME CATEGORY</span><strong>${esc(cat.name)}</strong><button class="btn btn-ghost btn-small" data-action="delete-category" data-id="${cat.id}">Remove</button></div>`).join("")}</div><form data-form="category" style="display:flex;gap:9px;margin-top:17px"><input class="field-control" name="name" maxlength="40" required placeholder="New game category"><button class="btn btn-primary btn-small" type="submit">Add category</button></form></div>`;
  if (section === "settings") content = `<div class="panel"><h2>Platform settings</h2><p class="page-description">Update the public platform display name.</p><form data-form="admin-settings"><div class="form-field"><label>Platform name</label><input name="platformName" maxlength="60" value="${esc(settings.settings.find((item) => item.key === "platform_name")?.value || "TradeGuard")}" required></div><button class="btn btn-primary btn-small" type="submit">Save settings</button><div class="form-error"></div></form><div class="catalog-note" style="margin-top:20px"><span>ⓘ</span><span>Marketplace listings are managed by their registered owners. TradeGuard does not process payments or transfers.</span></div></div>`;
  appRoot.innerHTML = `<div class="dashboard-layout"><aside class="dashboard-sidebar"><div class="dashboard-user">${avatar(state.user)}<strong>${esc(state.user.display_name)}</strong><small>Admin control center</small></div>${[["overview","▦","Overview"],["support","✉","Support"],["requests","⇄","Requests"],["transactions","◉","Transactions"],["conversations","✉","Conversations"],["users","♙","Users & staff"],["applications","✧","Applications"],["listings","▣","Listings"],["reviews","☆","Reviews"],["reports","⚑","Reports"],["categories","⌘","Categories"],["settings","⚙","Settings"]].map(([key, icon, label]) => `<button class="dash-tab ${section === key ? "active" : ""}" data-action="admin-section" data-section="${key}">${icon}<span>${label}</span></button>`).join("")}</aside><section class="dashboard-content"><div class="dashboard-welcome"><div><div class="eyebrow">Protected admin workspace</div><h1>Admin control center.</h1><p>Manage marketplace integrity and platform activity.</p></div><a class="btn btn-secondary btn-small" href="#staff">Middleman desk →</a></div>${content}</section></div>`;
}
function userTable(users) {
  if (!users.length) return emptyState("No users", "Accounts will appear here after registration.");
  return `<div class="table-wrap"><table><thead><tr><th>User</th><th>Email</th><th>Role</th><th>Status</th><th>Joined</th><th>Manage</th></tr></thead><tbody>${users.map((user) => `<tr><td><strong>${esc(user.display_name)}</strong><br><span class="muted-label">@${esc(user.username)}</span></td><td>${esc(user.email)}</td><td><select class="field-control admin-user-role" data-id="${user.id}">${["user","middleman","admin"].map((role) => `<option ${user.role === role ? "selected" : ""}>${role}</option>`).join("")}</select></td><td>${statusBadge(user.status)}</td><td>${date(user.created_at)}</td><td><select class="field-control admin-user-status" data-id="${user.id}">${["active","suspended","banned"].map((status) => `<option ${user.status === status ? "selected" : ""}>${status}</option>`).join("")}</select></td></tr>`).join("")}</tbody></table></div><p class="form-footnote">Changing either dropdown saves immediately. Your own account cannot be modified here.</p>`;
}
function adminListingTable(listings) {
  if (!listings.length) return emptyState("No seller listings", "Marketplace listings will appear here as members publish them.");
  return `<div class="table-wrap"><table><thead><tr><th>Listing</th><th>Seller</th><th>Game</th><th>Price</th><th>Status</th><th>Moderate</th></tr></thead><tbody>${listings.map((item) => `<tr><td><strong>${esc(item.title)}</strong><br><span class="muted-label">Listing #${item.id}</span></td><td>@${esc(item.seller_username || "unknown")}</td><td>${esc(item.game)}</td><td>${money(item.price)}</td><td>${statusBadge(item.status)}</td><td><select class="field-control admin-listing-status" data-id="${item.id}">${["active","paused","removed"].map((status) => `<option ${status === item.status ? "selected" : ""}>${status}</option>`).join("")}</select></td></tr>`).join("")}</tbody></table></div>`;
}
function adminReviewTable(reviews) {
  if (!reviews.length) return emptyState("No reviews yet", "Transaction-based customer reviews will appear here.");
  return `<div class="table-wrap"><table><thead><tr><th>Review</th><th>Participants</th><th>Transaction</th><th>Moderation</th><th>Report</th></tr></thead><tbody>${reviews.map((item) => `<tr><td>${stars(item.rating)} ${item.verified_transaction === 1 ? `<span class="verified-badge">✓ Verified Transaction</span>` : ""}<br><span>${esc(item.body)}</span></td><td>@${esc(item.reviewer_name)} → @${esc(item.reviewee_name)}</td><td>${esc(item.request_id)}</td><td><select class="field-control admin-review-status" data-id="${item.id}">${["visible","hidden","removed"].map((status) => `<option ${status === item.status ? "selected" : ""}>${status}</option>`).join("")}</select></td><td><button class="btn btn-ghost btn-small" data-action="report" data-type="review" data-id="${item.id}">Report</button></td></tr>`).join("")}</tbody></table></div>`;
}
function adminReportTable(reports) {
  if (!reports.length) return emptyState("No reports submitted", "Player reports will appear in this queue.");
  return `<div class="table-wrap"><table><thead><tr><th>Report</th><th>Submitted by</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead><tbody>${reports.map((item) => `<tr><td>${item.target_type === "message" && item.conversation_id ? `<a class="text-link" href="#conversation/${item.conversation_id}">Message #${item.target_id} · open conversation</a>` : `${esc(item.target_type)} #${item.target_id}`}</td><td>@${esc(item.reporter_username)}</td><td>${esc(item.reason)}</td><td>${statusBadge(item.status)}</td><td><select class="field-control admin-report-status" data-id="${item.id}"><option value="">Update…</option><option value="reviewed">Reviewed</option><option value="dismissed">Dismiss</option></select></td></tr>`).join("")}</tbody></table></div>`;
}
function applicationTable(applications) {
  if (!applications.length) return emptyState("No applications", "Middleman applications from users will appear here.");
  return `<div class="table-wrap"><table><thead><tr><th>Applicant</th><th>Experience</th><th>Status</th><th>Decision</th></tr></thead><tbody>${applications.map((item) => `<tr><td><strong>@${esc(item.username)}</strong><br><span class="muted-label">${esc(item.email)}</span></td><td>${esc(item.experience)}</td><td>${statusBadge(item.status)}</td><td>${item.status === "pending" ? `<button class="btn btn-primary btn-small" data-action="application-decision" data-id="${item.id}" data-status="approved">Approve</button> <button class="btn btn-ghost btn-small" data-action="application-decision" data-id="${item.id}" data-status="rejected">Reject</button>` : "—"}</td></tr>`).join("")}</tbody></table></div>`;
}

const legalUpdated = "November 27, 2026";
const supportCategories = ["Account and login", "Middleman request", "Transaction communication", "Marketplace listing", "Suspicious activity", "Reviews and feedback", "Privacy request", "General question"];
function legalNav(active) {
  return `<nav class="legal-nav" aria-label="Company and legal pages">${[["about","About"],["contact","Contact"],["terms","Terms"],["privacy","Privacy"]].map(([routeName,label]) => `<a class="${routeName === active ? "active" : ""}" href="#${routeName}">${label}</a>`).join("")}</nav>`;
}
function legalMeta() {
  return `<div class="legal-meta"><span>Effective date: ${legalUpdated}</span><span>Last updated: ${legalUpdated}</span></div>`;
}
function legalSections(sections) {
  return `<div class="legal-layout"><nav class="legal-toc" aria-label="Page contents"><strong>On this page</strong>${sections.map(([id,title]) => `<a href="#legal-${id}">${esc(title)}</a>`).join("")}</nav><article class="legal-article">${sections.map(([id,title,body]) => `<section id="legal-${id}"><h2>${esc(title)}</h2>${body}</section>`).join("")}</article></div>`;
}
function aboutPage() {
  const offers = [
    ["01", "Middleman requests", "Request assistance from available platform middlemen to help coordinate transactions between participating users."],
    ["02", "Gaming marketplace", "Explore listings published by registered community members across supported gaming categories."],
    ["03", "Private conversations", "Communicate with assigned middlemen and authorized participants through conversations within the platform."],
    ["04", "Community reviews", "Share feedback about completed interactions and help other members make informed decisions."],
    ["05", "User profiles", "Discover community members, view their public listings, and review their available feedback."]
  ];
  return `<section class="legal-page">${pageHeading("OUR PLATFORM", "About TRADEGUARD", "A gaming trade coordination platform built around clearer communication and community accountability.")}${legalNav("about")}<div class="legal-hero panel"><span class="section-kicker">SECURE GAMING TRADES</span><h2>A Better Way to Manage Gaming Trades.</h2><p>TRADEGUARD is a gaming trade coordination platform designed to bring players together through organized communication, community feedback, and middleman assistance.</p><p>Whether you're connecting with another player, arranging a transaction, or looking for a middleman to help coordinate an agreement, TRADEGUARD provides tools to make the process clearer and more organized.</p><p>Our platform brings together a gaming marketplace, user profiles, community reviews, and private transaction conversations in one place.</p></div><div class="legal-section-grid"><section class="panel"><span class="section-kicker">OUR MISSION</span><h2>A more organized community.</h2><p>Our mission is to create a more organized and transparent environment for gaming communities. We believe clear communication, accountable users, and meaningful feedback can help players make more informed decisions when interacting online.</p></section><section class="panel"><span class="section-kicker">OUR COMMUNITY</span><h2>Built around players.</h2><p>We encourage respectful communication, honest feedback, responsible trading, and compliance with applicable game publisher policies. Middleman assistance supports coordination; it does not guarantee a transaction outcome.</p></section></div><div class="section-heading"><div><span class="section-kicker">THE PLATFORM</span><h2>What TRADEGUARD offers</h2></div></div><div class="legal-offer-grid">${offers.map(([number,title,body]) => `<article class="legal-offer panel"><span>${number}</span><h3>${title}</h3><p>${body}</p></article>`).join("")}</div><div class="legal-signoff"><strong>TRADEGUARD — Secure Gaming Trades.</strong><span>Connect. Communicate. Trade Responsibly.</span></div></section>`;
}
function contactPage() {
  const categories = supportCategories.map((item) => `<option>${esc(item)}</option>`).join("");
  appRoot.innerHTML = `<section class="legal-page">${pageHeading("PLAYER SUPPORT", "Contact TRADEGUARD", "Questions, account concerns, or a request that needs attention? Send the team a support ticket.")}${legalNav("contact")}<div class="contact-intro panel"><span class="section-kicker">HERE TO HELP</span><h2>We're Here to Help.</h2><p>Use the support form to contact the TRADEGUARD team about an account, middleman request, transaction conversation, listing, review, privacy concern, or other platform issue. Authorized administrators are notified in the platform.</p><p class="form-footnote">No external support email or phone channel is configured. Do not send passwords, recovery codes, payment details, or other authentication credentials.</p></div><div class="contact-layout"><section class="panel contact-form-panel"><h2>Submit a support request</h2><form data-form="contact"><div class="form-grid"><div class="form-field"><label>Full name</label><input name="fullName" minlength="2" maxlength="80" required value="${esc(state.user?.display_name || "")}" autocomplete="name"></div><div class="form-field"><label>Registered username</label><input name="username" minlength="3" maxlength="24" pattern="[A-Za-z0-9_.-]+" required value="${esc(state.user?.username || "")}" ${state.user ? "readonly" : ""} autocomplete="username"></div><div class="form-field"><label>Email address</label><input type="email" name="email" maxlength="254" required autocomplete="email" placeholder="you@example.com"></div><div class="form-field"><label>Inquiry category</label><select name="category" required><option value="">Choose a category</option>${categories}</select></div></div><div class="form-field"><label>Subject</label><input name="subject" minlength="5" maxlength="120" required placeholder="Briefly describe your request"></div><div class="form-field"><label>Message</label><textarea name="message" minlength="20" maxlength="4000" required placeholder="Tell us what happened and what help you need. Do not include passwords or payment credentials."></textarea></div><p class="form-footnote">Your message and contact details are stored with the ticket. Signed-out usernames are self-reported and are not linked to an account. Guest submissions receive a one-time access key so you can check replies; save it when it appears.</p><div class="form-error"></div><button class="btn btn-primary" type="submit">Submit support request <span>→</span></button></form><div id="support-confirmation" aria-live="polite"></div></section><aside class="contact-aside"><div class="panel"><span class="section-kicker">WHAT WE CAN HELP WITH</span><ul class="legal-list"><li>Account and login assistance</li><li>Middleman request concerns</li><li>Transaction communication issues</li><li>Marketplace listing and user reports</li><li>Review, feedback, and privacy requests</li><li>General platform questions</li></ul></div><div class="panel safety-panel"><span class="trust-icon">${icons.lock}</span><h3>Keep your account safe</h3><p>TRADEGUARD staff will never ask for your password, recovery codes, or sensitive account credentials. Do not send payment details through support messages.</p></div></aside></div>${state.user ? `<section class="support-ticket-section"><div class="section-heading"><div><span class="section-kicker">YOUR SUPPORT HISTORY</span><h2>My support tickets</h2><p>Open a ticket to read or reply to the support team.</p></div></div><div id="my-support-tickets"><div class="loading-state"><span class="spinner"></span></div></div></section>` : `<section class="support-ticket-section"><div class="section-heading"><div><span class="section-kicker">GUEST FOLLOW-UP</span><h2>Check an existing ticket</h2><p>Use the ticket number and one-time access key shown after submission.</p></div></div><div class="panel"><form data-form="support-access" class="support-access-form"><div class="form-grid"><div class="form-field"><label>Ticket number</label><input name="ticketId" required maxlength="40" placeholder="TG-…"></div><div class="form-field"><label>Access key</label><input name="accessKey" type="password" required autocomplete="off"></div></div><div class="form-error"></div><button class="btn btn-secondary btn-small" type="submit">Open ticket</button></form></div></section>`}</section>`;
  if (state.user) loadMySupportTickets();
}
async function loadMySupportTickets() {
  const target = document.getElementById("my-support-tickets");
  if (!target) return;
  try {
    const data = await api("/support-tickets");
    target.innerHTML = data.tickets.length ? `<div class="support-ticket-list">${data.tickets.map((ticket) => `<button class="support-ticket-row" data-action="open-own-support-ticket" data-id="${esc(ticket.public_id)}"><span><strong>${esc(ticket.subject)}</strong><small>${esc(ticket.public_id)} · ${esc(ticket.category)} · ${date(ticket.updated_at)}</small></span>${statusBadge(ticket.status)}<i>Open →</i></button>`).join("")}</div>` : emptyState("No support tickets yet", "Your submitted requests and support replies will appear here.");
  } catch (error) { target.innerHTML = emptyState("Tickets unavailable", error.message); }
}
function supportMessagesMarkup(ticket, messages, admin, accessKey = "") {
  return `<div class="support-thread-meta"><span>${esc(ticket.public_id)}</span>${statusBadge(ticket.status)}<span>${esc(ticket.category)}</span></div><div class="support-thread-messages">${messages.map((message) => `<article class="support-message ${message.sender_id === state.user?.id ? "mine" : ""}"><header><strong>${esc(message.sender_name)}</strong><time>${date(message.created_at)} · ${time(message.created_at)}</time></header><p>${esc(message.body)}</p></article>`).join("")}</div>${admin || ticket.status !== "closed" ? `<form data-form="support-reply" data-id="${esc(ticket.public_id)}" data-admin="${admin ? "true" : "false"}"><input type="hidden" name="accessKey" value="${esc(accessKey)}"><div class="form-field"><label>${admin ? "Reply to this ticket" : "Your reply"}</label><textarea name="message" minlength="5" maxlength="4000" required placeholder="Write a clear reply. Do not include passwords or payment credentials."></textarea></div><div class="form-error"></div><button class="btn btn-primary btn-small" type="submit">Send reply</button></form>` : emptyState("Ticket closed", "This support ticket is closed. Submit a new ticket if you need more help.")}`;
}
async function openSupportTicket(publicId, accessKey = "", admin = false) {
  const data = admin
    ? await api(`/admin/support-tickets/${encodeURIComponent(publicId)}`)
    : accessKey
      ? await api("/support-tickets/access", { method: "POST", body: { ticketId: publicId, accessKey } })
      : await api(`/support-tickets/${encodeURIComponent(publicId)}`);
  const ticket = data.ticket;
  openModal(`Support ticket · ${ticket.public_id}`, `<p class="modal-copy">${esc(ticket.full_name)} · @${esc(ticket.username)} · ${esc(ticket.email)}${admin ? ` · ${esc(ticket.user_id ? "Registered account" : "Guest submission · identity unverified")} · ${esc(ticket.subject)}` : ""}</p>${supportMessagesMarkup(ticket, data.messages, admin, accessKey)}`);
}
function adminSupportTicketTable(tickets) {
  if (!tickets.length) return emptyState("No support tickets", "New inquiries submitted through Contact TRADEGUARD will appear here.");
  return `<div class="table-wrap"><table><thead><tr><th>Ticket</th><th>From</th><th>Category</th><th>Updated</th><th>Status</th><th>Action</th></tr></thead><tbody>${tickets.map((ticket) => `<tr><td><strong>${esc(ticket.subject)}</strong><br><span class="muted-label">${esc(ticket.public_id)}</span></td><td>${esc(ticket.full_name)}<br><span class="muted-label">${ticket.user_id ? `@${esc(ticket.username)} · Registered` : `Guest · self-reported @${esc(ticket.username)}`} · ${esc(ticket.email)}</span></td><td>${esc(ticket.category)}</td><td>${date(ticket.updated_at)}</td><td><select class="field-control admin-support-status" data-id="${esc(ticket.public_id)}">${["open","answered","closed"].map((status) => `<option ${status === ticket.status ? "selected" : ""}>${status}</option>`).join("")}</select></td><td><button class="btn btn-secondary btn-small" data-action="open-admin-support-ticket" data-id="${esc(ticket.public_id)}">Open & reply</button></td></tr>`).join("")}</tbody></table></div>`;
}
function infoPage(name) {
  if (name === "about") return aboutPage();
  if (name === "terms") {
    const sections = [
      ["platform","Platform description",`<p>TRADEGUARD provides online tools for gaming communities, including user profiles, marketplace listings, middleman request coordination, private messaging, and community reviews.</p><p>The platform provides communication and coordination services. Unless explicitly stated otherwise, TRADEGUARD does not process payments, hold funds, transfer digital goods, or guarantee transactions between users.</p>`],
      ["responsibilities","User responsibilities",`<p>You agree to provide accurate account information, protect your login credentials, communicate respectfully, avoid misleading listings and fraudulent activity, comply with applicable laws and platform policies, and respect relevant game publisher terms and restrictions.</p>`],
      ["marketplace","Marketplace listings",`<p>Users are responsible for the accuracy and legality of listings they publish. TRADEGUARD may remove listings that violate platform rules, applicable laws, or relevant publisher policies. A listing is not independently verified or endorsed merely because it appears on the platform.</p>`],
      ["middleman","Middleman services",`<p>Middleman services help participating users coordinate communications and transaction-related steps. Middleman involvement does not guarantee that a transaction will be successful, safe, or completed. Assess the risks independently before proceeding.</p>`],
      ["reviews","Reviews and ratings",`<p>Reviews should reflect genuine experiences. Do not submit fabricated feedback, manipulate ratings, impersonate other customers, or post abusive or misleading content. TRADEGUARD may investigate and moderate content that violates platform policies.</p>`],
      ["prohibited","Prohibited activities",`<p>Do not use TRADEGUARD for fraud, scams, stolen accounts or unauthorized property, impersonation, harassment, threats, malicious software, harmful links, illegal transactions, or attempts to bypass security restrictions.</p>`],
      ["publisher","Game publisher policies",`<p>TRADEGUARD is independent and is not affiliated with, endorsed by, or sponsored by Riot Games, Roblox Corporation, Valve, Epic Games, or other publishers unless explicitly stated. Users are responsible for each game's applicable rules, including restrictions on account transfers, item sales, boosting, and other third-party transactions.</p>`],
      ["accounts","Account restrictions",`<p>TRADEGUARD may restrict, suspend, or terminate accounts that violate these terms, subject to applicable law and platform procedures.</p>`],
      ["availability","Platform availability",`<p>We aim to maintain a reliable service, but uninterrupted availability cannot be guaranteed. Maintenance, technical issues, or external service interruptions may temporarily affect functionality.</p>`],
      ["changes","Changes to these terms",`<p>These terms may be updated as the platform develops. The effective and last-updated dates shown on this page identify the current version.</p>`],
      ["contact","Contact",`<p>For questions about these terms, submit a support ticket through the <a class="text-link" href="#contact">Contact TRADEGUARD</a> page.</p>`]
    ];
    return `<section class="legal-page">${pageHeading("PLATFORM POLICIES","Terms of Service","The terms that apply when you access or use TRADEGUARD.")}${legalNav("terms")}${legalMeta()}<p class="legal-intro">Welcome to TRADEGUARD. By accessing or using this platform, you agree to comply with these Terms of Service. Please read them before creating an account or using our services.</p>${legalSections(sections)}</section>`;
  }
  const sections = [
    ["collect","Information we collect",`<p>Depending on the features you use, TRADEGUARD may store:</p><ul><li><strong>Account information:</strong> username, email address, profile picture, and registration details.</li><li><strong>Platform activity:</strong> middleman requests, marketplace listings, reviews and ratings, transaction-related records, conversation messages, support tickets, notifications, and session records.</li><li><strong>Support details:</strong> the name, username, email address, category, subject, and messages submitted in a support request.</li></ul>`],
    ["use","How information is used",`<p>Information is used to operate accounts, provide marketplace features, manage middleman requests, enable private messaging, display public listings and profiles, process reviews and reports, respond to support inquiries, maintain platform security, and investigate suspected abuse.</p>`],
    ["visibility","Public and private information",`<p><strong>Public:</strong> usernames, profile pictures, public listings, and reviews may be visible to other users.</p><p><strong>Private:</strong> account credentials, support tickets, and private messages are restricted by application permissions. Customers can access their own records; conversation participants and authorized staff can access conversations they are permitted to view. Administrators may review content for support, moderation, or dispute handling.</p>`],
    ["storage","Storage and security",`<p>TRADEGUARD stores platform records in its configured database. Passwords are stored as bcrypt hashes, not readable text. Session cookies are HTTP-only and same-site; production cookies are configured for HTTPS. Access controls limit private records to authorized accounts and staff.</p><p>No online service can guarantee absolute security. The platform does not claim third-party security certifications.</p>`],
    ["sharing","Information sharing",`<p>Private user information is not displayed publicly as a matter of course. Authorized personnel may access relevant information for platform administration, user support, dispute investigation, security monitoring, or compliance with applicable legal requirements.</p>`],
    ["retention","Data retention",`<p>Records may be retained as needed to operate the service, preserve request and transaction histories, resolve disputes, maintain security, and meet legal obligations. Support tickets and associated replies are stored in the platform database.</p>`],
    ["rights","Your privacy requests",`<p>Subject to applicable law and platform recordkeeping needs, users may contact the team to request access to or correction of personal information, ask about account closure, or raise a privacy concern. Requests are reviewed individually; deletion may be limited where records are needed for security, disputes, or legal obligations.</p>`],
    ["cookies","Cookies and sessions",`<p>TRADEGUARD uses an authentication session cookie to maintain sign-in state. The cookie is HTTP-only and same-site and is marked secure in production deployments using HTTPS.</p>`],
    ["updates","Policy updates",`<p>This Privacy Policy may be updated as the platform develops. The effective and last-updated dates shown above identify the current version.</p>`],
    ["contact","Contact",`<p>For privacy-related requests, submit a support ticket through the <a class="text-link" href="#contact">Contact TRADEGUARD</a> page.</p>`]
  ];
  return `<section class="legal-page">${pageHeading("DATA & PRIVACY","Privacy Policy","What information TRADEGUARD stores, why it is used, and how access is managed.")}${legalNav("privacy")}${legalMeta()}<p class="legal-intro">Your privacy matters to TRADEGUARD. This policy describes information collected through the platform, how it is used and stored, and when authorized personnel may access it.</p>${legalSections(sections)}</section>`;
}
function renderError(error) {
  appRoot.innerHTML = `<div class="auth-wrap"><section class="panel" style="max-width:520px"><div class="eyebrow">Something went wrong</div><h1 class="page-title">We couldn't open that page.</h1><p class="page-description">${esc(error.message || "Please try again.")}</p><a class="btn btn-primary btn-small" href="#home">Return home</a></section></div>`;
}
async function render() {
  if (state.chatPoll) { clearInterval(state.chatPoll); state.chatPoll = null; }
  updateHeader();
  const parts = route().split("?")[0].split("/");
  const name = parts[0];
  try {
    if (name === "home") { appRoot.innerHTML = homePage(); loadHome(); }
    else if (name === "marketplace") await marketplacePage();
    else if (name === "listing") await listingPage(parts[1]);
    else if (name === "seller") await sellerPage(parts[1]);
    else if (name === "categories") appRoot.innerHTML = categoriesPage();
    else if (name === "community") await communityPage();
    else if (name === "reviews") await reviewsPage();
    else if (name === "school-preview") await schoolPreviewPage();
    else if (name === "login" || name === "register") authPage(name);
    else if (name === "request" && parts[1]) await requestDetails(parts[1]);
    else if (name === "request") requestPage();
    else if (name === "inquiry") await inquiryPage(parts[1]);
    else if (name === "inbox") await inboxPage();
    else if (name === "conversation") await conversationPage(parts[1]);
    else if (name === "dashboard") {
      if (state.user?.role === "admin") await adminPage();
      else if (state.user?.role === "middleman") await staffPage();
      else await dashboardPage();
    }
    else if (name === "transaction") await transactionPage(parts[1]);
    else if (name === "staff") await staffPage();
    else if (name === "admin") {
      if (["support","overview","requests","transactions","conversations","users","applications","listings","reviews","reports","categories","settings"].includes(parts[1])) state.adminSection = parts[1];
      await adminPage();
    }
    else if (name === "contact") await contactPage();
    else if (["about","terms","privacy"].includes(name)) appRoot.innerHTML = infoPage(name);
    else appRoot.innerHTML = homePage();
  } catch (error) { renderError(error); }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function readUpload(file) {
  if (!file) return "";
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 150 * 1024) throw new Error("Choose a JPG, PNG or WebP image up to 150 KB.");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("Unable to read the selected image."));
    reader.readAsDataURL(file);
  });
}
document.addEventListener("submit", async (event) => {
  const form = event.target.closest("form[data-form]");
  if (!form) return;
  event.preventDefault();
  const type = form.dataset.form;
  if (["login", "register"].includes(type)) return submitAuth(form, type);
  formError(form, "");
  formBusy(form, true);
  const values = Object.fromEntries(new FormData(form).entries());
  try {
    if (type === "request") {
      const result = await api("/requests", { method: "POST", body: { ...values, amount: Number(values.amount), preferredMiddleman: values.preferredMiddleman || null } });
      setToast(`Request ${result.request.public_id} submitted.`);
      go(`request/${result.request.id}`);
    } else if (type === "profile") {
      const result = await api("/profile", { method: "PATCH", body: values });
      state.user = result.user;
      updateHeader();
      setToast("Profile updated.");
      render();
    } else if (type === "application") {
      await api("/middleman-applications", { method: "POST", body: values });
      setToast("Application sent to the admin team.");
      form.reset();
    } else if (type === "message") {
      values.attachment = await readUpload(form.elements.attachmentFile.files[0]);
      if (!values.body && !values.attachment) throw new Error("Write a message or attach an image.");
      await api(`/conversations/${form.dataset.conversation}/messages`, { method: "POST", body: values });
      setToast("Message sent.");
      await conversationPage(form.dataset.conversation);
    } else if (type === "review") {
      values.rating = Number(values.rating);
      values.revieweeId = Number(values.revieweeId);
      values.image = await readUpload(form.elements.image.files[0]);
      await api(`/transactions/${form.dataset.transaction}/reviews`, { method: "POST", body: values });
      closeModal();
      setToast("Verified review submitted.");
      await transactionPage(form.dataset.transaction);
    } else if (type === "category") {
      await api("/admin/categories", { method: "POST", body: values });
      setToast("Game category added.");
      render();
    } else if (type === "admin-settings") {
      const result = await api("/admin/settings", { method: "PATCH", body: values });
      state.platformName = result.platformName;
      updateHeader();
      setToast("Settings saved.");
    } else if (type === "report") {
      await api("/reports", { method: "POST", body: { targetType: form.dataset.targetType, targetId: Number(form.dataset.targetId), reason: values.reason } });
      closeModal();
      setToast("Report sent to the moderation team.");
      form.reset();
    } else if (type === "contact") {
      const result = await api("/support-tickets", { method: "POST", body: values });
      form.reset();
      document.getElementById("support-confirmation").innerHTML = `<div class="support-confirmation"><strong>Request received · ${esc(result.ticket.public_id)}</strong><p>${state.user ? "The support team has been notified. You can follow replies in My support tickets." : "Save this access key. It is shown only once and is required to read replies or continue the conversation."}</p>${result.accessKey ? `<label>One-time ticket access key</label><code>${esc(result.accessKey)}</code>` : ""}</div>`;
      if (state.user) loadMySupportTickets();
    } else if (type === "support-access") {
      await openSupportTicket(values.ticketId.trim().toUpperCase(), values.accessKey);
    } else if (type === "support-reply") {
      const publicId = form.dataset.id;
      const isAdmin = form.dataset.admin === "true";
      const accessKey = form.elements.accessKey.value;
      const endpoint = isAdmin
        ? `/admin/support-tickets/${encodeURIComponent(publicId)}/messages`
        : `/support-tickets/${encodeURIComponent(publicId)}/messages`;
      await api(endpoint, { method: "POST", body: { message: values.message, accessKey } });
      closeModal();
      setToast("Support reply sent.");
      if (isAdmin) await adminPage();
      else if (state.user) await contactPage();
      await openSupportTicket(publicId, accessKey, isAdmin);
    } else if (type === "listing-editor") {
      values.price = Number(values.price);
      values.images = values.images.split(/\r?\n/).map((image) => image.trim()).filter(Boolean);
      values.termsConfirmed = Boolean(form.elements.termsConfirmed.checked);
      const listing = form.dataset.id
        ? await api(`/listings/${form.dataset.id}`, { method: "PATCH", body: values })
        : await api("/listings", { method: "POST", body: values });
      closeModal();
      setToast(form.dataset.id ? "Listing updated." : "Listing published.");
      state.dashSection = "marketplace";
      if (route().startsWith("dashboard")) await dashboardPage(); else go(`listing/${listing.listing.id}`);
    } else if (type === "listing-inquiry") {
      const result = await api(`/listings/${form.dataset.listing}/inquiries`, { method: "POST", body: values });
      closeModal();
      setToast("Your message was sent to the seller.");
      go(`inquiry/${result.inquiry.id}`);
    } else if (type === "inquiry-reply") {
      await api(`/listing-inquiries/${form.dataset.id}/messages`, { method: "POST", body: values });
      setToast("Message sent.");
      await inquiryPage(form.dataset.id);
    } else if (type === "admin-assign") {
      values.middlemanId = values.middlemanId ? Number(values.middlemanId) : null;
      await api(`/staff/requests/${form.dataset.id}`, { method: "PATCH", body: { action: "update", status: values.status, middlemanId: values.middlemanId } });
      closeModal();
      setToast("Request updated.");
      await adminPage();
    } else if (type === "edit-review") {
      await api(`/reviews/${form.dataset.id}`, { method: "PATCH", body: { rating: Number(values.rating), body: values.body } });
      closeModal();
      setToast("Review updated.");
      await dashboardPage();
    } else if (type === "review-response") {
      await api(`/reviews/${form.dataset.id}/response`, { method: "PATCH", body: { response: values.response } });
      closeModal();
      setToast("Your response was saved.");
      if (route().startsWith("seller/")) await sellerPage(decodeURIComponent(route().split("/")[1]));
      else if (route() === "reviews") await loadReviewResults();
    } else if (type === "confirmation") {
      closeModal();
      if (values.action === "cancel-request") {
        await api(`/requests/${values.id}/cancel`, { method: "PATCH", body: {} });
        setToast("Request cancelled.");
        await requestDetails(values.id);
      } else if (values.action === "delete-review") {
        await api(`/reviews/${values.id}`, { method: "DELETE" });
        setToast("Review deleted.");
        await dashboardPage();
      } else if (values.action === "delete-category") {
        await api(`/admin/categories/${values.id}`, { method: "DELETE" });
        setToast("Category removed.");
        await adminPage();
      } else if (values.action === "remove-listing") {
        await api(`/listings/${values.id}`, { method: "DELETE" });
        setToast("Listing removed from public search.");
        state.dashSection = "marketplace";
        await dashboardPage();
      }
    }
  } catch (error) { formError(form, error.message, error.fieldErrors); }
  finally { formBusy(form, false); }
});

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const { action, id } = button.dataset;
  if (action === "school-preview-listing") event.preventDefault();
  if (action === "close-modal") {
    if (event.target === modalRoot.firstElementChild || event.target === button) closeModal();
    return;
  }
  try {
    if (action === "logout") {
      await api("/auth/logout", { method: "POST" });
      state.user = null;
      state.dashSection = "overview";
      updateHeader();
      setToast("You’ve signed out.");
      go("home");
    } else if (action === "school-preview-all-listings") {
      state.schoolPreview.allListings = !state.schoolPreview.allListings;
      state.schoolPreview.listingPage = 1;
      await loadSchoolPreviewData();
    } else if (action === "school-preview-page") {
      const page = Math.max(1, Number(button.dataset.page) || 1);
      if (button.dataset.kind === "simulated-reviews") {
        state.schoolPreview.reviewPage = page;
        await loadSimulatedReviewResults();
        return;
      }
      if (button.dataset.kind === "listings") state.schoolPreview.listingPage = page;
      else if (button.dataset.kind === "reviews") state.schoolPreview.reviewPage = page;
      else if (button.dataset.kind === "members") state.schoolPreview.memberPage = page;
      await loadSchoolPreviewData();
    } else if (action === "school-preview-listing") {
      const listing = state.schoolPreview.listings.find((item) => item.public_id === id);
      if (!listing) throw new Error("This simulated listing is not available in the current results.");
      openModal(listing.title, `<div class="school-preview-detail"><img src="${esc(listing.image)}" alt="${esc(listing.title)}"><div class="listing-game">${esc(listing.game)}</div><p>${esc(listing.description)}</p><dl><div><dt>Seller</dt><dd>${esc(listing.seller_name)} (@${esc(listing.seller_username)})</dd></div><div><dt>Price</dt><dd>₱${Number(listing.price_php).toLocaleString("en-PH")}</dd></div><div><dt>Status</dt><dd>${esc(listing.status)}</dd></div><div><dt>Published</dt><dd>${date(listing.created_at)}</dd></div></dl><div class="modal-actions"><button class="btn btn-primary" type="button" data-action="close-modal">Close</button></div></div>`);
    } else if (action === "dash-section") {
      state.dashSection = button.dataset.section;
      if (route().startsWith("staff")) await staffPage(); else await dashboardPage();
    } else if (action === "admin-section") {
      state.adminSection = button.dataset.section;
      await adminPage();
    } else if (action === "favorite") {
      if (!state.user) { go("login"); return setToast("Sign in to save marketplace listings."); }
      const result = await api(`/favorites/${id}`, { method: "POST" });
      setToast(result.favorited ? "Listing saved." : "Listing removed from saved items.");
      render();
    } else if (action === "request-trade") go("request");
    else if (action === "review-page") {
      state.reviews.page = Number(button.dataset.page);
      await loadReviewResults();
    } else if (action === "respond-review") {
      if (!state.user) { go("login"); return setToast("Sign in to respond to a review."); }
      openModal(button.dataset.response ? "Edit your review response" : "Respond to this review", `<form data-form="review-response" data-id="${esc(id)}"><div class="form-field"><label>Your public response</label><textarea name="response" minlength="5" maxlength="1000" required placeholder="Write a helpful, professional reply…">${esc(button.dataset.response || "")}</textarea></div><div class="form-error"></div><div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Save response</button></div></form>`);
    } else if (action === "select-listing-image") {
      const image = document.getElementById("detail-image");
      if (image) image.src = button.dataset.image;
      button.parentElement.querySelectorAll(".gallery-thumb").forEach((thumb) => thumb.classList.toggle("active", thumb === button));
    } else if (action === "new-own-listing") {
      const { categories } = await api("/categories");
      openModal("Publish a marketplace listing", listingEditorMarkup(categories));
    } else if (action === "edit-listing") {
      const { listings } = await api("/listings/mine");
      const listing = listings.find((item) => String(item.id) === String(id));
      if (!listing) throw new Error("Listing not found in your account.");
      const { categories } = await api("/categories");
      openModal("Edit your listing", listingEditorMarkup(categories, listing));
    } else if (action === "listing-status") {
      await api(`/listings/${id}`, { method: "PATCH", body: { status: button.dataset.status } });
      setToast(button.dataset.status === "paused" ? "Listing paused." : "Listing is active.");
      if (route().startsWith("dashboard")) await dashboardPage(); else await listingPage(id);
    } else if (action === "remove-listing") {
      openModal("Remove this listing?", `<p class="modal-copy">This will remove it from public search. The listing record and existing conversations are retained.</p><form data-form="confirmation"><input type="hidden" name="action" value="remove-listing"><input type="hidden" name="id" value="${esc(id)}"><div class="form-error"></div><div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Keep listing</button><button class="btn btn-danger" type="submit">Remove listing</button></div></form>`);
    } else if (action === "inquire-listing") {
      if (!state.user) { go("login"); return setToast("Sign in to message the seller."); }
      if (state.user.role !== "user") return setToast("Marketplace inquiries are available to customer accounts.");
      openModal("Message the seller", `<p class="modal-copy">Start a private inquiry about “${esc(button.dataset.title)}”. Do not include passwords, payment credentials, or recovery codes.</p><form data-form="listing-inquiry" data-listing="${esc(id)}"><div class="form-field"><label>Your message</label><textarea name="message" minlength="5" maxlength="1200" required placeholder="Ask the seller a question…"></textarea></div><div class="form-error"></div><div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Send message</button></div></form>`);
    } else if (action === "accept-request" || action === "decline-request") {
      const result = await api(`/staff/requests/${id}`, { method: "PATCH", body: { action: action === "accept-request" ? "accept" : "decline" } });
      setToast(action === "accept-request" ? "Request accepted. Opening the private conversation." : "Request declined.");
      if (action === "accept-request" && result.conversation?.id) go(`conversation/${result.conversation.id}`);
      else await staffPage();
    } else if (action === "cancel-request") {
      openModal("Cancel this request?", `<p class="modal-copy">This will update the request status. The existing request history will remain available.</p><form data-form="confirmation"><input type="hidden" name="action" value="cancel-request"><input type="hidden" name="id" value="${esc(id)}"><div class="form-error"></div><div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Keep request</button><button class="btn btn-danger" type="submit">Cancel request</button></div></form>`);
    } else if (action === "update-transaction") {
      const status = document.getElementById("transaction-status").value;
      const body = state.user.role === "admin"
        ? { action: "update", status, middlemanId: button.dataset.middleman ? Number(button.dataset.middleman) : null }
        : { action: "status", status };
      await api(`/staff/requests/${button.dataset.request}`, { method: "PATCH", body });
      setToast(`Transaction marked ${status.toLowerCase()}.`);
      await transactionPage(route().split("/")[1]);
    } else if (action === "admin-assign") {
      const { middlemen } = await api("/middlemen");
      const statuses = ["Pending", "Under Review", "Middleman Assigned", "In Progress", "Completed", "Cancelled", "Rejected"];
      openModal("Manage middleman request", `<form data-form="admin-assign" data-id="${esc(id)}"><div class="form-field"><label>Request status</label><select name="status" required>${statuses.map((status) => `<option ${button.dataset.status === status ? "selected" : ""}>${status}</option>`).join("")}</select></div><div class="form-field"><label>Assigned middleman</label><select name="middlemanId"><option value="">Unassigned</option>${middlemen.map((person) => `<option value="${person.id}" ${String(button.dataset.middleman) === String(person.id) ? "selected" : ""}>${esc(person.display_name)} (@${esc(person.username)})</option>`).join("")}</select></div><div class="form-error"></div><div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Save changes</button></div></form>`);
    } else if (action === "application-decision") {
      await api(`/admin/applications/${id}`, { method: "PATCH", body: { status: button.dataset.status } });
      setToast(`Application ${button.dataset.status}.`);
      await adminPage();
    } else if (action === "read-notification") {
      await api(`/notifications/${id}/read`, { method: "POST" });
      await dashboardPage();
    } else if (action === "open-admin-support-ticket") {
      await openSupportTicket(id, "", true);
    } else if (action === "open-own-support-ticket") {
      await openSupportTicket(id);
    } else if (action === "delete-review") {
      openModal("Delete your review?", `<p class="modal-copy">This action cannot be undone. Your other account activity will remain unchanged.</p><form data-form="confirmation"><input type="hidden" name="action" value="delete-review"><input type="hidden" name="id" value="${esc(id)}"><div class="form-error"></div><div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Keep review</button><button class="btn btn-danger" type="submit">Delete review</button></div></form>`);
    } else if (action === "edit-review") {
      const rating = Number(button.dataset.rating) || 5;
      openModal("Edit your review", `<form data-form="edit-review" data-id="${esc(id)}"><div class="form-field"><label>Rating</label>${ratingChooser(rating)}</div><div class="form-field"><label>Review</label><textarea name="body" minlength="5" required maxlength="1000">${esc(button.dataset.body)}</textarea></div><div class="form-error"></div><div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Save review</button></div></form>`);
    } else if (action === "report") {
      if (!state.user) { go("login"); return setToast("Sign in to report an item."); }
      openModal("Report this content", `<p class="modal-copy">Reports are sent to the moderation team for review.</p><form data-form="report" data-target-type="${esc(button.dataset.type)}" data-target-id="${esc(id)}"><div class="form-field"><label>Reason</label><textarea name="reason" minlength="5" maxlength="1000" required placeholder="Briefly explain your concern"></textarea></div><div class="form-error"></div><div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button><button class="btn btn-primary" type="submit">Send report</button></div></form>`);
    } else if (action === "add-participant") {
      openModal("Add a conversation participant", `<p class="modal-copy">Search an active registered TradeGuard user by username. Only standard user accounts can be invited.</p><div class="form-field"><label for="participant-username">TradeGuard username</label><input id="participant-username" maxlength="25" placeholder="Username"></div><div class="form-error" id="participant-search-error"></div><div id="participant-search-result"></div><div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Cancel</button><button class="btn btn-secondary" type="button" data-action="search-participant" data-id="${esc(id)}">Search user</button></div>`);
    } else if (action === "search-participant") {
      const username = document.getElementById("participant-username").value.trim();
      const result = document.getElementById("participant-search-result");
      const errorBox = document.getElementById("participant-search-error");
      errorBox.textContent = "";
      result.innerHTML = `<div class="loading-skeleton" style="min-height:80px;margin-top:12px"></div>`;
      try {
        const found = await api(`/conversations/${id}/participants/search`, { method: "POST", body: { username } });
        result.innerHTML = `<div class="participant-preview">${avatar(found.user, "avatar-lg")}<div><strong>${esc(found.user.display_name)}</strong><small>@${esc(found.user.username)} · Registered user</small></div><button class="btn btn-primary btn-small" data-action="confirm-add-participant" data-id="${esc(id)}" data-username="${esc(found.user.username)}">Confirm add</button></div>`;
      } catch (error) {
        result.innerHTML = "";
        errorBox.textContent = error.message;
      }
    } else if (action === "confirm-add-participant") {
      await api(`/conversations/${id}/participants`, { method: "POST", body: { username: button.dataset.username } });
      closeModal();
      setToast(`@${button.dataset.username} added to the conversation.`);
      await conversationPage(id);
    } else if (action === "remove-participant") {
      await api(`/conversations/${button.dataset.conversation}/participants/${button.dataset.user}`, { method: "DELETE" });
      setToast("Participant removed from the conversation.");
      await conversationPage(button.dataset.conversation);
    } else if (action === "delete-category") {
      openModal("Remove this category?", `<p class="modal-copy">Existing listings are retained, but this category will no longer be available for new listings.</p><form data-form="confirmation"><input type="hidden" name="action" value="delete-category"><input type="hidden" name="id" value="${esc(id)}"><div class="form-error"></div><div class="modal-actions"><button class="btn btn-ghost" type="button" data-action="close-modal">Keep category</button><button class="btn btn-danger" type="submit">Remove category</button></div></form>`);
    } else if (action === "community-filter") {
      state.communityFilter = button.dataset.filter;
      await communityPage();
    } else if (action === "select-rating") {
      const form = button.closest("form");
      if (!form) return;
      const rating = Number(button.dataset.rating);
      form.querySelector('input[name="rating"]').value = rating;
      form.querySelectorAll('[data-action="select-rating"]').forEach((star) => {
        const selected = Number(star.dataset.rating) <= rating;
        star.setAttribute("aria-checked", Number(star.dataset.rating) === rating);
        star.classList.toggle("is-selected", selected);
      });
    }
  } catch (error) { setToast(error.message); }
});
document.addEventListener("change", async (event) => {
  const target = event.target;
  try {
    if (target.id === "review-game") { state.reviews.game = target.value; state.reviews.page = 1; loadReviewResults(); }
    else if (target.id === "review-rating") { state.reviews.rating = target.value; state.reviews.page = 1; loadReviewResults(); }
    else if (target.id === "review-sort") { state.reviews.sort = target.value; state.reviews.page = 1; loadReviewResults(); }
    else if (target.classList.contains("admin-user-role") || target.classList.contains("admin-user-status")) {
      const row = target.closest("tr");
      const role = row.querySelector(".admin-user-role").value;
      const status = row.querySelector(".admin-user-status").value;
      await api(`/admin/users/${target.dataset.id}`, { method: "PATCH", body: { role, status } });
      setToast("User account updated.");
    } else if (target.classList.contains("admin-listing-status")) {
      await api(`/admin/listings/${target.dataset.id}`, { method: "PATCH", body: { status: target.value } });
      setToast("Listing moderation status updated.");
    } else if (target.classList.contains("admin-review-status")) {
      await api(`/admin/reviews/${target.dataset.id}`, { method: "PATCH", body: { status: target.value } });
      setToast("Review moderation status updated.");
    } else if (target.classList.contains("admin-report-status") && target.value) {
      await api(`/admin/reports/${target.dataset.id}`, { method: "PATCH", body: { status: target.value } });
      setToast("Report status updated.");
    } else if (target.classList.contains("admin-support-status") && target.value) {
      await api(`/admin/support-tickets/${encodeURIComponent(target.dataset.id)}`, { method: "PATCH", body: { status: target.value } });
      setToast("Support ticket status updated.");
      await adminPage();
    }
  } catch (error) { setToast(error.message); }
});
document.getElementById("mobile-menu-toggle").addEventListener("click", () => navRoot.classList.toggle("open"));
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && modalRoot.firstElementChild) closeModal();
});
window.addEventListener("hashchange", render);

api("/bootstrap").then((data) => {
  state.user = data.user;
  state.csrf = data.csrfToken;
  state.games = data.games;
  state.marketplaceCategories = data.marketplaceCategories || [];
  state.platformName = data.platformName || "TradeGuard";
  state.schoolPreviewEnabled = data.schoolPreviewEnabled === true;
  updateHeader();
  render();
}).catch((error) => renderError(error));
