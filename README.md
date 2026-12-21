# pi-workspace

Повний workspace для [pi](https://github.com/earendil-works/pi): інтерактивні
запитання через popup, slash-команди та термінал-обгортки. Все версіоноване в
репо і підключається symlink'ами — правки в репо одразу діють у pi.

## Workflow: питання через popup

Глобальний `AGENTS.md` (симлінк в `~/.pi/agent/AGENTS.md`) встановлює правило:
коли агенту потрібне рішення користувача — він **не пише питання текстом**, а
викликає один із інструментів:

| Інструмент | Коли | Що бачить користувач |
|---|---|---|
| `question` | є 2–5 варіантів рішення | popup: ↑↓ вибір, Enter, або "Type something." |
| `confirm` | так/ні, деструктивні дії | діалог Confirm/Cancel |
| `input` | вільна відповідь | поле вводу |

Якщо popup скасовано — агент не повторює питання, а діє за замовчуванням і
казе про припущення. У не-TUI режимах інструменти повертають текст, тож
агент питання не втрачає.

### Popup Enforcer (гарантія)

`extensions/popup-enforcer` — три механізми, що гарантують popup навіть попри
інструкцію:

1. **Системний промпт** (`before_agent_start`) — жорстка інструкція в кожен
   запит: "питання тільки через popup-інструменти".
2. **Детектор** (`message_end`) — якщо модель поставила питання текстом і не
   викликала popup — **генерує через модель саме питання + 2-5 смислових
   варіантів** (JSON-промпт, фолбек — евристика) і показує popup.
3. **Інтерцептор** (`input`) — якщо користувач сам пише питання — пропонує
   перетворити в popup-сценарій зі смисловими варіантами.

Приклад popup від детектора:
```
Which database should I choose?
> PostgreSQL — Relational data, ACID transactions
  MySQL — Classic web stack
  MongoDB — Flexible schema, document storage
  SQLite — Lightweight, embedded, no server
  ✏️ Ввести своє
```

Тести: `node tests/heuristic.test.mjs` (10/10) та `./tests/load.sh` (завантаження всіх
розширень ізольовано + JSON-валідність + евристика).

## Slash-команди (розширення `my-commands`)

| Команда | Опис |
|---|---|
| `/btw <питання>` | Побічне питання (steer, стисло, без змін файлів) |
| `/sessions [n]` | Список останніх сесій з вибором |
| `/status` | Модель, thinking, cwd, контекст, стан |
| `/note <текст>` | Нотатка в сесії |
| `/summary` | Підсумок розмови від моделі |
| `/todo <текст>` / `/todos` | Задачі сесії |
| `/commit <msg>` | git add -A && git commit |
| `/disk [шлях]` | Розмір папки (du -sh) |
| `/review [шлях]` | Code-review змін/файла через модель (steer) |
| `/pr [title]` | Git-флоу: diff → опис → push гілки |
| `/clean` | Прибрати кеші/логи/артефакти (з confirm) |
| `/model [p/id]` | Перемкнути модель сесії (без аргументів — список) |
| `/copy` | Скопіювати останню відповідь моделі в буфер |
| `/replay` | Пере-запустити останній запит користувача |
| `/git` | Короткий git-стан (гілка, status, коміти) |
| `/deps [npm\|pip]` | Аудит залежностей (npm audit / pip-audit) |
| `/translate [мова]` | Перекласти останню відповідь моделі |
| `/format <шлях>` | Відформатувати код (prettier/ruff/gofmt) |
| `/bookmark [нотатка]` | Закладка на поточну позицію; `list` — перегляд з переходом |
| `/watch [start\|stop\|сек]` | Віджет-монітор системи (load/RAM/диск) над редактором |
| `/export-md [шлях]` | Експорт сесії в Markdown |
| `/history-search <запит>` | Пошук по всіх сесіях зі снаппетами збігів |
| `/doctor` | Діагностика: конфіг, розширення, моделі, зовнішні інструменти, диск |
| `/snapshot [msg]` | Бекап поточної сесії у git-репо `~/gits/pi-snapshots` |
| `/context` | Візуальний бар використання контексту (✅/⚠️/❗ + порада /compact) |
| `/remember <текст>` | Постійна пам'ять між сесіями (інжектиться в системний промпт) |
| `/memories` / `/forget <№>` | Список / видалення фактів пам'яті |
| `/preset [save\|apply\|del]` | Швидкі комбінації модель+thinking (зберігаються у `~/.pi/agent/presets.json`) |
| `/report [днів]` | Звіт по сесіях: кількість, повідомлення, активні дні, розбивка по проєктах |
| `/worktree [гілка]` | Git worktree для паралельної роботи (нова гілка або існуюча) |
| `/ship [msg]` | Commit + push однією командою (з confirm, авто-message з diff) |
| `/branches [clean]` | Список гілок з позначкою merged / чистка merged гілок |

### Шорткати

| Клавіша | Дія |
|---|---|
| `alt+1` | /status |
| `alt+2` | /context |
| `alt+3` | /git |
| `alt+4` | /todos |

### Теми (`themes/`)

- **`ember`** — тепла палітра (базується на dark, amber/teal акценти).
  Активуй: `/settings` → theme → `ember`.

### Prompt templates (`prompts/`)

| Команда | Опис |
|---|---|
| `/explain <файл>` | Пояснити код простою мовою |
| `/fixci [помилка]` | Знайти і виправити причину падіння CI/тестів |
| `/refactor [шлях]` | Відрефакторити без зміни поведінки |
| `/test [модуль]` | Написати тести |
| `/commitmsg [detailed\|short]` | Згенерувати commit message |

## Термінал-обгортки

| Скрипт | Опис |
|---|---|
| `pi-sessions [n]` | Список сесій без запуску TUI |
| `piq "питання"` | Швидкий запит без TUI |

## Встановлення

```bash
git clone <this-repo> ~/gits/pi-workspace
cd ~/gits/pi-workspace
./install.sh        # ідемпотентні symlink'и в ~/.pi/agent та ~/.local/bin
```

Потім `/reload` у pi (або перезапуск).

## Структура

```
AGENTS.md                     # глобальні правила поведінки (popup-workflow)
install.sh                    # підключення до pi
prompts/                      # prompt templates (/explain /fixci /refactor /test /commitmsg)
themes/                      # теми TUI (ember)
extensions/ask-user/index.ts  # інструменти question / confirm / input
extensions/my-commands/...    # slash-команди
extensions/session-stats/...  # статус-лінія: turns, токени, вартість
extensions/popup-enforcer/... # гарантія popup: системний промпт + детектор + інтерцептор
extensions/memory/...     # постійна пам'ять між сесіями (/remember, /memories, /forget)
bin/pi-sessions, bin/piq      # обгортки
tests/                        # heuristic.test.mjs (евристика) + load.sh (CI: завантаження розширень)
```

## Додавання команди/інструмента

1. Правка у `extensions/.../index.ts` (`pi.registerCommand` / `pi.registerTool`)
2. `/reload` у pi
3. Коміт у репо — symlink'и все роблять самі