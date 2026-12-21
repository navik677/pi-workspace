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
extensions/ask-user/index.ts  # інструменти question / confirm / input
extensions/my-commands/...    # slash-команди
extensions/session-stats/...  # статус-лінія: turns, токени, вартість
bin/pi-sessions, bin/piq      # обгортки
```

## Додавання команди/інструмента

1. Правка у `extensions/.../index.ts` (`pi.registerCommand` / `pi.registerTool`)
2. `/reload` у pi
3. Коміт у репо — symlink'и все роблять самі