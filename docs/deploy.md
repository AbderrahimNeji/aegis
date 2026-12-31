# Deploy Aegis on a server

One Linux machine with Docker is enough. Everything is served from one domain over HTTPS: the console at `/`, the API at
`/api` and Shield at `/v1`. Only ports 80 and 443 are open.

**You need**: a machine with 4 GB of memory (the services use about 1.5 GB at rest with the classifier loaded, and building
the images needs more), Docker with Compose 2.24 or later, and a domain name whose DNS record points to the machine.

```bash
git clone https://github.com/AbderrahimNeji/aegis && cd aegis
cp .env.example .env
```

Fill in `.env`:

```bash
AEGIS_DOMAIN=aegis.example.com
AEGIS_SECRET_KEY=      # openssl rand -hex 32
POSTGRES_PASSWORD=     # openssl rand -hex 24
```

Start it. Caddy gets the certificate by itself:

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
```

## Decide who may attack what

Anybody who can sign up can launch scans, so an open server could be used to attack other people. `AEGIS_TARGETS` limits it:

| Value | Applications allowed | For |
|---|---|---|
| `demo` | the bundled demo bots | a public demo |
| `public` | public internet addresses (default in production) | a server for people you trust |
| `any` | also private addresses | a server inside your own network |

With `public`, connections to private addresses are refused when they open, so a DNS name that points inside your network
does not work either. There are also limits per minute on sign-ins, playground runs and Shield requests, and on the number
of scans running at once (`.env.example`).

## Optional

- **Classifier**: `python3 scripts/get_model.py` downloads the trained model. Run it before starting, or restart `api`,
  `worker` and `shield` afterwards. Without it, Shield uses its rules only.
- **GitHub sign-in**: create an OAuth app with the callback `https://<domain>/api/auth/github/callback`, then set
  `AEGIS_GITHUB_CLIENT_ID` and `AEGIS_GITHUB_CLIENT_SECRET`.
- **Real model** for the demo bots, the attacker and the judge: `AEGIS_LLM_*`. On an open server, visitors spend your credit.

## Operate

```bash
alias aegis='docker compose -f docker-compose.yml -f docker-compose.prod.yml'
aegis logs -f api worker shield
aegis exec -T postgres pg_dump -U aegis aegis | gzip > backup.sql.gz      # back up
git pull && aegis up -d --build                                           # update; migrations run at start
```

Keep `AEGIS_SECRET_KEY` with your backups: it encrypts the API keys of your applications.

## Known limits

- Emails are not verified. GitHub sign-in therefore never opens an existing password account: link it in Settings.
- There is no password reset by email.
- One machine: no high availability.
