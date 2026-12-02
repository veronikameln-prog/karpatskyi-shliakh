# Карпатський шлях

Туристична платформа «Мандруй Україною» з фокусом на Українські Карпати.

Сайт допомагає новачкові спланувати похід:
- надихнутися атмосферною головною сторінкою;
- обрати маршрут у каталозі;
- порахувати бюджет у конструкторі походу.

Підсумкова самостійна робота з дисципліни «Технології веб-розробки та дизайну» (НУ «Львівська політехніка»), тема №5.

> Статус: у розробці. Посилання на розгорнутий сайт з'явиться після публікації.

## Сторінки

Дизайн — макети у Figma (8 сторінок), зверстані на Tailwind.

| Сторінка | Що на ній |
|---|---|
| `index.html` | Герой, висотна шкала «від долини до вершини» (GSAP), регіони, популярні маршрути з data.json, відгуки |
| `routes.html` | Каталог: пошук, фільтри (регіон, складність, тривалість), сортування, «Показати ще», стан в адресі |
| `route.html?id=…` | Сторінка маршруту: цифри, як дістатися, схема, сезон, фото, поради, перехід у конструктор |
| `regions.html` | 5 масивів Карпат із фактами й маршрутами регіону |
| `planner.html` | Конструктор походу: бюджет, попередження, підбір маршрутів, заявка на похід, збереження в акаунт (з необов'язковою назвою) і за посиланням |
| `tips.html` | Поради новачкам: чек-лист (localStorage, друк у PDF), безпека, FAQ |
| `about.html` | Про проєкт, контакти, форма з RegEx-валідацією |
| `account.html` | Мій акаунт: вхід і реєстрація (email + пароль), «Забули пароль?» (лист із посиланням `#reset=…`), профіль, «Мої походи» (відкрити в конструкторі, перейменувати, видалити), «Мої відгуки» зі статусом перевірки (змінити, поки не опубліковано, або видалити), налаштування (ім'я, пароль, видалення акаунта) |
| `404.html` | Сторінка «стежка загубилася» |

## Технології

- **HTML5** — семантична розмітка.
- **Tailwind CSS 3** — збирається через CLI; тема «день / ніч» через `dark:` і CSS-змінні.
- **JavaScript** — ES-модулі, без фреймворків.
- **GSAP + ScrollTrigger** (CDN) — висотна шкала й поява героя на головній. Поява блоків під час прокрутки на всіх сторінках — вбудований IntersectionObserver, без бібліотек.
- **Leaflet** (CDN) — топографічні карти на сторінках регіонів і маршруту (OpenTopoMap).
- **data.json + fetch / async-await** — регіони, маршрути й відгуки.
- **Бекенд** — окремий репозиторій `karpatskyi-shliakh-api` (Node.js, Express, PostgreSQL, Prisma): каталог,
  відгуки з премодерацією й рейтингом, форма зв'язку, розрахунок конструктора, збережені плани за коротким посиланням.
  Працює на Render: https://karpatskyi-shliakh-api.onrender.com/api/health. Клієнт — `src/js/api.js`.
  Якщо API недоступний або ще «прокидається», каталог береться з `data/data.json`.
- **Адмінка** — `admin.html` (не індексується): модерація відгуків, заявки на похід, повідомлення з форми й список акаунтів з пошуком.
  Акаунт можна заблокувати чи розблокувати (заблокований не може увійти, його сесії одразу завершуються) і видалити —
  у два натискання, без системного діалогу; походи видаляються, відгуки й заявки лишаються без прив'язки.
  Вхід паролем адміністратора або демо-вхід (лише перегляд, контакти приховано, кнопки дій вимкнені).
- **Акаунти** — `account.html` + `src/js/session.js`: токен на 30 днів у localStorage, у шапці «Увійти» або ім'я.
  Прострочений чи недійсний вхід сервер відхиляє (`401`), і сторінка просить увійти знову.
  «Забули пароль?» (`src/js/password-reset.js`): `account.html#forgot` — форма email (відповідь однакова, є акаунт чи ні),
  `account.html#reset=<токен>` з листа — новий пароль; після нього людина одразу в акаунті, а токен прибирається з адреси
  (`history.replaceState`). Листи надсилає API через Resend; поки пошту там не налаштовано, форма показує, що відновлення недоступне.
- **ШІ-ілюстрації** — макети сторінок і частину фото згенеровано в ChatGPT за промптами (`docs/05-image-prompts.md`).

### Фото регіонів

Справжні фото з Wikimedia Commons, обрізані до 4:3 (1200×900). Ліцензії вимагають зазначити автора й ліцензію:

| Файл | Що на фото | Автор | Ліцензія |
| --- | --- | --- | --- |
| `region-chornohora.jpg` | [Говерла та Чорногора](https://commons.wikimedia.org/wiki/File:%D0%93%D0%BE%D0%B2%D0%B5%D1%80%D0%BB%D0%B0_%D1%82%D0%B0_%D0%A7%D0%BE%D1%80%D0%BD%D0%BE%D0%B3%D0%BE%D1%80%D0%B0.jpg) | Nata Mostova | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `region-gorgany.jpg` | [Горгани, кам'яні розсипи](https://commons.wikimedia.org/wiki/File:Gorgany_IF-1.JPG) | Сергій Криниця (Haidamac) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| `region-svydovets.jpg` | [Озеро Ворожеське, Свидовець](https://commons.wikimedia.org/wiki/File:%D0%9E%D0%B7%D0%B5%D1%80%D0%BE_%D0%92%D0%BE%D1%80%D0%BE%D0%B6%D0%B5%D1%81%D1%8C%D0%BA%D0%B5_%D1%82%D0%B0_%D1%81%D0%BD%D1%96%D0%B6%D0%BD%D0%B8%D0%BA%D0%B8.jpg) | Nata Mostova | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `region-borzhava.jpg` | [Полонина Боржава](https://commons.wikimedia.org/wiki/File:Polonina_Borzhava_(Ukraine).jpg) | Stanislav Dusík | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `region-beskydy.jpg` | [Сколівські Бескиди, вид з Парашки](https://commons.wikimedia.org/wiki/File:%D0%A1%D0%BA%D0%BE%D0%BB%D1%96%D0%B2%D1%81%D1%8C%D0%BA%D1%96_%D0%91%D0%B5%D1%81%D0%BA%D0%B8%D0%B4%D0%B8,_%D0%B2%D0%B8%D0%B4_%D0%B7_%D0%9F%D0%B0%D1%80%D0%B0%D1%88%D0%BA%D0%B8.jpg) | Misha Reme | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |

### Фото блоку «Як це працює»

Теж з Wikimedia Commons, обрізані до 16:9 (1600×900):

| Файл | Що на фото | Автор | Ліцензія |
| --- | --- | --- | --- |
| `how-regions.jpg` | [Чорногорський хребет, панорама](https://commons.wikimedia.org/wiki/File:%D0%A7%D0%BE%D1%80%D0%BD%D0%BE%D0%B3%D0%BE%D1%80%D1%81%D1%8C%D0%BA%D0%B8%D0%B9_%D1%85%D1%80%D0%B5%D0%B1%D0%B5%D1%82._%D0%9A%D0%B0%D1%80%D0%BF%D0%B0%D1%82%D0%B8._%D0%9F%D0%B0%D0%BD%D0%BE%D1%80%D0%B0%D0%BC%D0%B0.jpg) | Zysko serhii | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `how-group.jpg` | [Сходження на Говерлу](https://commons.wikimedia.org/wiki/File:%D0%92%D0%BE%D1%81%D1%85%D0%BE%D0%B6%D0%B4%D0%B5%D0%BD%D0%B8%D0%B5_%D0%BD%D0%B0_%D0%93%D0%BE%D0%B2%D0%B5%D1%80%D0%BB%D1%83_(30.09.2021).jpg) | Половко Сергей Николаевич | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `how-camp.jpg` | [Ранок під Піп Іваном](https://commons.wikimedia.org/wiki/File:%D0%A0%D0%B0%D0%BD%D0%BE%D0%BA_%D0%BF%D1%96%D0%B4_%D0%B3.%D0%9F%D1%96%D0%BF-%D0%86%D0%B2%D0%B0%D0%BD.jpg) | Zysko serhii | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |

### Фото маршрутів

Теж з Wikimedia Commons, обрізані до 16:9 (1280×720):

| Файл | Що на фото | Автор | Ліцензія |
| --- | --- | --- | --- |
| `route-hoverla.jpg` | [Говерла з Козьмещика](https://commons.wikimedia.org/wiki/File:%D0%93%D0%BE%D0%B2%D0%B5%D1%80%D0%BB%D0%B0_%D0%B7_%D0%9A%D1%83%D0%B7%D1%8C%D0%BC%D0%B5%D1%89%D0%B8%D0%BA%D0%B0.jpg) | АСивуля | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| `route-synevyr.jpg` | [Ранкові промені на Синевирі](https://commons.wikimedia.org/wiki/File:%D0%A0%D0%B0%D0%BD%D0%BA%D0%BE%D0%B2%D1%96_%D0%BF%D1%80%D0%BE%D0%BC%D0%B5%D0%BD%D1%96_%D0%BD%D0%B0_%D0%A1%D0%B8%D0%BD%D0%B5%D0%B2%D0%B8%D1%80%D1%96.jpg) | Misha Reme | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `route-pip-ivan.jpg` | [Обсерваторія «Білий слон» на Попі Івані](https://commons.wikimedia.org/wiki/File:%D0%A1%D1%82%D0%B0%D1%80%D0%B0_%D0%BE%D0%B1%D1%81%D0%B5%D1%80%D0%B2%D0%B0%D1%82%D0%BE%D1%80%D1%96%D1%8F_%D0%91%D1%96%D0%BB%D0%B8%D0%B9_%D1%81%D0%BB%D0%BE%D0%BD_%D0%BD%D0%B0_%D0%B3%D0%BE%D1%80%D1%96_%D0%9F%D1%96%D0%BF_%D0%86%D0%B2%D0%B0%D0%BD_%D0%A7%D0%BE%D1%80%D0%BD%D0%BE%D0%B3%D0%BE%D1%80%D1%81%D1%8C%D0%BA%D0%B8%D0%B9.jpg) | Khoroshkov | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |

## Запуск локально

Потрібен Node.js 18+.

```bash
npm install
npm run build       # зібрати сторінки (src/pages → *.html) і css/main.css
npm run dev         # збірка + сайт на http://localhost:5173
npm run watch:css   # перезбирати під час розробки
npm test            # автотести конструктора і форми
npm run test:e2e    # наскрізні тести в браузері (потрібен запущений API)
```

Відгуки, форма й збереження планів працюють, коли поруч запущено API (`npm run dev` у репозиторії
`karpatskyi-shliakh-api`, порт 3001). Без нього сайт теж відкривається: каталог береться з `data/data.json`,
а форми показують, що сервіс недоступний.

### Наскрізні тести (Playwright)

Справжній Chrome проходить сайт так, як людина: усі сторінки без помилок JavaScript, пошук у каталозі,
конструктор і план за посиланням, повний шлях акаунта (реєстрація → похід з назвою в «Мої походи» → перейменування → зміна імені й пароля →
вхід → відгук: змінити й видалити → видалення акаунта), «Забули пароль?» і демо-адмінку.
Відповіді API на відновлення пароля в тестах підставляються (`page.route`), тож справжні листи не надсилаються. Тести йдуть проти справжнього API, тож спершу в репозиторії API:
`npm run db:up` і `npm run dev`, потім тут `npm run test:e2e`. Тестовий акаунт (`…@example.test`) наприкінці
видаляється. API дозволяє 5 реєстрацій на годину з однієї адреси — частіше запускати не вийде.
Крок з відгуком локально пропускається: новий відгук надіслав би сповіщення в Telegram. Щоб увімкнути його, запусти API
без Telegram (порожні `TELEGRAM_BOT_TOKEN` і `TELEGRAM_CHAT_ID`) і тести з `E2E_REVIEWS=1`; у CI він іде завжди.

У CI окреме завдання піднімає PostgreSQL, збирає й запускає API з `main` його репозиторію і проганяє ті самі тести;
якщо щось упало — звіт зі скриншотами лежить в артефакті `playwright-report`.

## Структура

```
├── *.html                  зібрані сторінки (не редагувати вручну)
├── src/pages/              вміст сторінок
├── src/partials/           спільні <head>, шапка, футер, логотип
├── scripts/build-html.mjs  збирач сторінок
├── css/main.css            зібраний Tailwind
├── src/input.css           дизайн-токени і компоненти
├── src/js/                 site, theme, menu, data, api, home, routes, route, reviews, regions, planner(-calc), tips, form
├── data/data.json          5 регіонів, 12 маршрутів, відгуки
├── tests/                  автотести логіки конструктора і форми (npm test)
├── e2e/                    наскрізні тести в браузері (npm run test:e2e, playwright.config.js)
├── assets/img/             логотип, фото з макетів, OG-зображення
└── docs/                   бриф, техопис, промпт-паспорт, дизайн, промпти зображень
```

## Документація

- [Дослідницький бриф](docs/01-brief.md)
- [Технічний опис](docs/02-tech-spec.md)
- [Промпт-паспорт](docs/03-prompt-log.md)
- [Дизайн](docs/04-design.md)
- [Промпти для ШІ-зображень](docs/05-image-prompts.md)

Ціни в конструкторі демонстраційні. Бронювання й оплата не здійснюються.
