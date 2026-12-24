# PCCraft Marketplace

A marketplace for PC parts in Bangladesh. Customers shop, build a PC with
compatibility checks and return what doesn't work; vendors sell and fulfil;
admins approve vendors and moderate.

- **Backend:** Django 6, Django REST Framework, PostgreSQL, Redis, Celery (`backend/`)
- **Frontend:** React 19, Vite, Tailwind CSS 4, TanStack Query, Zustand (`frontend/`)
- **API description:** `docs/openapi.yaml`, and `/api/docs/` on a running server
- **Put it online:** `docs/deployment.md`

## Run it on your computer

You need Python 3.12 or newer, Node.js 22.22 or newer, PostgreSQL and Redis.

1. **Database.** Create a PostgreSQL user and database, for example:

   ```sql
   CREATE USER pccraft WITH PASSWORD 'choose-one' CREATEDB;
   CREATE DATABASE pccraft OWNER pccraft;
   ```

2. **Settings.** Copy `.env.example` to `backend/.env` and fill in the database
   password. The file explains every setting. Never commit `backend/.env`.

3. **Backend.**

   ```bash
   cd backend
   python -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   python manage.py migrate
   python manage.py seed_catalog   # categories, brands and the PC builder's rules
   python manage.py seed_data      # optional: demo shops, products and orders
   python manage.py runserver
   ```

4. **Frontend**, in a second terminal:

   ```bash
   cd frontend
   npm install
   npm run dev
   ```

Open http://localhost:5173. The dev server passes `/api` and `/media` on to
Django on port 8000.

### Demo accounts

`seed_data` creates these. It refuses to run unless `DJANGO_ENV` is
`development`, because the passwords are public.

| Role | Email | Password |
|------|-------|----------|
| Customer | `customer1@pccraft.com` (up to 20) | `Customer@12345` |
| Vendor | `contact@technovabd.com` | `Vendor@12345` |
| Admin | `admin@pccraft.com` | `Admin@12345` |

### Emails

Sign-up and password-reset codes are sent by email. While `EMAIL_HOST_USER` is
empty, development prints the emails in the `runserver` terminal instead.

### Background jobs

In development, tasks run inside the web process. To use a real worker, set
`CELERY_TASK_ALWAYS_EAGER=False` and start, from `backend/`:

```bash
celery -A config worker -l info
celery -A config beat -l info
```

Beat also cancels online orders that were never paid and sends the "back in
stock" emails, so production needs it.

## Tests and checks

Backend, from `backend/`:

```bash
pip install -r requirements-dev.txt
DJANGO_SETTINGS_MODULE=config.settings.test python manage.py test --parallel
ruff check .
```

These tests use an in-memory database, so they need neither PostgreSQL nor
Redis. Put `TEST_ON_POSTGRES=1` in front to run them on the server from your
settings, in a database of their own. Do that after changing a query or a
migration: production runs on PostgreSQL.

Frontend, from `frontend/`:

```bash
npm run lint
npm test          # functions, stores and components
npm run build
```

`npm run e2e` goes through the finished site in a real browser: an order from the
shop to the doorstep, the PC builder, and accessibility. It needs the backend on
port 8000 with the data of `seed_data`, leaves an order there on each run, and
wants `npx playwright install chromium` once.

GitHub runs all of this on every push (`.github/workflows/ci.yml`). To check for
passwords and mistakes before each commit too:
`pip install pre-commit && pre-commit install`.

## Good to know

- **Online payment is a demo.** bKash, Nagad and card payments, and refunds, are
  simulated: no money moves. Connect a real gateway before going live.
- **Private files.** Identity documents and return photos are in
  `backend/private/`, everything else that people upload in `backend/media/`.
  Only `media/` may be served by a web server; Django hands out links to private
  files that expire.
- **Sessions.** The browser keeps the refresh token in a cookie that scripts
  can't read. Other API clients can still send it in the request body.
- **Specs and filters.** The spec fields of a category decide what vendors fill
  in and, with "Shop filter" ticked, what shoppers can filter by. Edit them under
  Admin → Categories. After an update, `python manage.py
  backfill_category_templates` and `python manage.py seed_compatibility_rules`
  add new standard fields and rules and leave yours alone.
- **Search engines and link previews.** Django makes `/sitemap.xml`,
  `/robots.txt` and the preview cards; `deploy/Caddyfile` shows how the web
  server passes them on.
- Update `docs/openapi.yaml` after changing the API, or the checks fail:
  `DJANGO_SETTINGS_MODULE=config.settings.test python manage.py spectacular
  --file ../docs/openapi.yaml`
- In production, set `DJANGO_ENV=production` and a long random
  `DJANGO_SECRET_KEY`. The server refuses to start without the key.
