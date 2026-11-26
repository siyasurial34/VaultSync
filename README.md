# VaultSync (full stack: React + Express + MongoDB)

**Secure document collection, verification and controlled sharing for organizations (colleges, companies, offices).**

| Layer | Technology |
|-------|------------|
| Frontend | React 18, Vite, React Router 6, fetch API, Context API, custom hooks |
| Backend | Node.js, Express 5, REST API, JWT, bcrypt, Multer, express-validator, helmet, CORS, morgan |
| Database | MongoDB with Mongoose (works with local MongoDB or MongoDB Atlas) |
| Tests | `node:test` + supertest (63 API tests), Playwright browser check (41 checks), Postman collection |

## The problem it solves
Organizations collect documents (fee receipts, certificates, ID proofs, internship letters) over WhatsApp, email and paper.
There is no single place to ask for and track them, no verification trail, personal files get forwarded to many people,
links never expire and owners never know who opened their file.

VaultSync is **privacy-first**:
- Every person has a **private vault**. Nobody else, including Admin and Manager, can browse it (enforced in every database query).
- Staff create **document requests**. People submit **one chosen document** (consent-based); only the person who created the request can open it, then approve or reject with a reason.
- Files are shared with outsiders via **expiring, password-protected, download-limited links**.
- Owners see **who accessed their documents** (audit trail).
- Documents with a **validity date** trigger expiry warnings. The Admin publishes **announcements**.

## How to run
Requires **Node.js 18+** and **MongoDB** (local install, or a free MongoDB Atlas cluster).

```bash
# 1. Install both parts
npm install
npm --prefix server install

# 2. Configure the server
cp server/.env.example server/.env
#    edit server/.env: put your MongoDB address in MONGODB_URI and a long random JWT_SECRET
#    local:  mongodb://127.0.0.1:27017/vaultsync
#    Atlas:  mongodb+srv://<user>:<password>@<cluster>.mongodb.net/vaultsync

# 3. Load the demo data (this EMPTIES the database first)
npm run seed

# 4. Start the API (terminal 1) and the React app (terminal 2)
npm run server        # http://localhost:5000/api
npm run dev           # http://localhost:5173
```

### MongoDB Atlas in 5 steps
1. Create a free account and a free cluster at mongodb.com/atlas.
2. *Database Access*: add a database user (username + password).
3. *Network Access*: allow your IP address (or `0.0.0.0/0` for a class demo).
4. *Connect > Drivers*: copy the connection string and put it in `MONGODB_URI` (add `/vaultsync` before the `?`).
5. Run `npm run seed`, then start the server.

### Demo logins
| Role    | Email                  | Password   |
|---------|------------------------|------------|
| Admin   | admin@vaultsync.com    | admin123   |
| Manager | manager@vaultsync.com  | manager123 |
| User    | user@vaultsync.com     | user123    |
| User 2  | kabir@vaultsync.com    | user123    |

Demo share links: `http://localhost:5173/#/share/demo1234abcd` (public) and `.../#/share/secure5678xy` (password `vault123`).
To reset the demo data run `npm run seed` again.

## Who can do what (enforced by the API)
| Action                                       | Admin        | Manager      | User |
|----------------------------------------------|--------------|--------------|------|
| Own private vault (upload, share, versions)  | Yes          | Yes          | Yes  |
| See other people's vault                     | No           | No           | No   |
| Create document requests                     | Yes          | Yes          | No   |
| Open / approve submissions                   | Own requests | Own requests | No   |
| See progress of all requests                 | Yes          | Own only     | No   |
| Manage users and roles                       | Yes          | No           | No   |
| Read announcements                           | Yes          | Yes          | Yes  |
| Create / edit / delete announcements         | Yes          | No           | No   |
| See expired announcements                    | Yes          | No           | No   |

## Project structure
```
vaultsync-react/
├── package.json, vite.config.js      React app (Vite proxy forwards /api to the server)
├── src/
│   ├── main.jsx, App.jsx             entry point, nested routes
│   ├── api/client.js                 the only place that calls the server (fetch, JWT header, errors, upload progress)
│   ├── context/AuthContext.jsx       logged-in user, login / logout (Context API)
│   ├── hooks/useApi.js               useApi (loading / error / data) and useDebounce
│   ├── components/                   Layout, Protected + RequireRole, Modal, Toast, Badges, Async (loading, error, pager)
│   ├── pages/                        Login, Dashboard, Documents, Requests, Announcements, Shared, SharePage, Activity, Users
│   └── lib/                          format helpers, constants
├── server/
│   ├── .env.example                  settings (never commit the real .env)
│   └── src/
│       ├── server.js, app.js         connect to MongoDB, build the Express app
│       ├── config.js                 environment variables
│       ├── models/                   Mongoose schemas: User, Document, ShareLink, DocRequest, Submission, Announcement, ActivityLog
│       ├── routes/                   auth, users, documents, links, share, requests, submissions, announcements, activity, dashboard
│       ├── middleware/               auth (JWT + roles), validate, upload (Multer), error handling
│       ├── utils/                    HttpError, pagination, serializers, activity log helper
│       └── seed.js                   demo data
├── server/tests/                     API integration tests
├── e2e/browser-check.cjs             Playwright browser check
└── docs/                             Postman collection, diagrams
```

## API overview
All routes start with `/api`. Errors are JSON: `{ "message": "...", "fields": { "title": "..." }, "code": "..." }`.

| Area | Endpoints |
|------|-----------|
| Auth | `POST /auth/register`, `POST /auth/login`, `GET /auth/me`, `POST /auth/logout` |
| Users (Admin) | `GET /users`, `POST /users`, `PATCH /users/:id`, `DELETE /users/:id`; `GET /users/directory` (Admin, Manager) |
| My Vault | `GET /documents` (q, type, category, folder, favorite, expiring, sort, page, limit), `POST /documents` (Multer, many files), `PATCH/DELETE /documents/:id`, `POST /documents/:id/versions`, `POST /documents/:id/restore`, `GET /documents/:id/download` |
| Share links | `GET/POST /links`, `PATCH /links/:id/revoke`; public: `GET /share/:token`, `POST /share/:token/open`, `POST /share/:token/download` |
| Requests | `GET/POST /requests`, `GET /requests/:id`, `POST /requests/:id/submissions` |
| Submissions | `POST /submissions/:id/withdraw`, `POST /submissions/:id/review`, `GET /submissions/:id/download` |
| Announcements | `GET /announcements` (everyone), `POST/PUT/DELETE /announcements/:id` (Admin) |
| Other | `GET /dashboard`, `GET /activity`, `GET /health` |

Status codes used: 200, 201, 400 (validation), 401 (not logged in / bad token), 403 (not allowed), 404 (not found, also used when a record belongs to someone else), 409 (conflict), 410 (link expired / revoked / used up).
Import `docs/VaultSync.postman_collection.json` into Postman to try every endpoint (run a Login request first).

## CE-2 syllabus: where each topic is in the project
| Syllabus topic | Where |
|----------------|-------|
| Node.js setup, modules (ES modules `import`), npm scripts, package.json | `server/package.json`, every file uses `import` / `export` |
| File system, path, streams | `server/src/middleware/upload.js`, `res.download()` streams files in `routes/documents.routes.js` |
| Environment variables, dotenv | `server/src/config.js`, `server/.env.example`, `.env.example` |
| Express setup, middleware, routing, route params, query params, body parsing | `server/src/app.js`, `routes/*.js`, `express.json()`, `req.params`, `req.query` |
| REST API design, CRUD endpoints, status codes | `routes/documents.routes.js`, `announcements.routes.js`, `users.routes.js` |
| Custom middleware, error-handling middleware | `middleware/auth.js`, `validate.js`, `error.js` |
| Validation and sanitization | `express-validator` rules (`trim`, `toLowerCase`, `isEmail`, `isMongoId`), regex escaping in `utils/pagination.js` |
| Authentication, JWT, password hashing | `routes/auth.routes.js`, `middleware/auth.js`, bcrypt hook in `models/User.js` |
| Protected routes, role-based access | `authenticate` + `requireRole(...)` in routes; `Protected` + `RequireRole` in React |
| File upload, Multer | `middleware/upload.js`, `POST /documents`, `POST /documents/:id/versions` |
| Testing APIs with Postman | `docs/VaultSync.postman_collection.json`, plus `server/tests` |
| MongoDB setup and Atlas | `server/.env.example`, steps above |
| Mongoose schemas, models, validation | `server/src/models/*.js` |
| CRUD, queries, find | `routes/*.js` (`find`, `findOne`, `create`, `updateMany`, `deleteOne`, `countDocuments`) |
| Populate, referencing vs embedding | References: `owner`, `createdBy`, `assignees` (+ `populate`). Embedded: document `versions`, submission `history` |
| Aggregation | `Document.storageByFolder` (`$match`, `$unwind`, `$group`, `$sort`), shown on the dashboard |
| Indexing, compound indexes, performance | `{ owner, uploadedAt }`, `{ owner, folder }`, unique `{ request, user }`, `{ createdBy, createdAt }` |
| Mongoose middleware, virtuals, static and instance methods | `pre('save')` password hash, `Document.current` virtual, `Document.usedBytes`, `ShareLink.status()`, `User.comparePassword()` |
| Custom errors | `utils/HttpError.js` and `middleware/error.js` |
| Logging, ESLint, debugging | `morgan`, `npm --prefix server run lint` |
| React: JSX, components, props, state, hooks, forms, controlled components, lists, keys | all of `src/` |
| `useContext`, Context API | `context/AuthContext.jsx`, `components/Toast.jsx` |
| `useReducer` | create-request form in `pages/Requests.jsx` |
| Custom hooks | `hooks/useApi.js` (`useApi`, `useDebounce`), `lib/hooks.js` |
| React Router: route params, nested routes | `App.jsx` (`Protected` layout route + `RequireRole`), `/share/:token` |
| API integration with fetch | `src/api/client.js` |
| CORS, proxy | `cors()` in `server/src/app.js`; Vite proxy in `vite.config.js` |
| Auth flow, JWT storage, login / logout, role-based UI | `AuthContext.jsx`, `Layout.jsx` |
| Loading and error states, file upload with progress bar, search, filters, pagination, form validation | `components/Async.jsx`, `pages/Documents.jsx` (XHR progress), every list page |
| Integration testing | `server/tests/api.test.js`, `e2e/browser-check.cjs` |

## Tests
```bash
npm test                         # 63 API tests (needs MongoDB; uses its own database "vaultsync_test")
npm --prefix server run lint     # ESLint
# Browser check (optional): npm i -D playwright, start the API and the React app, run  npm run seed  then
node e2e/browser-check.cjs
```
Set `MONGODB_URI_TEST` to run the tests against another MongoDB.

## Honest limits of this version
- Files are stored on the server's disk (`server/uploads`). A production system would use cloud storage such as AWS S3.
- The JWT is kept in `localStorage`, which is simple but readable by any script on the page; production systems often use httpOnly cookies. There is no refresh token, rate limiting or HTTPS setup yet.
- Anyone can register, but only as a plain User; the Admin promotes people.
- Not built yet: OCR search, duplicate detection, email reminders, Redis cache, Docker.
- The MongoDB aggregation and all other queries were tested here against a MongoDB-compatible server (FerretDB), because a real `mongod` could not be downloaded in the build environment. One test (the storage aggregation) is skipped there and runs only against real MongoDB or Atlas, so run `npm test` once on your own MongoDB to confirm all 64 pass.
