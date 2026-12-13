# Venice RP Setup Bot

Bot Discord, który jedną komendą usuwa wszystkie kanały i role na serwerze i buduje od zera strukturę **Venice Roleplay | Civilian Sector**: role, kategorie, kanały, uprawnienia i wiadomości startowe (FAQ, ogłoszenie, PrimeCAD).

Wszystko (nazwy, kolory, role urzędów, kanały, treści wiadomości) siedzi w pliku `config.json`, więc zmieniasz tekst, a nie kod.

## 1. Utwórz aplikację bota

1. Wejdź na https://discord.com/developers/applications i kliknij **New Application**.
2. Zakładka **Bot**: kliknij **Reset Token** i skopiuj token. Nikomu go nie pokazuj i nie wklejaj do czatów ani na GitHuba.
3. Intenty (Privileged Gateway Intents) zostają **wyłączone**, bot ich nie potrzebuje.
4. Zakładka **OAuth2 > URL Generator**:
   - Scopes: `bot` i `applications.commands`
   - Bot Permissions: `Administrator`
5. Otwórz wygenerowany link i dodaj bota na swój serwer.

## 2. Ustaw rolę bota

Rola bota musi być **jak najwyżej** na liście ról (tuż pod właścicielem). Bot nie usunie ról, które są nad nim.
Role innych botów (np. od ticketów) i role boostów Discord oznacza jako zarządzane, bot ich nie rusza.

## 3. Uruchomienie

Lokalnie:

```
npm install
cp .env.example .env
# w pliku .env wpisz DISCORD_TOKEN
npm run check
npm start
```

`npm run check` sprawdza `config.json` bez łączenia z Discordem i wypisuje całe drzewo ról i kanałów.

Na bot-hosting.net:

1. Wrzuć pliki projektu (albo podepnij repo z GitHuba).
2. Plik startowy: `index.js`.
3. Dodaj zmienną środowiskową `DISCORD_TOKEN` (albo wgraj plik `.env`).
4. Uruchom bota.

## 4. Użycie

Komendy działają tylko dla **właściciela serwera**:

- `/setup-server preview` pokazuje, co zostanie usunięte i utworzone, i dołącza plik z pełnym planem. Niczego nie zmienia.
- `/setup-server run` pyta o potwierdzenie przyciskiem (60 sekund), potem:
  1. usuwa kanały,
  2. usuwa role,
  3. tworzy role,
  4. tworzy kategorie i kanały z uprawnieniami,
  5. wysyła wiadomości startowe,
  6. kończy (w tym Community) i wysyła raport do `bot-commands`.

Kanał, z którego odpaliłeś komendę, jest usuwany na samym końcu (po 20 sekundach). Raport dostajesz też w DM, jeśli masz je włączone.

Zalecenie: najpierw `preview`, dopiero potem `run`.

## 5. Co jest w `config.json`

- `style`: format nazw kategorii (`▸ {name} ◂`), prefiks kanałów (`│`, ustaw `""` żeby wyłączyć), kolor przewodni.
- `roles`: staff (tylko Civilian Sector Supervisor), techniczne (Developer, Bot), urzędy (każdy ma swój kolor, tag i listę rang), firmy, Citizen.
- `categories`: kategorie i kanały. Każdy kanał ma `preset`:
  - `info`: wszyscy widzą, nikt nie pisze,
  - `chat`: piszą cywile, urzędy i firmy,
  - `readonly`: widzą cywile, urzędy i firmy, piszą tylko `writers` (`county`, `city`, `gov`, `business`),
  - `gov`: tylko urzędy hrabstwa i miasta,
  - `staff`: tylko staff i techniczne.
- `messages`: wiadomości wysyłane do kanału (`text` albo `embed`). `{#nazwa-kanalu}` zamienia się w prawdziwą wzmiankę kanału.

Nazwy ról urzędów to `tag | ranga`, np. `DMV | DMV Manager`. Żeby dodać urząd, skopiuj jeden blok z `offices` i zmień `key`, `name`, `tag`, `color`, `ranks`.

## 6. Po setupie

- Rola **Citizen** jest tworzona przez bota, ale nadaje ją inny bot. Ustaw go tak, żeby nadawał rolę o nazwie `Citizen`.
- Panel ticketów trzeba ustawić od nowa w kanale `open-a-ticket` (ID kanałów się zmieniły).
- Kanał `rules` jest pusty. Wpisz tam swój regulamin.
- Treść `prime-cad-guide` jest ogólna, uzupełnij ją o prawdziwe linki i kroki.

## Bezpieczeństwo

- Komenda działa wyłącznie dla właściciela serwera i wymaga kliknięcia potwierdzenia.
- Token trzymaj tylko w `.env` lub w zmiennych środowiskowych hostingu. Plik `.env` jest w `.gitignore`.
