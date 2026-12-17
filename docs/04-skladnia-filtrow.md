# 04. Składnia filtrów

## 1. Założenia

1. **Nadzbiór wyszukiwarki GitHuba.** Zapytanie, które działa na github.com/pulls, działa też tutaj z tym samym znaczeniem. Wyjątki są wymienione w sekcji 11.
2. **Dwie części.** Kompilator dzieli zapytanie na część serwerową (wysyłaną do GitHuba jako wyszukiwanie `ISSUE_ADVANCED`) i część lokalną (sprawdzaną na świeżo pobranych danych PR). Stan CI, konfliktu, recenzji i wątków zawsze sprawdzamy lokalnie, bo indeks wyszukiwarki się spóźnia i liczy inaczej ([03, sekcja 7](03-architektura.md#7-pomiary-2026-12-03-24-moje-otwarte-pr)).
3. **Jawność.** Podgląd pokazuje dokładnie, co idzie do GitHuba i jakie warunki są sprawdzane lokalnie. Nie ma ukrytych reguł: każdy kwalifikator jest opisany w tym dokumencie.
4. **Bezpieczeństwo kosztu.** Zapytanie musi mieć zakres (autor, repo, organizacja itd.), a liczba wyników jest ograniczona.

## 2. Na szybko

```text
mine                                      moje otwarte PR
author:alice,bob org:acme                 PR Alice lub Boba w organizacji
mine repo:acme/*-front                    moje PR we frontach (wzorzec)
reviewer:alice,bob org:acme               PR, w których Alice lub Bob są recenzentami
mine title:/ACME-4\d{4}/                  moje PR z kluczem zadania w tytule
mine (ci:failing OR conflict:yes)         moje PR, które coś blokuje
review-requested:@me -is:draft            czeka na moją recenzję
involves:@me -author:@me idle:>2d         cudze PR z moim udziałem, bez ruchu od 2 dni
$fronty -author:@me                       PR innych osób w repo z aliasu
```

## 3. Gramatyka

```ebnf
query      = [ or_expr ] ;
or_expr    = and_expr , { "OR" , and_expr } ;
and_expr   = unary , { [ "AND" ] , unary } ;
unary      = ( "-" | "NOT" ) , unary | primary ;
primary    = "(" , or_expr , ")" | qualifier | alias_ref | text ;
qualifier  = key , ":" , value , { "," , value } ;
key        = lower , { lower | digit | "-" } ;
value      = quoted | regex | compare | range | atom ;
compare    = ( ">=" | "<=" | ">" | "<" ) , scalar ;
range      = scalar , ".." , scalar ;
scalar     = number | duration | date | reldate ;
duration   = number , ( "m" | "h" | "d" | "w" ) ;
reldate    = "-" , duration ;
date       = YYYY "-" MM "-" DD [ "T" hh ":" mm [ ":" ss ] [ "Z" ] ] ;
quoted     = '"' , { znak - '"' | '\"' } , '"' ;
regex      = "/" , { znak - "/" | "\/" } , "/" , [ "i" ] ;
atom       = { znak - spacja - "," - "(" - ")" - '"' }- ;    (* @me, $alias, wzorce glob *)
alias_ref  = "$" , nazwa ;
text       = quoted | atom ;                                 (* "mine" to makro, reszta to tekst *)
```

Reguły leksykalne:
- Spacja rozdziela elementy. Kolejne elementy bez operatora łączy AND.
- `OR`, `AND`, `NOT` działają tylko pisane wielkimi literami (tak jak w GitHubie). Małymi literami są zwykłym tekstem i dają ostrzeżenie `W-LOWERCASE-OP`.
- `-` musi przylegać do elementu (`-label:wip`, `-(…)`). Samotny `-` to błąd składni.
- Priorytet operatorów: negacja, potem AND, potem OR.
- W `title:` i `branch:` regex zaczyna się i kończy `/`, a jedyną dozwoloną flagą jest `i`.

## 4. Wartości

| Rodzaj | Przykład | Gdzie |
|---|---|---|
| Słowo | `alice`, `master` | wszędzie |
| Cytat | `"needs review"` | wszędzie; spacje w wartości |
| Lista (OR) | `alice,bob` | każdy kwalifikator; z `-` oznacza „żadne z” |
| `@me` | `author:@me` | kwalifikatory z loginem; lokalnie oznacza login z `viewer` |
| Wzorzec glob | `acme/*-front`, `feat/*`, `*ACME-*` | `repo`, `branch`, `title` |
| Regex | `/ACME-\d+/i` | `title`, `branch` |
| Porównanie | `>2`, `>=2`, `<5`, `3`, `1..4` | liczby i czasy |
| Czas | `30m`, `12h`, `3d`, `2w` | `age`, `idle` |
| Data | `2026-11-01`, `2026-11-01T08:00Z` | `created`, `updated`, `closed`, `merged` |
| Data względna | `-7d` (np. `updated:>=-7d`) | jak wyżej; przeliczana na datę UTC przy każdym odpytaniu |
| Alias | `$zespol` | sekcja 8 |

## 5. Kwalifikatory

Klasy:
- **S (serwer):** sprawdza tylko GitHub.
- **B (oba):** GitHub i lokalnie z tym samym znaczeniem.
- **L (lokalnie):** tylko lokalnie na pobranych danych.

### 5.1 Kwalifikatory GitHuba (bez zmian)

| Kwalifikator | Przykład | Klasa | Lokalnie z pola |
|---|---|---|---|
| `author` | `author:alice`, `author:@me` | B (`author:app/…`: S) | `author.login` |
| `user`, `org` | `org:acme` | B | właściciel z `repository.nameWithOwner` |
| `repo` (dokładne `owner/nazwa`) | `repo:acme/billing-service` | B | `repository.nameWithOwner` |
| `label` | `label:"needs review"` | B | `labels` |
| `base`, `head` | `base:master` | B | `baseRefName`, `headRefName` |
| `is` | `open`, `closed`, `merged`, `unmerged`, `draft` | B | `state`, `isDraft` |
| `draft` | `draft:false` | B | `isDraft` |
| `created`, `updated`, `closed`, `merged` | `updated:>=-7d` | B | `createdAt`, `updatedAt`, `closedAt`, `mergedAt` |
| `assignee`, `mentions`, `commenter`, `involves` | `involves:@me` | S | |
| `review-requested`, `team-review-requested`, `reviewed-by` | `review-requested:@me` | S | |
| `milestone`, `project`, `linked`, `language` | | S | |
| `no` | `no:label`, `no:assignee` | S | |
| `comments`, `interactions`, `reactions` | `comments:>10` | S | |
| `in` | `in:title rounding` | S | modyfikuje wyszukiwanie tekstu |
| `archived` | `archived:true` | S | domyślnie dodawane `archived:false` |
| tekst | `rounding`, `"rounding error"` | S | wyszukiwanie pełnotekstowe GitHuba |
| `sort` | | ignorowany | `W-SORT`, kolejność ustala widget |
| nieznany `klucz:wartość` | | S | przekazany bez zmian, `W-UNKNOWN-KEY` z podpowiedzią |

### 5.2 Rozszerzenia rozwijane do zapytania GitHuba

| Zapis | Rozwinięcie |
|---|---|
| `mine` | `author:@me` |
| `reviewer:X` | `(review-requested:X OR reviewed-by:X)` |
| `state:open` / `closed` / `merged` / `all` | `is:open` / `is:closed is:unmerged` / `is:merged` / brak warunku stanu |
| `klucz:a,b,c` | `(klucz:a OR klucz:b OR klucz:c)` |
| `-klucz:a,b,c` | `-klucz:a -klucz:b -klucz:c` |
| `repo:owner/wzorzec` (z `*` lub `?`) | `user:owner` po stronie serwera + lokalnie wzorzec na `nameWithOwner` |
| `repo:nazwa` (bez `/`) | z `defaultOwner`: `repo:<defaultOwner>/nazwa`; bez niego: lokalne porównanie nazwy repo i `W-NO-OWNER` |
| data względna `-7d` | data UTC, np. `2026-11-26T10:00:00Z` |
| `$alias` | sekcja 8 |

### 5.3 Kwalifikatory lokalne

| Kwalifikator | Wartości | Znaczenie |
|---|---|---|
| `ci` | `failing`, `pending`, `passing`, `none` | tylko wymagane checki ostatniego commita (`isRequired`): któryś nie przechodzi to failing, któryś w toku to pending, wszystkie przeszły to passing, brak wymaganych to none ([03, sekcja 5](03-architektura.md#5-cykl-odświeżania)). Nieudane checki opcjonalne nie dają `ci:failing` |
| `status` | `success`, `failure`, `pending` | alias `ci` (`passing`, `failing`, `pending`), też liczony z wymaganych checków |
| `conflict` | `yes`, `no`, `unknown` | `mergeable`: `CONFLICTING`, `MERGEABLE`, `UNKNOWN` |
| `review` | `approved`, `changes` (= `changes_requested`), `required`, `none` | według sekcji 9 |
| `approvals` | porównanie | liczba osób, których najnowsza recenzja to `APPROVED` |
| `approved-by` | login(y), `@me` | najnowsza recenzja danej osoby to `APPROVED` |
| `changes-by` | login(y), `@me` | najnowsza recenzja danej osoby to `CHANGES_REQUESTED` |
| `threads` | porównanie | liczba nierozwiązanych i aktualnych (nie *outdated*) wątków |
| `unanswered` | porównanie | ile z nich ma ostatni komentarz innej osoby niż ja (z pominięciem botów) |
| `ready` | `yes`, `no` | gotowy do merge według [05, sekcja 2](05-zdarzenia-i-powiadomienia.md#2-stany-pochodne) |
| `behind` | `yes`, `no` | `mergeStateStatus = BEHIND` (pole pobierane rzadziej, sekcja 7 w 03) |
| `queue` | `yes`, `no` | PR jest w merge queue |
| `title` | `tekst`, `"tekst"`, glob, `/regex/i`, lista | podciąg bez rozróżniania wielkości liter; wartość bez cudzysłowu z `*` lub `?` to glob na całym tytule (`title:*ACME-*`, `title:fix*`); albo regex na tytule |
| `branch` | glob, `/regex/` | `headRefName` |
| `repo` z wzorcem | glob | `nameWithOwner` |
| `age` | porównanie czasu | czas od `createdAt` |
| `idle` | porównanie czasu | czas od `updatedAt` |

## 6. Domyślne dodatki

Do części serwerowej zawsze dochodzi `is:pr archived:false`. Dochodzi też `is:open`, chyba że zapytanie zawiera `is:open|closed|merged|unmerged` albo `state:`.

## 7. Kompilacja

Kroki:

1. **Lekser i parser:** tekst → drzewo (AST). Błąd `E-SYNTAX` podaje pozycję i oczekiwany element.
2. **Aliasy:** rozwinięcie `$nazwa` (sekcja 8).
3. **Rozszerzenia:** `mine`, `reviewer`, `state`, listy, `repo` z wzorcem lub bez właściciela, `status`, daty względne (sekcja 5.2).
4. **Negacja do liści** (prawa De Morgana): `NOT (a OR b)` daje `-a -b`, a `NOT (a b)` daje `(-a OR -b)`. Potrzebne, bo GitHub nie zna operatora `NOT` ani negacji nawiasu (pomiar: `NOT is:draft` dało 0 wyników).
5. **Klasyfikacja liści:** S, B albo L (sekcja 5).
6. **Podział:** najwyższy poziom AND rozbijany jest na człony C1…Cn. Dla każdego członu:
   - brak liści L: człon idzie do GitHuba, a lokalnie przyjmujemy, że jest spełniony;
   - są liście L i jest liść S: błąd `E-MIX`;
   - są liście L i nie ma S: człon jest sprawdzany lokalnie w całości, a jego przybliżenie z góry `ov(Ci)` idzie do GitHuba, jeśli nie jest „prawdą”.
7. **Przybliżenie z góry** `ov`: liść B zostaje, liść L staje się „prawdą”; w AND „prawdy” znikają; OR z choćby jedną „prawdą” staje się „prawdą”. Dzięki temu GitHub zwraca nadzbiór, a lokalny filtr go zawęża.
8. **Domyślne dodatki** (sekcja 6).
9. **Zakres:** część serwerowa musi mieć na najwyższym poziomie pozytywny liść zakresu (`author`, `assignee`, `mentions`, `commenter`, `involves`, `review-requested`, `team-review-requested`, `reviewed-by`, `repo`, `user`, `org`) albo grupę OR, której każda gałąź taki liść zawiera. Inaczej `E-SCOPE`.
10. **Serializacja:** liście `klucz:wartość` (cytaty dla spacji), negacja `-klucz:wartość`, grupy w nawiasach z `OR`, spłaszczone zagnieżdżenia i usunięte duplikaty.

Wynik:

```js
{
  canonical: "author:@me repo:acme/*-front ci:failing",
  server: "is:pr is:open archived:false author:@me user:acme",
  local: /* AST członów lokalnych */,
  localText: "repo:acme/*-front ci:failing",
  needs: { details: true, mergeState: false },   // jakie pola musi mieć snapshot
  warnings: []
}
```

API modułu `core/dsl` (szkic): `lex(text)`, `parse(tokens)`, `expandAliases(ast, aliases)`, `desugar(ast, ctx)`, `toNnf(ast)`, `compile(text, ctx) → wynik`, `evaluate(local, snapshot, ctx) → boolean`. `ctx` zawiera `viewer`, `now`, `defaultOwner` i aliasy.

## 8. Aliasy

- Definiowane w ustawieniach jako para nazwa → tekst. Nazwa ma postać `[a-z][a-z0-9_-]*`.
- Samodzielne `$nazwa` jest parsowane jako wyrażenie i wstawiane w nawiasach.
- `klucz:$nazwa` traktuje tekst aliasu jako listę wartości rozdzieloną przecinkami.
- Alias może używać innych aliasów, do 5 poziomów. Cykl daje `E-ALIAS`.

Przykłady:

| Alias | Tekst | Użycie |
|---|---|---|
| `zespol` | `alice,bob,carol` | `author:$zespol`, `reviewer:$zespol` |
| `fronty` | `repo:acme/web-front,acme/admin-front,acme/mobile-front` | `$fronty -author:@me` |

## 9. Ewaluacja lokalna

- Porównania tekstu (loginy, repo, etykiety, gałęzie) nie rozróżniają wielkości liter. Glob: `*` to dowolny ciąg, `?` to jeden znak.
- Liście B sprawdzane lokalnie mają znaczenie jak w GitHubie, np. `label:x` jest spełnione, gdy PR ma etykietę o tej nazwie.
- `review`:
  - `approved`: `reviewDecision = APPROVED`, albo `reviewDecision` puste, co najmniej jedno najnowsze `APPROVED` i żadnego `CHANGES_REQUESTED`;
  - `changes`: `reviewDecision = CHANGES_REQUESTED`, albo `reviewDecision` puste i co najmniej jedno najnowsze `CHANGES_REQUESTED`;
  - `required`: `reviewDecision = REVIEW_REQUIRED`;
  - `none`: brak recenzji z opinią. `required` i `none` mogą być prawdziwe jednocześnie.
- `conflict:no` jest fałszywe przy `UNKNOWN`. Do tego stanu służy `conflict:unknown`.
- Każdy PR nowy w obserwacji dostaje szczegóły przed pierwszą ewaluacją, więc filtr lokalny nie działa na brakujących danych. Gdy `needs.mergeState` jest prawdą, PR z tej obserwacji trafiają do przeglądu `mergeStateStatus`.

## 10. Przykłady

Założenia: `defaultOwner = acme`, odpytanie 2026-12-03 10:00 UTC. `D` oznacza `is:pr is:open archived:false`.

| # | Zapytanie | Część serwerowa | Część lokalna | Uwagi |
|---|---|---|---|---|
| 1 | `mine` | `D author:@me` | brak | domyślna obserwacja |
| 2 | `author:alice,bob org:acme` | `D (author:alice OR author:bob) org:acme` | brak | |
| 3 | `mine repo:acme/*-front` | `D author:@me user:acme` | `repo:acme/*-front` | |
| 4 | `reviewer:alice,bob org:acme` | `D (review-requested:alice OR reviewed-by:alice OR review-requested:bob OR reviewed-by:bob) org:acme` | brak | |
| 5 | `mine title:/ACME-4\d{4}/` | `D author:@me` | `title:/ACME-4\d{4}/` | |
| 6 | `mine -label:wip ci:failing` | `D author:@me -label:wip` | `ci:failing` | |
| 7 | `(author:@me OR review-requested:@me) org:acme` | `D (author:@me OR review-requested:@me) org:acme` | brak | |
| 8 | `mine (ci:failing OR conflict:yes OR review:changes)` | `D author:@me` | `(ci:failing OR conflict:yes OR review:changes)` | |
| 9 | `org:acme (author:alice OR ci:failing)` | `D org:acme` | `(author:alice OR ci:failing)` | `W-BROAD`; `author` jest B, więc wolno go mieszać z L |
| 10 | `org:acme (reviewed-by:alice OR ci:failing)` | brak | brak | `E-MIX`: `reviewed-by` (S) i `ci` (L) w jednym OR |
| 11 | `mine -(label:wip OR is:draft)` | `D author:@me -label:wip -is:draft` | brak | De Morgan |
| 12 | `mine is:merged merged:>=-7d` | `is:pr archived:false author:@me is:merged merged:>=2026-11-26T10:00:00Z` | brak | bez domyślnego `is:open` |
| 13 | `$fronty -author:@me` | `D (repo:acme/web-front OR repo:acme/admin-front OR repo:acme/mobile-front) -author:@me` | brak | alias z sekcji 8 |
| 14 | `involves:@me -author:@me idle:>2d` | `D involves:@me -author:@me` | `idle:>2d` | |
| 15 | `review-requested:@me -is:draft` | `D review-requested:@me -is:draft` | brak | „do mojej recenzji” |
| 16 | `label:"needs review" repo:billing-service` | `D label:"needs review" repo:acme/billing-service` | brak | `defaultOwner` |
| 17 | `mine approved-by:alice,bob threads:0` | `D author:@me` | `approved-by:alice,bob threads:0` | |
| 18 | `ci:failing` | brak | brak | `E-SCOPE` |
| 19 | `author:@me OR ci:failing` | brak | brak | `E-SCOPE`: OR z liściem L daje „prawdę”, więc nie zostaje żaden zakres |
| 20 | `org:acme in:title "rounding error"` | `D org:acme in:title "rounding error"` | brak | tekst przekazany do GitHuba |

Ta tabela to jednocześnie zestaw testów wzorcowych dla `compile()`.

## 11. Różnice względem wyszukiwarki GitHuba

1. `review:` i `status:` są liczone lokalnie ze świeżego stanu, więc wynik może różnić się od github.com/pulls (zmierzone rozbieżności w [03, sekcja 7](03-architektura.md#7-pomiary-2026-12-03-24-moje-otwarte-pr)). `status:` w wyszukiwarce GitHuba patrzy na rollup wszystkich checków, a `status:` i `ci:` w widgecie tylko na wymagane, więc PR czerwony wyłącznie przez check opcjonalny GitHub uzna za `status:failure`, a widget nie.
2. `title:` nie istnieje w GitHubie i szuka podciągu, wzorca glob albo regexu. `in:title` działa jak w GitHubie, czyli po słowach.
3. `NOT` i `-( … )` działają dzięki przekształceniu De Morgana.
4. Domyślnie dochodzą `is:pr is:open archived:false`.
5. Listy po przecinku działają w każdym kwalifikatorze.
6. `sort:` jest ignorowane, a kolejność ustala widget.

## 12. Błędy i ostrzeżenia

| Kod | Kiedy | Skutek |
|---|---|---|
| `E-SYNTAX` | niedomknięty nawias, cytat lub regex; pusty `OR`; samotny `-` | obserwacja się nie zapisze |
| `E-VALUE` | zła wartość kwalifikatora lokalnego (`ci:red`), zły regex, czas lub data | jak wyżej |
| `E-REGEX` | regex lub glob w kwalifikatorze, który ich nie obsługuje (`author:/an.*/`) | jak wyżej |
| `E-ALIAS` | nieznany alias, cykl, ponad 5 poziomów | jak wyżej |
| `E-MIX` | liść S i liść L w jednym członie najwyższego poziomu | jak wyżej, z nazwami obu liści |
| `E-SCOPE` | część serwerowa bez zakresu | jak wyżej, z podpowiedzią `org:`/`author:` |
| `E-LOCAL` | filtr grupy (sekcja 14) zawiera kwalifikator sprawdzany tylko przez GitHub (klasa S) albo tekst | reguła grupy nie działa, błąd na stronie Groups |
| `W-UNKNOWN-KEY` | nieznany kwalifikator | przekazany do GitHuba; podpowiedź przy literówce (odległość edycyjna ≤ 2) |
| `W-BROAD` | zakres to tylko `org`/`user` | ostrzeżenie w podglądzie |
| `W-LIMIT` | `issueCount` > limit | ostrzeżenie w podglądzie i w nagłówku sekcji |
| `W-NO-OWNER` | `repo:nazwa` bez właściciela i bez `defaultOwner` | porównanie lokalne |
| `W-SORT` | `sort:` | ignorowane |
| `W-LOWERCASE-OP` | `or`, `and`, `not` małymi literami | traktowane jako tekst |

## 13. Podgląd w ustawieniach (F-41)

```text
Query:      mine repo:acme/*-front ci:failing
Canonical:  author:@me repo:acme/*-front ci:failing
GitHub:     is:pr is:open archived:false author:@me user:acme
Local:      repo:acme/*-front AND ci:failing
Results:    GitHub 23 → after local filters 2      [Test]
Warnings:   –
```

Walidacja (parser i kompilator) działa przy każdej zmianie tekstu. Przycisk „Test” uruchamia jedno wyszukiwanie i pobiera stan znalezionych PR, a potem pokazuje liczby i pięć pierwszych PR.

## 14. Filtry grup

Reguła grupy ([06, sekcja 2](06-ui.md#grupy)) ma filtr w tej samej składni, ale sprawdzany wyłącznie lokalnie na pobranych PR (`compileFilter(text, ctx)`):

- przechodzi przez te same kroki 1–4 (lekser, aliasy, rozszerzenia, negacja do liści); dozwolone są tylko liście B i L, więc `involves:`, `review-requested:` i tekst pełnotekstowy dają `E-LOCAL` z pozycją liścia;
- nie ma części serwerowej, zakresu (`E-SCOPE`) ani domyślnych dodatków; pusty filtr oznacza każdy PR;
- `@me` oznacza login z `viewer` w chwili budowy widoku, a daty względne liczą się od tej chwili.

Przykłady: `title:*ACME-*`, `repo:acme/*-front`, `author:alice,bob`, `label:backend -is:draft`, `$fronty`, `mine ci:failing`.
