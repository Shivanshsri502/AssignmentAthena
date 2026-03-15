# How to Run the Task Management System

If you see `command not found` for `docker`, `mvn`, or `npm`, follow this guide.

---

## 1. Use the right tools

- **Backend:** This project uses **Gradle**, not Maven. Use `gradle` or `./gradlew`, not `mvn`.
- **Databases:** Use **Docker** (or Docker Desktop).
- **Frontend:** Use **Node.js** and **npm** (or `pnpm` / `yarn`).

---

## 2. Check your environment

Open a **new terminal** (so your shell loads `PATH` from `.zshrc` or `.bash_profile`). Then run:

```bash
# Check Java (need 17+)
java -version

# Check Gradle (optional; ./gradlew will download it)
gradle -version

# Check Docker
docker --version
docker compose version

# Check Node and npm
node -v
npm -v
```

If any command is not found:

| Tool    | Install / fix |
|--------|----------------|
| **Java 17+** | Install [OpenJDK 17](https://adoptium.net/) (macOS: download .pkg; no Homebrew needed) |
| **Gradle**   | **No Homebrew?** Run once from project root: `sh scripts/setup-gradle-wrapper.sh` — this downloads Gradle and creates `./gradlew` in both services. Then use `./gradlew bootRun` in `auth-service` and `task-service`. Or install manually from [gradle.org/releases](https://gradle.org/releases/) (binary-only zip, unzip, add `gradle-8.5/bin` to your PATH). |
| **Docker**   | Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) (macOS: download .dmg; no Homebrew needed) |
| **Node/npm** | Install [Node.js LTS](https://nodejs.org/) (macOS: download .pkg; includes npm) |

---

## 3. Run step by step

Use **three separate terminals** (or run backend services in the background).

### Terminal 1 – Databases (do this first)

**If you see "Connection to localhost:5432 refused", the databases are not running.** Start them before the auth or task service.

```bash
cd /Users/shivanshsrivastava/Desktop/Assignment
docker compose up -d
# Or: docker-compose up -d
```

Make sure **Docker Desktop is running** (open the app if needed). Wait ~10 seconds, then check:

```bash
docker compose ps
```

Both `postgres-auth` and `postgres-task` should be “Up (healthy)”.

---

### Terminal 2 – Auth service (Gradle, not Maven)

```bash
cd /Users/shivanshsrivastava/Desktop/Assignment/auth-service
./gradlew bootRun
```

If you see `./gradlew: No such file or directory`:

**Option A – No Homebrew / no Gradle installed:** From the project root, run once:

```bash
sh scripts/setup-gradle-wrapper.sh
```

This downloads Gradle and creates `./gradlew` in `auth-service` and `task-service`. Then:

```bash
cd auth-service
./gradlew bootRun
```

**Option B – Homebrew:** Install Gradle, then generate the wrapper in each service:
   ```bash
   brew install gradle
   cd /path/to/Assignment/auth-service && gradle wrapper
   cd /path/to/Assignment/task-service && gradle wrapper
   ```
   Then use `./gradlew bootRun` in each service.

**Option C – Use Gradle directly:** If `gradle` is in your PATH, you can run `gradle bootRun` instead of `./gradlew bootRun`.

Wait until you see something like “Started AuthServiceApplication”.

---

### Terminal 3 – Task service (Gradle, not Maven)

```bash
cd /Users/shivanshsrivastava/Desktop/Assignment/task-service
./gradlew bootRun
```

(Same as auth-service: use `gradle wrapper` then `./gradlew bootRun`, or just `gradle bootRun`.)

Wait until you see “Started TaskServiceApplication”.

---

### Terminal 4 – Frontend (npm, not Maven)

```bash
cd /Users/shivanshsrivastava/Desktop/Assignment/frontend
npm install
npm run dev
```

If `npm` is not found, install Node.js from [nodejs.org](https://nodejs.org/) and open a new terminal.

When Vite is ready, open: **http://localhost:3000**

---

## 4. Quick reference

| Step   | Command (from project root)        | Port  |
|--------|------------------------------------|-------|
| DBs    | `docker compose up -d`            | 5432, 5433 |
| Auth   | `cd auth-service && ./gradlew bootRun` | 8081 |
| Task   | `cd task-service && ./gradlew bootRun` | 8082 |
| UI     | `cd frontend && npm install && npm run dev` | 3000 |

**Summary:** Use **Gradle** for the backend (not Maven), **Docker** for Postgres, and **npm** for the React app. If a command is not found, install that tool or open a new terminal so your PATH is loaded.
