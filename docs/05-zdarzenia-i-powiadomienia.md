# 05. Zdarzenia i powiadomienia

## 1. Model PR (snapshot)

Każdy PR jest przechowywany jako znormalizowany snapshot (`core/github/normalize.mjs`), zapisywany w tabeli `pr` ([03, sekcja 9](03-architektura.md#9-trwały-stan-i-konfiguracja)).

```js
{
  id, repo /* "owner/name" */, number, title, url, author,
  state /* OPEN | MERGED | CLOSED */, isDraft,
  createdAt, updatedAt, mergedAt, closedAt, mergedBy,
  base, head, headOid,
  mergeable /* MERGEABLE | CONFLICTING | UNKNOWN */,
  lastKnownMergeable /* MERGEABLE | CONFLICTING | null; UNKNOWN go nie nadpisuje */,
  mergeState /* CLEAN | BLOCKED | BEHIND | DIRTY | UNSTABLE | HAS_HOOKS | UNKNOWN | null */, mergeStateAt,
  reviewDecision /* APPROVED | CHANGES_REQUESTED | REVIEW_REQUIRED | null */,
  ci: { state /* SUCCESS | FAILURE | PENDING | null: tylko wymagane checki */,
        rollupState /* statusCheckRollup.state, wszystkie checki */, sig /* podpis liczników checków */, oid,
        counts: { SUCCESS, FAILURE, IN_PROGRESS, … },            // wszystkie checki
        failing: [{ name, url }],                               // wymagane, które nie przechodzą
        optionalFailing: [{ name, url }],                       // opcjonalne, które nie przechodzą
        requiredCount, requiredKnown /* stan policzony ze szczegółów dla bieżących oid i sig */ },
  reviews:   [{ id, author, state, submittedAt }],        // najnowsza recenzja z opinią każdej osoby
  requested: ["alice", "team:org/slug"],
  threads:   { total, unresolved, unanswered,
               items: [{ id, path, isResolved, isOutdated, lastCommentId, lastAuthor, lastIsBot, lastAt, url }] },
  comments:  [{ id, author, isBot, createdAt, url }],     // 10 ostatnich komentarzy ogólnych
  labels:    ["…"],
  queue:     { state, position } | null,
  fetchedAt, detailsAt
}
```

## 2. Stany pochodne

Liczone w `core/model/derive.mjs`, tymi samymi funkcjami co kwalifikatory lokalne w [04](04-skladnia-filtrow.md).

| Stan | Reguła |
|---|---|
| `ci` | z `ci.state`, czyli tylko z wymaganych checków ([03, sekcja 5](03-architektura.md#5-cykl-odświeżania)): `FAILURE` to `failing`; `PENDING` to `pending`; `SUCCESS` to `passing`; brak wymaganych to `none`. Nieudane checki opcjonalne nie zmieniają `ci` ani poziomu i nie blokują `ready` |
| `conflict` | `CONFLICTING` to `yes`; `MERGEABLE` to `no`; `UNKNOWN` to `unknown` |
| `review` | jak w [04, sekcja 9](04-skladnia-filtrow.md#9-ewaluacja-lokalna) |
| `approvals` | liczba osób z najnowszą recenzją `APPROVED` |
| `threadsUnresolved` | wątki nierozwiązane i nie *outdated* |
| `unanswered` | z nich te, w których ostatni komentarz nie jest mój i nie jest od bota |
| `ready` | `state = OPEN` ∧ ¬`isDraft` ∧ `conflict = no` ∧ `ci ∈ {passing, none}` ∧ (`review = approved` ∨ (`reviewDecision = null` ∧ `review ≠ changes`)) ∧ `threadsUnresolved = 0` ∧ (`mergeState` nieznany ∨ `mergeState ∈ {CLEAN, HAS_HOOKS, UNSTABLE}`) |

## 3. Poziom uwagi

Poziom bazowy dla każdego PR (pierwszy pasujący warunek):

| Poziom | Warunek | Wygląd |
|---|---|---|
| `action`: wymaga mojej akcji | `ci = failing` ∨ `conflict = yes` ∨ `review = changes` ∨ `unanswered > 0` ∨ `mergeState = BEHIND` | `Kirigami.Theme.negativeTextColor`, ikona ✖ |
| `ready`: gotowy do merge | `ready` | `positiveTextColor`, ikona ✓ |
| `waiting`: czeka na innych lub na CI | wszystkie pozostałe otwarte (CI w toku, brak recenzji, konflikt liczony, moja odpowiedź w wątku czeka na reakcję) | `neutralTextColor`, ikona ● |

- Draft pokazuje się jako draft (`disabledTextColor`, etykieta „draft”, zwinięta podgrupa), ale ikony CI i konfliktu w wierszu dalej pokazują jego stan.
- **Licznik w panelu:** liczba PR z obserwacji z `inBadge = true`, z poziomem bazowym `action`, bez draftów (chyba że `draftsInBadge = true`).
- **Kolor ikony panelu:** najgorszy poziom wśród PR liczonych do licznika (`action` > `waiting` > `ready`). Gdy nie ma żadnego PR, ikona ma neutralny kolor tekstu.

Poziom uwagi i licznik zawsze odzwierciedlają stan. Nie zależą od konfiguracji powiadomień: nawet przy wszystkich kanałach wyłączonych widać, co wymaga akcji.

## 4. Katalog zdarzeń

Są dwa rodzaje zdarzeń:
- **Zdarzenia stanu** wynikają z porównania poprzedniego, zapisanego snapshotu z nowym. Poprzedni snapshot jest trwały, więc restart nie powtarza zdarzeń.
- **Zdarzenia elementów** (recenzje, komentarze) wynikają z identyfikatorów, których nie ma w `seen_item`.

| `eventId` | Rodzaj | Warunek |
|---|---|---|
| `ciFailed` | stan | teraz `ci = failing` (nie przechodzi wymagany check), a wcześniej `ci ≠ failing` albo zmienił się `oid`; dane: nazwy nieudanych wymaganych checków |
| `ciPassed` | stan | teraz `ci = passing` (wszystkie wymagane przeszły), a wcześniej `pending`/`failing` albo zmienił się `oid` |
| `conflict` | stan | `lastKnownMergeable`: `MERGEABLE` → `CONFLICTING` |
| `conflictResolved` | stan | `lastKnownMergeable`: `CONFLICTING` → `MERGEABLE` |
| `approved` | element | nowa recenzja `APPROVED` innej osoby |
| `changesRequested` | element | nowa recenzja `CHANGES_REQUESTED` innej osoby |
| `comment` | element | nowy komentarz ogólny albo nowy ostatni komentarz w wątku, od innej osoby niż ja i nie od bota |
| `readyToMerge` | stan | `ready`: fałsz → prawda |
| `merged` | stan | `OPEN` → `MERGED`, a `mergedBy` to nie ja |
| `closed` | stan | `OPEN` → `CLOSED` |
| `newPr` | członkostwo | PR po raz pierwszy w obserwacji, po jej cyklu bazowym |
| `queueRemoved` | stan | `queue`: jest → brak, a PR nadal `OPEN` |
| `behind` | stan | `mergeState` → `BEHIND` |

Zdarzenia systemowe spoza profili, konfigurowane globalnie (sekcja 6.4):
- `error`: utrata logowania `gh`, raz na zmianę stanu, nie co cykl.
- `summary`: zbiorcze powiadomienie (sekcja 7, krok 5).

Uwagi:
- Pobieramy tylko ostatni komentarz każdego wątku, więc kilka odpowiedzi w jednym wątku między cyklami daje jedno zdarzenie „nowe komentarze w N wątkach”.
- `closed` powiadamia także przy zamknięciu przeze mnie, bo nie ma taniego pola z autorem zamknięcia. Ewentualne rozszerzenie (COULD): `timelineItems(last: 1, itemTypes: CLOSED_EVENT) { actor }`.

## 5. Kanały powiadomień

Każde zdarzenie może niezależnie użyć trzech kanałów:

| Kanał | Wartości | Działanie |
|---|---|---|
| **Mrugnięcie** ikoną w panelu | `off`, `short`, `untilSeen` | Pulsowanie ikony (powiększenie do 1,2 i powrót, jak animacja zasobnika). `short` to dokładnie 2 pulsy, `untilSeen` pulsuje do otwarcia popupu. W zasobniku pulsuje sam zasobnik, bo widget ma wtedy status „wymaga uwagi”; poza zasobnikiem ikona pulsuje sama tak samo. Przy wyłączonych animacjach Plasmy zasobnik nie pulsuje, a poza nim zamiast animacji jest statyczna obwódka. |
| **Popup**: wyskakujące powiadomienie KDE | `off`, `transient`, `persistent` | `transient` znika po czasie ustawionym w KDE. `persistent` zostaje na ekranie do zamknięcia (flaga `Persistent`). Obie wartości trafiają do historii powiadomień KDE. |
| **Dźwięk** | `none` albo identyfikator dźwięku z biblioteki (sekcja 9) | Odtwarzany przez widget, a nie przez KDE, żeby dźwięk zależał od zdarzenia i profilu. |

Kanały są niezależne, więc możliwe są dowolne kombinacje, np. sam dźwięk bez popupu albo samo mrugnięcie.

Mrugnięcie wywołuje tylko zdarzenie z porównania dwóch kolejnych odczytów. Liczba PR wymagających akcji nie mruga i nie daje statusu „wymaga uwagi”; widać ją w kolorze ikony i na plakietce. Okno `short` to 1,1 cyklu pulsu zasobnika (`Kirigami.Units.veryLongDuration × 5`, przy wyłączonych animacjach 2 s): animacja zasobnika kończy rozpoczęty cykl (`alwaysRunToEnd`), więc wychodzą dokładnie 2 pulsy. Okno liczy się od wysłania sygnału, a nowe zdarzenie w trakcie mrugnięcia `short` zaczyna je od nowa.

Popup zawsze ma pilność „normalną”. Plasma domyślnie nie pokazuje popupów dla powiadomień o niskiej pilności, a o tym, czy popup ma się pojawić, decyduje konfiguracja widgetu, nie pilność.

Wiersze PR z nowymi zdarzeniami od ostatniego otwarcia popupu mają znacznik „nowe”. Zamknięcie popupu kasuje znaczniki.

## 6. Profile powiadomień

### 6.1 Model

**Profil** to nazwana macierz: zdarzenie × kanał. Każda obserwacja, także „Moje PR”, wskazuje jeden profil. Kilka obserwacji może używać tego samego profilu.

```js
{
  id: "p-mine",
  name: "My PRs",
  events: {
    ciFailed:   { blink: "short", popup: "persistent", sound: "builtin:ci-failed" },
    ciPassed:   { blink: "short", popup: "transient",  sound: null },
    // … pozostałe zdarzenia z sekcji 4
  }
}
```

### 6.2 Konfigurowalność „od zera”

- Nic nie jest zapisane na sztywno. Każdą komórkę każdego profilu można zmienić, także w profilu obserwacji „Moje PR”.
- Profile można tworzyć (pusty albo kopia innego), zmieniać im nazwę i usuwać. Usunąć nie można profilu, którego używa jakaś obserwacja.
- Gotowe zestawy (sekcja 6.3) są tylko wzorcami. Służą do utworzenia profilu albo przywrócenia jego wartości przyciskiem „Reset to template…”.
- Przycisk „Clear all” wyłącza wszystkie kanały w profilu, żeby skonfigurować go od pustej macierzy.
- Zmiana działa od następnego zdarzenia, bez restartu.

### 6.3 Wzorce

`short` to 2 pulsy, `P` to `persistent`, `T` to `transient`, a „–” wyłączony kanał. Żaden wzorzec nie używa `untilSeen`; tę wartość można wybrać w profilu dla dowolnego zdarzenia.

| Zdarzenie | **Own PRs** (blink / popup / sound) | **Others: basic** | **Silent** |
|---|---|---|---|
| `ciFailed` | short / P / `ci-failed` | – / T / – | – / – / – |
| `ciPassed` | short / T / – | – / – / – | – / – / – |
| `conflict` | short / P / `conflict` | – / – / – | – / – / – |
| `conflictResolved` | short / T / – | – / – / – | – / – / – |
| `approved` | short / T / `approved` | – / – / – | – / – / – |
| `changesRequested` | short / P / `changes-requested` | – / – / – | – / – / – |
| `comment` | short / T / `comment` | – / – / – | – / – / – |
| `readyToMerge` | short / T / `ready` | – / – / – | – / – / – |
| `merged` | short / T / `merged` | – / T / – | – / – / – |
| `closed` | short / T / – | – / T / – | – / – / – |
| `newPr` | – / – / – | short / T / `new-pr` | – / – / – |
| `queueRemoved` | short / P / `ci-failed` | – / – / – | – / – / – |
| `behind` | short / – / – | – / – / – | – / – / – |

Przy pierwszym uruchomieniu powstają profile „My PRs” (z wzorca Own PRs) i „Others” (z wzorca Others: basic). Obserwacja „Moje PR” dostaje „My PRs”, a nowe obserwacje domyślnie „Others”. Wybór stanu początkowego jest w [07, sekcja 4](07-plan-realizacji.md#4-otwarte-pytania).

### 6.4 Ustawienia globalne

| Ustawienie | Domyślnie | Opis |
|---|---|---|
| `soundVolume` | 70% | Głośność wszystkich dźwięków widgetu |
| `soundMinGapSec` | 3 | Najmniejszy odstęp między dźwiękami; w tym oknie kolejne dźwięki są pomijane |
| `soundsInDnd` | wyłączone | Czy grać dźwięki w trybie „nie przeszkadzać” |
| `blinkInDnd` | włączone | Czy mrugać w trybie „nie przeszkadzać” (mruganie jest ciche) |
| `startupSummarySound` | wyłączone | Czy podsumowanie po starcie gra dźwięk (logowanie ma własne dźwięki) |
| `coalesceThreshold` | 5 | Od ilu PR w cyklu wychodzi jedno zbiorcze powiadomienie |
| `absenceSummary` | włączone | Podsumowanie zmian z czasu nieobecności |
| `error` | blink: off, popup: P, sound: `error` | Kanały zdarzenia `error` |
| `ignoredAuthors` | puste | Loginy, których komentarze nie dają zdarzeń (poza typem `Bot`) |

## 7. Od zdarzenia do sygnału

`core/events/channels.mjs` to czysta funkcja: zdarzenia, profile, obserwacje i ustawienia na wejściu, lista sygnałów do wysłania na wyjściu. Kolejne kroki:

1. **Profil:** dla każdego zdarzenia bierzemy komórki profili wszystkich obserwacji, do których PR należy. Dla `merged` i `closed` liczy się członkostwo z poprzedniego cyklu.
2. **Kilka obserwacji:** dla każdego kanału wygrywa najsilniejsza wartość (`off < short < untilSeen`, `off < transient < persistent`). Dźwięk pochodzi z pierwszej obserwacji w kolejności z ustawień, która ma dla tego zdarzenia dźwięk.
3. **Wyciszony PR:** wszystkie kanały wyłączone.
4. **Łączenie per PR:** zdarzenia jednego PR z jednego cyklu dają jeden sygnał. Mrugnięcie i popup dostają najsilniejszą wartość spośród zdarzeń. Dźwięk to dźwięk najważniejszego zdarzenia, które go ma, według kolejności: `ciFailed`, `conflict`, `changesRequested`, `queueRemoved`, `comment`, `approved`, `readyToMerge`, `merged`, `closed`, `ciPassed`, `conflictResolved`, `newPr`, `behind`. Tytuł i `eventId` popupu też pochodzą od najważniejszego zdarzenia z włączonym popupem, a treść wymienia wszystkie.
5. **Zbiorcze:** gdy sygnały ma więcej PR niż `coalesceThreshold`, albo trwa podsumowanie po starcie (`absenceSummary`), wychodzi jeden sygnał `summary`. Ma najsilniejsze mrugnięcie i popup spośród składowych i dźwięk najważniejszego zdarzenia; po starcie dźwięk tylko przy `startupSummarySound`. Popup ma akcję „Show”, która otwiera listę.
6. **Nie przeszkadzać:** gdy `NotificationManager.Server.inhibited` jest prawdą, popupy wycisza system, dźwięk gra tylko przy `soundsInDnd`, a mrugnięcie tylko przy `blinkInDnd`. Gdy `Settings.notificationSoundsInhibited` jest prawdą (dźwięki powiadomień wyciszone w KDE), dźwięk nie gra.
7. **Odstęp dźwięków:** najwyżej jeden dźwięk na cykl i nie częściej niż co `soundMinGapSec`.
8. **Wysłanie:** popup przez `Notifier`, dźwięk przez `Sounds`, mrugnięcie jako stan widoku w `main.qml`.

## 8. Reguły zdarzeń

1. **Linia bazowa PR:** pierwszy snapshot PR nie daje zdarzeń stanu, a jego istniejące recenzje i komentarze są oznaczane jako widziane.
2. **Linia bazowa obserwacji:** pierwszy udany cykl nowej albo zmienionej obserwacji zapisuje członków bez zdarzeń `newPr`.
3. **Moje działania:** recenzje i komentarze z `author = viewer` oraz merge z `mergedBy = viewer` nie dają zdarzeń.
4. **Boty:** autorzy typu `Bot` i loginy z `ignoredAuthors` nie dają `comment` i nie wpływają na `unanswered`.
5. **`UNKNOWN`:** nie nadpisuje `lastKnownMergeable`, więc „liczy się” nie wygląda jak zmiana.
6. **Częściowe dane:** zdarzenia elementów powstają tylko dla PR ze świeżymi szczegółami w tym cyklu, a zdarzenia stanu tylko z udanego zapytania `Status`. Stan CI zmienia się tylko po udanych szczegółach, więc bez nich nie ma `ciFailed` ani `ciPassed`; nowy commit bez szczegółów ma `ci = pending`, żeby wynik z następnego cyklu dał zdarzenie.
7. **Snapshot sprzed liczenia CI z wymaganych checków albo ze starszą wersją liczenia (`ci.version ≠ CI_VERSION`):** poprzedni snapshot bez `ci.requiredKnown` (zapisany przez starszą wersję, w której `ci.state` było rollupem) dostaje do porównania stan CI z nowego snapshotu. Dzięki temu pierwsze cykle po aktualizacji nie dają `ciFailed`, `ciPassed` ani `readyToMerge` wynikających tylko ze zmiany sposobu liczenia. Taki PR dostaje szczegóły w najbliższym cyklu, a znacznik znika po pierwszych udanych szczegółach. Stan, flagi (wyciszenie, ukrycie) i widziane elementy zostają, więc `schemaVersion` się nie zmienia.

## 9. Dźwięki

### 9.1 Biblioteka

| Źródło | Identyfikator | Format | Odtwarzanie |
|---|---|---|---|
| Wbudowane, wygenerowane przez nas | `builtin:<nazwa>` | WAV 48 kHz, 16 bit, mono | QtMultimedia `SoundEffect` (mała latencja) |
| Motyw dźwięków systemu | `theme:<motyw>/<nazwa>` | `.oga` z `/usr/share/sounds/<motyw>/stereo/` | QtMultimedia `MediaPlayer` + `AudioOutput` (backend FFmpeg jest zainstalowany) |
| Własny plik | `file:<ścieżka>` | wav, oga, ogg, flac, mp3 | jak wyżej |

Plan B przy problemach z QtMultimedia w plasmashell to `pw-play <plik>` przez `Plasma5Support` `executable` (`pw-play` jest w systemie). Przy każdym wyborze dźwięku w ustawieniach jest przycisk odsłuchu.

### 9.2 Wbudowany zestaw (generowany)

Dźwięki powstają ze skryptu `tools/gen-sounds.mjs` (Node, bez zależności), który zapisuje pliki do `package/contents/sounds/`. Skrypt jest deterministyczny: te same parametry zawsze dają te same pliki. Dźwięki są nasze, więc nie ma kwestii licencji.

Założenia brzmienia:
- dźwięki w górę oznaczają coś dobrego, w dół coś złego, krótkie „blipy” to informacje;
- długość 0,1–0,7 s, obwiednia ADSR z 5 ms narastania i wybrzmiewania (bez trzasków), szczyt −6 dBFS, wyrównana głośność między plikami.

| Plik | Domyślnie dla | Brzmienie |
|---|---|---|
| `ci-failed.wav` | `ciFailed`, `queueRemoved` | dwa dźwięki w dół E5 → C5, barwa trójkątna (wyraźniejsza), 2 × 150 ms |
| `conflict.wav` | `conflict` | dwa niskie, krótkie impulsy A3, A3, 2 × 90 ms z przerwą 60 ms |
| `changes-requested.wav` | `changesRequested` | trzy dźwięki w dół G5 → E5 → C5, 3 × 110 ms |
| `comment.wav` | `comment` | jeden miękki „blip”, sinus A5, 120 ms, szybkie wybrzmienie |
| `approved.wav` | `approved` | dwa dźwięki w górę C5 → E5, sinus z lekką harmoniczną „dzwonka” |
| `ready.wav` | `readyToMerge` | arpeggio C5 – E5 – G5 |
| `merged.wav` | `merged` | arpeggio C5 – E5 – G5 – C6 z dłuższym wybrzmieniem, ok. 600 ms |
| `ci-passed.wav` | (do wyboru) | krótki, cichszy dźwięk w górę G5 → C6 |
| `new-pr.wav` | `newPr` | dwa szybkie, identyczne „blipy” D6 |
| `closed.wav` | (do wyboru) | pojedynczy, neutralny C4, 200 ms |
| `error.wav` | `error` | niski brzęk A2, filtrowany prostokąt, 300 ms |

### 9.3 Zamienniki z motywu systemowego

W systemie są motywy `ocean` (Plasma, licencja CC-BY-SA-4.0) i `freedesktop`. Widget odtwarza je ze ścieżki systemowej i niczego nie kopiuje do repo. Propozycje:

| Zdarzenie | `ocean` |
|---|---|
| `ciFailed` | `completion-fail` |
| `ciPassed` | `completion-success` |
| `conflict` | `dialog-warning` |
| `changesRequested` | `message-attention` |
| `comment` | `message-new-instant` |
| `approved` | `outcome-success` |
| `merged` | `game-over-winner` |
| `newPr` | `message-highlight` |
| `error` | `dialog-error` |

Pliki motywu są dłuższe od wbudowanych (np. `message-new-instant` 1,6 s, `completion-fail` 0,7 s), dlatego jako domyślne zostają dźwięki wbudowane.

## 10. Treść popupów

Interfejs jest po angielsku. `{repo}` to nazwa repo bez właściciela, jeśli właściciel to `defaultOwner`.

| `eventId` | Tytuł | Treść |
|---|---|---|
| `ciFailed` | `CI failed · {repo} #{n}` | `{title}` / `Failed: phpunit, psalm (+2)` |
| `ciPassed` | `CI passed · {repo} #{n}` | `{title}` |
| `conflict` | `Merge conflict · {repo} #{n}` | `{title}` / `Conflicts with {base}` |
| `conflictResolved` | `Conflict resolved · {repo} #{n}` | `{title}` |
| `approved` | `Approved by {login} · {repo} #{n}` | `{title}` / `Required reviews satisfied`, gdy `reviewDecision` przeszło na `APPROVED` |
| `changesRequested` | `Changes requested by {login} · {repo} #{n}` | `{title}` |
| `comment` | `New comments · {repo} #{n}` | `{title}` / `3 new from alice, bob` |
| `readyToMerge` | `Ready to merge · {repo} #{n}` | `{title}` |
| `merged` | `Merged · {repo} #{n}` | `{title}` / `by {login}` |
| `closed` | `Closed · {repo} #{n}` | `{title}` |
| `newPr` | `New PR in {watch} · {repo} #{n}` | `{title}` / `by {author}` |
| `queueRemoved` | `Removed from merge queue · {repo} #{n}` | `{title}` |
| `behind` | `Branch out of date · {repo} #{n}` | `{title}` |
| `summary` | `PR Radar: {k} changes in {m} PRs` | lista typów z liczbami |
| `error` | `PR Radar: GitHub login lost` | `Run gh auth login` |

Akcje popupu:
- **domyślna** (kliknięcie): otwiera PR; przy `comment` otwiera najnowszy komentarz, przy `summary` otwiera listę;
- **„Open checks”** przy `ciFailed` i `ciPassed` (`{url}/checks`);
- **„Mute PR”** przy wszystkich zdarzeniach dotyczących jednego PR.

Kliknięcie popupu albo jego akcji traktujemy jak „zobaczone”, więc kończy też mrugnięcie `untilSeen`, jeśli wywołał je ten sam PR.

## 11. Przykładowy dzień (profil „My PRs” z wzorca)

| Czas | Co się dzieje | Mrugnięcie | Popup | Dźwięk |
|---|---|---|---|---|
| 09:00 | Start z zapisanym stanem z 18:42 (1 merged, 2 approvals) | short | `summary` (T) | brak (`startupSummarySound` wyłączone) |
| 09:05 | Push do PR A, CI `PENDING` | – | – | – |
| 09:12 | CI czerwone | short | `CI failed` (P) | `ci-failed` |
| 09:41 | Poprawka, CI zielone; PR ma approve i brak wątków | short | `Ready to merge` z dopiskiem „CI passed” (T) | `ready` |
| 10:00 | Alice komentuje w wątku | short | `New comments` (T) | `comment` |
| 10:05 | Odpowiadam w wątku | – | – | – |
| 11:00 | Inny PR wchodzi do master i powoduje konflikt w PR B | short | `Merge conflict` (P) | `conflict` |
| 11:30 | Włączam „nie przeszkadzać”, Bob daje approve w PR B | short (`blinkInDnd`) | wyciszony przez system | brak (`soundsInDnd` wyłączone) |
| 12:00 | Merguję PR A | – | – | – |

Między zdarzeniami ikona nie pulsuje, nawet gdy PR wymagają akcji (np. od 09:12 do 09:41 PR A ma czerwone CI).
