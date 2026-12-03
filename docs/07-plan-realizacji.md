# 07. Plan realizacji

Kod, komentarze i commity piszemy po angielsku, a dokumentację po polsku. Szacunki są w dniach pracy i są orientacyjne.

## 1. Etapy

### M0: spike techniczny (0,5–1 dnia)

Cel: potwierdzić założenia, na których stoi architektura, zanim powstanie właściwy kod. Wyniki dopisujemy do [03](03-architektura.md) jako sekcję „Wyniki spike'u”.

| # | Co sprawdzić | Jak | Plan B |
|---|---|---|---|
| 1 | Import `.mjs` z QML w plasmoidzie, także importy między plikami `.mjs` | minimalny plasmoid + `plasmawindowed` | pliki `.js` z `.pragma library` i cienki loader dla testów w Node |
| 2 | `XMLHttpRequest` POST do `api.github.com/graphql` z nagłówkiem `Authorization`; timeout przez Timer i `abort()` | zapytanie `viewer { login }` | brak (XHR to standard QML) |
| 3 | `gh auth token` przez `Plasma5Support` `executable` w środowisku plasmashell (`PATH`, czas) | log długości tokenu, nigdy wartości | ścieżka bezwzględna w ustawieniach |
| 4 | Powiadomienie z własnym `prradar.notifyrc` z `~/.local/share/knotifications6/`: widoczność w Ustawieniach systemowych, `defaultAction`, `actions`; czy przeglądarka dostaje fokus na Waylandzie | testowe zdarzenie | `componentName: "plasma_workspace"`; `xdgActivationToken` |
| 5 | `QtQuick.LocalStorage` w plasmoidzie: położenie bazy, czas zapisu ok. 100 snapshotów | test zapisu | JSON w jednym wpisie konfiguracji |
| 6 | Czy nowa recenzja i nowy komentarz zmieniają `updatedAt` PR | porównanie przed i po na własnym testowym PR | szczegóły w każdym pełnym cyklu dla PR z wątkami albo bez decyzji recenzji |
| 7 | Czy zmiana stanu checków zmienia `updatedAt` (spodziewane: nie) | obserwacja przy pushu | brak zmian w planie |
| 8 | Nagłówek `X-Github-Next-Global-ID: 1` i stabilność identyfikatorów | porównanie ID z wyszukiwania i z `nodes` | klucz snapshotu `repo#numer` |
| 9 | Jak otworzyć ustawienia powiadomień KDE dla PR Radar z widgetu | `systemsettings` z argumentami KCM | sama instrukcja w tooltipie |
| 10 | Procedura przeładowania po `kpackagetool6 -u` | restart usługi plasmashell | `plasmashell --replace` |
| 11 | Nazwy ikon w Breeze dla stanów (CI, konflikt, recenzja, wątki) | przegląd motywu ikon | własne SVG z `isMask` |
| 12 | QtMultimedia w plasmashell: `SoundEffect` z WAV i `MediaPlayer` z `.oga` grają przez PipeWire; latencja; brak wpływu na stabilność panelu | testowy przycisk w plasmoidzie | `pw-play` przez `executable` |
| 13 | Import `org.kde.notificationmanager` z zewnętrznego plasmoidu; `Server.inhibited` i `Settings.notificationSoundsInhibited` reagują na przełączenie „nie przeszkadzać” | podgląd wartości w oknie testowym | D-Bus `org.freedesktop.Notifications` `Inhibited` |
| 14 | Popup z flagą `Persistent` zostaje do zamknięcia; popup o normalnej pilności pokazuje się zawsze | testowe zdarzenia | `urgency` wysoka dla `persistent` (bez krytycznej) |
| 15 | Animacja glifu w panelu bez widocznego obciążenia CPU; status „wymaga uwagi” w trybie zasobnika | `top` podczas mrugania | statyczne wyróżnienie zamiast animacji |

Na testowy PR z punktów 6–7 wystarczy prywatne repo na koncie osobistym.

### M1: MVP „Moje PR” (4–6 dni)

- Szkielet pakietu, `install.sh`, `prradar.notifyrc`.
- `core/github`: teksty zapytań i normalizacja do snapshotu.
- `core/model`: stany pochodne i poziom uwagi.
- `core/events`: diff oraz `channels` (profile, łączenie, wiele obserwacji, wyciszenie, DND, odstęp dźwięków).
- `tools/gen-sounds.mjs` i wbudowany zestaw dźwięków; `Sounds.qml`, `Dnd.qml`, mrugnięcie ikony i znaczniki „nowe”.
- Strona Notifications: edytor macierzy dla profilu „My PRs” (wszystkie komórki, odsłuch, „Test”, „Reset to template”, „Clear all”) i ustawienia globalne.
- `core/scheduler`: cykle pełne i szybkie, partie, backoff, budżet.
- Do każdego modułu `core` testy na danych syntetycznych.
- Usługi QML: `GhAuth`, `GithubClient`, `Store`, `Notifier`.
- Cykl w `main.qml`, wykrywanie merge i zamknięcia, sekcja „Finished”.
- Ikona w panelu (glif, plakietka, tooltip), popup (wiersze, ikony, tooltipy, sortowanie, drafty), banery błędów.
- Ustawienia: General i podstawowe Notifications.

**Gotowe, gdy:** spełnione kryteria z [01, sekcja 6](01-wymagania.md#6-kryteria-akceptacji-mvp-m1), a do tego dwa dni codziennego używania bez fałszywych i zdublowanych powiadomień.

### M2: filtry i obserwacje (2–3 dni)

- `core/dsl`: lekser, parser, aliasy, rozszerzenia, negacja do liści, klasyfikacja, kompilacja, ewaluacja lokalna.
- Testy wzorcowe z [04, sekcja 10](04-skladnia-filtrow.md#10-przykłady) i testy błędów z sekcji 12.
- Strona Watches z edytorem, walidacją na żywo i podglądem („Test”); strona Aliases.
- Wiele profili (New, Duplicate, Rename, Delete) i wybór profilu w obserwacji; zdarzenie `newPr`; stan błędu obserwacji; `W-LIMIT`.

**Gotowe, gdy:** testy wzorcowe przechodzą, trzy własne obserwacje działają przez dzień, a zużycie limitu w Diagnostyce jest poniżej 500 punktów na godzinę.

### M3: dopracowanie (2–3 dni)

- Podsumowanie po nieobecności.
- Wyciszanie i ukrywanie PR, menu kontekstowe, klawiatura, pole filtra.
- Przegląd `mergeStateStatus` i `behind`, merge queue.
- Strona Diagnostics, tryb zasobnika.
- `tools/prq.mjs` (podgląd zapytania w terminalu).

## 2. Testy

| Poziom | Co | Narzędzie |
|---|---|---|
| Jednostkowe | `dsl`: poprawne i błędne zapytania z pozycją błędu, wynik kompilacji, tabele prawdy ewaluacji | `node --test` |
| Jednostkowe | `model`: `ci`, `conflict`, `review`, `ready`, poziom uwagi, licznik | `node --test` |
| Jednostkowe | `events`: sekwencje snapshotów → oczekiwane zdarzenia; linia bazowa, `UNKNOWN`, moje działania, boty, restart, częściowe dane | `node --test` |
| Jednostkowe | `channels`: macierze profili → sygnały; wiele obserwacji (najsilniejsza wartość), łączenie per PR i zbiorcze, wyciszony PR, DND, `notificationSoundsInhibited`, odstęp i limit jednego dźwięku na cykl | `node --test` |
| Jednostkowe | `gen-sounds`: deterministyczność (te same sumy kontrolne), długość, szczyt ≤ −6 dBFS, brak trzasków na brzegach (pierwsza i ostatnia próbka ≈ 0) | `node --test` |
| Jednostkowe | `scheduler`: wybór cyklu, partie i ich połowienie, limity, backoff | `node --test` |
| Statyczne | składnia i typy QML | `qmllint` |
| Ręczne | lista kontrolna poniżej | `plasmawindowed`, panel |

Dane testowe to wyłącznie syntetyczne obiekty z pomocników (`makePr({ ci: 'FAILURE' })`), repo `acme/*`, użytkownicy `alice`, `bob`, `carol`, `viewer = me`. Bez nagranych odpowiedzi z prawdziwych repo.

Lista kontrolna ręczna:
1. Wygląd w Sweet-Mars, Breeze ciemnym i jasnym; panel poziomy i pionowy; skala 100% i 150%.
2. Odłączenie sieci: baner, ostatnie dane, automatyczny powrót.
3. `gh auth logout`: stan „not logged in” i jedno powiadomienie `error`; po `gh auth login` „Retry” działa.
4. Powiadomienie: kliknięcie otwiera PR, „Open checks” i „Mute PR” działają.
5. Restart plasmashell nie powtarza powiadomień.
6. Nowy typ zdarzenia jest widoczny w ustawieniach powiadomień KDE i nie gra tam własnego dźwięku.
7. „Test” dla każdego zdarzenia w profilu „My PRs” daje dokładnie ustawione kanały; zmiana komórki działa od razu.
8. Odsłuch wszystkich wbudowanych dźwięków i kilku z motywu `ocean`; głośność z suwaka.
9. „Nie przeszkadzać”: brak popupów i dźwięków, mrugnięcie zgodne z `blinkInDnd`.
10. Mruganie przy wyłączonych animacjach Plasmy (statyczna obwódka).

## 3. Ryzyka

| Ryzyko | Skutek | Ograniczenie |
|---|---|---|
| Zmiany API Plasmy (np. wygaszenie Plasma5Support) | widget się nie ładuje albo nie dostaje tokenu | `executable` w jednym pliku; plan B: token z KWallet przez `kwallet-query` albo ze zmiennej środowiskowej |
| Błąd w plasmoidzie obciąża plasmashell | przycięty albo zawieszony panel | asynchroniczne XHR, małe partie, brak ciężkich obliczeń w wątku interfejsu, limity danych |
| `ISSUE_ADVANCED` zmieni zachowanie | filtry z `OR` przestaną działać | kompilator może rozbić `OR` najwyższego poziomu na kilka wyszukiwań `ISSUE` i połączyć wyniki |
| Wolne pola i timeouty GitHuba | długie cykle | partie, połowienie, `mergeStateStatus` rzadko |
| Opóźnienie indeksu wyszukiwarki | nowy PR widać po kilku minutach; PR „znika” z wyników | stan z `nodes(ids)`, trzy cykle tolerancji |
| Szum powiadomień | wyłączenie powiadomień w ogóle | macierz kanałów per zdarzenie, filtr botów, łączenie, jeden dźwięk na cykl, wyciszanie PR |
| QtMultimedia w plasmashell (stabilność, latencja, zajęcie urządzenia audio) | brak dźwięku albo przycięcia panelu | obiekty dźwięku tworzone raz; plan B `pw-play` w osobnym procesie |
| Dźwięki widgetu grają mimo „nie przeszkadzać” | przeszkadzanie w trakcie spotkań | odczyt `Server.inhibited` i `notificationSoundsInhibited`; test w liście kontrolnej |
| Token w pamięci plasmashell | dostęp innego procesu tego samego użytkownika | ten sam poziom co token `gh` w `hosts.yml`; brak zapisu i logowania |
| Ciche błędy logiki zdarzeń | przegapione powiadomienie | testy sekwencji, Diagnostyka, w dzienniku typ zdarzenia i numer PR |

## 4. Otwarte pytania

Żadne z nich nie blokuje M0 i M1, bo każde ma przyjętą wartość domyślną.

| # | Pytanie | Przyjęte domyślnie |
|---|---|---|
| 1 | Czy repo w organizacji używają merge queue? | obsługa w M3, `queueRemoved` we wzorcu Own PRs |
| 2 | Czy reguły wymagają aktualnej gałęzi i czy GitHub zgłasza `BEHIND` tylko wtedy? | `behind` podnosi poziom do `action` tylko przy znanym stanie; bez powiadomienia |
| 3 | Które boty i konta techniczne komentują PR (np. analiza jakości, Jenkins)? | filtr typu `Bot`, pusta lista `ignoredAuthors`; uzupełnić po tygodniu używania |
| 4 | Czy `ciPassed` przy każdym pushu nie będzie za głośne? | we wzorcu Own PRs tylko chwilowy popup, bez dźwięku i mrugnięcia; do zmiany w profilu |
| 5 | Czy drafty liczyć do licznika? | nie |
| 6 | Czy projekt ma być repozytorium git, a jeśli tak, z jakim zdalnym repo? | lokalne `git init` przy M0, bez zdalnego |
| 7 | Nazwa | PR Radar (robocza) |
| 8 | Czy instalować `plasma-sdk` (`plasmoidviewer`)? | nie; wystarcza `plasmawindowed` |
| 9 | Stan początkowy powiadomień przy pierwszym uruchomieniu: profile z wzorców czy pusta macierz („od zera” dosłownie)? | profile z wzorców (Own PRs, Others: basic); „Clear all” daje pustą macierz jednym kliknięciem |
| 10 | Czy wygenerowane dźwięki brzmią dobrze? | ocena po odsłuchu próbek w M0; parametry w `gen-sounds.mjs` łatwo zmienić |
