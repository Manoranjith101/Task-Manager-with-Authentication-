const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");
const { randomBytes, randomUUID } = require("node:crypto");
const { hashPassword, verifyPassword } = require("./auth");
const { JsonStore } = require("./store");

const PUBLIC_DIR = path.join(__dirname, "..", "public");
const DATA_FILE = path.join(__dirname, "..", "data", "store.json");
const MAX_BODY_BYTES = 16 * 1024;
const priorities = new Set(["low", "medium", "high"]);
const statuses = new Set(["todo", "done"]);
const staticFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]]
]);

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff"
  });
  response.end(JSON.stringify(payload));
}

async function readJson(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body) > MAX_BODY_BYTES) {
      const error = new Error("Request body is too large");
      error.status = 413;
      throw error;
    }
  }

  try {
    const value = JSON.parse(body);
    if (value === null || Array.isArray(value) || typeof value !== "object") {
      throw new Error("JSON body must be an object");
    }
    return value;
  } catch {
    const error = new Error("Request body must be a JSON object");
    error.status = 400;
    throw error;
  }
}

function bearerToken(request) {
  const match = /^Bearer ([\w-]+)$/.exec(request.headers.authorization || "");
  return match?.[1];
}

function validString(value, maxLength) {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= maxLength;
}

function createServer(store) {
  const sessions = new Map();

  return http.createServer(async (request, response) => {
    response.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'");
    response.setHeader("Referrer-Policy", "no-referrer");

    const url = new URL(request.url, "http://localhost");
    const route = `${request.method} ${url.pathname}`;

    try {
      if (request.method === "GET" && staticFiles.has(url.pathname)) {
        const [fileName, contentType] = staticFiles.get(url.pathname);
        const content = await fs.readFile(path.join(PUBLIC_DIR, fileName));
        response.writeHead(200, {
          "Content-Type": contentType,
          "X-Content-Type-Options": "nosniff"
        });
        response.end(content);
        return;
      }

      if (route === "POST /api/register" || route === "POST /api/login") {
        const input = await readJson(request);
        const username = typeof input.username === "string" ? input.username.trim().toLowerCase() : "";
        const password = input.password;
        const isRegistration = route === "POST /api/register";

        if (!/^[a-z0-9_]{3,32}$/.test(username)) {
          sendJson(response, 400, { error: "Username must be 3–32 characters and contain only letters, numbers, or underscores." });
          return;
        }
        if (typeof password !== "string" || password.length > 128 || (isRegistration && password.length < 8)) {
          if (isRegistration) {
            sendJson(response, 400, { error: "Password must be 8–128 characters." });
          } else {
            sendJson(response, 401, { error: "Username or password is incorrect." });
          }
          return;
        }

        let user = store.findUserByUsername(username);
        if (isRegistration) {
          if (user) {
            sendJson(response, 409, { error: "That username is already taken." });
            return;
          }
          user = { id: randomUUID(), username, passwordHash: await hashPassword(password) };
          await store.addUser(user);
        } else if (!user || !(await verifyPassword(password, user.passwordHash))) {
          sendJson(response, 401, { error: "Username or password is incorrect." });
          return;
        }

        const token = randomBytes(32).toString("base64url");
        sessions.set(token, user.id);
        sendJson(response, route === "POST /api/register" ? 201 : 200, {
          token,
          user: { id: user.id, username: user.username }
        });
        return;
      }

      if (route.startsWith("POST /api/") || route.startsWith("GET /api/") || route.startsWith("PATCH /api/") || route.startsWith("DELETE /api/")) {
        const token = bearerToken(request);
        const userId = token && sessions.get(token);
        const user = userId && store.findUserById(userId);
        if (!user) {
          sendJson(response, 401, { error: "Sign in to access this resource." });
          return;
        }

        if (route === "GET /api/me") {
          sendJson(response, 200, { user: { id: user.id, username: user.username } });
          return;
        }

        if (route === "POST /api/logout") {
          sessions.delete(token);
          sendJson(response, 200, { message: "Signed out." });
          return;
        }

        if (route === "GET /api/tasks") {
          const tasks = store.getTasksForUser(user.id)
            .sort((a, b) => ["high", "medium", "low"].indexOf(a.priority) - ["high", "medium", "low"].indexOf(b.priority) || b.createdAt.localeCompare(a.createdAt));
          sendJson(response, 200, { tasks });
          return;
        }

        if (route === "POST /api/tasks") {
          const input = await readJson(request);
          const title = typeof input.title === "string" ? input.title.trim() : "";
          const description = typeof input.description === "string" ? input.description.trim() : "";
          const priority = input.priority ?? "medium";
          if (!validString(title, 120) || description.length > 1000 || typeof input.description !== "undefined" && typeof input.description !== "string" || !priorities.has(priority)) {
            sendJson(response, 400, { error: "Provide a title (up to 120 characters), optional description (up to 1000), and valid priority." });
            return;
          }
          const now = new Date().toISOString();
          const task = { id: randomUUID(), userId: user.id, title, description, priority, status: "todo", createdAt: now, updatedAt: now };
          await store.addTask(task);
          sendJson(response, 201, { task });
          return;
        }

        const taskMatch = /^\/api\/tasks\/([0-9a-f-]+)$/i.exec(url.pathname);
        if (taskMatch && (request.method === "PATCH" || request.method === "DELETE")) {
          const task = store.findTaskForUser(taskMatch[1], user.id);
          if (!task) {
            sendJson(response, 404, { error: "Task not found." });
            return;
          }

          if (request.method === "DELETE") {
            await store.deleteTask(task);
            sendJson(response, 200, { message: "Task deleted." });
            return;
          }

          const input = await readJson(request);
          const updates = {};
          if ("title" in input) {
            if (!validString(input.title, 120)) {
              sendJson(response, 400, { error: "Title must be 1–120 characters." });
              return;
            }
            updates.title = input.title.trim();
          }
          if ("description" in input) {
            if (typeof input.description !== "string" || input.description.trim().length > 1000) {
              sendJson(response, 400, { error: "Description must be at most 1000 characters." });
              return;
            }
            updates.description = input.description.trim();
          }
          if ("priority" in input) {
            if (!priorities.has(input.priority)) {
              sendJson(response, 400, { error: "Priority must be low, medium, or high." });
              return;
            }
            updates.priority = input.priority;
          }
          if ("status" in input) {
            if (!statuses.has(input.status)) {
              sendJson(response, 400, { error: "Status must be todo or done." });
              return;
            }
            updates.status = input.status;
          }
          if (Object.keys(updates).length === 0) {
            sendJson(response, 400, { error: "Provide at least one valid task field to update." });
            return;
          }

          await store.updateTask(task, updates);
          sendJson(response, 200, { task });
          return;
        }

        sendJson(response, 404, { error: "API endpoint not found." });
        return;
      }

      sendJson(response, 404, { error: "Not found." });
    } catch (error) {
      if (error.status) {
        sendJson(response, error.status, { error: error.message });
      } else {
        console.error("Request failed:", error);
        sendJson(response, 500, { error: "An unexpected server error occurred." });
      }
    }
  });
}

async function start() {
  const store = new JsonStore(DATA_FILE);
  await store.load();
  const server = createServer(store);
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, () => {
    console.log(`Task Manager is running at http://localhost:${port}`);
  });
}

if (require.main === module) {
  start().catch((error) => {
    console.error("Could not start the Task Manager:", error);
    process.exitCode = 1;
  });
}

module.exports = { createServer };
