# Homepage design review

Run from the repository root with the usual migrated and seeded local database, local media directory and development configuration. Keep email, billing, AI and background jobs offline. Use PLATFORM_DOMAIN=localhost, PORT=3436, PUBLIC_BASE_URL=http://app.localhost:3436 and SITE_FAMILIES_ENABLED=true with `node design/home-preview/preview.mjs`.

Open http://app.localhost:3436/?look=a. Use the bottom bar to switch A (Salvia), B (Siena), or C (Luna) at the current scroll position. The minus button collapses the bar. The photographs, pricing, examples, booking previews and forms use the local app. Navigation away from the homepage keeps the regular design.

The preview server binds only to loopback. The production image excludes this directory. When a design is selected, move the chosen rules into the homepage styles and omit the preview controls.
