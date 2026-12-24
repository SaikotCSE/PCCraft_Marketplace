# Put the shop online

These steps run the whole shop on one server with Docker: the website, the API,
background jobs, PostgreSQL and Redis. HTTPS certificates are fetched and
renewed automatically.

> **Online payment is a demo.** bKash, Nagad, card payments and refunds are
> simulated. Connect a real gateway before you take real orders.

## Before you start

- A Linux server with at least 2 GB of memory, and Docker Engine 25 or newer
  with the Compose plugin.
- A domain name whose DNS record points to the server.
- Ports 80 and 443 open to the internet.
- An SMTP account. Without email, nobody can confirm a sign-up.

## First start

1. Copy the project to the server, then create the settings file:

   ```bash
   cp .env.example backend/.env
   chmod 600 backend/.env
   ```

2. Fill in `backend/.env`:

   | Setting | Value |
   |---------|-------|
   | `SITE_ADDRESS` | Your domain, such as `shop.example.com`, without `https://` |
   | `DJANGO_SECRET_KEY` | The output of `openssl rand -base64 48` |
   | `DB_PASSWORD` | A password of your choice. It can't be changed here after the first start |
   | `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_HOST_USER`, `EMAIL_HOST_PASSWORD`, `EMAIL_FROM` | Your SMTP account |

   Put a value that contains `$` in single quotes. `compose.yaml` sets
   everything that depends on the containers, such as `DB_HOST` and `REDIS_URL`.

3. Start it:

   ```bash
   export COMPOSE_ENV_FILES=backend/.env
   docker compose up -d --build
   docker compose ps -a
   ```

   After a minute `api`, `db` and `redis` are "healthy" and `setup` has
   finished: it creates the database tables on every start.

4. Create the categories, brands, the rules of the PC builder and your admin
   account:

   ```bash
   docker compose exec api python manage.py seed_catalog
   docker compose exec api python manage.py createsuperuser
   ```

Open `https://<your domain>` and sign in as an admin. Django's own admin is at
`/django-admin/`, the API description at `/api/docs/`.

## Update

```bash
git pull
docker compose up -d --build
```

The site is away for a few seconds while the API restarts.

If you update a shop from before December 2026:

- Everyone has to sign in once more.
- Identity documents and return photos move from `media/` to `private/`.
- Shrink the pictures that were uploaded earlier. This can take a while;
  `--dry-run` only counts them:

  ```bash
  docker compose exec api python manage.py optimize_images
  ```
- Add the new spec fields to the categories, and the PC builder's rules. A shop
  that never ran `seed_data` may have none, and then every build passes. What you
  made or changed stays as it is:

  ```bash
  docker compose exec api python manage.py backfill_category_templates
  docker compose exec api python manage.py seed_compatibility_rules
  ```

## Back up

The database, `media` (product photos and logos) and `private` (identity
documents and return photos) have to be saved:

```bash
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > shop.dump
docker compose exec -T api tar -cf - media private > uploads.tar
```

To restore both into a new installation, stop everything that writes first:

```bash
docker compose stop web api worker beat
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < shop.dump
docker compose run --rm -T api tar -xf - < uploads.tar
docker compose up -d
```

Backups contain identity documents, so keep them encrypted and away from the
server.

## When something is wrong

| What you see | Look at |
|--------------|---------|
| No certificate, or the browser warns | `docker compose logs web`. The DNS record or port 80 is usually the reason |
| "502" or an empty shop | `docker compose logs api setup` |
| No emails | `docker compose logs worker` |
| Unpaid orders are never cancelled, or nobody hears that a product is back in stock | `docker compose logs beat` |

`https://<your domain>/api/v1/common/health/` answers with status 200 while the
API and its database work, and 503 otherwise. Point your monitoring there.

## Good to know

- **Uploads on S3:** set `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and
  `AWS_STORAGE_BUCKET_NAME`. Leave the bucket private: links are signed. With
  `AWS_MEDIA_DOMAIN`, product photos come from your CDN instead, which must not
  serve `documents/` and `returns/`.
- **Website and API on different domains:** build the website with
  `VITE_API_BASE_URL`, and set `CORS_ALLOWED_ORIGINS` and
  `REFRESH_COOKIE_SAMESITE=None`. Then change the `Content-Security-Policy` in
  `deploy/Caddyfile` too: `connect-src` needs the API's address.
- **Another web server:** `deploy/Caddyfile` shows which addresses belong to
  Django. Never serve the `private` folder. Set `NUM_PROXIES` to the number of
  proxies in front of Django, or rate limits count all visitors as one.
