# PR Radar: dokumentacja

Widget Plasma 6 w panelu KDE. Pilnuje moich pull requestów na GitHubie: stanu CI, konfliktów, recenzji (approve i changes requested) oraz nierozwiązanych wątków. O zmianach informuje trzema kanałami: mrugnięciem ikony w panelu, popupem KDE i dźwiękiem. Każdy kanał ustawia się osobno dla każdego zdarzenia, także dla moich PR. Dodatkowo można zdefiniować własne obserwacje (PR innej osoby, wybrane repo, tytuł, recenzenci) w składni, która rozszerza wyszukiwarkę GitHuba.

Dokumenty projektowe z etapu analizy, po polsku. Opis dla użytkowników jest w [README](../README.md) w katalogu głównym repozytorium.

## Decyzje

| Obszar | Decyzja | Dlaczego | Źródło |
|---|---|---|---|
| Forma | Własny plasmoid Plasma 6: interfejs w QML, logika w czystym JS (moduły `.mjs`) | Na Waylandzie tylko plasmoid otwiera natywny popup przy panelu. Kolory i ikony bierze z motywu, powiadomienia idą przez KDE. Aplikacje „tray” na Linuksie mają tylko menu albo okno bez pozycjonowania | użytkownik |
| Gotowe narzędzia (pr-buddy i inne) | Tylko jako inspiracja | Żadne nie łączy konfliktów, approve, changes requested, wątków, filtrów i natywnego KDE. Szczegóły w [02](02-analiza-rozwiazan.md) | użytkownik |
| Składnia filtrów | Nadzbiór składni wyszukiwarki GitHuba | Kwalifikatory GitHuba działają bez zmian. Dochodzą listy, wzorce repo, regex, stan CI i recenzji | użytkownik |
| Powiadomienia | Trzy niezależne kanały dla każdego zdarzenia (mrugnięcie, popup, dźwięk) w profilach edytowalnych od zera; każda obserwacja, także „Moje PR”, wskazuje profil | Pełna kontrola nad tym, co i jak sygnalizuje; nic zapisanego na sztywno | użytkownik |
| Dźwięki | Własny zestaw generowany skryptem z repo (domyślny), do tego dźwięki motywu systemowego i własne pliki | Brak licencji i zewnętrznych źródeł; krótkie i rozróżnialne dźwięki dla zdarzeń PR | użytkownik („wygeneruj albo skądś weź”), wybór źródła: propozycja |
| Odbiorcy | Tylko ja | Dokumentacja po polsku, interfejs po angielsku bez i18n, instalacja skryptem | użytkownik |
| Logowanie | Token z `gh auth token`, trzymany tylko w pamięci | `gh` jest już zalogowany i dopuszczony w organizacji. Nie trzeba nowej OAuth App ani PAT w konfiguracji | propozycja |
| API | GraphQL: wyszukiwanie `ISSUE_ADVANCED` (tylko identyfikatory) + `nodes(ids)` partiami | OR i nawiasy po stronie serwera, a świeże stany zamiast indeksu wyszukiwarki, który się spóźnia i liczy inaczej (pomiary w [03](03-architektura.md)) | propozycja |

## Dokumenty

1. [01-wymagania.md](01-wymagania.md): kontekst, wymagania funkcjonalne i niefunkcjonalne, zakres MVP, kryteria akceptacji.
2. [02-analiza-rozwiazan.md](02-analiza-rozwiazan.md): istniejące narzędzia (pr-buddy, KGitHub, forgewatch, gh-dash, Gitify), porównanie i decyzja.
3. [03-architektura.md](03-architektura.md): komponenty, cykl odświeżania, zapytania GraphQL, pomiary, logowanie, trwały stan, błędy, instalacja.
4. [04-skladnia-filtrow.md](04-skladnia-filtrow.md): specyfikacja składni filtrów (gramatyka, kwalifikatory, kompilacja, błędy, przykłady).
5. [05-zdarzenia-i-powiadomienia.md](05-zdarzenia-i-powiadomienia.md): model stanu PR, poziomy uwagi, katalog zdarzeń, kanały i profile powiadomień, dźwięki.
6. [06-ui.md](06-ui.md): ikona w panelu, popup, ustawienia, zgodność z motywem.
7. [07-plan-realizacji.md](07-plan-realizacji.md): etapy, testy, ryzyka, otwarte pytania z przyjętymi domyślnymi.

## Słownik

- **Changes requested** (to są „zgłoszone poprawki”): recenzja wysłana z opcją *Request changes*. W API recenzja ma stan `CHANGES_REQUESTED`, a decyzja dla całego PR to `reviewDecision = CHANGES_REQUESTED`.
- **Approve**: recenzja `APPROVED`. `reviewDecision = APPROVED` oznacza, że wymagane zatwierdzenia są spełnione.
- **Review required**: `reviewDecision = REVIEW_REQUIRED`. Reguły repo wymagają recenzji, a zatwierdzenia jeszcze nie ma. `reviewDecision = null` oznacza repo bez wymaganych recenzji.
- **Wątek recenzji** (*review thread*, w UI GitHuba *conversation*): komentarz do linii kodu razem z odpowiedziami. Może być rozwiązany (*resolved*) albo nieaktualny (*outdated*, kod się zmienił).
- **Mergeable**: `MERGEABLE`, `CONFLICTING` (konflikt) albo `UNKNOWN` (GitHub jeszcze liczy; pierwsze zapytanie uruchamia obliczenie w tle).
- **mergeStateStatus**: szczegółowa gotowość do merge: `CLEAN`, `BLOCKED` (reguły blokują), `BEHIND` (gałąź nieaktualna względem bazy), `DIRTY` (konflikt), `UNSTABLE` (czerwone nieobowiązkowe checki), `HAS_HOOKS`, `UNKNOWN`.
- **statusCheckRollup**: zbiorczy stan CI ostatniego commita: `SUCCESS`, `FAILURE`, `ERROR`, `PENDING`, `EXPECTED`, a brak wartości oznacza PR bez CI. Składa się z *check runs* (GitHub Actions, aplikacje) i *status contexts* (starsze API statusów, np. Jenkins).
- **Merge queue**: kolejka merge w GitHubie. PR może z niej wypaść, np. po czerwonym CI w kolejce.
- **Obserwacja (watch)**: nazwany filtr: zapytanie, profil powiadomień i ustawienia widoku. Przy pierwszym uruchomieniu powstaje „Moje PR”, zwykła obserwacja do edycji.
- **Kanał powiadomienia**: sposób sygnalizacji zdarzenia: mrugnięcie ikoną w panelu, popup KDE albo dźwięk.
- **Profil powiadomień**: nazwana macierz zdarzenie × kanał. Każda obserwacja wskazuje jeden profil, a każdą komórkę można zmienić.
- **Poziom uwagi**: stan PR z mojego punktu widzenia: wymaga akcji, czeka, gotowy, draft.
