const fs = require("node:fs/promises");
const path = require("node:path");

class JsonStore {
  constructor(filePath) {
    this.filePath = filePath;
    this.users = [];
    this.tasks = [];
    this.writeQueue = Promise.resolve();
  }

  async load() {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });

    try {
      const contents = await fs.readFile(this.filePath, "utf8");
      const data = JSON.parse(contents);
      if (!Array.isArray(data.users) || !Array.isArray(data.tasks)) {
        throw new Error("Store file must contain users and tasks arrays");
      }
      this.users = data.users;
      this.tasks = data.tasks;
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw error;
      }
      await this.save();
    }
  }

  save() {
    const snapshot = JSON.stringify({ users: this.users, tasks: this.tasks }, null, 2);
    this.writeQueue = this.writeQueue.then(async () => {
      const temporaryPath = `${this.filePath}.tmp`;
      await fs.writeFile(temporaryPath, snapshot, { mode: 0o600 });
      await fs.rename(temporaryPath, this.filePath);
    });
    return this.writeQueue;
  }

  findUserByUsername(username) {
    return this.users.find((user) => user.username === username);
  }

  findUserById(id) {
    return this.users.find((user) => user.id === id);
  }

  async addUser(user) {
    this.users.push(user);
    await this.save();
  }

  getTasksForUser(userId) {
    return this.tasks.filter((task) => task.userId === userId);
  }

  findTaskForUser(taskId, userId) {
    return this.tasks.find((task) => task.id === taskId && task.userId === userId);
  }

  async addTask(task) {
    this.tasks.push(task);
    await this.save();
  }

  async updateTask(task, updates) {
    Object.assign(task, updates, { updatedAt: new Date().toISOString() });
    await this.save();
  }

  async deleteTask(task) {
    this.tasks = this.tasks.filter((item) => item.id !== task.id);
    await this.save();
  }
}

module.exports = { JsonStore };
