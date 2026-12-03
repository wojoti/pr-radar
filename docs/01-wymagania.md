# 01. Wymagania

## 1. Kontekst

**Cel:** bez otwierania przeglądarki wiedzieć, który z moich PR wymaga działania (czerwone CI, konflikt, zgłoszone poprawki, nowe komentarze) albo jest gotowy do merge, i dostać powiadomienie w chwili zmiany.

Środowisko, na którym powstał projekt:

| Element | Wersja / stan |
|---|---|
| System | Linux, sesja Wayland |
| Plasma | 6.8 (plasma-workspace, plasma5support) |
| Qt / KDE Frameworks | Qt 6.12, KF 6.32 (Kirigami, KNotifications, KWallet) |
| Motyw | Sweet-Mars (ciemny z czerwonym akcentem) |
| GitHub CLI | `gh`, zalogowany na github.com, zakresy co najmniej `repo` i `read:org` |
| Runtime do testów logiki | Node 26 (`node --test`), Python 3.14 |
| Dźwięk | PipeWire (`pw-play`), `qt6-multimedia` z backendem FFmpeg, motywy dźwięków `ocean` i `freedesktop` |
| Skala | 24 moje otwarte PR (w tym 14 draftów), prawie wszystkie w jednej organizacji |

Inne plasmoidy w systemie są instalowane lokalnie (`~/.local/share/plasma/plasmoids/`), więc ten tryb instalacji jest już znany.

## 2. Priorytety

- **MUST**: bez tego narzędzie nie ma sensu (MVP albo etap filtrów, zgodnie z kolumną „Etap”).
- **SHOULD**: wyraźnie podnosi wartość; robimy, jeśli nie blokuje.
- **COULD**: miłe dodatki, jeśli zostanie czas.
- **WON'T**: świadomie poza zakresem.

Etapy (szczegóły w [07](07-plan-realizacji.md)): M1 to MVP „Moje PR”, M2 to filtry i wiele obserwacji, M3 to dopracowanie.

## 3. Wymagania funkcjonalne

### 3.1 Monitorowanie

| ID | Wymaganie | Priorytet | Etap |
|---|---|---|---|
| F-01 | Przy pierwszym uruchomieniu powstaje obserwacja „Moje PR”: `author:@me`, otwarte, wszystkie repo, razem z draftami. To zwykła obserwacja: można zmienić jej zapytanie, profil powiadomień i nazwę, wyłączyć ją albo usunąć. | MUST | M1 |
| F-02 | Dla każdego PR stan CI liczony tylko z wymaganych checków (`isRequired`): błąd CI jest wtedy, gdy nie przechodzi wymagany check. Nieudane checki opcjonalne nie dają błędu, zdarzenia, poziomu `action` ani wpisu w liczniku i nie blokują gotowości do merge; ich nazwy są tylko w podpowiedzi CI. PR bez wymaganych checków ma stan „brak”. Do tego liczba checków według stanu i nazwy nieudanych wymaganych. | MUST | M1 |
| F-03 | Stan konfliktu (`mergeable`). `UNKNOWN` pokazywany jako „liczy się”, nie jako zmiana. | MUST | M1 |
| F-04 | Stan recenzji: `reviewDecision`, liczba approve, kto zgłosił changes requested, kto jest jeszcze proszony o recenzję. | MUST | M1 |
| F-05 | Liczba nierozwiązanych, aktualnych wątków recenzji i informacja, czy ostatni komentarz w wątku jest mój. | MUST | M1 |
| F-06 | Wykrycie merge i zamknięcia: PR, który zniknął z wyników, jest sprawdzany po identyfikatorze, a nie po cichu usuwany. | MUST | M1 |
| F-07 | Aktualność gałęzi (`mergeStateStatus = BEHIND`) i blokada reguł (`BLOCKED`), pobierane rzadziej, bo to wolne pole. | SHOULD | M3 |
| F-08 | Stan merge queue (pozycja, wypadnięcie z kolejki). | COULD | M3 |
| F-09 | Odświeżanie adaptacyjne: 60 s, gdy coś jest w toku (CI pending, mergeable UNKNOWN, kolejka), inaczej 180 s. Do tego ręczne odświeżenie i odświeżenie po wybudzeniu z uśpienia. | MUST (wybudzenie: SHOULD) | M1 |
| F-10 | Sekcja „Zakończone” z moimi PR zmergowanymi lub zamkniętymi w ciągu ostatnich N godzin (domyślnie 24). | SHOULD | M1 |

### 3.2 Panel i popup

| ID | Wymaganie | Priorytet | Etap |
|---|---|---|---|
| F-20 | Ikona w panelu: kolor najgorszego poziomu uwagi i licznik PR, które wymagają mojej akcji (domyślnie bez draftów). Tooltip z podsumowaniem i czasem ostatniego odświeżenia. | MUST | M1 |
| F-21 | Popup z listą PR pogrupowaną według obserwacji. W każdym wierszu: repo, numer, tytuł, ikony CI, konfliktu, recenzji i wątków, wiek. Kliknięcie otwiera PR w przeglądarce. | MUST | M1 |
| F-22 | Sortowanie w grupie: wymaga akcji, czeka, gotowy, draft, a w obrębie poziomu od ostatnio zmienionych. Drafty w zwijanej podgrupie. | MUST | M1 |
| F-23 | Druga linia wiersza z powodami, gdy PR wymaga akcji (np. „CI: phpunit, psalm · konflikt z master”). | SHOULD | M1 |
| F-24 | Menu kontekstowe: otwórz PR, checki, pliki; kopiuj URL i nazwę gałęzi; wycisz PR; ukryj PR; odśwież PR. | SHOULD | M3 |
| F-25 | Szybki filtr tekstowy w popupie (lokalnie, po tytule, repo i gałęzi). | COULD | M3 |
| F-26 | Obsługa klawiatury (strzałki, Enter, Ctrl+F, F5, Esc). | COULD | M3 |
| F-27 | Możliwość umieszczenia w zasobniku systemowym zamiast osobnego widgetu: status „wymaga uwagi”, gdy licznik > 0. | COULD | M3 |

### 3.3 Powiadomienia

Model kanałów i profili jest opisany w [05, sekcje 5–7](05-zdarzenia-i-powiadomienia.md#5-kanały-powiadomień).

| ID | Wymaganie | Priorytet | Etap |
|---|---|---|---|
| F-30 | Zdarzenia z katalogu w [05, sekcja 4](05-zdarzenia-i-powiadomienia.md#4-katalog-zdarzeń) sygnalizowane trzema niezależnymi kanałami: **mrugnięcie** ikoną w panelu (`off`, `short`, `untilSeen`), **popup** KDE (`off`, `transient`, `persistent`) i **dźwięk** (brak albo wybrany dźwięk). | MUST | M1 |
| F-31 | Konfiguracja od zera: profil powiadomień to macierz zdarzenie × kanał, a każdą komórkę można zmienić, także dla obserwacji „Moje PR”. Nic nie jest zapisane na sztywno. | MUST | M1 |
| F-32 | Profile można tworzyć (pusty albo kopia), zmieniać im nazwę i usuwać. Każda obserwacja wskazuje jeden profil. Gotowe wzorce służą tylko do tworzenia profilu i do „Reset to template”. Jest też „Clear all”. | MUST | M1 (jeden profil), M2 (wiele) |
| F-33 | Zmiana profilu działa od następnego zdarzenia, bez restartu. Przycisk „Test” w edytorze uruchamia wszystkie trzy kanały danego zdarzenia na przykładowych danych. | MUST (Test: SHOULD) | M1 |
| F-34 | Popup KDE: kliknięcie otwiera PR, dodatkowe akcje zależą od zdarzenia („Open checks”, „Mute PR”). Pilność zawsze normalna, a o pokazaniu popupu decyduje profil. | MUST | M1 |
| F-35 | Mrugnięcie: pulsowanie ikony; `short` to dokładnie 2 pulsy, `untilSeen` trwa do otwarcia popupu albo kliknięcia powiadomienia danego PR. W zasobniku pulsuje sam zasobnik, bo widget zgłasza status „wymaga uwagi” wyłącznie na czas mrugnięcia; sama liczba PR do działania nie wywołuje pulsowania. Przy wyłączonych animacjach Plasmy zamiast animacji jest statyczne wyróżnienie. | MUST | M1 |
| F-36 | Wiersze PR z nowymi, jeszcze nieobejrzanymi zdarzeniami mają znacznik „nowe” do zamknięcia popupu. | SHOULD | M1 |
| F-37 | Biblioteka dźwięków: wbudowany zestaw generowany skryptem z repo (domyślny), dźwięki motywu systemowego (`ocean`, `freedesktop`), własny plik. Przy wyborze jest odsłuch. | MUST (wbudowane), SHOULD (motyw, plik) | M1 |
| F-38 | Głośność globalna, najwyżej jeden dźwięk na cykl i odstęp między dźwiękami co najmniej `soundMinGapSec`. | MUST | M1 |
| F-39 | „Nie przeszkadzać”: popupy wycisza system. Dźwięki widgetu milkną w trybie „nie przeszkadzać” i przy wyciszonych dźwiękach powiadomień KDE; oba zachowania (dźwięk, mrugnięcie w DND) można zmienić w ustawieniach. | MUST | M1 |
| F-70 | Pierwsze zobaczenie PR ustala stan bazowy bez sygnałów. | MUST | M1 |
| F-71 | Bez duplikatów: jedno zdarzenie daje jeden sygnał, także po restarcie plasmashell. | MUST | M1 |
| F-72 | Moje działania (komentarz, recenzja, merge) i komentarze botów (typ `Bot` oraz ignorowane loginy) nie dają zdarzeń. | MUST | M1 |
| F-73 | Łączenie: zdarzenia jednego PR z jednego cyklu dają jeden sygnał. Powyżej progu PR (domyślnie 5) wychodzi jeden sygnał zbiorczy. Przy kilku obserwacjach dla każdego kanału wygrywa najsilniejsza wartość. | MUST | M1 |
| F-74 | Po uruchomieniu z zapisanym stanem: jedno podsumowanie zmian z czasu nieobecności, domyślnie bez dźwięku. | SHOULD | M3 |
| F-75 | Wyciszenie pojedynczego PR wyłącza dla niego wszystkie kanały, a lista dalej go pokazuje. | SHOULD | M3 |
| F-76 | Własny `prradar.notifyrc` (zdarzenia z samym popupem, bez dźwięku), żeby historia i grupowanie w KDE działały per typ, a dźwięk nie grał podwójnie. | SHOULD | M1 |

### 3.4 Filtry (obserwacje)

| ID | Wymaganie | Priorytet | Etap |
|---|---|---|---|
| F-40 | Dodatkowe obserwacje definiowane zapytaniem w składni z [04](04-skladnia-filtrow.md): PR wskazanego autora, w wybranych repo albo we wszystkich, po tytule, z danymi recenzentami, po stanie CI lub recenzji. | MUST | M2 |
| F-41 | Walidacja na żywo i podgląd: postać kanoniczna, zapytanie wysyłane do GitHuba, filtry lokalne, liczba wyników przed i po filtrach lokalnych, ostrzeżenia. | MUST | M2 |
| F-42 | Aliasy użytkownika (`$zespol = alice,bob`, `$fronty = repo:…`). | SHOULD | M2 |
| F-43 | Domyślny właściciel dla `repo:nazwa` bez `owner/`. | SHOULD | M2 |
| F-44 | Limit wyników na obserwację (domyślnie 50, maks. 100) z ostrzeżeniem, gdy GitHub zwraca więcej. | MUST | M2 |
| F-45 | Obserwację można włączyć i wyłączyć, zmienić jej kolejność i wybrać, czy liczy się do licznika w panelu. | SHOULD | M2 |
| F-46 | Zdarzenie „nowy PR w obserwacji” (np. nowy PR osoby X albo nowa prośba o moją recenzję). | MUST | M2 |
| F-47 | Narzędzie wiersza poleceń `tools/prq.mjs` do sprawdzenia zapytania w terminalu (te same moduły co widget, dane przez `gh api graphql`). | COULD | M3 |

### 3.5 Logowanie i konfiguracja

| ID | Wymaganie | Priorytet | Etap |
|---|---|---|---|
| F-50 | Token z `gh auth token`, trzymany tylko w pamięci. Po odpowiedzi 401 pobierany ponownie raz, potem komunikat „zaloguj gh”. | MUST | M1 |
| F-51 | Ustawienia w standardowym oknie konfiguracji widgetu (Ogólne, Obserwacje, Aliasy, Powiadomienia, Diagnostyka). | MUST | M1 (Obserwacje, Aliasy: M2) |
| F-52 | Diagnostyka: zalogowany login, limit zapytań (pozostało, reset), ostatnie odświeżenie, ostatni błąd, przycisk „Wyczyść stan” z potwierdzeniem. | SHOULD | M3 |

## 4. Wymagania niefunkcjonalne

| ID | Wymaganie | Priorytet |
|---|---|---|
| N-01 | **Wygląd natywny:** kolory wyłącznie z `Kirigami.Theme`, kontrolki Plasma Components, ikony z motywu. Żadnych kolorów zapisanych na sztywno. Działa w ciemnym Sweet-Mars i w każdym innym motywie. Stan rozróżnia też kształt ikony, nie tylko kolor. | MUST |
| N-02 | **Koszt API:** w cyklu jedno wyszukiwanie na obserwację plus jedno zapytanie o stan na partię do 25 PR. Szczegóły tylko dla zmienionych PR. Razem poniżej 500 punktów GraphQL na godzinę (limit to 5000). | MUST |
| N-03 | **Płynność:** zapytania asynchroniczne; popup nie blokuje się w trakcie odświeżania; najwyżej 2 równoległe zapytania. | MUST |
| N-04 | **Odporność:** przy braku sieci zostają ostatnie dane z banerem „offline od HH:MM” i backoffem wykładniczym (1, 2, 4… do 15 min). 401 odświeża token. Przy limitach (403/429) czeka do `resetAt` albo `Retry-After`. Odpowiedź HTML lub timeout zmniejsza partię o połowę. | MUST |
| N-05 | **Dane i bezpieczeństwo:** jedyny serwer to `api.github.com`, linki otwierają się w przeglądarce. Brak telemetrii i usług zewnętrznych. Token nie trafia do logów, konfiguracji, powiadomień ani stanu. Stan lokalny (tytuły, gałęzie, loginy) zostaje na dysku. Dane testowe w repo są wyłącznie syntetyczne. | MUST |
| N-06 | **Audytowalność:** reguły zdarzeń, poziomów uwagi i filtrów są jawne, w jednym miejscu (`core/`), z testami. Żadnych ukrytych heurystyk; każda reguła opisana w [04](04-skladnia-filtrow.md) albo [05](05-zdarzenia-i-powiadomienia.md). | MUST |
| N-07 | **Testowalność:** logika w modułach ES (`.mjs`) bez zależności od QML, uruchamiana przez `node --test`. | MUST |
| N-08 | **Instalacja:** jeden skrypt (`install.sh`, `kpackagetool6`), bez roota, bez zależności poza `gh` i pakietami Plasmy już obecnymi w systemie. | MUST |
| N-09 | **Zależności:** zero bibliotek JS w czasie działania; w testach tylko wbudowany runner Node. | SHOULD |
| N-10 | **Logi:** `console.*` z prefiksem `[prradar]` do dziennika systemd. W logach tylko identyfikatory i numery PR, bez tytułów i tokenu. | SHOULD |
| N-11 | **Zgodność:** Plasma 6.8+ i Qt 6.12+, Wayland i X11. | MUST |
| N-12 | **Dźwięki:** wbudowane pliki krótkie (0,1–0,7 s), bez trzasków, z wyrównaną głośnością (szczyt −6 dBFS). Powstają deterministycznie ze skryptu w repo, więc nie ma kwestii licencji. Dźwięki motywu systemowego są odtwarzane ze ścieżki systemowej i nie trafiają do repo. | MUST |

## 5. Poza zakresem (WON'T)

- GitLab, Bitbucket, GitHub Enterprise (architektura tego nie blokuje: host API w jednym miejscu).
- Akcje na PR z widgetu (merge, approve, ponowne uruchomienie CI, odpowiadanie na komentarze). Widget otwiera właściwą stronę na GitHubie.
- Skrzynka powiadomień GitHuba (model Gitify): monitorujemy stan PR, nie wątki notyfikacji.
- Inne środowiska graficzne, Windows, macOS.
- Tłumaczenia interfejsu.
- Własne „godziny ciszy”: zastępuje je systemowe „nie przeszkadzać”.

## 6. Kryteria akceptacji MVP (M1)

1. Po instalacji i dodaniu widgetu do panelu, przy zalogowanym `gh`, w ciągu 10 s pojawia się lista moich otwartych PR. Liczba zgadza się z `gh search prs --author @me --state open`.
2. PR z czerwonym CI, z konfliktem albo z changes requested ma czerwony poziom, jest na górze listy i wchodzi do licznika w panelu (drafty nie wchodzą).
3. Gdy w moim PR CI zmieni się z pending na failure, w ciągu najwyżej 2 cykli (≤ 2 min) przychodzi dokładnie to, co ustawia profil dla `ciFailed`. Przy wzorcu „Own PRs”: ikona mruga do otwarcia popupu, popup trwały z nazwami nieudanych checków, dźwięk `ci-failed`. Kliknięcie popupu otwiera PR.
4. Approve, changes requested i nowy komentarz od innej osoby dają po jednym sygnale zgodnym z profilem. Mój komentarz nie daje żadnego.
5. Merge mojego PR daje sygnał „merged”, a PR trafia do sekcji „Zakończone”. Merge wykonany przeze mnie nie daje sygnału.
6. Restart plasmashell nie powtarza wysłanych już sygnałów.
7. Zmiana dowolnej komórki profilu „My PRs” (np. `comment`: popup off, dźwięk off, mrugnięcie short) działa od następnego zdarzenia bez restartu. Po „Clear all” żadne zdarzenie nie daje sygnału, a licznik i kolory dalej pokazują stan.
8. W trybie „nie przeszkadzać” nie ma popupów ani dźwięków, a mrugnięcie działa (ustawienia domyślne).
9. Kilka zdarzeń w jednym cyklu daje najwyżej jeden dźwięk.
10. Bez sieci widget pokazuje ostatnie dane i baner offline. Po powrocie sieci odświeża się sam.
11. Po `gh auth logout` widget pokazuje „brak logowania gh” z instrukcją, a nie pustą listę.
12. W motywie Sweet-Mars i w Breeze jasnym wszystkie elementy są czytelne, bez kolorów zapisanych na sztywno.
13. `node --test` przechodzi, a `qmllint` nie zgłasza błędów.

Kryteria dla filtrów (M2) to przykłady z [04, sekcja 10](04-skladnia-filtrow.md#10-przykłady): każdy kompiluje się dokładnie do podanego zapytania serwerowego i filtra lokalnego.
