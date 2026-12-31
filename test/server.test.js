const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");
const { JsonStore } = require("../src/store");
const { createServer } = require("../src/server");

test("authenticated users can manage only their own persistent tasks", async (t) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "task-manager-"));
  const store = new JsonStore(path.join(directory, "store.json"));
  await store.load();
  const server = createServer(store);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    await fs.rm(directory, { recursive: true, force: true });
  });

  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const request = (url, method = "GET", body, token) => fetch(`${baseUrl}${url}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });

  const homepage = await request("/");
  assert.equal(homepage.status, 200);
  assert.match(await homepage.text(), /Task Manager/);

  const denied = await request("/api/tasks");
  assert.equal(denied.status, 401);

  const registration = await request("/api/register", "POST", { username: "alice", password: "correct-horse" });
  assert.equal(registration.status, 201);
  const { token } = await registration.json();
  assert.ok(token);

  const invalidUsername = await request("/api/register", "POST", { username: "alice@example.com", password: "correct-horse" });
  assert.equal(invalidUsername.status, 400);
  assert.match((await invalidUsername.json()).error, /Username must be/);

  const shortRegistrationPassword = await request("/api/register", "POST", { username: "charlie", password: "short" });
  assert.equal(shortRegistrationPassword.status, 400);
  assert.match((await shortRegistrationPassword.json()).error, /Password must be/);

  const duplicateRegistration = await request("/api/register", "POST", { username: "ALICE", password: "another-pass" });
  assert.equal(duplicateRegistration.status, 409);

  const invalidLogin = await request("/api/login", "POST", { username: "alice", password: "wrong-password" });
  assert.equal(invalidLogin.status, 401);

  const login = await request("/api/login", "POST", { username: "ALICE", password: "correct-horse" });
  assert.equal(login.status, 200);
  const loginResult = await login.json();
  assert.equal(loginResult.user.username, "alice");
  assert.ok(loginResult.token);

  const invalidTask = await request("/api/tasks", "POST", { title: " " }, token);
  assert.equal(invalidTask.status, 400);

  const created = await request("/api/tasks", "POST", {
    title: "Prepare demo",
    description: "Finish the CRUD walkthrough",
    priority: "high"
  }, token);
  assert.equal(created.status, 201);
  const { task } = await created.json();
  assert.equal(task.status, "todo");

  const persistedData = JSON.parse(await fs.readFile(store.filePath, "utf8"));
  assert.equal(persistedData.tasks.length, 1);
  assert.equal(persistedData.users[0].passwordHash.includes("correct-horse"), false);

  const edited = await request(`/api/tasks/${task.id}`, "PATCH", { priority: "low", status: "done" }, token);
  assert.equal(edited.status, 200);
  assert.deepEqual((await edited.json()).task.priority, "low");

  const secondRegistration = await request("/api/register", "POST", { username: "bob", password: "another-pass" });
  const secondUser = await secondRegistration.json();
  const inaccessible = await request(`/api/tasks/${task.id}`, "DELETE", undefined, secondUser.token);
  assert.equal(inaccessible.status, 404);

  const deleted = await request(`/api/tasks/${task.id}`, "DELETE", undefined, token);
  assert.equal(deleted.status, 200);
  const logout = await request("/api/logout", "POST", {}, token);
  assert.equal(logout.status, 200);
  const expired = await request("/api/tasks", "GET", undefined, token);
  assert.equal(expired.status, 401);
});
