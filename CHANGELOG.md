# Changelog

All notable project changes should be documented in this file.

Created by **Rakjsu**.

## Unreleased

Everything below entered after the August entries further down, up to PR #140. The version number is
unchanged: cutting the release is the owner's call.

### Added

- The whole interface in English, Spanish and German, not only the first screens. The strings and the
  German translation come from PR #96, contributed by @oasisjpeg. Dates, times and numbers follow the
  language too. On the TV each language is a file of its own, and only the chosen one is read.
- "Who's watching?" when the TV is turned on, for homes with an extra profile or a profile PIN: the PIN
  is respected, and a night in standby asks again. It can be turned off in Settings.
- Favorites, lists, progress, reminders and the last channel are kept per provider. A provider with
  nothing of its own offers, once, to bring a copy from another. What the parents hid or blocked for
  the Kids profile is never split: it holds on every playlist and survives a change of address.
- Voice Guide: with the TV's Voice Guide on, the app speaks the focused item, and icon-only buttons
  have names.
- The GUIDE and INFO keys of the remote open and close the program guide and the channel's schedule.
- Movies and Series show which category is open and how many titles it has.
- Typing a channel number that does not exist says so; a hidden FHD/HD/SD variant is found too.
- The global search says how many results are left and groups the versions of a movie.
- Movies and episodes offer an audio track choice when the TV exposes more than one.
- A banner on Home for a blocked account, even when the provider sends no expiry date.
- Series now have the A-Z letter bar and CH+/CH- page jumps that Movies already had: reaching the
  letter M no longer takes hundreds of D-pad presses.
- Movies and Series paint yesterday's catalog instantly on open and refresh it in the background,
  instead of a "loading" screen on every visit. The cache has its own share of the storage quota.
- Forgotten parental PIN: the password of the IPTV account saved on the TV now removes it, so Settings
  are never locked for good.
- Forgotten profile PIN: "Forgot PIN" removes only that profile's PIN, with the password of the
  owner's IPTV account or the parental PIN. The password of an account signed in from the Kids
  profile does not work.
- The profile PIN is shown as dots and asked twice; kids profiles; emoji avatars.
- The profile PIN is typed on the on-screen keypad, with the D-pad, not in a text field.
- An error while playing now has "Try again" on the remote.
- Reminders can be seen and cancelled from a list, from the Live TV screen.
- The channel list inside the player jumps a page with CH+/CH- and digits take the focus to that
  channel number. The program guide pages with CH+/CH- too.
- Movies and episodes reconnect by themselves when the provider drops mid-playback, as live channels
  already did.
- A key to clear the search on the catalog grids, and the global search no longer lists wrong
  look-alikes for terms with a hyphen.
- Aspect ratio and quality chosen in the player are remembered across episodes, reopened movies and
  catch-up programs.
- A fallback playlist at boot, Back cancels a login in progress, and the setup wizard's TMDB step
  actually saves what you choose.
- The remote-control guide lists the colored keys of seven screens, and the red key in the player.
- The "Today's games" panel on Live TV is now complete.

### Changed

- The player's reconnection is now a pure state machine (`docs/RECONEXAO.md`), tested with random
  sequences: a dropped channel comes back by itself, your pause always wins, and nothing hangs
  without a message.
- The TV bundle lost 86 KB: DRM, telemetry and ads were cut from hls.js, which the app never used.
  `scripts/hls-enxuto.mjs` fails the build if an hls.js update changes the lines it relies on.
- Text you read to choose is at least 18 px and supporting text 16 px on every screen. Live TV has five
  columns, the movie detail is wider, and the player's channel list shows twelve rows.
- One focus ring everywhere, in the accent color; High contrast reaches the guide, the hints and the
  player.
- Arrow keys re-render two cards instead of the whole grid in Movies, Series and Live TV.
- Kids works by permission: only children's categories show, plus what the adult allows.
- Login errors, the connection-failure screen, TMDB synopses and the first screen follow the chosen
  language; the first run suggests the TV's own.
- Build targets real Chromium 69 now, the produced JavaScript is checked, a missing signing
  certificate is reported, and one command packages the widget. The Tizen bundle no longer lives in
  git.
- Home no longer re-renders every minute for the clock, and the Top 10 and global search stopped
  normalizing the whole catalog on every key.
- Poster grids no longer download every cover at once (`loading="lazy"` does not exist on the TV);
  Movies, Series and Live TV keep a fixed number of cards mounted however long the D-pad is held.
- Text of 12-13 px on Home, My List and the detail modal grew to something readable at three metres.
- Live TV has labeled toolbar buttons, a visible open category and a stable focus;
  Movies and Series grids keep the focus ring whole.
- The sidebar menu shows names again and Series has its own icon.
- Network layer: odd provider responses, slow catalogs, passwords containing `#` or `?` and TMDB
  requests without a deadline are all handled.
- Dev tooling: `npm audit fix` cleared the 23 known findings, and `README` and the Tizen checklist
  now list the real gates.
- Back is no longer swallowed on the Movies and Series grids, and both key sources of the remote are
  read.
- Dead code removed: unused service functions, two unused settings fields and the three leftover
  Vite template SVGs. `index.html` is in Portuguese (`pt-BR`), titled "NeoStream TV", with its own icon.

### Fixed

- Player: opening a channel no longer fills the screen with its logo; the controls hide again after a
  seek; the sleep timer survives the next episode and the catch-up queue; a finished movie closes by
  itself; a paused or finished video lets the TV rest its screen; hours with the TV off or paused no
  longer count as watched.
- Kids: a hidden channel only comes back with the PIN, from any path, and hiding it also hides its
  H265 copy, which the grid shows as another card.
- The key that wakes the dimmed screen only wakes it, instead of also opening the focused item.
- With a reminder on screen, OK and Back no longer act on the screen underneath.
- The NEW EPISODES badge goes away when the series is opened from Favorites, My List or the search.
- Leaving and errors: signing out of the account asks for OK twice, so one stray press does not do
  it; Back closes the app on the error screen instead of looping; the digit 8 on the remote no
  longer closes the app on that screen; "Try again" in the player no longer restarts the movie from
  zero and erases the saved position; the error screen of Live TV, Movies and Series is no longer
  14 px red text.
- Start-up and login: the language screen ignored the remote and Back did not leave the app; "press
  again to exit" no longer carries over to the next screen; a broken saved playlist no longer makes a
  correct login say "invalid URL"; the loading screen could stay over the app forever; the boot
  spinner now accepts a key and says what it is doing, instead of up to 15 s of silence.
- Settings: OK did nothing on seven rows of the list.
- Statistics: hours of play were not counted because the session was only saved on unmount.
- Live TV: categories at the end of the list were invisible for seconds; the last channel's detail
  opened by itself and ate the first Back, and with the detail open the last channels of the grid
  could stay off-screen; a broken channel logo no longer repaints the whole grid, and a channel
  without a logo falls back to the placeholder.
- Menu: the focus ring of the sidebar stayed on the old page when the page changed from outside.
- Memory: the program guide has a channel cap and caches really release; Home no longer sorts the
  whole catalog three times for 40 cards; infinite animations stop while a video plays.
- Back and the arrow keys: Backspace inside a text field erases a letter instead of acting as Back;
  seven overlays that said "Close" now close with the left arrow; closing the category menu no longer
  leaves the remote dead for 300 ms; Back on Login no longer reloads the whole app; the Login globe
  no longer throws you out and wipes the form.
- With a reminder on screen, stop, play/pause and CH+/CH- no longer act on the player underneath.
- Holding CH+/CH- no longer changes channel on every key repeat; the channel name banner no longer
  expires before it shows; the sleep timer releases the TV's screensaver; the screensaver no longer
  starts in the middle of a movie.
- The live badge and "back to live" button are back in the player's controls; the seek handle and
  the jump keys work with the remote, not only a mouse.
- Profiles: the X on the Profiles screen showed no focus while OK closed it; editing or deleting
  someone else's profile asks for their PIN, the profile PIN has an attempt limit, Save explains why
  it did nothing, and the arrows know a row has five profiles. The Name field's OK no longer
  reopens the TV keyboard in a loop.
- AMOLED and High contrast now cover every screen (language, welcome, login, wizard, profiles), and
  the anti burn-in dimming reaches them too. "Reduce animations" really zeroes the delay.
- Settings: unticking Live TV or Movies and Series at login no longer loses the menu section for good.
- Wrong accounts, wrong data: the guide of a new account no longer shows the previous account's
  programs; PIN, profiles and playlists save through the quota-aware storage, so "saved" is true;
  "Clear all" inside a named list no longer wipes the default list.
- Live TV: failover with variant grouping off, Restart and the catch-up queue with the EPG time
  offset on.
- Series: the detail opened at S1 E1 even when the provider has no season 1; Play with no episode or
  no network did nothing; Movies and Series skeletons no longer look like Live TV pills.
- Detail modal: the synopsis stopped at four lines with no way to read the rest; the trailer button
  now has its label.
- Program guide: a row could stay on "Loading" forever; a network failure showed "No programming";
  reminders now queue up and say "already started", the agenda shows the day, and Replay is only
  offered inside the provider's archive window.
- The A-Z bar no longer covers the sixth column of Movies and Series, even with larger text.
- Home: Continuing to watch has a cap and a key to remove a card, and focus follows the row when you
  return from the player.
- My List: watch and remove on a card work with the remote, not only with a mouse.
- An empty Live TV grid blamed the search even when another filter was the cause.
- Home and lists: cards are whole, lists scroll to the focused card, and Continuing to watch offers
  the next episode once one ends.
- Live TV: Restart no longer skips the middle of the program, the channel detail takes the focus
  and lists the qualities, and the guide is always current.
- Settings: Sign out asks for the PIN, with the rescue by account password; warnings no longer cover
  the row you are on, two quick presses no longer repeat an action, and "Clear data" erases only
  the active profile.

### Tests

- The suite grew from 226 to more than 2,700 tests, with fixes covered by tests that fail without
  them. ESLint now rejects `loading="lazy"`, which the TV ignores.

### Added

- Genre filter on the movie and series catalogs, derived from the provider's own category names.
  TMDB is deliberately not used for this: the key is optional and most people do not have one, and
  the metadata cache holds 120 entries against catalogs of thousands. Only genres the provider
  actually carries are offered — a genre that returns an empty grid is indistinguishable from a bug
  on a TV.
- Collection row in the content detail modal: the other films of the saga that exist in *your*
  catalog, matched by TMDB id first and then by name plus year.
- Cast strip with photos, falling back to the cast string the provider already sends.
- Per-episode synopsis and thumbnail, from data `get_series_info` already returned and nobody read.
  Zero extra network. The episode list only grows when there is something to show.
- Trailer button. In the browser it opens an embed; on the TV it hands the URL to the system's own
  app, because a cross-origin iframe inside a `file://` widget would swallow the remote's keys.
- "Because you watched X" row on Home, seeded by an explicit, named title.
- Named personal lists alongside the default one, with suggestion-based naming (no free typing on a
  D-pad) and a per-item "add to…" picker on the yellow key.
- `eslint-plugin-compat` pinned to Chrome 69, catching browser APIs the build cannot polyfill. The
  list of APIs the lint is allowed to ignore is verified against the produced bundle during
  `build:tizen`, so it cannot silently become a lie.

### Changed

- TMDB responses are now projected before being cached instead of stored whole. Cache keys were
  bumped to `_v2` once, for all the new fields at the same time.
- `credits` and `videos` ride along in the existing `append_to_response`, so cast and trailer cost no
  extra request.
- Collections get their own cache store with a smaller cap: a saga is an object with N films inside
  and weighs far more than a single title's metadata.
- Toolbar focus on the catalog pages is anchored by id instead of position, because the genre button
  is conditional.

### Fixed

- The minimum-rating filter was dead: `matchesFilters` filtered by it and no screen ever wrote it,
  behind a comment promising that left/right adjusted it. It now has its own button.
- The content detail modal had no race guard on its TMDB fetch, so switching versions could let the
  previous title's response overwrite the new one — wrong poster and synopsis on screen.
- Focus in the modal reset only when it opened, not when the content changed underneath it.
- The episode list scrolled by child index, so anything added inside the list would have scrolled to
  the wrong episode.
- The "Recommended for you" row on Home rendered unconditionally but only joined the focus list when
  it had items, drawing an empty titled row that the D-pad skipped.
- `neostream_scope_migrated_v2` was missing from the storage key inventory.

### Added

- Multi-channel program guide: channels as rows, time as columns, opened with the new toolbar button
  on the Live TV screen. EPG is fetched lazily per visible row (at most three requests in flight),
  and OK plays the on-air show, opens the archive for a past program, or sets a reminder for a
  future one.
- Test suite (Vitest): 226 tests covering the pure catalog layer, the storage layer with a real
  quota, per-profile scoping and migrations, the player's three decisions (error classification,
  reconnect backoff, quality cap), the parental PIN lockout, provider URL normalization, playback
  progress, catalog caching, reminder timers, QR backup, and every remote key code the app answers.
- Continuous integration on GitHub Actions running the type-check, lint, tests, the Tizen build, and
  two new guards.
- `scripts/check-tizen-css.mjs`: fails the build on CSS features Chromium 69 ignores. Features that
  have a fallback (`gap` in flexbox, `aspect-ratio`) are allowed only while the selector is covered
  by the corresponding fallback file.
- `scripts/check-bundle-budget.mjs`: size budget for the built bundle, measured rather than guessed.
- Rate limiting on the parental PIN: five wrong attempts trigger a wait of 30 s, 2 min, 10 min, and
  30 min. The counter lives in storage, so closing and reopening the app does not reset it.

### Changed

- The Back key now follows one chain across the whole app: content, then the sidebar, then Home,
  then the exit prompt, then exit. Favorites, My List and the Live TV root did not handle Back at
  all; Movies and Series only closed the context menu.
- The exit prompt now expires after four seconds. It used to stay armed indefinitely, so pressing
  Back on Home, watching a film, and pressing Back again closed the app without warning.
- The player's error classification, reconnect backoff and quality cap moved to
  `src/services/playerDecisions.ts`, where they can be tested outside a TV.

### Fixed

- `neostream_scope_migrated_v2` was missing from the storage key inventory, so an account reset
  cleared the v1 migration flag and left the v2 flag behind. Found by the new contract test.

### Changed

- Removed the bundled TMDB API key from source code.
- Added local TMDB key storage through the Settings screen for device/browser testing.
- Split production builds into `build:web` for modern browsers and `build:tizen` for Samsung Tizen.
- Added a dedicated Tizen Vite config for legacy output and expected single-bundle packaging.
- Finalized the Samsung Tizen package identity as `RakjsuNeo1.NeoStreamTV`.
- Improved Xtream server URL handling with normalization and HTTP/HTTPS fallback.
- Improved login remote-control behavior when leaving TV keyboard input fields.

### Documentation

- Rewrote the README to remove broken encoding artifacts.
- Updated the documented stack to React 19, TypeScript 5, and Vite 7.
- Added creator attribution for Rakjsu.
- Added clearer disclaimer and security notes for IPTV credentials, TMDB usage, generated Tizen artifacts, and local logs.
- Added a TMDB API key tutorial explaining that each user must provide their own key.
- Documented the current Tizen package identity and install/run commands.
- Added current maintenance notes for build, lint, and Tizen packaging state.
