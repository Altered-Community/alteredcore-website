# Hidden Creatures

Illustrations hidden on some pages of the site. Each one falls slowly through the page, drifting and turning; a click
makes it jump and spin, swaps its image and shows a toast « Trouvé : <name> ! 2/7 », with the spot's contest code
when it has one (Gleam « Secret Code » action), and a « Copier » button.

Give the « hidden-creatures » section to the admin groups that run the hunt
(Admin → Groups). Pages without a spot never load `assets/cotton-fall.js`.

## Creatures and spots: in the admin, not in the code

The repository is public: where the creatures hide, their images and the codes are entered in Admin → Hidden
creatures (tables `plugin_hc_creatures`, `plugin_hc_spots`), never committed.

- **Creature**: an id, a name (FR, EN), two images picked in the media library, idle and clicked (square, transparent
  background). Saved as 400 px WebP copies in `uploads/hidden-creatures/` when GD can write WebP; the picked image as
  it is otherwise. No image: the component's cotton ball.
- **Spot**: an id, its creature, its pages, its trigger, its code. The counter's total is the number of spots. Finds
  are recorded by spot id: keep it once players have found the spot.

Pages are page slugs: `index` for the home page, the slug of `/pages/<slug>` otherwise (`news-detail`, `decks`…); `*`
for every page (e.g. a menu link, in which case `cotton-fall.js` loads on every route).

Triggers:

- **load**: on the page from the start, somewhere in its height, falling through it in a loop.
- **scroll-end**: crosses the screen once when the visitor reaches the bottom of the page (the end of a news).
- **event:<name>**: crosses the screen once when the page runs
  `window.dispatchEvent(new CustomEvent('ac-hidden-spot', { detail: '<name>' }))`. Sent today: `test-hand` (Re:Builder,
  « Main de départ » tab: `frontend/src/app/features/deck/test-hand/test-hand.ts`), `tournament-heroes` (Tournament Reports, the heroes
  chart's « Détail »: `frontend/src/app/features/tournaments/tournament-detail-page/tournament-detail.page.ts`). For another action, send a new name from that page's code; the line is public,
  keep its comment neutral.
- **link:<url>**: after a click on a link whose address starts with `<url>`. A link to a new tab: the creature crosses
  the page the visitor left, right away. Same tab: it waits (`localStorage`) for the visitor's return to the site, back
  button or any later page.

## Finds and the contest

- **Signed-in player**: the click is recorded server side (`api/find.php`, table `plugin_hc_finds`). The count is the
  account's, on any device.
- **Anonymous visitor**: the count is this browser's (`localStorage`, key `acHiddenCreatures`); the toast asks them to
  sign in for the find to count. Finds made before signing in are not carried over.
- **A find only counts after the page was shown**: on route navigation, `GET /api/hidden-creatures/state?page=<slug>`
  (`api/state.php`) marks the page's spots seen in the PHP session, and `api/find.php` refuses a spot the session has not seen (409). It does not prove the
  click itself (a technical player can call the API once on the page), nor, for a spot on every page, that a link was
  clicked. Codes can be shared.
- **Checking a winner** (Admin → Hidden creatures): enter the email of the Gleam entry, the screen lists that account's
  finds with their dates. The same screen lists the players who found everything, and how many found each spot. The
  email is the site account's (`users.email`, kept when `STORE_KC_USER_DATA` is on); otherwise search by username.

## Files

| File | Role |
| --- | --- |
| `api/state.php` | `GET /api/hidden-creatures/state?page=<slug>`: marks this page's spots seen in the PHP session and returns active spots + find state. |
| `api/find.php` | `POST /api/hidden-creatures/find {spot}`: records a signed-in player's find, replies with the code and the finds. |
| `frontend/src/app/features/hidden-creatures/hidden-creatures-overlay/hidden-creatures-overlay.ts` | Angular shell overlay: fetches page spots on navigation, lazily loads `cotton-fall.js`, releases creatures at their trigger, reports clicks, and shows `<ac-toast>`. |
| `assets/cotton-fall.js` | The `<cotton-fall>` web component (animation), with a few changes marked « AlteredCore » in its header. |
| `admin/hunt.php` | Admin: creatures, spots, finds per spot, players who found everything, one player's finds. |
| `inc/functions.php` | Shared helpers (`hc*`): creatures and spots from the database, images, finds. |
| `e2e/` | Playwright spec and its test spots (`fixtures.php`, run by the stack's entrypoint when `AC_STACK_SEED=1`). |

## Tests

`e2e/hidden-creatures.spec.ts` runs against test spots of its own (`fixtures.php`: news and privacy pages, a link to
example.test, Re:Builder's `test-hand` event), on a stack started with `AC_STACK_SEED=1`.

## Tuning

Size, speeds, drift, hit area: attributes of `<cotton-fall>` set in `frontend/src/app/features/hidden-creatures/hidden-creatures-overlay/hidden-creatures-overlay.ts` (`size`: 200 px, 30 % of the
width on a phone; `fall-seconds`, `drift-amplitude`, `hit-radius`…), or the constants at the top of `assets/cotton-fall.js`.
With `prefers-reduced-motion`, a creature stands still (a once-only one leaves after 10 s); a click still counts.
