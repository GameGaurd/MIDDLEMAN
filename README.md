# TradeGuard

TradeGuard is a responsive gaming trade-coordination platform with registered user accounts, role-protected middleman tools, private transaction conversations, seller-created marketplace listings, seller inquiries, favorites, verified transaction reviews, moderation, and audit logs.

## Run locally

Requirements: Node.js 22.13 or newer.

```sh
npm install
npm start
```

Open <http://localhost:3000>. Data is stored in `data/tradeguard.sqlite` and survives restarts. The app creates its SQLite schema and game categories on first run. Existing records are preserved; records marked simulated are excluded from genuine public listings, reviews, and statistics, but are not deleted.

## Deploying to Vercel

Vercel is configured to deploy the root Express app through `vercel.json`; keep the Vercel project's Root Directory set to this repository root. Static files are in `public/`, API requests stay on the same origin, and no SPA rewrite should route `/api/*` to `index.html`. In Vercel project settings, set `SESSION_SECRET` to a private value of at least 32 characters (for example, generate one locally with `openssl rand -hex 32`). To provision an administrator at startup, set `ADMIN_EMAIL`, `ADMIN_USERNAME`, `ADMIN_DISPLAY_NAME`, and `ADMIN_PASSWORD` together; use a unique password of at least 16 characters. The academic catalog preview is enabled by default on Vercel and its simulated records are seeded into the function's temporary database; set `TRADEGUARD_SCHOOL_PREVIEW=0` to disable it. For production deployments outside Vercel, set `TRADEGUARD_SCHOOL_PREVIEW=1` to expose the preview.

Vercel's function filesystem is ephemeral. This app uses SQLite, including for its session store, so the Vercel `/tmp/tradeguard-data` database is only a bootable preview: it starts separately from the local database, and database changes and logins are not durable across cold starts, deployments, or separate function instances. Do not use this Vercel setup for persistent user accounts or marketplace data; a persistent database and shared session store are required for that.

For an isolated school-project marketplace, `npm run seed:demo` idempotently adds 50 fictional sellers, 500 listings, 300 simulated reviews, and 7,542 simulated member profiles to dedicated `demo_*` tables. It does not create login accounts or genuine transactions; review references use the `SIM-TXN-` prefix and are never verified. In non-production environments, the `#school-preview` route is presented as TradeGuard Marketplace and reads database-backed counts, featured/recent listings, reviews, and members from the read-only `/api/school-preview` endpoint. All listings are available in 20-item pages with `?allListings=true&listingPage=N`; reviews and members are paginated 12 per page. Production disables this academic demonstration unless `TRADEGUARD_SCHOOL_PREVIEW=1` is explicitly set. Simulated records never contribute to genuine public listings, community profiles, ratings, reviews, or statistics.

## Administrator bootstrap

Create the initial administrator by setting all four variables before starting the application:

```sh
ADMIN_EMAIL=admin@example.com
ADMIN_USERNAME=platformadmin
ADMIN_DISPLAY_NAME="Platform Admin"
ADMIN_PASSWORD="use-a-unique-secret-of-at-least-16-characters"
```

The application inserts the administrator if that email is not already registered. New public registrations are regular user accounts; administrators can grant middleman access after verifying an application.

## Marketplace

Registered sellers can publish, edit, pause, resume, and remove their own listings. Listings support a game category, description, USD price, condition, and up to five secure image URLs. Sellers and buyers can communicate through persistent, private listing inquiry threads. Search, category and price filters, rating sorting, and 20-item pagination use only public active listings from active non-demo accounts. The marketplace grows organically as members publish listings.

The homepage shows statistics calculated from genuine database records. Marketplace categories include the supported game/account categories and show live listing counts. Reviews are paginated and can include a seller response; only eligible reviews tied to completed, non-simulated transactions appear publicly or contribute to ratings.

TradeGuard branding includes a shield-and-check favicon, Apple touch icon, and installable PWA icon assets.

Listings are created organically by users. The platform does not fabricate listings to meet a target count; 300 active listings will only be reached if sellers publish them. TradeGuard currently provides coordination and communication, not checkout, payment processing, custody, or delivery. Users must check game publisher terms and applicable law before listing or trading accounts, items, or services.

## Production and security notes

Set `NODE_ENV=production` and a private `SESSION_SECRET` of at least 32 characters. Production requires HTTPS for secure session cookies. Review deployment-specific privacy, retention, support, moderation, backup, and legal requirements before accepting real user data.

- Role checks are enforced by the API, not just by navigation visibility.
- Session cookies are HTTP-only and same-site; state-changing API calls require a CSRF token.
- Passwords are bcrypt-hashed, login attempts are rate-limited, and sessions are stored in SQLite.
- The app trusts one reverse-proxy hop for client IP forwarding; deploy it only behind a proxy that overwrites forwarded-IP headers.
- Request and conversation details are available only to authorized participants and staff.
- Listing ownership is checked on the server for edits, status changes, and removals.
- Marketplace ratings and reviews are derived from visible reviews on completed, non-simulated transactions. Duplicate reviews are prevented by a database constraint.
- Administrative actions are recorded in the audit log.
- User-uploaded review/chat images and seller listing images have size/type or URL validation; listing image URLs must use HTTPS.
- Contact requests are stored as support tickets and routed to active administrators in-app. Registered users can continue tickets from Contact; guest tickets use a one-time access key whose hash is stored. No email delivery service or external support address is configured.

The app uses Node's built-in `node:sqlite` module and does not require an external database service. Back up `data/tradeguard.sqlite` and any deployment-specific session/data files according to your retention plan.
