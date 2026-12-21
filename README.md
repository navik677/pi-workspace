# pi-workspace

Повноцінний workspace для [pi](https://github.com/earendil-works/pi) — AI coding agent:
інтерактивні popup-питання, 33 slash-команди, prompt templates, тема TUI,
шорткати та термінал-обгортки. Усе версіоноване в репо і підключається
symlink'ами — правки в репо одразу діють у pi.

```
pi-workspace/
├── AGENTS.md                     # глобальні правила поведінки (popup-workflow)
├── QUICKSTART.md                 # швидке встановлення та перші кроки
├── GUIDE.md                      # детальний гайд по всіх командах
├── CHANGELOG.md
├── install.sh                    # ідемпотентні symlink'и в ~/.pi/agent
├── package.json                  # маніфест пакета (pi-package)
├── extensions/
│   ├── ask-user/                 # інструменти question / confirm / input
│   ├── my-commands/              # 33 slash-команди + шорткати
│   ├── session-stats/            # footer: токени, вартість, задачі
│   ├── popup-enforcer/           # гарантія popup: промпт + детектор + інтерцептор
│   └── memory/                   # постійна пам'ять між сесіями
├── prompts/                      # /explain /fixci /refactor /test /commitmsg
├── themes/ember.json             # тепла тема TUI
├── bin/
│   ├── pi-sessions               # список сесій без TUI
│   └── piq                       # швидкий запит без TUI
└── tests/
    ├── heuristic.test.mjs        # 10/10 — евристика детектора питань
    └── load.sh                   # CI: завантаження всіх розширень
```

## Встановлення

**Докладно: [QUICKSTART.md](QUICKSTART.md)**

```bash
# Варіант 1: як пакет
pi install git:github.com/navik677/pi-workspace

# Варіант 2: symlink'и (правки в репо миттєво діють)
git clone git@github.com:navik677/pi-workspace.git ~/gits/pi-workspace
cd ~/gits/pi-workspace && ./install.sh
```

Потім `/reload` у pi (або перезапуск).

## Headline-фічі

### 1. Питання — тільки через popup 🪟

Коли агенту потрібне рішення, він **не пише питання текстом** — з'являється
popup з **самим питанням і смисловими варіантами** (генеруються через модель):

```
──────────────────────────────────────────────
 Which database should I choose?

> PostgreSQL — Relational data, ACID transactions
  MySQL — Classic web stack
  MongoDB — Flexible schema, document storage
  SQLite — Lightweight, embedded, no server
  ✏️ Ввести своє

 ↑↓ navigate • Enter to select • Esc to cancel
──────────────────────────────────────────────
```

Три рівні гарантії (деталі в [GUIDE.md](GUIDE.md#popup-workflow)):
1. **AGENTS.md** — правило поведінки
2. **Системний промпт** — інжектиться в кожен запит (popup-enforcer)
3. **Детектор** — якщо питання все ж виникло текстом, popup з'явиться
   автоматично

### 2. 33 slash-команди

| Група | Команди |
|---|---|
| **Питання/діалог** | `/btw` `/summary` `/replay` |
| **Сесії** | `/sessions` `/find` `/history-search` `/report` `/snapshot` `/export-md` `/bookmark` |
| **Стан** | `/status` `/context` `/git` `/doctor` `/watch` |
| **Git-флоу** | `/commit` `/ship` `/pr` `/branches` `/worktree` `/review` |
| **Задачі/нотатки** | `/todo` `/todos` `/note` `/remember` `/memories` `/forget` |
| **Моделі** | `/mymodel` `/preset` |
| **Утиліти** | `/disk` `/deps` `/translate` `/format` `/clean` `/pcopy` `/alias` |

Деталі по кожній: [GUIDE.md](GUIDE.md).

### 3. Prompt templates

| Команда | Опис |
|---|---|
| `/explain <файл>` | Пояснити код простою мовою |
| `/fixci [помилка]` | Знайти і виправити падіння CI/тестів |
| `/refactor [шлях]` | Відрефакторити без зміни поведінки |
| `/test [модуль]` | Написати тести |
| `/commitmsg` | Згенерувати commit message |

### 4. Шорткати

| Клавіша | Дія |
|---|---|
| `alt+1` | /status |
| `alt+2` | /context |
| `alt+3` | /git |
| `alt+4` | /todos |

### 5. Віджети

- **Footer** (session-stats): `● 5t ↑12.3k ↓4.5k $0.023 📋2` — turns,
  токени, вартість, open-задачі
- **Watch** (`/watch`): `📊 load=1.2 RAM=8.4/32G Диск=45%` над редактором

### 6. Пам'ять між сесіями

`/remember <факт>` зберігає у `~/.pi/agent/memory/MEMORY.md` і інжектить
у системний промпт **кожного запиту** — агент пам'ятає твої вподобання
навіть у нових сесіях.

### 7. Тема `ember`

Тепла палітра (amber/teal). Активація: `/settings` → theme → `ember`.

## Термінал-обгортки

| Скрипт | Опис |
|---|---|
| `pi-sessions [n]` | Список останніх сесій без запуску TUI |
| `piq "питання"` | Швидкий запит до pi без TUI (`--print --no-session`) |

## Тести

```bash
./tests/load.sh                # завантаження всіх розширень + JSON + евристика
node tests/heuristic.test.mjs  # евристика детектора питань (10 кейсів)
```

## Архітектура popup-workflow

```
Користувач ←─ popup з питанням і варіантами
                │
   ┌────────────┼────────────────┐
   ▼            ▼                ▼
question     confirm          input        ← інструменти (ask-user)
(вибір)      (так/ні)         (вільне поле)
   ▲            ▲                ▲
   └────────────┴────────────────┘
                │
  модель викликає їх за правилом з AGENTS.md + системного промпта
                │
        якщо питання все ж текстом:
   popup-enforcer детектить (message_end) →
   генерує смислові варіанти через модель → показує popup
```

## Розробка

1. Правка у `extensions/*/index.ts` (API: `pi.registerCommand`,
   `pi.registerTool`, `pi.on(event)`, `ctx.ui.*`, `pi.exec`)
2. `/reload` у pi
3. `./tests/load.sh` — перевірка
4. Коміт — symlink'и все підхоплять самі

Документація pi: `docs/extensions.md`, `docs/slash-commands.md`,
`docs/prompt-templates.md`, `docs/themes.md` у встановленому release.

## Ліцензія

MIT (якщо не зазначено інше).