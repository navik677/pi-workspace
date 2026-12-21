# Changelog

## [0.11.0] - 2026-12-21

- `/find <текст>` — повнотекстовий пошук по історії всіх сесій зі снапітами
- `/alias ім'я=команда` — власні постійні slash-аліаси (авто-реєстрація на старте)
- session-stats: disk-guard — ⚠️ у footer при >90% зайнятого диска + одноразове попередження
- `/snapshot` — архівує сесію у .tar.gz
- `/sessions` — фікс: показував 0 сесій (зайвий рівень вкладеності)
- `/model` → `/mymodel`, `/copy` → `/pcopy` (без конфлікту з вбудованими)
- `/pcopy` — фікс: текст нарешті потрапляє в буфер обміну

## [0.10.0] - 2026-12-21

- Субагенти: scout/planner/reviewer/worker + workflow-промпти (/implement тощо)
- Popup-еталон: змістовні варіанти замість generic Так/Ні/Пропустити
- session-stats: фікс крашу в не-TUI режимах (`ctx.hasUI`)

## [0.9.0] - 2026-12-21

- `/ship [msg]` — commit + push однією командою (confirm, авто-message)
- `/branches [clean]` — список гілок з позначкою merged / чистка merged

## [0.8.0] - 2026-12-21

- `/worktree [гілка]` — git worktree для паралельної роботи
- session-stats: лічильник відкритих задач 📋 у footer (з `.pi-todos.json`)

## [0.7.0] - 2026-12-21

- `/report [днів]` — звіт по сесіях (кількість, повідомлення, активні дні, проєкти)
- Шорткати: alt+1 /status, alt+2 /context, alt+3 /git, alt+4 /todos
- CI-тест `tests/load.sh`: ізольоване завантаження всіх розширень + JSON-валідність

## [0.6.0] - 2026-12-21

- `/preset` — швидкі комбінації модель+thinking (save/apply/del/list)
- Тема `ember` — тепла паліatra для TUI (`themes/ember.json`)
- install.sh підключає themes/ разом з prompts/

## [0.5.0] - 2026-12-21

- `/context` — візуальний бар використання контексту з порогами 60%/85%
- Розширення `memory`: `/remember`, `/memories`, `/forget` — постійна пам'ять
  між сесіями (`~/.pi/agent/memory/MEMORY.md`), інжекція в системний промпт

## [0.4.0] - 2026-12-21

- `/todo` — повний CRUD з файловим зберіганням (`.pi-todos.json`): add/done/rm/clear/list
- Popup-enforcer: детектор генерує через модель **саме питання + смислові варіанти**
  (фолбек — евристика); popup тепер працює і в RPC-режимі
- Prompt templates: `/explain`, `/fixci`, `/refactor`, `/test`, `/commitmsg`
- Пакетний маніфест тепер включає `prompts/*.md`

## [0.3.0] - 2026-12-21

- `/history-search` — пошук по всіх сесіях зі снаппетами
- `/doctor` — діагностика конфігурації pi
- `/snapshot` — git-бекап сесій у `~/gits/pi-snapshots`
- `/bookmark` — закладки з переходом через tree-навігацію
- `/watch` — віджет-монітор системи (load/RAM/диск)
- `/export-md` — експорт сесії в Markdown
- Пакетний маніфест для `pi install`

## [0.2.0] - 2026-12-21

- Popup-workflow: інструменти `question`/`confirm`/`input` + `popup-enforcer`
- Slash-команди: /btw /sessions /status /note /summary /todo /todos /commit /disk
  /review /pr /clean /model /copy /replay /git /deps /translate /format
- Віджет session-stats (токени/вартість у footer)
- Обгортки `pi-sessions`, `piq`, `install.sh`
- Глобальний AGENTS.md із правилами popup-workflow
- Тести евристики (10/10)