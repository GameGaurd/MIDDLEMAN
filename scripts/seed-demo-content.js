const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const root = path.join(__dirname, "..");
const defaultDataDirectory = path.resolve(process.env.TRADEGUARD_DATA_DIR || path.join(root, "data"));
const defaultPublicDirectory = path.resolve(process.env.TRADEGUARD_PUBLIC_DIR || path.join(root, "public"));
const games = [
  "Valorant", "Roblox", "Mobile Legends", "Fortnite", "Steam", "League of Legends",
  "Genshin Impact", "Counter-Strike 2", "Dota 2", "PUBG", "Minecraft", "Other Games"
];
const palette = [
  ["#0b2447", "#1768ac"], ["#211a4c", "#7248c7"], ["#073b4c", "#118ab2"],
  ["#401b3b", "#9d4edd"], ["#153243", "#477998"], ["#3a1c45", "#9955bb"],
  ["#173b35", "#27856b"], ["#342a1d", "#aa7436"], ["#26315b", "#5273ca"],
  ["#3e2131", "#ba4c69"]
];
const sellerUsernamePrefixes = ["Arc", "Pixel", "Nova", "Rift", "Neon", "Koi", "Frost", "Echo", "Lunar", "Vex"];
const sellerUsernameSuffixes = ["Pilot", "Warden", "Ranger", "Sage", "Runner"];
const sellerFirstNames = ["Ari", "Mika", "Juno", "Kira", "Niko", "Sora", "Rhea", "Talon", "Lena", "Dante"];
const sellerLastNames = ["Vale", "Chen", "Solis", "Hart", "Reyes"];
const reviewerFirstNames = [
  "Kai", "Maya", "Eli", "Zara", "Theo", "Nina", "Luca", "Asha", "Milo", "Iris",
  "Jae", "Leah", "Ezra", "Amara", "Noah", "Talia", "Rory", "Sana", "Felix", "Mina"
];
const reviewerLastNames = [
  "Morgan", "Rivera", "Bennett", "Park", "Santos", "Foster", "Kim", "Turner",
  "Brooks", "Patel", "Reed", "Hayes", "Cruz", "Murray", "Shah"
];
const sellerBios = [
  "Competitive player with a soft spot for well-organized collections.",
  "Collector who enjoys cataloging seasonal cosmetics and profile milestones.",
  "Usually exploring ranked progression and game-specific inventory details.",
  "Fan of themed loadouts, clean profile pages, and the occasional clutch round.",
  "Keeps an eye out for memorable cosmetics and interesting account histories.",
  "Enjoys comparing collection highlights across different games.",
  "A casual grinder who likes tidy inventories and clear listing details.",
  "Focused on competitive play, cosmetic collections, and community guides.",
  "Building a collection around favorite seasons, characters, and game modes.",
  "Here for good games, neat loadouts, and a well-kept profile."
];
const listingTypes = [
  "Ranked profile", "Cosmetics collection", "Competitive inventory", "Seasoned account",
  "Starter loadout", "Collector showcase", "Progression profile", "Battle pass collection",
  "Rare item gallery", "Player account overview"
];
const listingQualifiers = [
  "Aurora", "Ember", "Midnight", "Vanguard", "Nova", "Celestial", "Tidal", "Verdant",
  "Eclipse", "Crimson", "Obsidian", "Starlight", "Monsoon", "Wildfire", "Afterglow"
];
const listingHighlights = [
  "A balanced overview of the account's progression and cosmetics",
  "Includes a concise inventory summary and seasonal highlights",
  "Showcases the profile level, collection themes, and notable unlocks",
  "Organized around competitive progress and available customization",
  "Highlights account history, collection details, and included extras",
  "A clean summary of progression, inventory, and play style",
  "Features a curated look at cosmetics and account milestones",
  "Presents the profile details in an easy-to-scan format",
  "Includes collection notes alongside a snapshot of recent progress",
  "A themed showcase focused on the account's most notable items"
];
const listingNotes = [
  "The seller profile includes additional context for browsing",
  "Images are illustrative artwork prepared for the preview catalog",
  "The listing is categorized to make similar profiles easier to compare",
  "The overview is intended to demonstrate search and filter controls",
  "Details are fictional and do not describe an accessible account",
  "The price is sample data used only to exercise marketplace sorting",
  "This entry is a preview and cannot be purchased or transferred",
  "No real seller or game account is associated with this entry"
];
const listingDetails = [
  "The preview focuses on the account's progression and collection themes",
  "Item notes are organized around competitive and casual play",
  "The profile summary highlights cosmetic variety and milestones",
  "The listing format groups key details into a quick overview",
  "Collection notes provide extra context for comparing catalog entries",
  "The account snapshot is arranged for quick browsing",
  "Seasonal highlights sit alongside the basic profile information",
  "The summary separates inventory notes from progression details",
  "The profile is presented as a compact catalog entry",
  "Customization highlights are paired with a short account overview",
  "The listing emphasizes readable details over dense text",
  "Progress notes are grouped with the collection summary",
  "The preview format keeps the category and profile details together"
];
const listingDisclosures = [
  "Fictional preview entry only; no real account is available for sale.",
  "Sample catalog content; no purchase or account transfer is possible.",
  "Preview data only and not a genuine seller offer.",
  "This fictional listing is included for browsing previews, not commerce."
];
const reviewTone = {
  1: [
    "I found this preview difficult to assess",
    "The listing details left me with too many questions",
    "This profile summary could be much clearer",
    "I struggled to compare the information provided",
    "The preview needs more context before it is useful"
  ],
  2: [
    "The preview is readable, but it feels incomplete",
    "I needed to search around for a few key details",
    "Some parts of this profile could be easier to scan",
    "The listing has a useful start, though it needs more detail",
    "The presentation is okay, but the summary could be stronger"
  ],
  3: [
    "This is a straightforward profile preview",
    "The listing gives a reasonable overview",
    "I found the presentation clear enough to follow",
    "The profile is easy to browse at a glance",
    "This sample has a balanced amount of information"
  ],
  4: [
    "The profile was easy to browse",
    "The listing details were presented clearly",
    "I liked how the collection was organized",
    "The account overview was simple to scan",
    "The seller profile paired well with the listing"
  ],
  5: [
    "Everything in this preview was easy to find",
    "The collection details were especially well organized",
    "This profile has a polished, easy-to-read layout",
    "I appreciated the clear breakdown of the listing",
    "The presentation made the profile simple to compare"
  ]
};
const reviewDetails = [
  "the category and item notes are easy to find",
  "the profile image and seller details are consistent",
  "the collection highlights are quick to scan",
  "the price is clearly separated from the description",
  "the layout works well on a smaller screen",
  "the account summary has a useful amount of structure",
  "the visual hierarchy keeps the important details visible",
  "the seller profile is easy to open from the listing",
  "the game-specific details are grouped together",
  "the filters make it simple to compare similar entries",
  "the artwork gives the card a distinct look",
  "the written notes add context to the profile",
  "the listing status is easy to spot",
  "the page feels consistent from card to detail view",
  "the review and rating section is straightforward"
];
const reviewObservations = [
  "the profile icon is easy to recognize",
  "it is simple to move between categories",
  "the spacing keeps the card readable",
  "the seller details are visible without extra steps",
  "the collection notes are grouped together",
  "the screen remains easy to scan",
  "the summary feels consistent with the rest of the catalog",
  "the profile has a useful amount of detail",
  "the price and description are easy to compare",
  "the layout feels balanced on mobile",
  "the category filters are easy to understand",
  "the seller profile opens directly from the card",
  "the sample imagery fits the page styling"
];
const reviewClosers = {
  1: ["More specific notes would make this sample easier to evaluate.", "A clearer summary would improve the preview."],
  2: ["A little more detail would make the listing more useful.", "The sample could use a clearer breakdown."],
  3: ["Overall, it works as a balanced catalog preview.", "It gives a fair example of the browsing experience."],
  4: ["It makes for a solid marketplace preview.", "Overall, this is a well-presented sample listing."],
  5: ["It is a strong example of the catalog layout.", "Overall, this preview feels thoughtfully organized."]
};

function xml(value) {
  return String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;"
  })[character]);
}
function slug(value) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
function timestampDaysAgo(days) {
  const date = new Date(Date.now() - days * 86400000);
  return date.toISOString().slice(0, 19).replace("T", " ");
}
function avatarSvg(index, displayName) {
  const hue = (index * 47 + 208) % 360;
  const start = `hsl(${hue} 68% 24%)`;
  const end = `hsl(${(hue + 48) % 360} 76% 48%)`;
  const initials = displayName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">
  <defs><linearGradient id="a" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${start}"/><stop offset="1" stop-color="${end}"/></linearGradient></defs>
  <rect width="128" height="128" rx="64" fill="url(#a)"/><circle cx="64" cy="64" r="43" fill="#07111f" fill-opacity=".3"/>
  <text x="64" y="76" text-anchor="middle" fill="#eff8ff" font-family="Arial,sans-serif" font-size="35" font-weight="700">${xml(initials)}</text></svg>`;
}
function sellerIdentity(index) {
  const offset = index - 1;
  return {
    username: `${sellerUsernamePrefixes[Math.floor(offset / sellerUsernameSuffixes.length)]}${sellerUsernameSuffixes[offset % sellerUsernameSuffixes.length]}`,
    displayName: `${sellerFirstNames[Math.floor(offset / sellerLastNames.length)]} ${sellerLastNames[offset % sellerLastNames.length]}`
  };
}
function reviewerIdentity(index) {
  const offset = index - 1;
  const firstName = reviewerFirstNames[Math.floor(offset / reviewerLastNames.length)];
  const lastName = reviewerLastNames[offset % reviewerLastNames.length];
  return {
    username: `${firstName}_${lastName}`.toLowerCase(),
    displayName: `${firstName} ${lastName}`
  };
}
function memberIdentity(index) {
  const firstNameIndex = (index - 1) % reviewerFirstNames.length;
  const lastNameIndex = Math.floor((index - 1) / reviewerFirstNames.length) % reviewerLastNames.length;
  const middleInitial = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[Math.floor((index - 1) / (reviewerFirstNames.length * reviewerLastNames.length))];
  const firstName = reviewerFirstNames[firstNameIndex];
  const lastName = reviewerLastNames[lastNameIndex];
  return {
    username: `${firstName}_${middleInitial}_${lastName}_${String(index).padStart(5, "0")}`.toLowerCase(),
    displayName: `${firstName} ${middleInitial}. ${lastName}`
  };
}
function listingSvg(game, index) {
  const [start, end] = palette[index % palette.length];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${start}"/><stop offset="1" stop-color="${end}"/></linearGradient><radialGradient id="glow"><stop stop-color="#b9e8ff" stop-opacity=".2"/><stop offset="1" stop-color="#b9e8ff" stop-opacity="0"/></radialGradient></defs>
  <rect width="640" height="420" fill="#080d18"/><rect width="640" height="420" fill="url(#g)" opacity=".75"/>
  <circle cx="500" cy="92" r="230" fill="url(#glow)"/><path d="M0 316 184 184l112 91 127-156 217 201v100H0Z" fill="#050914" fill-opacity=".55"/>
  <path d="M0 45h640M0 375h640" stroke="#d3edff" stroke-opacity=".14"/>
  <text x="42" y="302" fill="#fff" font-family="Arial,sans-serif" font-size="34" font-weight="700">${xml(game)}</text>
  </svg>`;
}
function ensureAssets(publicDirectory) {
  const listingDirectory = path.join(publicDirectory, "demo-assets", "listings");
  const avatarDirectory = path.join(publicDirectory, "demo-assets", "avatars");
  fs.mkdirSync(listingDirectory, { recursive: true });
  fs.mkdirSync(avatarDirectory, { recursive: true });
  games.forEach((game, index) => {
    const file = path.join(listingDirectory, `${slug(game)}.svg`);
    if (!fs.existsSync(file)) fs.writeFileSync(file, listingSvg(game, index));
  });
  for (let index = 1; index <= 50; index += 1) {
    const file = path.join(avatarDirectory, `seller-${String(index).padStart(2, "0")}.svg`);
    if (!fs.existsSync(file)) fs.writeFileSync(file, avatarSvg(index, sellerIdentity(index).displayName));
  }
  for (let index = 1; index <= 300; index += 1) {
    const file = path.join(avatarDirectory, `reviewer-${String(index).padStart(3, "0")}.svg`);
    if (!fs.existsSync(file)) fs.writeFileSync(file, avatarSvg(index + 50, reviewerIdentity(index).displayName));
  }
}

function seedDemoContent({
  dataDirectory = defaultDataDirectory,
  publicDirectory = defaultPublicDirectory,
  generateAssets = process.env.TRADEGUARD_SKIP_ASSET_GENERATION !== "1"
} = {}) {
  const resolvedDataDirectory = path.resolve(dataDirectory);
  const databasePath = path.join(resolvedDataDirectory, "tradeguard.sqlite");
  fs.mkdirSync(resolvedDataDirectory, { recursive: true });
  if (generateAssets) ensureAssets(publicDirectory);
  const db = new DatabaseSync(databasePath);
  db.exec("PRAGMA foreign_keys=ON");
  db.exec(fs.readFileSync(path.join(root, "db", "demo-content-schema.sql"), "utf8"));
  const reviewColumns = new Set(db.prepare("PRAGMA table_info(demo_reviews)").all().map(({ name }) => name));
  if (!reviewColumns.has("transaction_reference")) {
    db.exec("ALTER TABLE demo_reviews ADD COLUMN transaction_reference TEXT NOT NULL DEFAULT ''");
  }
  const insertSeller = db.prepare(`INSERT OR IGNORE INTO demo_sellers
    (slug,username,display_name,avatar,bio,game_specialization,created_at,sample_label)
    VALUES(?,?,?,?,?,?,?,'DEMO')
    ON CONFLICT(slug) DO UPDATE SET username=excluded.username,display_name=excluded.display_name,
      avatar=excluded.avatar,bio=excluded.bio,game_specialization=excluded.game_specialization`);
  const insertListing = db.prepare(`INSERT OR IGNORE INTO demo_listings
    (public_id,seller_id,title,game,description,price_php,image,status,created_at,sample_label)
    VALUES(?,?,?,?,?,?,?,'active',?,'DEMO')
    ON CONFLICT(public_id) DO UPDATE SET title=excluded.title,
      description=excluded.description,price_php=excluded.price_php`);
  const insertReview = db.prepare(`INSERT OR IGNORE INTO demo_reviews
    (public_id,reviewer_username,reviewer_display_name,reviewer_avatar,seller_id,game,rating,body,created_at,transaction_reference,sample_label)
    VALUES(?,?,?,?,?,?,?,?,?,?,'DEMO')
    ON CONFLICT(public_id) DO UPDATE SET reviewer_username=excluded.reviewer_username,
      reviewer_display_name=excluded.reviewer_display_name,reviewer_avatar=excluded.reviewer_avatar,
      rating=excluded.rating,body=excluded.body,transaction_reference=excluded.transaction_reference`);
  const insertMember = db.prepare(`INSERT OR IGNORE INTO demo_members
    (public_id,username,display_name,avatar,status,created_at,sample_label)
    VALUES(?,?,?,?,'active',?,'DEMO')
    ON CONFLICT(public_id) DO UPDATE SET username=excluded.username,display_name=excluded.display_name,
      avatar=excluded.avatar,status=excluded.status,created_at=excluded.created_at`);

  try {
    db.exec("BEGIN IMMEDIATE");
    for (let index = 1; index <= 50; index += 1) {
      const game = games[(index - 1) % games.length];
      const identity = sellerIdentity(index);
      insertSeller.run(
        `seller-${String(index).padStart(2, "0")}`,
        identity.username,
        identity.displayName,
        `/demo-assets/avatars/seller-${String(index).padStart(2, "0")}.svg`,
        `${sellerBios[(index - 1) % sellerBios.length]} Specialization: ${game}.`,
        game,
        timestampDaysAgo(100 + index * 19)
      );
    }

    const sellerRows = db.prepare("SELECT id,slug FROM demo_sellers ORDER BY slug").all();
    const sellerBySlug = new Map(sellerRows.map((seller) => [seller.slug, seller]));
    for (let index = 1; index <= 500; index += 1) {
      const gameIndex = (index - 1) % games.length;
      const game = games[gameIndex];
      const sellerNumber = ((index - 1) % 50) + 1;
      const seller = sellerBySlug.get(`seller-${String(sellerNumber).padStart(2, "0")}`);
      const title = `${game} ${listingQualifiers[(index - 1) % listingQualifiers.length]} ${listingTypes[Math.floor((index - 1) / listingQualifiers.length) % listingTypes.length]} · ${String(index).padStart(3, "0")}`;
      const description = `${listingHighlights[(index - 1) % listingHighlights.length]}. ${listingNotes[(index * 3 - 1) % listingNotes.length]}. ${listingDetails[(index * 5 - 1) % listingDetails.length]}. ${listingDisclosures[(index * 7 - 1) % listingDisclosures.length]}`;
      const pricePhp = 850 + ((index * 739) % 35900);
      insertListing.run(
        `DEMO-LISTING-${String(index).padStart(6, "0")}`,
        seller.id,
        title,
        game,
        description,
        pricePhp,
        `/demo-assets/listings/${slug(game)}.svg`,
        timestampDaysAgo(index % 360)
      );
    }

    for (let index = 1; index <= 300; index += 1) {
      const sellerNumber = ((index * 7 - 1) % 50) + 1;
      const game = games[(index * 5 - 1) % games.length];
      const seller = sellerBySlug.get(`seller-${String(sellerNumber).padStart(2, "0")}`);
      const identity = reviewerIdentity(index);
      const rating = ((index - 1) % 5) + 1;
      const tone = reviewTone[rating];
      const body = `${tone[Math.floor((index - 1) / 5) % tone.length]}; ${reviewDetails[(index * 7 - 1) % reviewDetails.length]}, while ${reviewObservations[(index * 11 - 1) % reviewObservations.length]}. ${reviewClosers[rating][Math.floor((index - 1) / 5) % reviewClosers[rating].length]}`;
      insertReview.run(
        `DEMO-REVIEW-${String(index).padStart(6, "0")}`,
        identity.username,
        identity.displayName,
        `/demo-assets/avatars/reviewer-${String(index).padStart(3, "0")}.svg`,
        seller.id,
        game,
        rating,
        body,
        timestampDaysAgo(index % 300),
        `SIM-TXN-${String(index).padStart(6, "0")}`
      );
    }
    for (let index = 1; index <= 7542; index += 1) {
      const identity = memberIdentity(index);
      const avatarIndex = ((index * 73 + 19) % 300) + 1;
      insertMember.run(
        `DEMO-MEMBER-${String(index).padStart(6, "0")}`,
        identity.username,
        identity.displayName,
        `/demo-assets/avatars/reviewer-${String(avatarIndex).padStart(3, "0")}.svg`,
        timestampDaysAgo((index * 37) % 3650)
      );
    }
    db.exec(`UPDATE demo_reviews SET transaction_reference='SIM-TXN-LEGACY-'||printf('%06d',id)
      WHERE transaction_reference=''`);
    db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_demo_reviews_transaction_reference ON demo_reviews(transaction_reference)");
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    db.close();
    throw error;
  }

  const counts = {
    sellers: db.prepare("SELECT COUNT(*) count FROM demo_sellers WHERE sample_label='DEMO'").get().count,
    listings: db.prepare("SELECT COUNT(*) count FROM demo_listings WHERE sample_label='DEMO'").get().count,
    reviews: db.prepare("SELECT COUNT(*) count FROM demo_reviews WHERE sample_label='DEMO'").get().count,
    members: db.prepare("SELECT COUNT(*) count FROM demo_members WHERE sample_label='DEMO'").get().count
  };
  db.close();
  console.log(`DEMO content ready: ${counts.sellers} sellers, ${counts.listings} listings, ${counts.reviews} reviews, ${counts.members} members.`);
  return counts;
}

if (require.main === module) seedDemoContent();

module.exports = { seedDemoContent };
