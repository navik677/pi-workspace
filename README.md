# pi-commands

Кастомні slash-команди та обгортки для [pi](https://github.com/earendil-works/pi) (AI coding agent).

## Команди (slash-команди в TUI pi)

| Команда | Опис |
|---|---|
| `/btw <питання>` | Побічне питання — доставляється як steer, модель відповідає стисло без змін файлів |
| `/sessions [n]` | Інтерактивний список останніх сесій (дата, cwd, к-сть повідомлень) |
| `/status` | Модель, thinking level, cwd, використання контексту, стан |
| `/note <текст>` | Зберегти нотатку в сесії (рендериться у TUI) |
| `/summary` | Попросити модель підсумувати розмову |
| `/todo <текст>` | Додати задачу в сесію |
| `/todos` | Показати список задач |
| `/commit <msg>` | `git add -A && git commit -m <msg>` |
| `/disk [шлях]` | Розмір папки (`du -sh`) |

## Обгортки (термінал)

| Скрипт | Опис |
|---|---|
| `pi-sessions [n]` | Список останніх сесій без запуску TUI |
| `piq "питання"` | Швидкий запит до pi без TUI (`--print --no-session -nt`) |

## Встановлення

```bash
git clone <this-repo> ~/gits/pi-commands
cd ~/gits/pi-commands

# Розширення: symlink у авто-discovery папку pi (або копіюйте файл)
ln -s "$PWD/extensions/my-commands" ~/.pi/agent/extensions/my-commands

# Обгортки у PATH
ln -s "$PWD/bin/pi-sessions" "$PWD/bin/piq" ~/.local/bin/
```

Після встановлення або змін: `/reload` у pi (або перезапуск).

## Структура

```
extensions/my-commands/index.ts   # розширення pi (реєструє slash-команди)
bin/pi-sessions                   # список сесій (python3, без pi)
bin/piq                           # швидкий non-interactive запит
```

## Додавання команди

Відредагуйте `extensions/my-commands/index.ts`, додайте `pi.registerCommand("name", {...})`,
потім `/reload` у pi. Документація: `docs/extensions.md` у репозиторії pi.