# 08. Kontrakty modułów

Wspólne API dla równoległej implementacji. Moduły w `package/contents/core/` to ES modules (`.mjs`). Importują się względnymi ścieżkami. Nie mogą używać API QML ani Node: bez `fs`, `process`, `XMLHttpRequest` i `Qt.*`. Te same pliki działają w QML (`import "../core/x.mjs" as X`, sprawdzone na Qt 6.12) i w Node (`node --test`).

Zmiana kontraktu wymaga zmiany tego pliku.

## Typy wspólne

```js
// Snapshot PR: docs/05 §1
Snapshot = {
  id, repo /* "owner/name" */, number, title, url, author,
  state /* OPEN|MERGED|CLOSED */, isDraft, createdAt, updatedAt, mergedAt, closedAt, mergedBy,
  base, head, headOid,
  mergeable /* MERGEABLE|CONFLICTING|UNKNOWN */, lastKnownMergeable /* MERGEABLE|CONFLICTING|null */,
  mergeState /* CLEAN|BLOCKED|BEHIND|DIRTY|UNSTABLE|HAS_HOOKS|UNKNOWN|null */, mergeStateAt,
  reviewDecision /* APPROVED|CHANGES_REQUESTED|REVIEW_REQUIRED|null */,
  ci: { state /* SUCCESS|FAILURE|PENDING|null: tylko wymagane konteksty (docs/03 §5) */,
        rollupState /* statusCheckRollup.state|null */, sig /* podpis liczników „c:FAILURE=1,s:SUCCESS=2”|null */, oid,
        counts /* {SUCCESS: n, …}|null, wszystkie konteksty */, failing: [{ name, url }] /* wymagane */,
        optionalFailing: [{ name, url }], requiredCount,
        requiredKnown /* true: stan ze szczegółów dla bieżących oid i sig; false: czeka na szczegóły;
                         brak pola: snapshot sprzed liczenia z wymaganych (docs/05 §8 p. 7) */ },
  reviews: [{ id, author, state, submittedAt }],       // latestOpinionatedReviews
  requested: ["login" | "team:org/slug"],
  threads: { total, items: [{ id, path, isResolved, isOutdated, lastCommentId, lastAuthor, lastIsBot, lastAt, url }] },
  comments: [{ id, author, isBot, createdAt, url }],
  labels: ["name"],
  queue: { state, position } | null,
  fetchedAt /* epoch ms */, detailsAt /* epoch ms | null: szczegóły jeszcze nie pobrane */
}

Ctx = { viewer: "login", ignoredAuthors: [], now: /* epoch ms */, defaultOwner: "" , aliases: { name: "text" } }

Watch = { id, name, query, profile /* id profilu */, inBadge: bool, enabled: bool }

GroupRule = { id, name, filter /* składnia z docs/04 §14 */, by: "none"|"title"|"branch"|"repo"|"author"|"base",
              pattern /* regex bez ukośników, flaga i; tylko title i branch */, minSize /* 1–99, domyślnie 1 */, enabled: bool }

ChannelCell = { blink: "off"|"short"|"untilSeen", popup: "off"|"transient"|"persistent", sound: "builtin:x"|"theme:motyw/x"|"file:/ścieżka"|null }
Profile = { id, name, events: { [eventId]: ChannelCell } }

NotifySettings = { soundVolume, soundMinGapSec, soundsInDnd, blinkInDnd, blinkShortMs /* okno short z main.qml */, startupSummarySound,
                   coalesceThreshold, absenceSummary, error: ChannelCell, ignoredAuthors: [] }   // docs/05 §6.4

Event = { type /* eventId z docs/05 §4 */, prId, data }
// data: ciFailed {failing:[name] /* wymagane */} | approved {login, decisionApproved} | changesRequested {login}
//       comment {authors:[login], count, url} | merged {by} | newPr {watchId} | pozostałe {}
```

## `core/model/derive.mjs` (gotowe)

`ciState`, `conflictState`, `reviewFlags`, `approvedBy`, `changesBy`, `approvals`, `threadsUnresolved`, `unanswered(pr, ctx)`, `isReady(pr, ctx)`, `attentionLevel(pr, ctx) → action|ready|waiting|finished`, `statusReasons(pr, ctx) → [string]`, `badge(prs, ctx, {draftsInBadge}) → {count, worst}`, `compareForList(a, b, ctx)`, `sameLogin`, `isIgnoredAuthor`.

## `core/dsl/index.mjs`

```js
compile(text, ctx) → {
  ok, errors: [{ code, message, start, end }], warnings: [{ code, message }],
  canonical, server /* pełne zapytanie ISSUE_ADVANCED z dodatkami domyślnymi */,
  local /* AST albo null */, localText, needs: { details: bool, mergeState: bool }
}
evaluate(local, snapshot, ctx) → bool          // local === null → true
compileFilter(text, ctx) → { ok, errors, warnings, canonical, local /* AST albo null dla pustego */ }
    // tylko liście B i L; liść S albo tekst → E-LOCAL (docs/04 §14); bez zakresu i domyślnych dodatków
```

Kody błędów i ostrzeżeń, semantyka i przykłady: docs/04. Kwalifikatory lokalne używają `derive.mjs`.

## `core/github/`

```js
// queries.mjs
VIEWER_QUERY, DISCOVER_QUERY, STATUS_QUERY, MERGE_STATE_QUERY   // docs/03 §6; STATUS_QUERY z licznikami checków
buildDetailsRequest(ids) → { query, variables }   // aliasy pN: node(id: $idN) z isRequired(pullRequestId: $idN); variables {id0, id1, …}
detailsQuery(n) → string                          // tekst Details dla n aliasów
detailsAlias(i) → "p<i>"
requestBody(query, variables) → string            // JSON do POST

// http.mjs
classifyResponse({ status, headers /* obiekt, klucze małymi literami */, body /* string */ }) → {
  kind: "ok"|"auth"|"rateLimit"|"secondary"|"html"|"server"|"graphql"|"network",
  data, errors /* [{message, type, path}] */, rateLimit: { cost, remaining, resetAt } | null, retryAfterSec | null
}   // "graphql": jest tablica errors (także przy data null); błąd typu RATE_LIMITED → "rateLimit";
    // 429 albo 403 z retry-after → "secondary"; inne 403 → "auth"; inne 4xx → "server"; status 0 → "network"
    // rateLimit zawiera też limit (zapytania pobierają rateLimit { limit cost remaining resetAt })

// normalize.mjs
fromStatusNode(node, prev /* Snapshot|undefined */, now) → Snapshot | null   // null dla node === null; zachowuje pola szczegółów z prev, liczy lastKnownMergeable;
    // ustawia ci.rollupState, ci.sig, ci.oid, ci.counts, ale nie nadpisuje ci.state rollupem (docs/03 §5)
withDetails(snapshot, node, now) → Snapshot                           // ustawia detailsAt; ci.state, failing, optionalFailing z kontekstów isRequired
                                                                      // (tylko najnowszy przebieg checku o danej nazwie), requiredKnown = true, version = CI_VERSION
CI_VERSION, ciCurrent(ci)                                             // wersja sposobu liczenia CI; snapshot ze starszą wersją idzie po szczegóły bez zdarzeń CI
detailsNodes(data, n) → [node|null] | null                            // odpowiedź Details w kolejności ids; null, gdy brak data
ciSignature(contexts) → string | null                                 // podpis z checkRunCountsByState i statusContextCountsByState
withMergeState(snapshot, node, now) → Snapshot
```

## `core/engine/groups.mjs`

```js
GROUP_BY, PATTERN_BY /* ["title", "branch"] */, MIN_SIZE_MAX
normalizeGroupRule(raw, index) → GroupRule; normalizeGroupRules(value, problems) → [GroupRule]   // duplikaty id odrzucane z wpisem w problems
patternError(source) → string | null              // pusty, regex z cechą nieobsługiwaną w QML (unsupportedRegexFeature), błędny
compileGroupRule(rule, ctx) → { rule, ok, errors: [{ field: "filter"|"pattern", code, message, start, end }], warnings, filter /* AST|null */, regex /* RegExp i|null */ }
compileGroupRules(rules, ctx) → [jak wyżej]
groupValue(compiled, snapshot, ctx) → { id /* małymi literami */, label } | null   // none: id ""; title/branch: całe pierwsze dopasowanie; repo: label repoLabel()
assignGroups(snapshots /* posortowane */, compiledRules, ctx, scope /* "" | "drafts" | "finished": przedrostek klucza */) → { groups: [{ key, label, rule, ruleId, by, prIds }], byPr: { prId: key } }
    // reguły po kolei; pomijane wyłączone i błędne; grupa < minSize nie powstaje i jej PR idą do kolejnych reguł; grupy w kolejności pierwszego PR
```

## `core/scheduler.mjs`

```js
isActive(snapshot) → bool                         // ci.state PENDING (wymagany w toku), mergeable UNKNOWN, queue
selectForDetails(prevById, currById, now, maxAgeMs = 15 * 60e3) → [id]   // docs/03 §5 krok 5: także zmiana ci.state, rollupState, sig, oid
    // i otwarty PR z !ciCurrent(ci); reguła wieku tylko dla OPEN
chunk(ids, size) → [[id]]
rateMode(rateLimit) → "normal"|"idleOnly"|"paused"        // <10% idleOnly, <2% paused
backoffMs(failures) → number                              // 1,2,4,…,15 min
nextCycle({ lastFullAt, now, snapshots, rateLimit, failures, settings: { intervalFastSec, intervalIdleSec }, random })
  → { kind: "full"|"fast", delayMs }                      // ±10% rozrzutu z random()
shrinkBatch(size) → number                                // połowa, min 5
```

## `core/events/`

```js
// presets.mjs
EVENT_TYPES            // kolejność ważności z docs/05 §7 krok 4
TEMPLATES              // { own, others, silent }: docs/05 §6.3
makeProfile(templateId, id, name) → Profile
shortBlinkMs(pulseCycleMs) → ms         // 1,1 cyklu pulsu zasobnika; cykl ≤ 0 → FALLBACK_PULSE_CYCLE_MS (2000)
DEFAULT_BLINK_SHORT_MS                  // shortBlinkMs(2000) = 2200
clearProfile(profile) → Profile
defaultNotifySettings() → NotifySettings

// diff.mjs
diffEvents({ prev /* {id: Snapshot} */, curr /* {id: Snapshot} */, seen /* Set "prId|kind|itemId" */,
             membershipPrev /* {watchId: Set prId} */, membershipCurr, baselinedWatches /* Set watchId */,
             freshStatus /* Set prId */, freshDetails /* Set prId */, ctx })
  → { events: [Event], seenAdd: ["prId|kind|itemId"] }

// format.mjs
formatPopup(eventsOfOnePr /* [Event] */, snapshot, ctx, watchName /* string|null */) → { eventId, title, text }   // docs/05 §10
formatSummary(events, startedAt /* epoch|null */) → { eventId: "summary", title, text }

// channels.mjs
resolveSignals({ events, snapshots /* {id: Snapshot} */, watches, profiles /* {id: Profile} */,
                 membershipPrev, membershipCurr, muted /* Set prId */, settings /* NotifySettings */,
                 dnd: { inhibited, soundsInhibited }, lastSoundAt, now, startupSummary /* bool */, startedAt, ctx })
  → { popups: [{ eventId, prId|null, title, text, persistent, url, checksUrl|null, actions: ["openChecks"|"mutePr"|"show"] }],
      sound: string|null, soundAt: number|null,
      blink: { mode: "none"|"short"|"untilSeen", prIds: [prId] },
      unseen: { [prId]: [eventId] } }
```

## `tools/gen-sounds.mjs`

`node tools/gen-sounds.mjs [outDir]` zapisuje `<nazwa>.wav` z docs/05 §9.2 (domyślnie `package/contents/sounds/`). Eksportuje `renderSound(name) → Int16Array` i `SOUND_NAMES` do testów.

## Usługi QML i model widoku

Opisuje je sekcja „Usługi QML” poniżej. Model widoku dla reprezentacji:

```js
viewModel = {
  sections: [{ watchId, name, error: string|null, warnings: [string], limitHit: bool,
               counts: { total, action, waiting, ready, drafts, finished },
               rows: [Row], drafts: [Row], finished: [Row],
               groups: [{ key /* "<id reguły>:<wartość małymi literami>" */, label, rule /* nazwa reguły */, by, prIds: [prId] }] }],
  badge: { count, worst: "action"|"waiting"|"ready"|null },
  status: { lastSync, refreshing, offlineSince, authMissing, rateLow, paused, lastError },
  blink: { mode, prIds },
  tooltip: { main, sub }
}
Row = { prId, url, checksUrl, filesUrl, repo, repoShort, number, title, author, showAuthor, head, base,
        state /* OPEN|MERGED|CLOSED */, level, isDraft, ci /* z wymaganych checków */, ciOptionalFailing: [name] /* tylko do podpowiedzi CI */,
        conflict, review /* reviewFlags + approvals */, threads: { unresolved, unanswered },
        queue, reasons: [string], updatedAt, group /* key z section.groups albo null; lista główna, drafty i finished grupowane osobno (klucze draftów i finished z przedrostkiem "drafts/" i "finished/") */,
        muted, unseen: [eventId], tooltip: string }
```

Akcje dostępne w `main.qml` (`root`): `refresh()`, `refreshPr(prId)`, `openUrl(url)`, `openUrlInBackground(url)` (środkowy klik: bez fokusu dla przeglądarki, popup zostaje), `setMuted(prId, bool)`, `hidePr(prId)`, `markSeen()`, `copyText(text)`, `testSignal(profileId, eventId)`. Dodatkowo `openSettings()`. Reprezentacje dostają `root` jako `actions` i korzystają też z `actions.expanded` oraz `actions.plasmoid.configuration.{draftsCollapsed, finishedHours}`. Tablice z `modelData` Repeatera mają `Array.isArray() === false`, więc UI zamienia je przez `toArray()` z `ui/components/uiformat.mjs`. Kolejność wyświetlania z grupami daje `groupedItems(rows, groups) → [{kind: "row", row} | {kind: "group", key, label, rule, rows, counts}]` (grupa w miejscu pierwszego wiersza); zwinięcie grupy to klucz `<watchId>|group:<key>` w `expandedMap`, a `visibleRows()` idzie w tej samej kolejności.

## Usługi QML

Pliki w `package/contents/ui/services/`, typ główny `QtObject` (bez elementów wizualnych). Import w `ui/*.qml`: `import "services"`. Wszystkie wywołania zwrotne są wywoływane dokładnie raz. Testy uruchomieniowe: `tests/qml/tst_*.qml` (polecenie w PLAN.md, „Ustalenia M0”).

```js
// GhAuth.qml: token z `gh auth token --hostname <hostname>` (Plasma5Support executable), tylko w pamięci
props:    ghPath = "gh", hostname = "github.com", fetchTimeoutMs = 15000
readonly: state /* "unknown"|"fetching"|"ok"|"missing"|"rejected" */, hasToken, loggedOut /* missing|rejected */,
          lastExitCode /* 127: brak gh, -1: timeout */
token() → string                  // nie logować, nie zapisywać
ensure(cb(ok))                    // z pamięci od razu (synchronicznie), inaczej jedno uruchomienie gh dla wszystkich czekających
refresh(cb(ok))                   // porzuca token i pobiera ponownie
reject()                          // stan "rejected" (woła GithubClient po drugim 401)
clear()
signal fetched(bool ok)

// GithubClient.qml: POST GraphQL przez XMLHttpRequest
props:    auth: GhAuth (wymagane), endpoint = "https://api.github.com/graphql", timeoutMs = 20000,
          maxConcurrent = 2, nextGlobalIds = true   // nagłówek X-Github-Next-Global-ID: 1
readonly: activeCount, queuedCount, lastRateLimit /* {cost, remaining, resetAt, limit} | null */
request(query, variables, cb(result)) → requestId
requestAsync(query, variables) → Promise<result>
cancelAll()                       // oczekujące i trwające: kind "network", cancelled: true
signal rateLimitUpdated(rateLimit)
// result = classifyResponse(...) + { status, durationMs, timedOut, cancelled, noToken? }
//   timeout: kind "network", timedOut: true; gh bez tokenu: kind "auth", status 0, noToken: true
//   401: jedno auth.refresh() i jedno ponowienie; drugi 401 → auth.reject(), kind "auth"; 403 "auth" bez odświeżania

// Store.qml: QtQuick.LocalStorage (SQLite), schemat z docs/03 §9; czasy w API to epoch ms, w bazie ISO
props:    databaseName = "prradar", retentionDays = 7
readonly: schemaVersion = 1, isOpen, wasReset   // true po zmianie schemaVersion albo reset(): nowa linia bazowa bez powiadomień
open() → bool                     // wołane leniwie przez pozostałe funkcje
reset() → bool                    // czyści wszystkie tabele („Reset state…”)
loadSnapshots() → { [id]: Snapshot }
saveSnapshots({ [id]: Snapshot }, now)          // first_seen zachowane, last_seen = now, details_at z detailsAt
removeSnapshots([id])                           // razem z seen_item, pr_flag i membership
loadSeen() → Set<"prId|kind|itemId">
addSeen(["prId|kind|itemId"])
loadMembership() → { [watchId]: { [prId]: { since /* epoch|null */, missed /* int */ } } }
saveMembership(jak wyżej)                       // zastępuje całą tabelę
loadFlags() → { [prId]: { muted: bool, hidden: number } }   // hidden: 0 albo epoch ms updatedAt z chwili ukrycia
setFlag(prId, { muted?, hidden? })              // wiersz znika, gdy oba wyłączone
loadMeta() → { [key]: value }; getMeta(key); setMeta(key, value)   // JSON; null usuwa klucz (schemaVersion, viewer, lastSync, …)
saveCycle({ now, snapshots?, removeIds?, seenAdd?, membership?, meta? })   // krok 11 cyklu w jednej transakcji
applyRetention(now) → [removedId]               // zakończone ponad retentionDays temu i poza obserwacjami
stats() → { prs, seenItems, memberships, flags }

// UrlOpener.qml: open(url) → bool               // Qt.openUrlExternally; tylko https://github.com/ (core/github/weburl.mjs), inaczej false
//                openInBackground(url) → bool   // tylko https://github.com/; `env -u XDG_ACTIVATION_TOKEN -u DESKTOP_STARTUP_ID xdg-open url` przez executable; false → nic nie otwiera

// Notifier.qml: KNotification (org.kde.notification)
props:    componentName = "prradar", fallbackComponentName = "plasma_workspace", fallbackEventId = "notification",
          forceFallback = false, iconName = "vcs-merge-request", openUrls = true
readonly: notifyrcInstalled /* StandardPaths.locate(knotifications6/<componentName>.notifyrc) */, usingFallback, liveCount
show(popup) → Notification        // popup z resolveSignals().popups; pilność Normal, persistent → flaga Persistent; treść z escapowanymi & < >
prepare(popup) → Notification     // to samo bez sendEvent() (testy; wywołujący niszczy obiekt)
closeAll()
signal activated(string prId, string eventId, string action)   // action: "default"|"openChecks"|"mutePr"|"show"
// "default" otwiera popup.url, "openChecks" otwiera popup.checksUrl (gdy openUrls i adres zaczyna się od https://github.com/); "mutePr" i "show" tylko sygnał.
// Akcje dodawane według popup.actions ("openChecks" tylko z checksUrl, "mutePr" tylko z prId). Obiekt niszczony po closed/ignored.

// Sounds.qml: QtMultimedia
props:    volume = 0.7 /* 0–1, main podaje soundVolume / 100 */, builtinFolder = ../../sounds/,
          themeRoot = "file:///usr/share/sounds/"
readonly: builtinSounds /* [{ id: "builtin:x", name }] */, themeSounds /* [{ id: "theme:motyw/x", theme, name, path }] */,
          missing /* [id] */, loadedCount, ready
play(id) → bool                   // builtin: wczytany SoundEffect; theme:/file:: jeden MediaPlayer + AudioOutput tworzony przy pierwszym użyciu
preview(id) → bool                // najpierw stop()
stop()
statusOf(id) → "ready"|"loading"|"missing"|"error"|"unknown"|"invalid"   // file: jest "unknown" do pierwszego odtworzenia
has(id) → bool
signal failed(string id, string reason)   // też wpis do missing
// themeSounds: <themeRoot>/<motyw>/stereo/*.{oga,ogg,wav,flac}

// Dnd.qml: org.kde.notificationmanager
readonly: inhibited, soundsInhibited /* Settings.notificationSoundsInhibited */,
          serverValid, serverInhibited, inhibitedUntil /* epoch ms | 0 */, inhibitedByApplication, source /* "server"|"settings" */
// inhibited = Server.inhibited, gdy ten proces jest serwerem powiadomień (Server.valid, czyli plasmashell);
// inaczej notificationsInhibitedUntil > teraz ∨ notificationsInhibitedByApplication.
// Settings nie jest singletonem: instancja NotificationManager.Settings { live: true }, tylko odczyt, bez save().
```

Silnik JS w QML (Qt 6.12) nie obsługuje m.in.: rozwinięcia i reszty w obiektach (`{ ...a }`, `const { a, ...r } = o`), `catch {` bez parametru, `??=`/`||=`, pól klas, `async`/`await`, BigInt, flagi `s`, `Object.fromEntries`, `Object.hasOwn`, `Array.prototype.flat/flatMap/at/findLast/toSorted`, `String.prototype.replaceAll/matchAll/trimStart/trimEnd`, `Intl`. Grupy nazwane w regex dają `groups === undefined`, a `\p{…}` i lookbehind nie rzucają błędu, tylko zwracają `false`. Działają `?.`, `??`, rozwinięcie tablic, `Set`/`Map`, `Promise`, `Object.entries/values/assign`, `padStart`, `includes`. Sprawdzenie wszystkich modułów `core/`: `tests/qml/tst_core_load.qml`.

## `core/engine.mjs`

Orkiestracja cyklu (docs/03 §5) i budowa modelu widoku. Czysty moduł: wejście i wyjście przez wstrzyknięte zależności, testy w `tests/engine.test.mjs` (Node) i `tests/engine-main.test.mjs` (`main.qml` w `qml` offscreen z atrapami Plasmy, sieci, popupów i dźwięków). Moduły pomocnicze: `core/engine/{config,view,membership,testsignal}.mjs`.

```js
createEngine({
  request(query, variables) → Promise<result>,   // jak GithubClient.requestAsync; wyjątek lub odrzucenie = kind "network"
  store,                                          // Store.qml: load*, getMeta, saveCycle, setFlag, applyRetention, reset, wasReset
  now() → epoch ms, log?(text), random?() → [0, 1), dnd?() → { inhibited, soundsInhibited }
}) → engine

engine.configure(config) → { problems: [string], profilesCreated, profiles: [Profile] }
  // groupsJson (albo groups): reguły grup kompilowane przy każdej konfiguracji; błąd reguły to wpis „group "<nazwa>": <kod>: <opis>” w problems
  // config: klucze z main.xml w surowej postaci (watchesJson, profilesJson, aliasesJson, errorChannelsJson jako tekst,
  // ignoredAuthors jako lista) albo już sparsowane (watches, profiles jako tablica lub mapa id → Profile, settings, intervals).
  // settings.blinkShortMs z klucza blinkShortMs (main.qml), domyślnie DEFAULT_BLINK_SHORT_MS; dawny blinkShortSec jest ignorowany.
  // Zły JSON: wartości domyślne i wpis w problems. Pusty profilesJson: profile „My PRs” (p-mine) i „Others” (p-others) z wzorców,
  // bez zapisu do konfiguracji. Kompiluje każdą obserwację; błąd kompilacji to błąd sekcji, nie wyjątek.
engine.load() → viewModel                         // wczytuje stan ze Store (inaczej leniwie przy pierwszym cyklu)
engine.runCycle(kind /* "full"|"fast"|"pr" */, { prIds?: [id], dnd? })
  → Promise<{ viewModel, signals /* resolveSignals() */, next /* nextCycle() */, skipped?: "running"|"rateLimit"|"secondary" }>
  // nigdy nie odrzuca; równoległe wywołanie zwraca od razu skipped: "running" (main.qml i tak kolejkuje)
engine.viewModel(now?) → viewModel                // kontrakt z sekcji „Usługi QML i model widoku” + Row.state (OPEN|MERGED|CLOSED)
engine.setMuted(prId, bool) / hidePr(prId) / markSeen() / markPrSeen(prId) / clearUnseen() → viewModel
engine.blinkRemainingMs(now?) → ms | null          // do timera końca mrugnięcia short
engine.testSignal(profileId, eventId) → signals    // eventId z EVENT_TYPES albo "error"; ustawia też mrugnięcie
engine.reset() → viewModel                         // store.reset() + nowa linia bazowa
engine.diagnostics() → { viewer, rateLimit, lastSync, lastError, lastCycle, prs, failures, offlineSince, authMissing, waitUntil, baselinePending }
engine.isRunning() → bool

// eksporty czyste
normalizeConfig(raw), defaultProfiles(), buildViewModel(input), emptyViewModel(), shortBlinkMs(pulseCycleMs),
trayStatus(viewModel) → "needsAttention" /* tylko przy blink.mode ≠ none */|"active"|"passive",
buildTestSignals({ profile, eventId, settings, now, ctx }) → signals   // dla strony ustawień, bez instancji silnika
mergeRequests(a, b) → { kind /* najsilniejszy: full > fast > pr */, prIds /* suma */ }
GRACE_FULL_CYCLES = 3
```

Przebieg cyklu:
- **full:** viewer (raz na sesję), wyszukiwanie po kolei dla włączonych obserwacji (`first = resultLimit`), `Status` partiami po 25 dla wyników i otwartych kandydatów, `Details` (`buildDetailsRequest`, odpowiedź przez `detailsNodes`) partiami po 10 dla `selectForDetails` i `prIds`, przegląd `mergeStateStatus` (partie po 25) co 10 min dla otwartych PR bez świeżych szczegółów; **fast:** `Status` tylko dla aktywnych PR z obserwacji (`isActive`) i szczegóły zmienionych; **pr:** `Status` i wymuszone `Details` dla `prIds`. Partie idą równolegle, limit 2 zapytań pilnuje `GithubClient`.
- Członkostwo: kandydaci obserwacji to wyniki wyszukiwania plus otwarte PR, których w nich chwilowo nie ma (`missed` + 1 w każdym pełnym cyklu, PR zostaje, dopóki `missed ≤ 3`). Zakończony PR, który był członkiem, zostaje od razu w „Finished” do upływu `finishedHours`. Członkowie to kandydaci po filtrze lokalnym; gdy filtr wymaga szczegółów, a PR ich nie ma, zostaje poprzednia decyzja. W cyklach fast i pr członkostwo jest liczone ponownie z tych samych kandydatów. W Store zapisywani są tylko członkowie.
- Snapshot sprzed liczenia CI z wymaganych checków (brak boolowskiego `ci.requiredKnown`): przed `diffEvents` silnik podstawia mu `ci` z bieżącego snapshotu, więc nie daje zdarzeń CI ani `readyToMerge` z samej zmiany sposobu liczenia (docs/05 §8 p. 7). `selectForDetails` wybiera go do szczegółów w tym samym cyklu.
- Linia bazowa: pierwszy cykl bez zapisanego `lastSync`, po `Store.wasReset`, po zniknięciu `lastSync` z bazy (reset z innej instancji Store, np. strony Diagnostics) i po zmianie loginu viewer: zdarzenia są liczone (żeby oznaczyć widziane), ale nie wychodzi żaden sygnał. Obserwacja nowa, zmieniona (inna postać kanoniczna zapytania) albo ponownie włączona dostaje `newPr` dopiero po swoim pierwszym udanym wyszukiwaniu. Pierwszy pełny cykl po starcie z zapisanym stanem idzie jako `startupSummary` (od `lastSync`).
- Błędy: `auth` (także brak tokenu) → `status.authMissing`, zdarzenie `error` tylko przy przejściu w ten stan, kolejne próby co `intervalIdleSec`; `rateLimit` → `remaining = 0`, wstrzymanie do `resetAt`; `secondary` → wstrzymanie na `Retry-After` (domyślnie 60 s); `network` → `offlineSince` (gdy w cyklu nic się nie udało) i backoff; `html`/`server` w partii → jedna powtórka z partią `shrinkBatch`, potem backoff; błąd GraphQL wyszukiwania → `error` sekcji („GitHub: …”), inne obserwacje działają; `null` w `nodes` → PR niedostępny (powód „not accessible” w wierszu). Po błędzie transportu kolejne zapytania cyklu nie są wysyłane. Zdarzenia tylko z udanych danych.
- Zapis: jedno `store.saveCycle({ now, snapshots /* zmienione */, removeIds, seenAdd, membership, meta })`. Klucze meta: `lastSync`, `viewer`, `watchBaselines` ({watchId: postać kanoniczna}), `rateLimit`, `lastError`, `lastCycle` ({kind, at, durationMs, requests, cost, prs, details, events, error}) — do odczytu przez stronę Diagnostics. Otwarty PR spoza wszystkich obserwacji, nieodświeżany od 7 dni, jest usuwany; `store.applyRetention` co 6 h.
- Flagi: `hidePr` zapisuje `hidden = Date.parse(updatedAt)`; ukryty PR znika z sekcji, licznika i podpowiedzi, a flaga jest kasowana, gdy `updatedAt` się zmieni. Wyciszony PR nie daje sygnałów, ale dostaje znaczniki „nowe”.
- Mrugnięcie: `untilSeen` wygrywa z `short` (listy PR się sumują). `short` kończy się w `teraz + blinkShortMs`, liczone od wysłania sygnału (koniec cyklu), a nowe zdarzenie `short` w trakcie mrugnięcia zaczyna okno od nowa. Mrugają tylko zdarzenia z różnicy między odczytami: linia bazowa i aktualizacja snapshotów nie dają sygnałów. `markSeen()` (otwarcie popupu) kasuje mrugnięcie, `clearUnseen()` (zamknięcie popupu) znaczniki „nowe”, `markPrSeen(prId)` (kliknięcie powiadomienia) usuwa PR z `untilSeen`.
- `section.warnings`: ostrzeżenia kompilatora (`W-…: opis`), brakujący profil, `W-LIMIT` przy `issueCount > resultLimit`, nieudane wyszukiwanie (pokazywane są poprzednie wyniki).

`main.qml` (`PlasmoidItem { id: root }`): `viewModel`, `blinkPrIds`, `blinking`, `inTray` (`Plasmoid.containmentDisplayHints & ContainmentDrawsPlasmoidHeading`), `pulseCycleMs` (`Kirigami.Units.veryLongDuration * 5`), `blinkShortMs` (`shortBlinkMs(pulseCycleMs)`, przekazywane silnikowi jako klucz konfiguracji; zmiana daje nową konfigurację), akcje z kontraktu oraz `openSettings()` (`Plasmoid.internalAction("configure")`); reprezentacje używają też `root.expanded` i `root.plasmoid`. Cykle przez jeden timer z `next`, nigdy równolegle; żądania w trakcie cyklu łączy `mergeRequests` i wykonuje po nim. Zmiana `watchesJson`, `aliasesJson`, `defaultOwner`, `resultLimit`, `ghPath` albo interwałów: nowa konfiguracja i pełny cykl (debounce 300 ms); pozostałe klucze: tylko nowa konfiguracja. Przeskok zegara > 90 s (wybudzenie) uruchamia pełny cykl. `Plasmoid.status` z `trayStatus`: „wymaga uwagi” tylko w czasie mrugnięcia, „pasywny” bez PR i bez problemów, inaczej „aktywny” (także przy liczniku > 0). `CompactRepresentation` dostaje `viewModel`, `actions` i `pulse` (`blinking && !inTray`): poza zasobnikiem pulsuje skalą jak zasobnik (`SequentialAnimation` 1 → 1,2 → 1, cykl `veryLongDuration * 5`, `alwaysRunToEnd`), przy `Kirigami.Units.longDuration === 0` pokazuje statyczną obwódkę; sama nie importuje `Plasmoid`.
