# QUICKSTART

## Встановлення на новій машині

### Варіант 1: через pi install (пакет)

```bash
pi install git:github.com/navik677/pi-workspace
```

Встановить усі розширення, prompt templates та тему. AGENTS.md та обгортки
(`pi-sessions`, `piq`) — див. варіант 2.

### Варіант 2: через install.sh (symlink'и, правки миттєво діють)

```bash
git clone git@github.com:navik677/pi-workspace.git ~/gits/pi-workspace
cd ~/gits/pi-workspace
./install.sh
```

Підключить:
- `~/.pi/agent/extensions/{my-commands,ask-user,session-stats,popup-enforcer,memory}`
- `~/.pi/agent/prompts`, `~/.pi/agent/themes`
- `~/.pi/agent/AGENTS.md` (popup-workflow правила)
- `~/.local/bin/{pi-sessions,piq}`

Потім `/reload` у pi (або перезапуск).

## Що з'являється

- **Popup-workflow**: питання до тебе — через popup з варіантами
  (інструменти `question`/`confirm`/`input` + enforcer, який генерує
  смислові варіанти через модель)
- **33 slash-команди**: `/btw` `/sessions` `/status` `/note` `/summary`
  `/todo` `/todos` `/commit` `/disk` `/review` `/pr` `/clean` `/mymodel` `/find` `/alias`
  `/pcopy` `/replay` `/git` `/deps` `/translate` `/format` `/bookmark`
  `/watch` `/export-md` `/history-search` `/doctor` `/snapshot`
  `/context` `/preset` `/report` `/worktree` `/ship` `/branches`
- **Prompt templates**: `/explain` `/fixci` `/refactor` `/test` `/commitmsg`
- **Шорткати**: alt+1..4 → status/context/git/todos
- **Тема**: `/settings` → theme → `ember`

## Перевірка

```bash
./tests/load.sh          # завантаження всіх розширень + JSON + евристика
node tests/heuristic.test.mjs
```

## Публікація в pi.dev gallery (опційно)

Пакет уже має keyword `pi-package`. Для gallery потрібен npm-акаунт:

```bash
npm login
npm publish --access public   # у корені репо
```

## Щоденні команди-фаворити

```
/ship          # commit + push
/context       # скільки контексту лишилось
/report 7      # що робив тиждень
/history-search <текст>   # знайти в минулих сесіях
/remember <факт>          # запам'ятати між сесіями
/preset save fast # швидка модель для простих задач
```