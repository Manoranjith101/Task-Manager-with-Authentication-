# Task Manager with Authentication

A small, dependency-free task manager built with a Node.js REST API and a browser UI. It demonstrates user registration and login, protected routes, task CRUD, priority management, and JSON-file persistence.

## Requirements

- Node.js 18 or newer

## Run

```bash
npm start
```

Open [http://localhost:3000](http://localhost:3000), create an account, and start managing tasks. User and task data is stored in `data/store.json` (created automatically).

## API

Registration and login return a bearer token. Send it as `Authorization: Bearer <token>` to access protected endpoints.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/register` | Create an account |
| `POST` | `/api/login` | Log in |
| `POST` | `/api/logout` | Log out |
| `GET` | `/api/me` | Get the signed-in user |
| `GET` | `/api/tasks` | List the signed-in user's tasks |
| `POST` | `/api/tasks` | Create a task |
| `PATCH` | `/api/tasks/:id` | Update a task |
| `DELETE` | `/api/tasks/:id` | Delete a task |

Tasks support a title, optional description, `low`/`medium`/`high` priority, and `todo`/`done` status. Passwords are stored as salted scrypt hashes. Session tokens are held in memory, so users must sign in again after a server restart.

Run the test suite with `npm test`.
