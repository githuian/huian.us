# huian.us

Static personal site on GitHub Pages (custom domain via `CNAME`). The
homepage `index.html` lists small single-purpose apps under `apps/`, plus
external links (Inventory at inventory.huian.us, the Chess Coach Chrome
extension). `privacy/index.html` is the privacy policy used by the Play
Store, App Store and Chrome Web Store listings.

## Race Planner data

`apps/RacePlanner/data/schedule.js` is generated from iRacing's season
schedule PDF by `apps/RacePlanner/tools/parse_schedule_pdf.py`; see
`apps/RacePlanner/tools/README.md` for the per-season steps and checks.

## Race Planner sign-in

`apps/RacePlanner/gate.js` lets only the owner's Firebase account ID (in
`OWNER_UIDS`) into Race Planner, through Google sign-in on the `mycp-558e0`
Firebase project that ClipShare also uses. Its `authDomain` is `huian.us`,
and `__/auth/` holds copies of Firebase's sign-in helper files (from
`https://mycp-558e0.firebaseapp.com/__/auth/handler`, `handler.js`,
`experiments.js`, `iframe` and `iframe.js`; the two pages saved as `.html`).
Without them, phone browsers fail the sign-in with "missing initial state".
`https://huian.us/__/auth/handler` must stay an authorized redirect URI on
the project's Google OAuth web client.

Stars, garage, filters and the imported schedule URL sync to the signed-in
account at `raceplanner/<uid>/data/<key>` in the project's Realtime Database
(each value a JSON string); `gate.js` pulls them into local storage before
loading `app.js`, and `app.js`'s `store.set` pushes changes back. The
database rules for the whole project, ClipShare's included, are in
`apps/ClipShare/database.rules.json`; deploy them from `apps/ClipShare` with
`firebase deploy --only database`.

When `app.js`, `gate.js` or `styles.css` change, bump their `?v=` tags
(`gate.js` lists app.js's) so browsers don't keep the old files.

## Unfog

`apps/Unfog/` is the private web view of the Unfog apps (their own private
repo, `githuian/unfog`). It uses the `unfog-c19816` Firebase project, not
ClipShare's, but the same `__/auth/` sign-in pages, so
`https://huian.us/__/auth/handler` must stay an authorized redirect URI on
that project's Google OAuth client too.

The page is public; the data is protected by the Firestore rules, which live in
`firebase/firestore.rules` in that repo and let one Google account
read and only approved phones write. Don't put positions, account IDs or email
addresses in this repo. `track.js` must follow the same rules as the iPhone
app's `TrackFilter` and `ExplorationIndex`, so both show the same map.
`status()` and `lastPositions()` there must match `Status.kt` and `MapModel.kt` in
the Android app, so both list the same phones with the same status.

To test, start the Firebase emulators from the apps' repo and open
`/apps/Unfog/?emulator` on localhost; `testSignIn(email)` in the console signs
in without Google. When its files change, bump their `?v=` tags in
`index.html` and `app.js`.

## Deploy

Every push to `main` is deployed by GitHub Actions: the "Deploy static
content to Pages" workflow in `.github/workflows/static_display_board.yml`
uploads the whole repo (no build step) to GitHub Pages and then pushes a
`deploy-YYYYMMDD-HHMMSS-N` tag. A successful run is live in about 30 seconds.
(`static.yml` has the same name but only triggers on the old `TeslaDisplay`
branch, so it never runs. The Pages settings still list `TeslaDisplay` as the
branch source; the workflow deploy is what counts.)

A push is not the same as a deploy, so after pushing, check that the run
succeeded (`gh run list --repo githuian/huian.us -L 1`) and that the live
footer on https://huian.us/ shows the new version. The deploy step sometimes
fails with a temporary "No artifacts named github-pages-… were found" error;
re-running it (`gh run rerun <run-id> --repo githuian/huian.us`) fixes it.

Pushing is a live, visible action; confirm before running it unless already
asked to.

## Versioning & releases

Same policy as the Inventory apps. **Semver bump policy, effective every
deploy:** a push that ships only fixes or wording tweaks bumps the **patch**
number; one that adds or removes an app, page or feature bumps **minor**
(reset patch to 0); consider **major** for a redesign or other large change.
Bump the version **before** pushing, not after.

The version lives in exactly one place: `id="site-version"` (the version button) in the
homepage footer (`index.html`). Every bump is committed, tagged `vX.Y.Z` and
pushed with the tag (`git push origin main --follow-tags` after
`git tag -a vX.Y.Z -m ...`), then released on GitHub
(`gh release create vX.Y.Z` on `githuian/huian.us`) with curated notes
grouped by app or page, not auto-generated ones. Don't let the footer
version drift ahead of what's tagged.

## Privacy policy

`privacy/index.html` describes what each app actually collects, written from
the code. When an app is added, removed or starts sending data somewhere
new, update its section and the "Effective" date in the same commit.
