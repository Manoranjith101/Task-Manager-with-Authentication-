const authView = document.querySelector("#auth-view");
const tasksView = document.querySelector("#tasks-view");
const authForm = document.querySelector("#auth-form");
const authMessage = document.querySelector("#auth-message");
const taskForm = document.querySelector("#task-form");
const taskMessage = document.querySelector("#task-message");
const taskList = document.querySelector("#task-list");
const taskFilter = document.querySelector("#task-filter");

let token = localStorage.getItem("task-manager-token");
let authMode = "login";
let tasks = [];

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body) headers["Content-Type"] = "application/json";

  const response = await fetch(path, { ...options, headers });
  const payload = await response.json();
  if (!response.ok) {
    if (response.status === 401) signOut(false);
    throw new Error(payload.error || "Something went wrong.");
  }
  return payload;
}

function setMessage(element, message, isError = false) {
  element.textContent = message;
  element.classList.toggle("error", isError);
}

function showAuth() {
  authView.hidden = false;
  tasksView.hidden = true;
}

function showTasks(username) {
  authView.hidden = true;
  tasksView.hidden = false;
  document.querySelector("#account-name").textContent = username;
}

function setAuthMode(mode) {
  authMode = mode;
  const isLogin = mode === "login";
  document.querySelector("#login-tab").classList.toggle("active", isLogin);
  document.querySelector("#login-tab").setAttribute("aria-selected", String(isLogin));
  document.querySelector("#register-tab").classList.toggle("active", !isLogin);
  document.querySelector("#register-tab").setAttribute("aria-selected", String(!isLogin));
  document.querySelector("#auth-submit").textContent = isLogin ? "Sign in" : "Create account";
  document.querySelector("#password").autocomplete = isLogin ? "current-password" : "new-password";
  document.querySelector("#password").minLength = isLogin ? 1 : 8;
  document.querySelector("#auth-hint").textContent = isLogin
    ? "Enter the username you registered with."
    : "Username: 3–32 letters, numbers, or underscores. Password: 8–128 characters.";
  setMessage(authMessage, "");
}

async function loadTasks() {
  const result = await api("/api/tasks");
  tasks = result.tasks;
  renderTasks();
}

function renderTasks() {
  taskList.replaceChildren();
  const visibleTasks = tasks.filter((task) => taskFilter.value === "all" || task.status === taskFilter.value);
  document.querySelector("#task-count").textContent = `(${visibleTasks.length})`;
  document.querySelector("#empty-state").hidden = visibleTasks.length > 0;

  for (const task of visibleTasks) {
    const item = document.createElement("li");
    item.className = `task-item${task.status === "done" ? " is-done" : ""}`;

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = task.status === "done";
    checkbox.setAttribute("aria-label", `Mark ${task.title} ${checkbox.checked ? "not done" : "done"}`);
    checkbox.addEventListener("change", () => updateTask(task.id, { status: checkbox.checked ? "done" : "todo" }));

    const content = document.createElement("div");
    content.className = "task-content";
    const title = document.createElement("h3");
    title.textContent = task.title;
    content.append(title);
    if (task.description) {
      const description = document.createElement("p");
      description.textContent = task.description;
      content.append(description);
    }

    const priority = document.createElement("span");
    priority.className = `priority priority-${task.priority}`;
    priority.textContent = task.priority;

    const actions = document.createElement("div");
    actions.className = "task-actions";
    const edit = document.createElement("button");
    edit.className = "icon-button";
    edit.type = "button";
    edit.textContent = "Edit";
    edit.setAttribute("aria-label", `Edit ${task.title}`);
    edit.addEventListener("click", () => beginEdit(task));
    const remove = document.createElement("button");
    remove.className = "icon-button delete-button";
    remove.type = "button";
    remove.textContent = "Delete";
    remove.setAttribute("aria-label", `Delete ${task.title}`);
    remove.addEventListener("click", () => deleteTask(task));
    actions.append(edit, remove);

    item.append(checkbox, content, priority, actions);
    taskList.append(item);
  }
}

function beginEdit(task) {
  document.querySelector("#task-id").value = task.id;
  document.querySelector("#task-title").value = task.title;
  document.querySelector("#task-description").value = task.description;
  document.querySelector("#task-priority").value = task.priority;
  document.querySelector("#task-form-title").textContent = "Edit task";
  document.querySelector("#save-task").textContent = "Save changes";
  document.querySelector("#cancel-edit").hidden = false;
  document.querySelector("#task-title").focus();
}

function resetTaskForm() {
  taskForm.reset();
  document.querySelector("#task-id").value = "";
  document.querySelector("#task-form-title").textContent = "Add a task";
  document.querySelector("#save-task").textContent = "Add task";
  document.querySelector("#cancel-edit").hidden = true;
  setMessage(taskMessage, "");
}

async function updateTask(id, updates) {
  try {
    await api(`/api/tasks/${id}`, { method: "PATCH", body: JSON.stringify(updates) });
    await loadTasks();
  } catch (error) {
    setMessage(taskMessage, error.message, true);
  }
}

async function deleteTask(task) {
  if (!window.confirm(`Delete "${task.title}"?`)) return;
  try {
    await api(`/api/tasks/${task.id}`, { method: "DELETE" });
    await loadTasks();
  } catch (error) {
    setMessage(taskMessage, error.message, true);
  }
}

function signOut(clearToken = true) {
  if (clearToken) api("/api/logout", { method: "POST" }).catch(() => {});
  token = null;
  localStorage.removeItem("task-manager-token");
  tasks = [];
  showAuth();
}

document.querySelector("#login-tab").addEventListener("click", () => setAuthMode("login"));
document.querySelector("#register-tab").addEventListener("click", () => setAuthMode("register"));

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage(authMessage, "");
  const username = document.querySelector("#username").value;
  const password = document.querySelector("#password").value;
  try {
    const result = await api(`/api/${authMode === "login" ? "login" : "register"}`, {
      method: "POST",
      body: JSON.stringify({ username, password })
    });
    token = result.token;
    localStorage.setItem("task-manager-token", token);
    showTasks(result.user.username);
    authForm.reset();
    await loadTasks();
  } catch (error) {
    setMessage(authMessage, error.message, true);
  }
});

taskForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const id = document.querySelector("#task-id").value;
  const task = {
    title: document.querySelector("#task-title").value,
    description: document.querySelector("#task-description").value,
    priority: document.querySelector("#task-priority").value
  };
  try {
    await api(id ? `/api/tasks/${id}` : "/api/tasks", {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(task)
    });
    resetTaskForm();
    await loadTasks();
  } catch (error) {
    setMessage(taskMessage, error.message, true);
  }
});

document.querySelector("#cancel-edit").addEventListener("click", resetTaskForm);
document.querySelector("#logout-button").addEventListener("click", () => signOut());
taskFilter.addEventListener("change", renderTasks);

if (token) {
  api("/api/me")
    .then(({ user }) => {
      showTasks(user.username);
      return loadTasks();
    })
    .catch((error) => {
      if (token) setMessage(authMessage, error.message, true);
    });
} else {
  showAuth();
}
