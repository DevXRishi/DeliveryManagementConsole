# BeRAM Pvt Ltd — Delivery Management Console

Full-stack delivery operations console built with Node.js, Express 5, PostgreSQL, Socket.IO, React 19, Vite, Tailwind CSS v4, and Leaflet.

---

## Architecture Overview

- **Backend (`backend/`)**: REST API (`/api/auth`, `/api/stores`, `/api/riders`, `/api/orders`, `/api/reports`), Socket.IO real-time server (`/socket.io`), database-authoritative JWT RBAC (`admin` and `rider`), server-side automatic 2-minute order cancellation worker, and 1-second rider movement/delivery worker.
- **Frontend (`frontend/`)**: Admin Console (Overview, Live Map, Orders, Riders, Stores, Reports) and Rider Portal (`/rider`) served in production by Nginx with reverse proxying for `/api/` and WebSocket `/socket.io/`.
- **Database (`postgres`)**: PostgreSQL 16 with persistent storage and transactional active-order capacity guards (maximum 2 concurrent active orders per rider).

---

## Running with Docker Compose

### Prerequisites

- Docker Desktop or Docker Engine with Docker Compose v2 (`docker compose version`).
- Available host ports `3000` (frontend), `5000` (localhost-bound backend API), and `5432` (localhost-bound PostgreSQL), or override them in `.env`.

### 1. Create root `.env`

Copy the template environment file in the repository root and set your own secrets:

- **macOS / Linux / Git Bash:**

  ```bash
  cp .env.example .env
  ```

- **Windows PowerShell:**

  ```powershell
  Copy-Item .env.example .env
  ```

Set required values in `.env` before starting:

- `POSTGRES_PASSWORD`: strong password for PostgreSQL.
- `JWT_SECRET`: random string of at least 32 characters (for example, `openssl rand -hex 32`). Startup fails if `JWT_SECRET` is empty, under 32 characters, or starts with `replace_with_`.
- `SEED_ADMIN_PASSWORD` and `SEED_RIDER_PASSWORD`: required when `AUTO_SEED_ON_STARTUP=true` (can remain unset when `AUTO_SEED_ON_STARTUP=false`).
- `CLIENT_URL`: must match `FRONTEND_PORT` if you change it from `3000` (for example, `FRONTEND_PORT=8080` requires `CLIENT_URL=http://localhost:8080,http://127.0.0.1:8080`).

### 2. Build and start the stack

```bash
docker compose up --build
```

Startup flow:

1. `postgres` starts and passes `pg_isready` health checks (`postgres_data` persistent volume).
2. `backend` runs `scripts/dockerStart.js`, which validates JWT and worker configuration first, initializes schema idempotently (`initDb.js`), runs idempotent local Compose demo seed scripts (`seedUsers.js`, `seedStores.js`, `seedRiders.js`, and `seedOrders.js`) when `AUTO_SEED_ON_STARTUP=true`, clears `SEED_*` variables from `process.env`, and starts the Express + Socket.IO server and background workers (`src/server.js`).
3. `frontend` waits until `/api/health/db` reports healthy, then serves the production Vite build on Nginx.

> **Important:** Run only a single `backend` instance (`replicas: 1`) because the auto-cancel and rider-movement workers execute in-process.

### 3. Application URLs

- **Frontend (Nginx)**: `http://localhost:3000`
- **Backend Health Check (localhost only)**: `http://localhost:5000/api/health` and `http://localhost:5000/api/health/db`
- **PostgreSQL (localhost only)**: `127.0.0.1:5432`

### 4. Demo Login Credentials

Accounts are provisioned from your `.env` values by `seedUsers.js` and `seedRiders.js` (existing password hashes are never overwritten on restart):

- **Admin Console**: email configured in `SEED_ADMIN_EMAIL` (default `admin@gmail.com`) with password configured in `SEED_ADMIN_PASSWORD`.
- **Primary Demo Rider (`Rider #1` in seeded order)**: email configured in `SEED_RIDER_EMAIL` (default `rider@gmail.com`) with password configured in `SEED_RIDER_PASSWORD`.
- **Additional Demo Riders**: `rider2@delivery.local` through `rider10@delivery.local` (seeded by `seedRiders.js` using the password configured in `SEED_RIDER_PASSWORD`).

### 5. Logs, Stopping, and Volume Management

- View live logs across all services:

  ```bash
  docker compose logs -f
  ```

- View backend logs only:

  ```bash
  docker compose logs -f backend
  ```

- Stop containers while **preserving** the PostgreSQL volume and data:

  ```bash
  docker compose down
  ```

- **Warning — Delete persistent database volume:** To wipe all database tables and data completely (destructive):

  ```bash
  docker compose down -v
  ```

### 6. Manual Database Initialization and Reseeding

If you set `AUTO_SEED_ON_STARTUP=false` in `.env`, or want to run initialization/seed steps manually against the running `postgres` service (note `seedUsers` and `seedRiders` require `SEED_ADMIN_*` / `SEED_RIDER_*` env values; `db:seed-orders` requires explicit `ALLOW_PROD_SEED=true` when invoked directly via CLI under `NODE_ENV=production`):

```bash
docker compose run --rm backend npm run db:init
docker compose run --rm backend npm run db:seed-users
docker compose run --rm backend npm run db:seed-stores
docker compose run --rm backend npm run db:seed-riders
docker compose run --rm -e ALLOW_PROD_SEED=true backend npm run db:seed-orders
```

All schema and seed scripts are idempotent and will not duplicate existing demo records or overwrite existing user passwords.
