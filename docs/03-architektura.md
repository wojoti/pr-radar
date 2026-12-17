# 03. Architektura

## 1. Przegląd

```
plasmashell
└── PR Radar (plasmoid local.prradar)
    ├── main.qml ─────────── PlasmoidItem: harmonogram cykli, stan widoku
    │   ├── CompactRepresentation.qml   ikona w panelu + licznik
    │   └── FullRepresentation.qml      popup z listą
    ├── services/
    │   ├── GhAuth.qml ────── Plasma5Support "executable": gh auth token
    │   ├── GithubClient.qml ─ XMLHttpRequest → https://api.github.com/graphql
    │   ├── Store.qml ─────── QtQuick.LocalStorage (SQLite): snapshoty, widziane elementy
    │   ├── Notifier.qml ──── popupy: org.kde.notification (KNotification) + prradar.notifyrc
    │   ├── Sounds.qml ────── dźwięki: QtMultimedia SoundEffect / MediaPlayer
    │   └── Dnd.qml ───────── stan „nie przeszkadzać”: org.kde.notificationmanager
    └── core/*.mjs ───────── czysty JS, bez QML (testy w Node):
        dsl/      lekser, parser, aliasy, negacja, kompilator, ewaluator lokalny
        github/   teksty zapytań, normalizacja odpowiedzi
        model/    stany pochodne (CI, konflikt, recenzja, gotowość), poziom uwagi
        events/   diff snapshotów; kanały: profile, łączenie, DND, odstęp dźwięków
        scheduler interwały, partie, backoff, budżet limitu
```

Zasada podziału: QML robi wejście i wyjście (sieć, proces `gh`, SQLite, powiadomienia, widok). Każda decyzja (co pobrać, jak ocenić stan, czy powiadomić) zapada w `core/` jako czysta funkcja `dane → dane`.

## 2. Struktura repozytorium

```
pr-radar/
├── docs/                         ta dokumentacja
├── package/                      pakiet plasmoidu (KPackage, instalowany kpackagetool6)
│   ├── metadata.json
│   └── contents/
│       ├── config/
│       │   ├── main.xml          schemat ustawień (KConfigXT)
│       │   └── config.qml        lista stron ustawień
│       ├── ui/
│       │   ├── main.qml
│       │   ├── CompactRepresentation.qml
│       │   ├── FullRepresentation.qml
│       │   ├── PrDelegate.qml
│       │   ├── WatchSection.qml
│       │   ├── ConfigGeneral.qml, ConfigWatches.qml, ConfigAliases.qml,
│       │   │   ConfigNotifications.qml (profile + ustawienia globalne), ConfigDiagnostics.qml
│       │   └── services/         GhAuth.qml, GithubClient.qml, Store.qml, Notifier.qml,
│       │                         Sounds.qml, Dnd.qml
│       ├── sounds/               wbudowane dźwięki *.wav (wynik tools/gen-sounds.mjs)
│       └── core/                 moduły .mjs (patrz wyżej)
├── notifyrc/prradar.notifyrc     typy zdarzeń dla KDE (popup, bez dźwięku)
├── tests/                        node --test, wyłącznie syntetyczne dane (acme/*, alice, bob)
├── tools/
│   ├── gen-sounds.mjs            generator wbudowanych dźwięków (Node, bez zależności)
│   └── prq.mjs                   CLI podglądu zapytań (COULD)
└── install.sh
```

## 3. Pakiet plasmoidu

`package/metadata.json` (szkic):

```json
{
  "KPlugin": {
    "Id": "local.prradar",
    "Name": "PR Radar",
    "Description": "Monitor of my GitHub pull requests",
    "Icon": "<ikona z motywu, dobrana w M0>",
    "Version": "0.1.0",
    "License": "MIT"
  },
  "KPackageStructure": "Plasma/Applet",
  "X-Plasma-API-Minimum-Version": "6.0",
  "X-Plasma-NotificationArea": "true",
  "X-Plasma-NotificationAreaCategory": "ApplicationStatus"
}
```

Dwa ostatnie klucze pozwalają włączyć widget także jako wpis w zasobniku systemowym (F-27). Domyślnie dodaje się go do panelu jako osobny widget.

## 4. Komponenty

| Komponent | Odpowiedzialność | Nie robi |
|---|---|---|
| `main.qml` | Timery cykli, kolejka zadań (jeden cykl naraz), przekazywanie danych między usługami a `core`, model widoku | Nie zawiera reguł biznesowych |
| `GhAuth.qml` | Uruchamia `gh auth token --hostname github.com`, trzyma token w pamięci, odświeża po 401 | Nie zapisuje tokenu, nie loguje stdout |
| `GithubClient.qml` | POST GraphQL, timeout (Timer + `abort()`), odczyt `rateLimit`, `Retry-After`, mapowanie błędów na typy z sekcji 11 | Nie interpretuje danych PR |
| `Store.qml` | Odczyt i zapis snapshotów, widzianych recenzji i komentarzy, flag PR, członkostwa w obserwacjach; retencja | Nie przechowuje tokenu |
| `Notifier.qml` | Tworzy popupy KNotification (`transient`/`persistent`) z akcjami, otwiera URL | Nie decyduje, czy powiadomić; nie gra dźwięków |
| `Sounds.qml` | Odtwarza dźwięk po identyfikatorze (`builtin:`, `theme:`, `file:`) z globalną głośnością; odsłuch w ustawieniach | Nie pilnuje odstępów ani DND (robi to `core/events`) |
| `Dnd.qml` | Udostępnia `Server.inhibited` i `Settings.notificationSoundsInhibited` z `org.kde.notificationmanager` | |
| Mrugnięcie (`main.qml` + `CompactRepresentation.qml`) | Stan `blink: none/short/untilSeen`, animacja ikony, kasowanie po otwarciu popupu | |
| `core/dsl` | Zapytanie → AST → postać kanoniczna → `{server, local, needs, warnings}` ([04](04-skladnia-filtrow.md)) | |
| `core/github` | Teksty zapytań GraphQL, normalizacja odpowiedzi do snapshotu ([05, sekcja 1](05-zdarzenia-i-powiadomienia.md#1-model-pr-snapshot)) | |
| `core/model` | Stany pochodne i poziom uwagi | |
| `core/events` | `diff(stary, nowy, widziane, viewer) → zdarzenia`; `channels(zdarzenia, profile, obserwacje, ustawienia, dnd, ostatniDźwięk) → sygnały` ([05, sekcja 7](05-zdarzenia-i-powiadomienia.md#7-od-zdarzenia-do-sygnału)) | |
| `core/scheduler` | Który cykl, które PR, jakie partie, ile czekać po błędzie | |

## 5. Cykl odświeżania

Są dwa rodzaje cykli:

- **Pełny**: co `intervalIdle` (domyślnie 180 s), a także ręcznie, po starcie, po wybudzeniu i po zmianie ustawień. Obejmuje wyszukiwanie dla każdej obserwacji, stan wszystkich śledzonych PR i szczegóły zmienionych.
- **Szybki**: co `intervalFast` (domyślnie 60 s), tylko gdy istnieją PR aktywne, czyli z CI `PENDING` (wymagany check w toku), z `mergeable = UNKNOWN` albo w kolejce. Obejmuje stan aktywnych PR i szczegóły zmienionych.

Przebieg pełnego cyklu:

```
1. token := GhAuth.token() (z pamięci albo z gh)
   viewer := viewer { login } (raz na sesję)
2. dla każdej włączonej obserwacji w (sekwencyjnie):
     c := core.dsl.compile(w.query, aliasy, teraz)          // błąd → obserwacja w stanie błędu
     wyniki[w] := Discover(c.server, limit)                  // tylko id + updatedAt
3. śledzone := ∪ wyniki[w]
             ∪ {otwarte PR ze snapshotów, których nie ma w wynikach}   // wykrycie merge/zamknięcia (F-06)
4. stan := Status(śledzone) partiami po 25
5. doSzczegółów := PR nowe
                 ∪ PR ze zmianą updatedAt, headRefOid, oid commita, stanu rollupu albo podpisu CI
                 ∪ otwarte PR bez znanego stanu wymaganych checków (ci.requiredKnown ≠ true albo ci.version ≠ CI_VERSION)
                 ∪ PR, których szczegóły mają ponad 15 min
6. szczegóły := Details(doSzczegółów) partiami po 10
7. snapshoty' := core.github.normalize(stan, szczegóły, snapshoty)
8. członkostwo[w] := wyniki[w] przefiltrowane przez c.local(snapshot)
9. zdarzenia := core.events.diff(snapshoty, snapshoty', widziane, viewer)
10. sygnały := core.events.channels(zdarzenia, profile, obserwacje, ustawienia, Dnd, ostatniDźwięk)
    Notifier ← popupy; Sounds ← dźwięk (najwyżej jeden); widok ← mrugnięcie i znaczniki „nowe”
11. Store ← snapshoty', widziane, członkostwo, meta.lastSync
12. widok ← model; następny cykl := core.scheduler.next(snapshoty', rateLimit)
```

Reguły uzupełniające:
- PR otwarty, którego chwilowo nie ma w wynikach wyszukiwania (opóźnienie indeksu), zostaje w obserwacji przez 3 kolejne pełne cykle i dopiero potem z niej wypada. Jeśli `Status` pokaże `MERGED` albo `CLOSED`, przechodzi do „Zakończonych” od razu.
- Cykle nie nakładają się. Gdy cykl trwa dłużej niż interwał, następny startuje po jego końcu.
- Interwały mają rozrzut ±10%.

**Stan CI.** Liczony tylko z wymaganych kontekstów ostatniego commita (`isRequired`), kolejno: jakiś wymagany nie przechodzi → `FAILURE`; jakiś wymagany w toku → `PENDING`; co najmniej jeden wymagany i wszystkie przeszły → `SUCCESS`; brak wymaganych → `null` (także repo bez ochrony gałęzi). `CheckRun` nie przechodzi przy `conclusion` `FAILURE`, `ERROR`, `TIMED_OUT`, `CANCELLED`, `ACTION_REQUIRED`, `STARTUP_FAILURE` i jest w toku, gdy `status ≠ COMPLETED`. `StatusContext` nie przechodzi przy `FAILURE`/`ERROR` i jest w toku przy `PENDING`/`EXPECTED`. Nieudane konteksty opcjonalne trafiają tylko do `ci.optionalFailing`.
- `isRequired` wymaga identyfikatora PR, więc jest tylko w `Details`. `Status` daje `statusCheckRollup.state` (wszystkie konteksty) i liczniki checków według stanu. Liczniki tworzą podpis `ci.sig` (np. `c:FAILURE=1,c:SUCCESS=3,s:PENDING=1`), a jego zmiana wysyła PR do `Details` (krok 5).
- Sam stan rollupu nie wystarcza do wykrycia zmiany: gdy rollup już ma `FAILURE` przez check opcjonalny, późniejszy błąd wymaganego checku go nie zmienia, ale zmienia podpis.
- Z kilku przebiegów checku o tej samej nazwie liczy się tylko najnowszy (`startedAt`, przebieg w kolejce wygrywa), jak w GitHubie: anulowany przebieg zastąpiony ponownym uruchomieniem nie oznacza błędu.
- `Status` nigdy nie nadpisuje stanu CI rollupem. Przy tym samym commicie zostaje stan z ostatnich szczegółów, a gdy zmienił się podpis albo rollup, `ci.requiredKnown = false` do następnych udanych szczegółów. Nowy commit bez szczegółów ma `PENDING`; commit bez żadnych kontekstów (rollup `null`) od razu `null`.

**Budżet:** dla „Moje PR” i trzech obserwacji (łącznie ok. 100 PR) pełny cykl kosztuje 4 (wyszukiwania) + 4 (stan) + ok. 10 (szczegóły) ≈ 18 punktów, czyli 20 cykli na godzinę daje ok. 360 punktów. Szybkie cykle dokładają ok. 2 punkty każdy, ok. 80 na godzinę. Razem ok. 440 punktów na godzinę przy limicie 5000 (N-02). Gdy `rateLimit.remaining` spadnie poniżej 10%, szybkie cykle są wyłączane i pojawia się ostrzeżenie. Poniżej 2% odświeżanie czeka do `resetAt`.

## 6. Zapytania GraphQL

Wszystkie zapytania pobierają `rateLimit { cost remaining resetAt }`.

**Discover** (wyszukiwanie, tylko identyfikatory):

```graphql
query Discover($q: String!, $first: Int!) {
  rateLimit { cost remaining resetAt }
  search(query: $q, type: ISSUE_ADVANCED, first: $first) {
    issueCount
    nodes { ... on PullRequest { id updatedAt } }
  }
}
```

**Status** (każdy cykl, tanie pola):

```graphql
query Status($ids: [ID!]!) {
  rateLimit { cost remaining resetAt }
  nodes(ids: $ids) {
    ... on PullRequest {
      id number title url state isDraft createdAt updatedAt mergedAt closedAt
      mergedBy { login }
      author { login }
      repository { nameWithOwner }
      baseRefName headRefName headRefOid
      mergeable reviewDecision
      commits(last: 1) { nodes { commit { oid statusCheckRollup { state
        contexts { checkRunCountsByState { state count } statusContextCountsByState { state count } }
      } } } }
      mergeQueueEntry { state position }
    }
  }
}
```

**Details** (tylko zmienione PR, ok. 1 punkt za PR, głównie przez `reviewThreads(first: 100) { comments(last: 1) }`). `isRequired(pullRequestId:)` potrzebuje identyfikatora PR, więc zamiast wspólnego `nodes(ids:)` każdy PR ma własny alias `pN: node(id: $idN)` i własną zmienną. Zapytanie buduje `buildDetailsRequest(ids)` (docs/08), a odpowiedź czyta `detailsNodes(data, n)`. Fragment dla jednego PR:

```graphql
query Details($id0: ID!, $id1: ID!) {
  rateLimit { cost remaining resetAt }
  p0: node(id: $id0) {
    ... on PullRequest {
      id mergeStateStatus
      labels(first: 20) { nodes { name } }
      reviewRequests(first: 20) {
        nodes { requestedReviewer { ... on User { login } ... on Team { slug } } }
      }
      latestOpinionatedReviews(first: 30) {
        nodes { id state submittedAt author { login } }
      }
      reviewThreads(first: 100) {
        totalCount
        nodes {
          id isResolved isOutdated path
          comments(last: 1) { nodes { id createdAt url author { __typename login } } }
        }
      }
      comments(last: 10) { nodes { id createdAt url author { __typename login } } }
      commits(last: 1) { nodes { commit { oid statusCheckRollup { state
        contexts(first: 100) {
          checkRunCountsByState { state count }
          statusContextCountsByState { state count }
          nodes {
            __typename
            ... on CheckRun { name status conclusion detailsUrl isRequired(pullRequestId: $id0) }
            ... on StatusContext { context state targetUrl isRequired(pullRequestId: $id0) }
          }
        }
      } } } }
    }
  }
  p1: node(id: $id1) { … to samo z $id1 … }
}
```

**Viewer** (raz na sesję): `query { viewer { login } }`.

Zasady:
- Wyszukiwanie zawsze typu `ISSUE_ADVANCED` i zawsze bez ciężkich pól.
- `mergeStateStatus` jest tylko w `Details` oraz w osobnym przeglądzie wszystkich otwartych PR co 10 min (F-07). Nie ma go w `Status`, bo to najwolniejsze pole.
- `reviewThreads(first: 100)` i `contexts(first: 100)`: gdy `totalCount` przekracza 100, w widoku pojawia się „100+”. Stronicowania na razie nie robimy.

## 7. Pomiary (2026-12-03, 24 moje otwarte PR)

| Zapytanie | Czas | Koszt |
|---|---|---|
| `search` `ISSUE_ADVANCED`, tylko `id updatedAt`, first 50 | 1,5 s | 1 |
| `nodes(ids)`: `state isDraft updatedAt headRefOid reviewDecision` | 2,0–2,6 s | 1 |
| `nodes(ids)`: tylko `statusCheckRollup.state` | 2,3–2,6 s | 1 |
| `nodes(ids)`: tylko `mergeable` | 0,9–1,1 s | 1 |
| `nodes(ids)`: tylko `mergeStateStatus` | 4,5–7,6 s | 1 |
| `nodes(ids)`: stan + wątki + recenzje + prośby o recenzję | 4,8–5,7 s | 25 |
| jak wyżej + lista checków (`contexts(first: 50)`) | 6,4 s (24 PR) / 3,5 s (10 PR) | 25 / 11 |
| `search` `ISSUE` z ciężkimi polami, first 20 | 9,3 s | 2 |
| `search` `ISSUE_ADVANCED` z ciężkimi polami, first 20 / first 50 | 10 s / błąd (HTML zamiast JSON) | 1 / – |
| `Status` z licznikami checków (`checkRunCountsByState`, `statusContextCountsByState`), 24 PR | – | 1 |
| `Details` z aliasami `pN: node(id:)` i `isRequired`, 24 PR w partiach 10 + 10 + 4 | – | 26 |

Wnioski, które wpłynęły na projekt:
1. Wyszukiwanie zwraca tylko identyfikatory, a dane przychodzą przez `nodes(ids)`. Ciężkie pola w wyszukiwaniu kończą się przekroczeniem czasu.
2. Pola z połączeniami (wątki, recenzje, checki) kosztują 1 punkt za PR, więc pobieramy je tylko dla zmienionych PR.
3. `mergeable` jest szybkie, więc konflikt sprawdzamy w każdym cyklu. `mergeStateStatus` jest wolne, więc rzadziej.
4. Czas rośnie z liczbą PR, stąd partie po 25 (stan) i 10 (szczegóły) i najwyżej 2 zapytania równolegle.
5. Indeks wyszukiwarki nie nadaje się do stanu: `review:approved` zwróciło 7 PR, a `reviewDecision = APPROVED` miało 4; `status:failure` zwróciło 4, a rollup `FAILURE` miało 10. Stan CI i recenzji liczymy lokalnie ze świeżych danych.
6. `ISSUE` nie obsługuje nawiasów z `OR` (`(author:@me OR review-requested:@me)` dało 0 wyników), a `ISSUE_ADVANCED` dało 62.
7. Słowo `NOT` nie jest operatorem (0 wyników, traktowane jak tekst). Negacja działa tylko jako `-kwalifikator`, więc kompilator spycha negację do liści.
8. `user:<organizacja>` daje to samo co `org:` (23 = 23), więc wzorzec `repo:owner/*` kompiluje się do `user:owner` bez sprawdzania typu właściciela.
9. Sześć poziomów nawiasów zadziałało. Limitu zagnieżdżenia nie trafiliśmy, ale kompilator i tak spłaszcza nawiasy.
10. Rollup `FAILURE` miało 10 z 24 PR, a nieudany wymagany check tylko 1; pozostałe 9 były czerwone wyłącznie przez checki opcjonalne. 4 z 24 PR nie mają żadnego wymaganego kontekstu. Dlatego stan CI liczymy z kontekstów `isRequired`, a nie z rollupu.
11. `isRequired(pullRequestId:)` działa na `CheckRun` i `StatusContext`, ale nie mieści się we wspólnym `nodes(ids:)`, stąd aliasy per PR. Koszt szczegółów pozostaje ok. 1 punkt za PR.

## 8. Logowanie

- **Źródło:** `gh auth token --hostname github.com` uruchamiane przez `Plasma5Support.DataSource { engine: "executable" }`. Ścieżka do `gh` jest w ustawieniach (domyślnie `gh` z `PATH`).
- **Przechowywanie:** zmienna w pamięci `GhAuth`. Token nie trafia do konfiguracji, SQLite, logów, powiadomień ani komunikatów błędów.
- **Odświeżenie:** po 401 jedna próba ponownego `gh auth token`, a potem stan „brak logowania gh” z instrukcją `gh auth login`.
- **Zakresy:** `repo` (prywatne repo) i `read:org` (zespoły w `team-review-requested`). Token `gh` je ma.
- **Nagłówki:** `Authorization: bearer <token>`, `Content-Type: application/json`. Do sprawdzenia w M0: nagłówek `X-Github-Next-Global-ID: 1`, żeby identyfikatory węzłów miały zawsze nowy format i były stabilnymi kluczami snapshotów.

## 9. Trwały stan i konfiguracja

**Konfiguracja** (KConfigXT `main.xml`, zmienia się rzadko):

| Klucz | Domyślnie | Opis |
|---|---|---|
| `intervalFastSec` | 60 | Szybki cykl |
| `intervalIdleSec` | 180 | Pełny cykl |
| `ghPath` | `gh` | Ścieżka do GitHub CLI |
| `defaultOwner` | puste | Właściciel dla `repo:nazwa` |
| `resultLimit` | 50 | Limit wyników na obserwację (maks. 100) |
| `finishedHours` | 24 | Jak długo pokazywać zakończone PR |
| `draftsInBadge` | false | Czy drafty liczą się do licznika |
| `draftsCollapsed` | true | Drafty w zwiniętej podgrupie |
| `watchesJson` | `[{"id":"mine","name":"My PRs","query":"mine","profile":"p-mine","inBadge":true,"enabled":true}]` | Obserwacje (wszystkie edytowalne i usuwalne) |
| `profilesJson` | profile „My PRs” i „Others” z wzorców ([05, sekcja 6](05-zdarzenia-i-powiadomienia.md#6-profile-powiadomień)) | Macierze zdarzenie × kanał. Zapis jako obiekt `{id: Profile}` w kolejności listy; silnik przyjmuje też tablicę |
| `aliasesJson` | `{}` | Aliasy składni |
| `groupsJson` | `[]` | Reguły grup w sekcjach popupu ([06, sekcja 2](06-ui.md#grupy)); zmiana przebudowuje tylko widok, bez cyklu |
| `soundVolume`, `soundMinGapSec`, `soundsInDnd`, `blinkInDnd`, `startupSummarySound`, `coalesceThreshold`, `absenceSummary`, `errorChannelsJson`, `ignoredAuthors` | jak w [05, sekcja 6.4](05-zdarzenia-i-powiadomienia.md#64-ustawienia-globalne) | Ustawienia globalne powiadomień |

**Stan** (`QtQuick.LocalStorage`, czyli SQLite w katalogu danych plasmashell). Nie trzymamy go w konfiguracji widgetu, bo zapis co cykl przepisywałby plik konfiguracji Plasmy.

```sql
CREATE TABLE meta       (key TEXT PRIMARY KEY, value TEXT);          -- schemaVersion, viewer, lastSync
CREATE TABLE pr         (id TEXT PRIMARY KEY, snapshot TEXT NOT NULL, -- JSON snapshotu (05 §1)
                         first_seen TEXT, last_seen TEXT, details_at TEXT);
CREATE TABLE seen_item  (pr_id TEXT, kind TEXT, item_id TEXT,          -- kind: review | comment
                         PRIMARY KEY (pr_id, kind, item_id));
CREATE TABLE membership (watch_id TEXT, pr_id TEXT, since TEXT, missed INTEGER DEFAULT 0,
                         PRIMARY KEY (watch_id, pr_id));
CREATE TABLE pr_flag    (pr_id TEXT PRIMARY KEY, muted INTEGER DEFAULT 0, hidden INTEGER DEFAULT 0);
```

Retencja: PR zakończony ponad 7 dni temu i nienależący do żadnej obserwacji jest usuwany razem z wpisami `seen_item`. Zmiana `schemaVersion` czyści stan i zaczyna od nowej linii bazowej, bez powiadomień. Snapshoty zapisane przed liczeniem CI z wymaganych checków (bez `ci.requiredKnown`) zostają razem z flagami i widzianymi elementami: pierwszy cykl pobiera dla nich szczegóły, a ich poprzedni stan CI nie daje zdarzeń ([05, sekcja 8](05-zdarzenia-i-powiadomienia.md#8-reguły-zdarzeń)).

## 10. Powiadomienia (mechanika)

Decyzję, które kanały uruchomić, podejmuje `core/events/channels.mjs` ([05, sekcja 7](05-zdarzenia-i-powiadomienia.md#7-od-zdarzenia-do-sygnału)). Usługi QML tylko wykonują sygnały.

### 10.1 Popup

- `install.sh` kopiuje `notifyrc/prradar.notifyrc` do `~/.local/share/knotifications6/`. Każdy typ zdarzenia ma w nim tylko `Action=Popup`, bez `Sound`, żeby KDE nie grało dźwięku obok dźwięku widgetu (F-76).
- W QML: `Notification { componentName: "prradar"; eventId: "<typ>"; title; text; iconName; urgency: normalna; flags: Persistent przy "persistent" }` z `defaultAction` (otwórz PR) i `actions` („Open checks”, „Mute PR”), potem `sendEvent()`. Moduł `org.kde.notification` w systemie ma te właściwości (sprawdzone w `knotificationqmlplugin.qmltypes`).
- Pilność zawsze normalna, bo Plasma domyślnie nie pokazuje popupów dla niskiej pilności.
- W Ustawieniach systemowych → Powiadomienia → PR Radar da się dodatkowo wyłączyć popupy albo dodać tam dźwięk. To ustawienia systemowe, nadrzędne wobec widgetu. W dokumentacji użytkowej zaznaczamy, że dźwięki ustawia się w widgecie.
- Zapasowo, gdyby własny `notifyrc` nie był widoczny dla plasmashell: `componentName: "plasma_workspace"`, `eventId: "notification"`.

Szkic `prradar.notifyrc`:

```ini
[Global]
Name=PR Radar
Comment=GitHub pull request monitor

[Event/ciFailed]
Name=CI failed
Action=Popup

[Event/ciPassed]
Name=CI passed
Action=Popup

; dalej: conflict, conflictResolved, approved, changesRequested, comment, readyToMerge,
; merged, closed, newPr, queueRemoved, behind, summary, error (wszystkie Action=Popup)
```

### 10.2 Dźwięk

- `Sounds.qml` rozpoznaje identyfikator:
  - `builtin:<nazwa>` to `package/contents/sounds/<nazwa>.wav`, odtwarzane przez `SoundEffect` (QtMultimedia; obiekty tworzone raz i trzymane w pamięci, więc latencja jest mała);
  - `theme:<motyw>/<nazwa>` to `/usr/share/sounds/<motyw>/stereo/<nazwa>.oga`, odtwarzane przez `MediaPlayer` + `AudioOutput`;
  - `file:<ścieżka>` to dowolny plik, odtwarzany tak samo.
- Głośność globalna `soundVolume` trafia do `SoundEffect.volume` i `AudioOutput.volume`.
- W systemie są `qt6-multimedia` 6.12.1 z backendem FFmpeg. Plan B to `pw-play <plik>` przez `Plasma5Support` `executable`.
- Brakujący plik (np. usunięty własny) daje wpis w dzienniku i ostrzeżenie w Diagnostyce, bez przerwania cyklu.

### 10.3 Mrugnięcie

- Silnik trzyma stan `blink` (`none`, `short` z czasem końca, `untilSeen` z listą PR, które go wywołały), a `main.qml` dostaje go w modelu widoku. Silniejszy stan wygrywa ze słabszym.
- `short` = 2 pulsy. Zasobnik pulsuje (`PulseAnimation`: skala 1 → 1,2 → 1, cykl `Kirigami.Units.veryLongDuration × 5`, `loops: Infinite`, `alwaysRunToEnd`) każdy element ze statusem „wymaga uwagi”. `main.qml` liczy okno `blinkShortMs` = 1,1 cyklu i przekazuje je silnikowi w konfiguracji; po zmianie statusu animacja kończy drugi cykl i staje.
- `Plasmoid.status`: „wymaga uwagi” tylko w czasie mrugnięcia, „aktywny”, gdy są PR albo problem, inaczej „pasywny”. Licznik > 0 sam nie daje „wymaga uwagi”.
- Zasobnik `main.qml` rozpoznaje po `Plasmoid.containmentDisplayHints & ContainmentDrawsPlasmoidHeading`. W zasobniku pulsuje tylko zasobnik; poza nim `CompactRepresentation.qml` (właściwość `pulse`) pulsuje glifem tą samą animacją. Gdy `Kirigami.Units.longDuration` wynosi 0 (animacje wyłączone w Plasmie), zasobnik nie pulsuje, a poza nim ikona pokazuje statyczną obwódkę.
- Otwarcie popupu kasuje mrugnięcie i znaczniki „nowe” (te drugie przy zamknięciu popupu). Kliknięcie powiadomienia danego PR usuwa ten PR z listy `untilSeen`.

### 10.4 Nie przeszkadzać

- `Dnd.qml` importuje `org.kde.notificationmanager`. `Server.inhibited` mówi, czy trwa „nie przeszkadzać”, a `Settings.notificationSoundsInhibited`, czy dźwięki powiadomień są wyciszone w KDE. Obie właściwości są w `notificationmanager.qmltypes` w systemie.
- Plan B, gdyby moduł nie był dostępny dla zewnętrznego plasmoidu: właściwość `Inhibited` z D-Bus `org.freedesktop.Notifications` odczytywana przez `executable` (`busctl --user get-property …`).

### 10.5 Wbudowane dźwięki

- `tools/gen-sounds.mjs` (Node, bez zależności) syntetyzuje pliki z tabeli w [05, sekcja 9.2](05-zdarzenia-i-powiadomienia.md#92-wbudowany-zestaw-generowany): sinus, trójkąt i filtrowany prostokąt, obwiednia ADSR, normalizacja szczytu do −6 dBFS, zapis WAV 48 kHz, 16 bit, mono.
- Wynik (`package/contents/sounds/*.wav`) jest w repo, żeby instalacja nie wymagała Node. Skrypt jest deterministyczny, więc ponowne uruchomienie daje identyczne pliki (test porównuje sumy kontrolne).

## 11. Obsługa błędów

| Sytuacja | Rozpoznanie | Reakcja |
|---|---|---|
| Brak sieci, DNS, timeout | błąd XHR albo upływ timeoutu (20 s) | Zostają ostatnie dane, baner „offline od HH:MM”, backoff 1→2→4→…→15 min, ikona z oznaczeniem ostrzeżenia |
| 401 | status HTTP | Jedno ponowne `gh auth token`; jeśli dalej 401: stan „brak logowania gh” |
| `gh` nie istnieje lub nie jest zalogowany | kod wyjścia ≠ 0, pusty stdout | Stan „brak logowania gh” z instrukcją; stderr bez treści w logu (tylko kod wyjścia) |
| Limit główny | `rateLimit.remaining`, 403 z komunikatem o limicie | Poniżej 10%: bez szybkich cykli. Poniżej 2% albo 403: czekanie do `resetAt` |
| Limit wtórny | 403/429 z `Retry-After` | Czekanie `Retry-After`, potem pełny cykl |
| Odpowiedź HTML lub 502/504 | treść nie jest JSON-em | Ponowienie z partią o połowę mniejszą (min. 5), potem backoff |
| Błąd GraphQL dla części węzłów | `errors[]` z `path`, np. `NOT_FOUND` | Brakujące PR oznaczone jako niedostępne (usunięte repo lub brak dostępu); reszta przetwarzana normalnie |
| Błąd zapytania obserwacji | `errors[]` dla `search` | Obserwacja w stanie błędu z komunikatem GitHuba; inne obserwacje działają |
| Częściowa porażka cyklu | któreś zapytanie się nie udało | Zdarzenia tylko z udanych danych. Zdarzenia na elementach (recenzje, komentarze) pomijane dla PR bez świeżych szczegółów |

## 12. Logi i diagnostyka

- `console.info/warn("[prradar]", …)` trafia do dziennika plasmashell: `journalctl --user -f | grep prradar`.
- Logujemy rodzaj cyklu, czasy, liczbę PR, koszt i `remaining`, identyfikatory i numery PR przy błędach. Nie logujemy tytułów, treści komentarzy, tokenu ani stdout `gh`.
- Strona „Diagnostyka” w ustawieniach (F-52) pokazuje to samo bez zaglądania do dziennika.

## 13. Instalacja i praca deweloperska

```sh
./install.sh            # instalacja albo aktualizacja pakietu + kopia notifyrc
```

Treść `install.sh` (szkic):

```sh
#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if kpackagetool6 -t Plasma/Applet -s local.prradar >/dev/null 2>&1; then
  kpackagetool6 -t Plasma/Applet -u package
else
  kpackagetool6 -t Plasma/Applet -i package
fi
install -Dm644 notifyrc/prradar.notifyrc "$HOME/.local/share/knotifications6/prradar.notifyrc"
echo "Restart plasmashell to load the new version: systemctl --user restart plasma-plasmashell"
```

- **Podgląd w oknie:** `plasmawindowed local.prradar` (jest w systemie, wymaga zainstalowanego pakietu). `plasmoidviewer` jest w pakiecie `plasma-sdk`, którego nie ma w systemie; jego instalacja to osobna decyzja.
- **Przeładowanie po aktualizacji:** plasmashell trzyma QML w pamięci, więc trzeba go zrestartować (`systemctl --user restart plasma-plasmashell` albo `plasmashell --replace &`).
- **Lint:** `/usr/lib/qt6/bin/qmllint package/contents/ui/*.qml`.
- **Testy logiki:** `node --test tests/*.test.mjs` (samo `node --test tests/` Node traktuje jak ścieżkę modułu).

## 14. Bezpieczeństwo i dane

- Ruch sieciowy idzie wyłącznie do `api.github.com`. Linki otwierają się w domyślnej przeglądarce. Nie ma telemetrii ani innych usług.
- Token żyje tylko w pamięci plasmashell (ten sam użytkownik). Bez dostępnego keyringa `gh` trzyma swój token jawnie w `~/.config/gh/hosts.yml`. To ustawienie `gh`, nie PR Radar; można je utwardzić ponownym `gh auth login` przy dostępnym keyringu (Secret Service).
- Stan lokalny zawiera metadane PR (tytuły, gałęzie, loginy) z obserwowanych repozytoriów. Zostaje na dysku tak jak cache przeglądarki i nie jest nigdzie wysyłany ani eksportowany.
- Testy i przykłady w repo używają wyłącznie wymyślonych danych (`acme/*`, `alice`, `bob`). Żadnych nagranych odpowiedzi z prawdziwych repo.

## 15. Decyzje techniczne

| ID | Decyzja | Odrzucone alternatywy |
|---|---|---|
| ADR-002 | Token z `gh auth token`, tylko w pamięci | PAT w KWallet (wymaga C++ albo `kwallet-query`, do tego ręczne tworzenie tokenu); OAuth Device Flow (własna aplikacja OAuth i jej zatwierdzenie w organizacji) |
| ADR-003 | `XMLHttpRequest` z QML zamiast `gh api graphql` przez proces | `gh api` przez `executable`: zapytania użytkownika trzeba by escapować dla powłoki, każde wywołanie to nowy proces, brak dostępu do nagłówków odpowiedzi |
| ADR-004 | Dwie fazy: wyszukiwanie po identyfikatory, potem `nodes(ids)`; stan CI i recenzji liczony lokalnie | Jedno ciężkie wyszukiwanie (timeouty, sekcja 7); kwalifikatory `status:` i `review:` po stronie GitHuba (rozbieżne z faktycznym stanem) |
| ADR-005 | Stan w `QtQuick.LocalStorage` (SQLite) | Konfiguracja widgetu (przepisywanie pliku Plasmy co cykl); plik JSON przez proces zewnętrzny |
| ADR-006 | Logika w `core/*.mjs` bez QML | Logika w plikach QML (testowanie tylko ręczne) |
| ADR-007 | Trzy kanały (mrugnięcie, popup, dźwięk) sterowane profilem widgetu; dźwięk odtwarza widget | Dźwięk przez `notifyrc` KDE (ustawienia globalne dla typu zdarzenia, bez zależności od obserwacji i profilu; trudno zagwarantować najwyżej jeden dźwięk na cykl) |
| ADR-008 | Wbudowane dźwięki generowane skryptem, motyw systemowy i własne pliki jako opcje | Pobranie gotowych sampli z internetu (licencje, zewnętrzne źródło); same dźwięki motywu `ocean` (dłuższe, mało zróżnicowane między zdarzeniami PR) |
