# Freedom Platform — подробный handoff для Claude Code

> Снимок репозитория: 2026-11-27 (Asia/Baku)  
> Ветка: `main`  
> Последний коммит: `66a3859ae07441dad2af595b20ada26a275fb6bb` — `pixel and vipp masa sort`, 2026-11-22  
> Рабочее дерево на момент аудита: чистое.  
> Репозиторий: `https://github.com/faridguseinow/freedomplatform.git`

## 1. Назначение этого документа

Этот файл — стартовая точка для Claude Code (или другого инженерного агента), который продолжает разработку без потери контекста. Он описывает фактическое состояние кода, архитектуру, бизнес-правила, запуск, deployment, ограничения и известные риски.

Это **не** инструкция по переносу данных в новый Supabase-проект. Миграция production-данных и секретов требует отдельного плана, бэкапа и явного подтверждения владельца.

## 2. Что представляет собой проект

Freedom Platform — multi-tenant SaaS/POS для заведений с физическими местами и почасовой тарификацией: gaming/PlayStation-клубов, бильярдных, lounge/VIP-комнат, антикафе и похожих пространств.

Продукт объединяет три контура:

| Контур | Роль | Что делает |
| --- | --- | --- |
| Платформа | `platform_owner` | Ведёт организации, их администраторов, готовность и финансы платформы. |
| Организация | `organization_admin` | Настраивает каталог, места, сотрудников, склад, заказы, смены, долги, финансы и уведомления. |
| Операции | `employee` | Открывает/закрывает смену, работает с местами, сессиями, заказами и оплатами в ограниченном POS-интерфейсе. |

Полный цикл в текущем продукте: организация → сотрудники → рабочие места и каталог → смены → заказы/таймеры → склад → оплаты/долги → финансы → отчётные периоды → платежи платформе → аудит.

## 3. Технологии и границы ответственности

### Frontend

- React `19.2`, TypeScript `5.9`, Vite `7`.
- React Router `7` — browser SPA с route guards и ленивыми page-chunks.
- TanStack React Query `5` — серверное состояние, запросы и мутации.
- Supabase JS `2.86` — Auth, PostgREST/RPC, Storage.
- Tailwind CSS `4` + локальные стили в `src/styles/global.css`.
- React Hook Form + Zod — формы, где это нужно.
- `i18next` — русский, азербайджанский и частично английский интерфейс.
- Lucide React — иконки.
- PWA: manifest и service worker в `public/`.

### Backend

Supabase/PostgreSQL — единственный прикладной backend. Бизнес-правила критических операций расположены в SQL RPC-функциях, триггерах и RLS-политиках, а не в браузере. В репозитории нет отдельного Node/Express/Nest API.

Есть три Supabase Edge Functions (Deno):

- `supabase/functions/demo-login` — выдача/подготовка demo-доступа;
- `supabase/functions/process-notification-outbox` — доставка уведомлений из outbox, в том числе Telegram;
- `supabase/functions/platform-update-user-password` — обновление пароля пользователя на платформенном уровне.

### Развёртывание

- Frontend рассчитан на Vercel; `vercel.json` делает SPA-rewrite на `/index.html`.
- Главный домен: `freedomplatform.cc` (можно переопределить `VITE_PLATFORM_BASE_DOMAIN`).
- `admin.freedomplatform.cc` — platform admin.
- `<organization-slug>.freedomplatform.cc` — tenant организации.
- Локально и на `*.vercel.app` включается legacy mode с маршрутами, где slug присутствует в пути.

## 4. Структура репозитория

```text
src/
  app/                 routing, layouts, app providers
  components/          переиспользуемые UI/common-компоненты
  features/            бизнес-модули по доменам
    auth/              логин, сессия, доступ и demo
    platform/          owner-level управление организациями
    organization/      admin-каталог, сотрудники, настройки, журнал
    employee/          POS-рабочее место, меню, shift UI, lock screen
    orders/            API заказов, сессий и оплат
    shifts/             смены, шаблоны, операционные дни, уведомления
    finance/            финансы организации и платформы
    debts/              клиентские долги
    places/             схема/кэш рабочих мест
  lib/                 Supabase client/types, i18n, routing, PWA, theme, utilities
  pages/               публичные error/not-found страницы
  styles/              глобальный CSS
supabase/
  migrations/          89 последовательных SQL-миграций — источник истины БД
  functions/           3 Edge Functions
  seed.sql             базовый локальный seed
  seeds/               шаблоны/данные The Liga
  admin/               защищённый SQL reset + seed The Liga
  tests/               SQL integration test
docs/                  документация модулей, deployment, безопасность, smoke tests
scripts/               i18n проверка и опасный reset/seed wrapper
tests/                 Node unit tests
public/                PWA, favicon, demo-ассеты, service worker
```

Самые крупные и наиболее связанные UI-файлы:

- `src/features/employee/pages/EmployeeWorkspacePage.tsx` (~2471 строка) — основной POS;
- `src/features/finance/pages/AdminFinancePages.tsx` (~2201 строка) — административные финансы;
- `src/features/auth/AuthProvider.tsx` (~633 строки) — определение доступа и tenant context;
- `src/app/layouts/AppLayout.tsx` (~640 строк) — основная навигация/оболочка.

При изменениях в этих файлах предпочтительны точечные правки и выделение новой логики в соседний hook/API/component, а не переписывание страницы целиком.

## 5. Запуск с нуля

### Требования

- Node.js, совместимый с зависимостями проекта (актуальный LTS рекомендуется).
- npm и Supabase CLI — только если нужно поднимать или синхронизировать БД/функции.
- Docker — для `supabase start` локально.

### Frontend

```bash
npm install
cp .env.example .env.local
# заполнить VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY
npm run dev
```

Vite поднимает сайт на `http://localhost:5173/`. В localhost-режиме организация выбирается из URL-path: `/<slug>/admin`, `/<slug>/employee`; platform UI — `/platform`.

### Публичные переменные frontend

```dotenv
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon-key>
VITE_PLATFORM_BASE_DOMAIN=freedomplatform.cc
```

В браузер допускаются только URL и **anon** key. Нельзя добавлять `service_role`, пароли БД, Telegram token или другие приватные секреты в `VITE_*`/frontend.

### Локальная Supabase

`supabase/config.toml` задаёт PostgreSQL 17 и локальные порты: API `54321`, DB `54322`, Studio `54323`, Inbucket `54324`. После `supabase start` применяются миграции и `supabase/seed.sql`.

Проверять реальную синхронизацию migration history следует отдельно:

```bash
supabase migration list --linked
supabase db lint
supabase db push --dry-run
```

Не запускать `supabase db reset` против production.

## 6. Команды качества и фактический результат проверки

| Команда | Назначение | Результат аудита 2026-11-27 |
| --- | --- | --- |
| `npm test` | Node unit tests | Успех: 19/19 тестов. |
| `npm run i18n:check` | согласованность переводов | Успех: 1925 синхронизированных переводов. |
| `npm run build` | i18n + TypeScript + production Vite build | Успех. Есть предупреждение Vite: основной chunk ~825 kB minified, ~244 kB gzip. |
| `npm run lint` | ESLint | **Падает**: 11 ошибок в `src/features/employee/pages/EmployeeMenuPage.tsx`. |

Текущая lint-проблема не ломает build, но должна быть первым небольшим техническим долгом: заменить `any` на типы строк employee catalog, удалить неиспользуемый `e` в `catch`, не менять бизнес-логику страницы.

Тесты сейчас покрывают:

- host/domain routing;
- расчёт следующего финансового периода;
- локализацию единиц товара;
- приоритет языка URL/настроек;
- отображение имени клиента рядом с номером заказа.

Автоматические end-to-end, UI и полноформатные integration tests против Supabase в `npm test` отсутствуют. SQL integration сценарий находится отдельно в `supabase/tests/integration_freedom_platform.sql` и требует настроенной БД.

## 7. Маршрутизация, домены и доступ

Маршрутизация сосредоточена в `src/app/router/AppRouter.tsx`, доменная логика — в `src/lib/routing/appHost.ts`.

| Контекст | Production URL | Локальный/preview URL |
| --- | --- | --- |
| Platform owner | `https://admin.freedomplatform.cc/` | `/platform` |
| Организация admin | `https://<slug>.freedomplatform.cc/admin` | `/<slug>/admin` |
| Организация employee | `https://<slug>.freedomplatform.cc/employee` | `/<slug>/employee` |

Reserved subdomains (`admin`, `www`, `platform`, `app`, `api`, `mail`, `support`, `status`, `static`, `assets`) нельзя использовать как organization slug. Platform host и tenant host проверяются на клиенте; окончательная авторизация обеспечивается Supabase RLS/RPC.

Защита маршрутов:

- `ProtectedRoute` — требует авторизованную Supabase session;
- `RoleRoute` — проверяет роль;
- `PlatformAdminRoute` — пускает только `platform_owner`;
- `OrganizationSlugRoute` — убеждается, что роль имеет membership в выбранной организации;
- `TenantHostBoundary` — проверяет состояние tenant, найденное через RPC.

## 8. Авторизация и tenant-модель

### Модель доступа

```text
auth.users
  └─ public.profiles                  # персональные данные
public.platform_user_roles            # только global platform_owner
public.organizations                  # tenant
  └─ public.organization_memberships  # organization_admin / employee
```

Один пользователь может состоять в нескольких организациях. Frontend выбирает активный membership, предпочитая `organization_admin`; конкретный tenant переключается slug-ом. Нельзя возвращать старые поля `profiles.role`/`profiles.organization_id`: они исторически выведены из frontend-модели.

`AuthProvider` загружает profile, роли, memberships и доступные организации. Он же обслуживает брендированный tenant login и demo сценарий. Создание Auth-пользователей обычным admin UI не выполняется: пользователя создают в Supabase Auth, затем назначают ему membership; platform owner также может управлять пользователями через соответствующий Edge Function.

### Безопасность

- RLS включён на tenant-таблицах; доступ сужается `organization_id` и текущим `auth.uid()`.
- Критические записи ведутся RPC, где сервер вычисляет цену, сумму, остаток, status и audit fields.
- Сотрудник читает safe views, а не чувствительные admin tables: не получает purchase cost, внутренние stock movements или admin audit.
- Storage `organization-assets` хранит пути, а не base64 в БД; upload изображений сжимается в браузере до WebP.
- Employee/finance PIN реализованы на стороне БД/RPC; не переносить PIN в обычные frontend state/storage.

## 9. Реализованные модули и бизнес-правила

### 9.1 Platform owner

- список организаций, создание через `create_organization_with_admin`, изменение статуса, архивирование и hard delete архивированной организации;
- назначение/управление пользователями организации;
- readiness/setup checklist;
- platform overview и финансы организаций;
- локальные UI preferences (не являются общими platform settings в БД).

### 9.2 Организация, каталог и места

- категории (`catalog_categories`);
- места: столы, зоны, VIP, комнаты, custom type; таймерные места имеют ставку, минимум и billing step;
- продукты: цена, SKU/единица, опциональный stock tracking, изображения;
- услуги: fixed/hourly;
- комбо с фиксированными компонентами продуктов/услуг;
- визуальная схема/раскладка рабочих мест;
- архивирование статусом вместо обычного удаления (где допускается).

### 9.3 Склад

- ledger модель: `stock_documents` → immutable `stock_movements` → кэш `products.stock_quantity`;
- opening balance, purchase, write-off, adjustment; posting и cancellation через RPC;
- отмена создаёт reversal, а не удаляет историю;
- active order reservations исключаются из доступного остатка;
- combo availability вычисляется по компонентам, stock tracking продуктам и минимуму доступного количества;
- удаление продукта разрешено только безопасной RPC `delete_unused_product`.

### 9.4 POS, заказы и таймерные сессии

- создание заказа с местом или без места;
- добавление product/service/combo с серверными snapshots названия, цены и себестоимости;
- timed session: start, pause/resume, extend plan, complete;
- серверный расчёт времени: minimum + grace + округление billing step;
- move/transfer/merge открытых заказов с историей мест;
- employee не удаляет item напрямую: создаёт adjustment request, admin рассматривает его;
- prepayment, поitemная и split payment, tip, cash/card transfer;
- отказ от оплаты требует комментарий, не создаёт выручку, но списывает фактически выданный товар;
- empty/cancelled order flows и история закрытия;
- имя клиента сохраняется у заказа и используется также в долгах.

### 9.5 Долги клиентов

Последний бизнес-модуль (ноябрь 2026):

- `customer_debts` и `customer_debt_payments`;
- создание долга по заказу, запись частичного/полного погашения, правка и контролируемое удаление;
- employee summary для отображения на рабочем месте;
- отдельный admin route `/admin/debts`;
- миграции `202611090001`, `202611090002`, `202611190001` нельзя пропускать.

### 9.6 Смены и операционный день

- shift templates, в том числе переходящие через полночь;
- open/close employee shift и opening cash;
- expected cash и variance рассчитываются сервером; cash/card разделены;
- handover незакрытых заказов/сессий;
- admin shift reports и operational day reports;
- employee lock screen/PIN;
- notification settings + outbox для operational alerts.

### 9.7 Финансы

- доходы, расходы, закупки, recurring expenses, категории и organization finance settings;
- оплаченный заказ автоматически синхронизируется как income; purchase stock document создаёт purchase transaction;
- P&L по начислению, cash flow по датам фактической оплаты;
- financial periods: расчёт, редактирование, закрытие/reopen/cancel/delete в рамках соответствующих правил;
- доля/платёж Freedom Platform: ставки, задолженность, reported/confirmed payment;
- поздние миграции меняли модель: актуально **organization-owned financial periods**, без автоматического platform billing;
- finance access защищён отдельным PIN guard.

### 9.8 UX / operational extras

- responsive admin/employee layouts;
- theme toggle;
- PWA: runtime manifest меняется для admin-организации, service worker регистрируется только в production;
- demo accounts и branded demo onboarding;
- interface locales `ru`, `az`, `en`; английский пока полностью покрывает demo и иначе использует русский fallback;
- i18n guard запрещает несогласованные ключи и помогает ловить динамический не-i18n текст.

## 10. База данных: карта актуальной схемы

### Основные таблицы

| Домен | Таблицы |
| --- | --- |
| Access | `profiles`, `organizations`, `platform_user_roles`, `organization_memberships`, `employee_lock_pins` |
| Catalog | `catalog_categories`, `places`, `products`, `services`, `combos`, `combo_components` |
| Inventory | `stock_documents`, `stock_document_items`, `stock_movements`, `stock_reservations` |
| Orders | `orders`, `order_items`, `order_combo_components`, `timed_sessions`, `payments`, `order_place_history`, `order_adjustment_requests` |
| Debts | `customer_debts`, `customer_debt_payments` |
| Shifts | `shift_templates`, `operational_days`, `employee_shifts`, `shift_handovers`, `shift_handover_orders` |
| Notifications/audit | `organization_notification_settings`, `notification_outbox`, `audit_logs`, `finance_audit_logs` |
| Finance | `finance_categories`, `organization_finance_settings`, `finance_transactions`, `recurring_expenses`, `financial_periods`, `organization_platform_share_rates`, `platform_share_accruals`, `platform_share_payments` |

### Safe/reporting views

`employee_categories`, `employee_places`, `employee_products`, `employee_services`, `employee_combos`, `employee_workspace_places`, `employee_orders`, `employee_order_items`, `employee_timed_sessions`, `employee_current_shift_view`, `product_stock_balances`, `combo_availability`, `admin_shift_reports`, `admin_operational_day_reports`, `order_financial_summary`, `finance_dashboard_summary`.

### Важные RPC groups

Не подменять эти RPC прямыми `insert/update` из React:

- tenant/access: `resolve_organization_login`, `create_organization_with_admin`, `assign_organization_admin`, employee/PIN RPC;
- catalog/inventory: `set_*_status`, `create_opening_stock_document`, `post_stock_document`, `cancel_stock_document`, `reconcile_product_stock`;
- order/POS: `create_order`, `add_*_to_order`, `start/complete/pause/resume_timed_session`, transfer/merge, adjustment, payment/refusal/close/cancel RPC;
- shifts: `open_employee_shift`, `close_employee_shift`, `calculate_shift_summary`, handover-related RPC;
- finance: `create_manual_income`, `create_expense`, `approve_expense`, recurring/period/platform payment RPC;
- operations: notification outbox claim/finish, readiness, customer debt RPC.

Полный TypeScript contract последней известной схемы: `src/lib/supabase/database.types.ts`. После изменения схемы его нужно регенерировать командой `npm run supabase:types` из правильного, уже linked Supabase environment и закоммитить результат вместе с migration.

## 11. SQL migrations: как с ними работать

В `supabase/migrations/` 89 миграций, от `202607230002_multi_tenant_organizations.sql` до `202611190001_employee_debt_summary.sql`. Они упорядочены timestamp-префиксом и являются **append-only журналом схемы**.

Ключевые этапы:

1. `202607230002`–`004`: tenants, employees, catalog.
2. `202607230005`: inventory ledger и combos.
3. `202607230006`: orders, sessions, payments, reservations.
4. `202607230007`: shifts, cash, operational reports, Telegram outbox.
5. `202607230008`: finance и platform share.
6. `202607230009`–`015`: integration hardening, layout, closing actions, employee-safe views, lock PIN.
7. Август–сентябрь: audit, expense controls, timed session refinements, domain routing, demo access, partial payments и platform payment model.
8. Октябрь: occupied-place merge, prepays, movement status, demo account consolidation, finance PIN.
9. Ноябрь: organization-owned financial periods и customer debts.

Правило для Claude Code: никогда не переписывать уже применённую production migration ради «чистоты». Для изменения схемы создать новую timestamped migration, проверить локально и затем обновить types/tests/docs. Перед миграциями production сделать backup и проверить `supabase migration list --linked`.

## 12. Документация, которую стоит читать по задаче

| Файл | Когда читать |
| --- | --- |
| `docs/multi-tenant-foundation.md` | роли, RLS, membership, storage. |
| `docs/organization-catalog.md` | модели places/products/services/images. |
| `docs/inventory-and-combos.md` | ledger, documents, combo logic. |
| `docs/orders-sessions-and-payments.md` | lifecycle заказа, reservations, timer/payments. |
| `docs/shifts-cash-and-telegram.md` | смены, cash, outbox/Telegram. |
| `docs/finance-and-platform-share.md` | finance/P&L/cash flow/platform share. |
| `docs/the-liga-smoke-test.md` | ручной end-to-end сценарий. |
| `docs/integration-hardening-audit.md` | инварианты и подводные камни интеграции. |
| `docs/deployment-checklist.md` | release-порядок. |
| `docs/production-security-checklist.md` | обязательные security checks. |
| `docs/backup-and-export-plan.md` | проектируемый, но пока не реализованный export. |
| `docs/reset-and-seed-the-liga-az.md` | controlled reset/seed The Liga. |

Часть документов историческая: секции `Current Limitations` могут описывать момент до поздних миграций. Перед решением сверять их с последними миграциями, `database.types.ts` и feature-кодом. Например, ранний текст о том, что workspace/shifts/checkout «future», больше не отражает текущую реализацию.

## 13. Данные, seed и destructive операции

- `supabase/seed.sql` — базовый локальный seed с placeholder UUID.
- `supabase/seeds/the_liga_template.sql` — шаблон The Liga, требующий подстановки UUID.
- `supabase/admin/reset_and_seed_the_liga_az.sql` — SQL reset/seed конкретного demo/tenant окружения.
- `scripts/reset-the-liga-supabase.sh` — **разрушительная** оболочка для linked project `arcstfcdnezmhvvsafop`.

Скрипт reset требует флаг, project-ref, пароль БД и текстовое подтверждение; по умолчанию делает schema/public-data backup в `backups/pre-the-liga-reset/`. Он удаляет данные **всех организаций**, поэтому его нельзя запускать по умолчанию, на неизвестном проекте или по просьбе «обновить demo» без явного согласия владельца. Флаг `--skip-backup-i-understand-data-loss` ещё опаснее.

В истории/шаблонах могут быть фиксированные UUID для test/demo пользователей. Это не password, но это deployment-specific идентификаторы: не переносить такие сценарии в новый production без ревизии.

## 14. Edge Functions и секреты

| Function | Назначение | Важные условия |
| --- | --- | --- |
| `demo-login` | выдаёт demo access/сессию | проверить auth/allowed origin при изменении. |
| `process-notification-outbox` | claim → отправка → finish notification | нужны `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `TELEGRAM_BOT_TOKEN`; настроить cron. |
| `platform-update-user-password` | platform owner обновляет пароль | service-role должен остаться только внутри function. |

Секреты задаются в Supabase secrets/deployment environment, не в Git, не в `.env.example` и не в Vercel public env. Для production также необходимы Supabase Auth redirect URLs для `admin` и wildcard tenant domains.

## 15. Правила внесения изменений для Claude Code

1. Сначала прочитать связанный feature API, page, route, migration и профильный документ из раздела 12.
2. Сохранять multi-tenant boundary: каждый запрос/мутация должен иметь корректный organization context; не брать id из непроверенного UI, когда RPC может вывести его из membership.
3. Не переносить расчёт денег, stock availability, timer duration или права доступа на клиент. Это серверные инварианты.
4. Для новой схемы: migration → types → API → UI → i18n → test/docs. Не редактировать старую applied migration.
5. Для нового текста в UI использовать `t(...)`; добавить ключи в `manual.ru.json` и `manual.az.json`, затем `npm run i18n:check`. Ключи не переименовывать без полного обновления references.
6. Не использовать service role в React/Vite.
7. Не выполнять destructive reset/seed, archive/delete или linked DB operation без точного target и явного подтверждения.
8. После изменения запускать минимум релевантные tests и `npm run build`; при затрагивании `EmployeeMenuPage.tsx` также устранить текущий lint debt и запустить `npm run lint`.

## 16. Известные риски и следующий практический backlog

### Подтверждённые технические долги

1. **ESLint красный.** В `EmployeeMenuPage.tsx` 10 `any` и один неиспользуемый `catch` variable. Небольшая, безопасная первая задача.
2. **Размер initial bundle.** `index` chunk ~825 kB minified. Уже есть lazy pages и manual chunks; следующая оптимизация должна опираться на bundle analysis, а не на случайный refactor.
3. **Крупные страницы.** Workspace и finance page монолитны. Рефакторить только при конкретной задаче, извлекая независимые секции/hooks с тестами.
4. **Недостаток интеграционных тестов.** 19 unit tests не покрывают critical SQL invariants. При изменении payments, stock, RLS, tenants или finance добавлять SQL/интеграционные сценарии.
5. **Документация частично историческая.** Не считать ранние limitations текущим фактом.

### Продуктовые задачи, которые ещё не завершены или требуют отдельного решения

- ZIP/CSV export и полноценный backup-модуль пока только спроектированы (`docs/backup-and-export-plan.md`).
- Приглашения сотрудников ещё не являются полноценным self-service invite flow; обычное создание Auth user ручное.
- Choice combos не имеют законченного UI (поддерживается fixed flow).
- Fiscal receipts, payroll/salary, booking calendar, loyalty — не заявлены как завершённые модули.
- Перед production нужно провести manual smoke test по The Liga и security/deployment checklists.

### Риски production

- Migration/RLS ошибки могут дать cross-tenant доступ: проверять ролью platform owner, admin и employee.
- Ошибка в payment/inventory RPC может испортить деньги или склад; не заменять RPC прямым CRUD.
- Учёт долгов, частичных платежей и отказов от оплаты влияет на финансы и остатки — тестировать целый workflow.
- Анонимная регистрация и signup разрешены в локальном `supabase/config.toml`; production policy должна быть проверена отдельно по security checklist.
- Динамический wildcard subdomain требует корректных DNS, Vercel domain settings и Supabase redirect URLs.

## 17. Рекомендуемый стартовый сценарий Claude Code

```text
1. git status --short && git log -1 --oneline
2. npm install
3. создать .env.local только с public Supabase variables
4. npm test && npm run build
5. npm run lint              # ожидаемо покажет текущие 11 ошибок EmployeeMenuPage
6. прочитать этот handoff и документ конкретного модуля
7. перед работой с БД: supabase migration list --linked
8. выполнить точечную задачу, не меняя старые migration
9. запустить проверки и описать migration/RLS/i18n impact
```

Если первой задачей станет исправление технического состояния, рекомендованный порядок: типизировать `EmployeeMenuPage.tsx` → добиться зелёного `npm run lint` → добавить/скорректировать тесты для затронутой логики → только затем приступать к новой функции.

## 18. Быстрая карта важнейших файлов

| Что менять | Основные места |
| --- | --- |
| Новый/изменённый маршрут | `src/app/router/AppRouter.tsx`, `src/app/router/routes.ts`, relevant layout/guard |
| Host/subdomain behavior | `src/lib/routing/appHost.ts`, `tests/appHost.test.mjs` |
| Login/roles/tenant context | `src/features/auth/AuthProvider.tsx`, `AuthContext.ts`, `src/types/roles.ts` |
| Admin navigation | `src/app/layouts/AppLayout.tsx`, `src/app/router/routes.ts` |
| Employee POS | `src/features/employee/pages/EmployeeWorkspacePage.tsx`, `src/features/orders/employeeOrdersApi.ts`, SQL order migrations |
| Payments/closing | `src/features/orders/paymentsApi.ts`, `src/features/orders/ordersApi.ts`, payment RPC migrations |
| Stock/catalog | `src/features/organization/catalog/*`, inventory/combo migrations |
| Finance | `src/features/finance/*`, finance migrations from `202607230008` onward |
| Debts | `src/features/debts/debtsApi.ts`, `AdminDebtsPage.tsx`, Nov-2026 debt migrations |
| Shifts/notifications | `src/features/shifts/*`, `EmployeeShiftPage.tsx`, `process-notification-outbox` |
| Schema type contract | `src/lib/supabase/database.types.ts` |
| Translation | `src/lib/i18n/*`, especially `locales/manual.ru.json` and `manual.az.json` |
| Production release | `vercel.json`, `supabase/config.toml`, deployment/security checklists |

## 19. Handoff conclusion

Проект находится в рабочем состоянии по build и unit tests, имеет зрелый SQL-centric backend и значительный реализованный функционал POS. Самые важные правила продолжения: уважать tenant/RLS изоляцию, оставлять денежные/складские расчёты в Postgres RPC, добавлять схему только новыми migrations и не выполнять destructive Supabase-операции без подтверждения. Ближайшее безопасное улучшение — сделать зелёным ESLint в `EmployeeMenuPage.tsx`; после этого работа должна идти от конкретной продуктовой задачи и соответствующего доменного документа.
