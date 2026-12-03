# 02. Istniejące rozwiązania i decyzja

Przegląd z 2026-12-03. pr-buddy przejrzany w kodzie (wersja 0.4.3), pozostałe narzędzia na podstawie README i opisów.

## 1. Przegląd

### coder/pr-buddy

[github.com/coder/pr-buddy](https://github.com/coder/pr-buddy): aplikacja w zasobniku dla macOS, Linuksa i Windows. Tauri v2 (backend w Rust, panel w Svelte 5), licencja MIT, aktywna (ostatnie zmiany 2026-11). Paczki AppImage, deb i rpm.

Co robi (według kodu `src-tauri/src/*.rs`):
- **Zapytania:** jedno zapytanie GraphQL z dwoma wyszukiwaniami typu `ISSUE`: `is:pr author:@me updated:>=<14 dni>` (pierwsze 50, także zamknięte i zmergowane) oraz `is:pr review-requested:@me state:open` (pierwsze 30). Bez stronicowania.
- **Pola:** `statusCheckRollup.state`, `reviewDecision`, `mergeStateStatus`, `mergeQueueEntry`, etykiety, autor. Nie pobiera `mergeable`, wątków recenzji ani pojedynczych recenzji.
- **Powiadomienia:** tylko cztery zdarzenia: checks failed, checks passed, merged, removed from merge queue. Nie ma zdarzeń dla konfliktu, approve, changes requested ani komentarzy. Poprzedni stan trzyma tylko w pamięci, więc po restarcie nie porównuje.
- **Odświeżanie:** adaptacyjne, co 30 s przy pending lub kolejce, inaczej co 120 s.
- **Linux:** ikona przez `libayatana-appindicator`, a lewy klik pokazuje natywne menu zasobnika (`show_menu_on_left_click`). Panel Svelte to osobne okno webview. Powiadomienia przez `notify-rust` z akcją „Open PR”.
- **Logowanie:** OAuth Device Flow aplikacji OAuth (`GITHUB_CLIENT_ID`), token w Stronghold. Organizacja, która ogranicza dostęp aplikacji OAuth, musi taką aplikację zatwierdzić (ustawień organizacji nie sprawdzono).
- **Filtry:** tylko lista ukrytych repo.

Co warto przejąć: adaptacyjny interwał, grupowanie w sekcje (kolejka, czerwone CI, czeka na recenzję, zatwierdzone, draft, zmergowane), akcję „Otwórz PR” w powiadomieniu, brak powiadomień o cudzych PR domyślnie.

### KGitHub (omarluq/kgithub)

[github.com/omarluq/kgithub](https://github.com/omarluq/kgithub): plasmoid Plasma 6 (QML), MIT, ostatnie zmiany 2026-06. Ogólna przeglądarka GitHuba: profil, repo, issues, PR, gwiazdki, wyszukiwarka z prefiksami `repo:`, `issue:`, `pr:`. Token PAT wpisuje się w ustawieniach widgetu. Według README nie pokazuje stanu CI, konfliktów ani recenzji i nie powiadamia o zmianach.

Co warto przejąć: strukturę pakietu i stron konfiguracji plasmoidu Plasma 6.

### forgewatch (dvoraj75/forgewatch)

[github.com/dvoraj75/forgewatch](https://github.com/dvoraj75/forgewatch): demon w Pythonie jako usługa systemd użytkownika, ikona w zasobniku z popupem GTK, interfejs D-Bus, obsługa GitHub Enterprise. Monitoruje PR przypisane do mnie i z prośbą o moją recenzję (perspektywa recenzenta), a nie stan moich PR. Mały projekt, ostatnie zmiany 2026-03.

Co warto przejąć: backoff, obsługę limitów API, konfigurowalny adres API.

### gh-dash (dlvhdr/gh-dash)

Rozszerzenie `gh` z interfejsem w terminalu (TUI). Sekcje PR definiuje się zapytaniami wyszukiwarki GitHuba w pliku YAML i widać w nich stan CI i recenzji. Nie ma powiadomień ani ikony w panelu.

Co warto przejąć: model „sekcja = zapytanie wyszukiwarki”. To bezpośrednia inspiracja dla obserwacji w PR Radar.

### Gitify

Klient skrzynki powiadomień GitHuba (Electron, zasobnik, wiele systemów). Pokazuje to, co GitHub sam wysyła jako notyfikacje (prośby o recenzję, komentarze, wzmianki), ale nie modeluje stanu PR (konflikty, zbiorczy stan CI). To inny problem niż nasz.

### Inne

- **Zren/plasma-applet-githubissues:** plasmoid dla Plasma 5, issues i PR jednego repo. Według dyskusji na discuss.kde.org od lat nieutrzymywany.
- **GitHub PR Status:** rozszerzenie GNOME Shell ze stanem CI otwartych PR w górnym panelu. Nie dla KDE, ale pokazuje, że ten pomysł ma sens.
- Gotowego plasmoidu Plasma 6, który łączy CI, konflikty i recenzje moich PR, w wyszukiwaniu nie znaleziono.

## 2. Porównanie z wymaganiami

| Wymaganie | pr-buddy | KGitHub | forgewatch | gh-dash | Gitify | Własny plasmoid |
|---|---|---|---|---|---|---|
| Moje PR jako główny widok | tak | częściowo | nie (recenzent) | tak | nie | tak |
| Stan CI | tak | nie | nie | tak | nie | tak |
| Konflikty | tylko w danych | nie | nie | nie sprawdzono | nie | tak + powiadomienie |
| Approve / changes requested | tylko `reviewDecision` | nie | nie | tak | pośrednio | tak + powiadomienie, kto |
| Nierozwiązane wątki | nie | nie | nie | nie sprawdzono | pośrednio | tak |
| Powiadomienia o zmianie stanu | 4 zdarzenia | nie | nowe PR | nie | notyfikacje GitHuba | pełny katalog |
| Własne filtry | ukryte repo | prosta wyszukiwarka | nie | zapytania GitHuba | nie | nadzbiór składni GitHuba |
| Natywny popup przy panelu (Wayland) | nie (menu + webview) | tak | nie (GTK) | nie (terminal) | nie | tak |
| Kolory z motywu KDE | nie | tak | nie | nie | nie | tak |
| Logowanie bez nowej aplikacji OAuth lub PAT | nie | nie (PAT) | nie (PAT) | tak (`gh`) | nie | tak (`gh`) |

## 3. Decyzja (ADR-001): własny plasmoid Plasma 6

**Status:** przyjęta (decyzja użytkownika, 2026-12-03).

**Kontekst:** potrzebne są natywny widget w panelu KDE na Waylandzie, pełny obraz stanu moich PR, powiadomienia o zmianach i filtry. Żadne narzędzie nie łączy tych elementów.

**Rozważone opcje:**

| Opcja | Zalety | Wady |
|---|---|---|
| **A. Własny plasmoid: QML + czysty JS + `gh`** (wybrana) | Natywny popup i motyw; powiadomienia KDE z akcjami i ustawieniami per zdarzenie; jeden pakiet bez demona; logowanie przez istniejący `gh` | Tylko KDE; logika w JS wewnątrz plasmashell; trzeba śledzić zmiany API Plasmy |
| B. Fork pr-buddy | Gotowy szkielet, wiele systemów, paczki | Rust + Svelte + Tauri; na Linuksie menu zasobnika albo okno webview bez pozycjonowania przy panelu; wymiana logowania; utrzymywanie forka |
| C. Plasmoid + demon (Python lub Node) przez D-Bus | Monitoring działa bez panelu; CLI; logika łatwa do testowania | Dwa komponenty, IPC, usługa systemd; więcej pracy przy tej samej wartości dla jednego użytkownika |

**Konsekwencje:**
- Logika (filtry, model stanu, zdarzenia) siedzi w modułach `core/*.mjs` bez zależności od QML. Testuje się ją w Node, a w razie potrzeby można z niej później zbudować demon lub CLI (droga do opcji C bez przepisywania).
- Plasma5Support (`executable`) służy tylko do jednego wywołania `gh auth token`, więc ewentualna wymiana tego mechanizmu dotyka jednego pliku.
- Dalsze decyzje techniczne (API, logowanie, stan) są w [03](03-architektura.md).

## Źródła

- [coder/pr-buddy](https://github.com/coder/pr-buddy) (kod v0.4.3: `github.rs`, `poller.rs`, `notifications.rs`, `settings.rs`, `lib.rs`)
- [omarluq/kgithub](https://github.com/omarluq/kgithub)
- [dvoraj75/forgewatch](https://github.com/dvoraj75/forgewatch)
- [KDE widget for github notifications (discuss.kde.org)](https://discuss.kde.org/t/kde-widget-for-github-notifications/32851)
- [GitHub Issues widget w KDE Store](https://store.kde.org/p/1271237)
