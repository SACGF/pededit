# backend/ — agent notes

Django 5 + Django REST Framework + simplejwt. Project package is `peded/`,
the single app is `api/`.

## Running

```
cd backend
.venv/bin/python manage.py migrate
.venv/bin/python manage.py runserver 8000
npm run test:backend     # from anywhere in the repo: manage.py test api, on SQLite in memory
```

The tests read `backend/test_config.json` instead of the site config, through
`PEDEDIT_CONFIG`, which `site_config.py` takes as the path of the config file.
So they need nothing in `/etc` and no right to create a PostgreSQL database.

Use `uv` for environment work (`uv venv`, `uv pip install -r requirements.txt`),
never pip directly. Config is read from `/etc/pededit/pededit.json` by
`site_config.py` (database_url, secret_key, cors_allowed_origins,
allowed_hosts, debug, google_client_id, github_client_id,
github_client_secret, and the production keys https, hsts_seconds,
hsts_include_subdomains, throttle_rates, num_proxies, health_disk_paths,
health_disk_min_free_mb, rollbar_access_token, rollbar_environment,
render_node, render_script, render_timeout_seconds, render_max_input_bytes,
render_credit, published_images_per_user, published_image_max_bytes;
`deploy.sh` reads rollbar_client_access_token for the frontend build). The
file must exist or Django will not start. A SQLite `database_url` is fine for
local dev. With no `DJANGO_SECRET_KEY` and no secret_key the secret key is
generated into `backend/secret_key.txt` on first run.

## Production settings and rate limits (#47)

- `"https": true` in the site config is the one switch for the HTTPS
  redirect, secure cookies and HSTS (`peded/security.py`, a function of the
  config values so tests can call it both ways). Off, it sets nothing and
  development is untouched. `deploy.sh` runs `check --deploy --fail-level
  WARNING`; a warning accepted on purpose is silenced by name, with the
  reason, in `peded/security.py` (`security.W021`: no HSTS preload).
- `api/health/` is in `SECURE_REDIRECT_EXEMPT`. `deploy.sh` asks Gunicorn for
  it over plain HTTP on loopback, and a redirect there fails every deploy.
- Rate limits are DRF throttles in `api/throttling.py`, set per view, never
  as a DRF default: sign-in, token refresh, anonymous create and the render
  API only. GET,
  PATCH and DELETE of a pedigree are deliberately unlimited (auto-save).
  Rates are `settings.THROTTLE_RATES` (site config `throttle_rates`), not
  DRF's `DEFAULT_THROTTLE_RATES`, which is copied at import and ignores
  `override_settings`.
- A caller on the box with no proxy headers (`is_local_request`, shared with
  the health check) is never limited. That is what keeps the tests, local
  development, CI, the page checks and the flows clear of the limits: Vite's
  proxy adds no `X-Forwarded-*`. A throttle test must send
  `HTTP_X_FORWARDED_FOR` or it tests nothing.
- Counters are in the `throttle` cache, a `DatabaseCache` table
  (`createcachetable`), so the Gunicorn workers share them; the default
  local-memory cache counts per worker. The test runner creates the table
  itself. If the table is missing the request is allowed and the error
  logged. A new limited endpoint takes a `ClientAddressThrottle` subclass
  with its own scope and a default rate in
  `site_config.DEFAULT_THROTTLE_RATES`, as `RenderThrottle` (#38) does.
  `charge()` counts one request as several: an anonymous `from-ped` counts
  each family it creates against the anonymous create limits.

## Data model (`api/models.py`)

- `Pedigree` — UUID primary key, nullable `owner`, `title`, `data` JSONField
  that mirrors `layout-engine/src/types.ts` exactly. `PedigreeDataSerializer`
  only validates the known fields; `PedigreeDataField` then stores the
  submitted JSON (with wrong types replaced on update, below), so unknown fields survive and absent optional
  fields stay absent (the JSON format promises this). Do not store
  `validated_data`: DRF drops undeclared keys and fills defaults. Still add new `types.ts` fields to
  the serializer so they get validated.
- `Pedigree.layout` — the editor's layout of a large pedigree, saved
  beside `data` so opening it does not lay it out again (#257):
  `{version, key, result}` or null. `SavedLayoutField` checks only that
  envelope and a size limit; the editor checks the result against the
  pedigree and ignores one that does not fit. A save without `layout`
  keeps the stored one. A PATCH of `layout` alone (the editor keeping the
  layout it computed on opening) writes that column only and leaves
  `updated` as it was: it is not an edit. Never put it in `data`:
  exports read `data`.
- `TagPreset` — a signed-in user's saved condition or tag ("My library"
  in the Conditions and tags dialog). Pedigrees always
  carry their own copy of tags, so presets are a convenience only.

- The serializers apply the field rules of `docs/pedigree-json-schema.json`,
  which the JSON importer reads directly; `SerializerMatchesSchemaTests`
  compares every field (type, enum, required, `allow_blank` against
  `minLength`, minimums). Strings may be blank and are never trimmed, except
  the ids the schema gives `minLength: 1`. DRF reads some wrong types as the
  right one (`"yes"` as true, `"1"` as 1, 5 as `"5"`), which the importer
  refuses: `coerced_values` finds them by comparing the body with
  `validated_data`. A create with any is a 400 naming each path; an update
  stores the body with each replaced by what DRF read, so the stored JSON is
  always what was validated, and logs the count.
- `structure_errors` (`api/serializers.py`) is the server's copy of the JSON
  importer's reference checks (`frontend/src/io/json/importer.ts`: ids that
  exist, one set of parents, no cycles, `leftPartner` and `drawnBeside`
  naming one of the couple). Keep the two in step. The editor
  throws on a cycle and draws the rest wrongly, so a create (`POST`) with any
  of them is a 400 whose messages start with the path. An update (`PUT`,
  `PATCH`) stores it and logs a warning with the count only: the editor
  auto-saves the whole pedigree, and a 400 there would lose every later edit.
  Editor problems (#116) never block a save for the same reason.
- `docs/pedigree-json-format.md` ("Creating a pedigree through the API")
  documents the pedigree endpoints for scripts and agents, and is published
  at pededit.com/docs/. Change it with any change to those endpoints, the
  anonymous create rate limits or what the serializers require; its `curl`
  example is posted by `test_the_documented_api_example_is_accepted`.

`PedigreeDataSetTests` in `api/tests.py` posts every file of the shared test
data set (`test-data/pedigrees/`, #167, generated by the frontend's
`fixtures/dataset.ts`) and checks what `manifest.json` says the server does:
valid files stored unchanged, everything the JSON importer refuses for its
pedigree refused.

## Access rules (`api/views.py`)

- **The UUID is the capability, owned or not** (#285). Anyone who knows it
  can read and update any pedigree. Owning one lists it under Your
  pedigrees and lets its owner publish its image; it does not hide it.
  `owner=None` pedigrees are **anonymous** and anyone with the UUID can
  also delete them; an owned one only its owner can delete
  (`perform_destroy`), so a link holder cannot take it out of the account.
- `GET /api/pedigrees/` (list) requires auth and returns only owned ones.
- Create without a token makes an anonymous pedigree; with a token it is
  owned.
- `/api/tag-presets/` is auth only and scoped to the owner, and takes
  list, create and delete only: what My library calls.
- An anonymous pedigree stays anonymous when a signed-in user opens or
  edits it. Only `POST pedigrees/{id}/own/` ("Add to your pedigrees") sets
  `owner` after create, and only on an anonymous one, so it cannot take a
  pedigree from another account. Responses carry `owner` as the asker sees
  it: `"you"`, `"other"` or null.
- These rules are pinned by `PedigreeAccessTests` and stated to users on the
  `/your-data` page (#203, `frontend/src/pages/YourDataPage.tsx`).
  Change that text with any change to them.
- There is no `api/admin.py`, so Django admin shows users only, not
  pedigrees. `Pedigree.data` is plain JSON in the database, readable by
  whoever can read the database. Delete is a hard delete.
- `DELETE /api/auth/me/` deletes the signed-in account (#183, `MeView`,
  `DeleteAccountTests`). The cascade takes every pedigree it owns and its
  My library. Owned pedigrees are deleted, not made anonymous: the user
  asked for their data to go, and an anonymous pedigree would stay on the
  server for anyone with its link. Anonymous pedigrees belong to no account and stay. Staff and
  superuser accounts are refused (delete those in Django admin).
- simplejwt 5.5's refresh serializer calls `User.objects.get()` and turns a
  deleted user into a 500, so `api/auth/token/refresh/` is our
  `RefreshView`, which answers 401 instead.

## Render API (`api/render.py`, #38)

- `GET pedigrees/{id}/svg/`, `GET` and `POST pedigrees/render-svg/` and
  `POST pedigrees/from-ped/` are `@action`s on `PedigreeViewSet`, so `svg`
  uses the same `get_queryset` as retrieve and its access rules cannot
  drift; `StoredSvgAccessTests` pins that. `from-ped` creates through
  `PedigreeSerializer`, so it follows create's rules (anonymous without a
  token, the same validation, all families or none).
- The figure and PED reading are the frontend's TypeScript, run by Node:
  `render.render()` runs `node <render_script> <mode> <options JSON>` with
  the input on stdin, per request, with a timeout (504), an input cap
  checked before reading the body (413), and 503 when node or the script
  is missing. The program is `frontend/src/io/render/cli.ts`, built into
  `frontend/dist-render/render.mjs` by the frontend build (see
  `frontend/src/io/AGENTS.md`, "render/"). Exit 3 is input refused, and its
  JSON goes back to the caller as a 400.
- The input, stdout and stderr can all hold pedigree content: log the mode
  and exit code only, never them.
- `tests_render.py` puts a small Python program in node's place to test
  access, limits and failures without Node; `RealRendererTests` run the
  built program and skip when it is missing (`npm run check` builds it
  first). The docs' `?data=` example and Python recipe are run there too.
- The two GET figures carry a credit line (`_credit` in `views.py`,
  `render_credit` or "Hosted on <host>"); POST figures do not.
- Published images (#280): `PublishedImage`, one per user per pedigree
  (#285), published by the pedigree's owner or, on an anonymous pedigree,
  by any signed-in user, each counted against their own limit (`image` on
  `PedigreeViewSet`), served by `published_image` at
  `/api/images/<token>.<ext>`, under `/api/` so Nginx needs no location
  of its own. The bytes are in the database, so its backups cover them. The
  server draws what it stores from the pedigree the browser sends
  (`json-svg` / `json-png`), never from an uploaded image, so nobody can
  host arbitrary pictures. `usage_stats` counts them, with the most by one
  user, to spot misuse. A publish without `deidentified` needs
  `identifiedConsent` (the family agreed to a public image with names);
  the server cannot check that the pedigree really is de-identified, only
  that the client said which it is. Images are served `X-Robots-Tag:
  noindex`.
- `render-svg` answers any origin (CORS), through django-cors-headers'
  `check_request_enabled` signal in `api/apps.py`, so a page on any site
  can post a pedigree to it. The rest of the API keeps to
  `cors_allowed_origins`; `RenderCorsTests` pins both.
- Answers ignore `Accept` (`_IgnoreAccept`): an `<img>` asks for images,
  and errors are JSON whatever was asked. SVG answers carry a
  `Content-Security-Policy` that allows no scripts, since a figure opened
  on its own is a page of the site.

## Auth

- JWT access tokens live 15 minutes, refresh tokens 7 days and rotate.
- `api/social_auth.py` — Google (ID token verified server-side) and GitHub
  (code exchange) both find-or-create a Django user by email and return a
  token pair.
- There is no username and password sign-in and no registration (#51).
  Tokens are issued only by the two social views and by the `agent_token`
  management command for the page checks; `auth/token/refresh/` renews
  them. Django admin still uses a password (`createsuperuser`), which gives
  no API token. A server with no Google or GitHub client ID has no
  accounts, only anonymous pedigrees, and the login page says so.

## URLs

`peded/urls.py` mounts admin, our token refresh view (`RefreshView`), and `api/urls.py`
(health, pedigrees, tag-presets, auth/me, auth/google, auth/github).

`GET /api/health/` (`api/health.py`, #50) has `authentication_classes = []`
on purpose: with the default JWT authentication a stale token in the request
would turn a healthy app into a 401. It is the URL uptime monitoring polls,
so anything added to it must be cheap and must mean "users are affected" when
it fails.

- It fails on low disk space (`HEALTH_DISK_PATHS`, `HEALTH_DISK_MIN_FREE_MB`,
  from the site config) because `SELECT 1` keeps passing on a full disk while
  every save fails.
- The version is the git commit (`peded/version.py`, cached at import,
  `PEDEDIT_VERSION` overrides). It is returned only when `REMOTE_ADDR` is
  loopback and the request carries no proxy headers, which is `deploy.sh`
  asking Gunicorn directly. Do not put it back in the public answer: the repo
  is public, so a commit tells a scanner which fixes a server is missing. The
  Django test client counts as local; pass `HTTP_X_FORWARDED_PROTO` to test
  the public answer.
- It has its own `head()`. Monitors send `HEAD`, and without it Django runs
  `get()` and Gunicorn logs a warning about the dropped body on every poll.
- Errors and free-space figures are logged, never returned.
  `settings.LOGGING` filters the check out of runserver's request log;
  production does the same in `deploy/gunicorn.conf.py` and the Nginx vhost.

`manage.py usage_stats [--days N] [--json]` (#78) prints signed-in users and
signed-in vs anonymous pedigrees created and edited in the window; `deploy.sh`
runs it at the end. Social login never sets `User.last_login`, so "active
users" means owners of a pedigree touched in the window, and anonymous users
can only be counted as pedigrees. `claude_agent` is excluded.

Static files are served under `djstatic/` so they do not collide with the
Vite build.

## Error reporting (`peded/error_reporting.py`, #49)

Rollbar (pyrollbar), started from the end of `settings.py` only when the site
config has `rollbar_access_token` and `debug` is false. Otherwise `rollbar` is
not imported at all (a test starts a fresh interpreter to check). Rollbar,
not Sentry, because the maintainer's other projects use it with Slack alerts.

**What reports:** `ErrorReportHandler` on the root logger, for every record
at ERROR or above. Unhandled view exceptions arrive that way too: Django logs
them on `django.request` with the request attached, and the handler takes
only the matched route and the method from it. pyrollbar's Django middleware
is deliberately not used, since it hands the SDK the whole request. The
handler skips the `rollbar` logger, or a failed post would report itself.
For that handler to see `django.request`, the `django` logger has no handler
of its own and propagates to root's console handler.

**The scrubbing rule: an item is rebuilt from an allowlist.** `scrub_payload`
(a pyrollbar payload handler, the last step before posting) copies the fields
known to be safe into a new dict and drops the rest, so nothing the SDK
attaches gets through by default. It never sends request bodies, query
strings, headers, cookies, the person, the client IP, local variables and
argument values, `custom`, the server's host name or argv. The context sent is
the matched route pattern (`/api/pedigrees/{pk}/`), and `scrub_payload`
accepts it only if it is one of the URLconf's routes (`known_routes`): a
typed path such as `/p/<surname>/` looks just like a route. A path that
matched no route becomes `[unmatched]`, because the UUID in a pedigree URL is
the edit capability. Anything new you want on an item (custom data, a person,
a fingerprint) must be added to `scrub_payload` with a test in
`api/tests_error_reporting.py`, which sends real requests through the WSGI
handler, keeps the JSON pyrollbar would have posted and searches it for
every name, date, note, token and UUID of its fixture.

- Exception and log messages are the one free-text field. `scrub_text` keeps
  the first line, drops everything between the first and last quote
  character (Python and Postgres quote the values they interpolate) and
  replaces ids, dates, long numbers, emails, URLs and tokens. A logged error
  sends its format string, never its arguments. It cannot catch a name
  interpolated without quotes: never put pedigree content in an exception or
  log message, and use `%r` / `!r` if a value must appear.
- The Django test client skips `WSGIHandler.__call__`, so those tests call
  the handler directly (`_request`) to get a request built as Gunicorn's is.
- `frontend/src/errorReporting/scrub.ts` is the browser's copy of the same
  rules; keep `scrubText` and `scrub_text` in step.
