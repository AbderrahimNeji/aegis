# Deploy Aegis on a server

One Linux machine with Docker is enough. Everything is served from one domain over HTTPS: the console at `/`, the API at
`/api` and Shield at `/v1`. Only ports 80 and 443 are open.

**You need**: a machine with 4 GB of memory (the services use about 1.5 GB at rest with the classifier loaded, and building
the images needs more), x86 or ARM, with ports 80 and 443 open in the provider's firewall.

## Install

On the server:

```bash
git clone https://github.com/AbderrahimNeji/aegis && cd aegis
./deploy/install.sh                      # or: ./deploy/install.sh aegis.example.com
```

The script installs Docker if needed, writes `.env` with random secrets, downloads the Shield classifier, builds and starts
everything, then waits until the site answers over HTTPS. You can run it again: it keeps your settings.

- **Without a domain**, it uses `aegis-<ip>.sslip.io`, a free public DNS service that points to the server's address. It is
  good for a demo. This name shares its certificate limits with all the users of sslip.io, so prefer your own domain for
  anything lasting.
- **With a domain**, first create a DNS record of type A that points to the server.
- **Public demo by default**: visitors can only attack the bundled demo bots (`AEGIS_TARGETS=demo`), and the offline engine
  costs nothing.

The script sets `COMPOSE_FILE` in `.env`, so plain `docker compose` commands use the production files in that folder.

## Decide who may attack what

Anybody who can sign up can launch scans, so an open server could be used to attack other people. `AEGIS_TARGETS` limits it:

| Value | Applications allowed | For |
|---|---|---|
| `demo` | the bundled demo bots | a public demo (set by the script) |
| `public` | public internet addresses (default in production without the script) | a server for people you trust |
| `any` | also private addresses | a server inside your own network |

With `public`, connections to private addresses are refused when they open, so a DNS name that points inside your network
does not work either. There are also limits per minute on sign-ins, playground runs and Shield requests, and on the number
of scans running at once (`.env.example`).

## Optional

- **GitHub sign-in**: create an OAuth app with the callback `https://<domain>/api/auth/github/callback`, then set
  `AEGIS_GITHUB_CLIENT_ID` and `AEGIS_GITHUB_CLIENT_SECRET`.
- **Real model** for the demo bots, the attacker and the judge: `AEGIS_LLM_*`. On an open server, visitors spend your credit.

## Operate

```bash
docker compose logs -f api worker shield
docker compose exec -T postgres pg_dump -U aegis aegis | gzip > backup.sql.gz      # back up
git pull && ./deploy/install.sh                                           # update; migrations run at start
```

Keep `.env` with your backups: `AEGIS_SECRET_KEY` encrypts the API keys of your applications.

## Known limits

- Emails are not verified. GitHub sign-in therefore never opens an existing password account: link it in Settings.
- There is no password reset by email.
- One machine: no high availability.
