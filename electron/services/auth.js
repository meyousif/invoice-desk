"use strict";
// Sign-in, sessions, auto-lock and user accounts.
// Passwords are hashed with bcrypt and never stored or logged in plain text.

const bcrypt = require("bcryptjs");
const { AppError, invalid } = require("../errors");
const v = require("../validate");
const { can, permissionsFor, ROLES } = require("./permissions");

const BCRYPT_ROUNDS = 11;
const MAX_FAILURES = 5;
const LOCK_MINUTES = 5;
const LOCK_MS = LOCK_MINUTES * 60 * 1000;
const USERNAME_RE = /^[a-z0-9._-]{3,32}$/i;
const SIGN_IN_FAILED = "Wrong username or password.";

function checkPassword(password) {
  if (typeof password !== "string" || password.length < 8) throw invalid("Password must be at least 8 characters.");
  if (Buffer.byteLength(password, "utf8") > 72) throw invalid("Password is too long (max 72 characters).");
  return password;
}

function checkUsername(username) {
  const u = v.text(username, "Username", { required: true, max: 32 });
  if (!USERNAME_RE.test(u)) throw invalid("Username must be 3 to 32 letters, numbers, dots, dashes or underscores (no spaces).");
  return u.toLowerCase();
}

function checkRole(role) {
  if (!ROLES[role]) throw invalid("Role is not valid.");
  return role;
}

function publicUser(row) {
  return { id: row.id, username: row.username, displayName: row.display_name, role: row.role, active: !!row.active };
}

const ROLE_NAMES = { admin: "Admin", staff: "Staff" };

function createAuth(db, audit, { now = () => Date.now(), getAutoLockMinutes = () => 10 } = {}) {
  let session = null; // { userId, lastActivity, locked }
  const failures = new Map(); // username -> { count, pausedUntil }
  const iso = () => new Date(now()).toISOString();

  const userById = (id) => db.get("SELECT * FROM users WHERE id = ?", [id]);
  const userByName = (name) => db.get("SELECT * FROM users WHERE username = ? COLLATE NOCASE", [String(name || "")]);
  const idleMs = () => Math.max(1, Number(getAutoLockMinutes()) || 10) * 60 * 1000;

  const minutesLeft = (until) => Math.max(1, Math.ceil((Date.parse(until) - now()) / 60000));
  const lockedMessage = (until) =>
    `This account is locked for ${minutesLeft(until)} more minute(s) after ${MAX_FAILURES} wrong passwords. Please wait, or ask an Admin.`;

  /** Unknown usernames are paused in memory; real accounts are locked in the database (survives a restart). */
  function checkLocked(key, row) {
    if (row && row.locked_until && Date.parse(row.locked_until) > now()) {
      throw new AppError("ACCOUNT_LOCKED", lockedMessage(row.locked_until));
    }
    const f = failures.get(key);
    if (!row && f && f.pausedUntil > now()) throw new AppError("ACCOUNT_LOCKED", lockedMessage(new Date(f.pausedUntil).toISOString()));
  }

  /** Counts a wrong password. Returns true when this try locked the account. */
  function recordFailure(key, row) {
    if (!row) {
      const f = failures.get(key) || { count: 0, pausedUntil: 0 };
      f.count += 1;
      if (f.count >= MAX_FAILURES) Object.assign(f, { count: 0, pausedUntil: now() + LOCK_MS });
      failures.set(key, f);
      return false;
    }
    const count = (row.failed_logins || 0) + 1;
    const locks = count >= MAX_FAILURES;
    db.transaction(() => {
      db.run("UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?", [
        locks ? 0 : count,
        locks ? new Date(now() + LOCK_MS).toISOString() : row.locked_until || "",
        row.id,
      ]);
      if (locks) audit.write(row.id, "account.locked", `${row.username}: ${MAX_FAILURES} wrong passwords, locked ${LOCK_MINUTES} minutes`, { entityType: "user", entityId: row.id });
    });
    return locks;
  }

  function clearFailures(key, row) {
    failures.delete(key);
    if (row && (row.failed_logins || row.locked_until)) {
      db.run("UPDATE users SET failed_logins = 0, locked_until = '' WHERE id = ?", [row.id]);
    }
  }

  async function verify(row, password) {
    return typeof password === "string" && password.length <= 200 && bcrypt.compare(password, row.password_hash);
  }

  /** Throws unless someone is signed in, not locked, still active and allowed to do `permission`. */
  function requirePermission(permission) {
    if (!session) throw new AppError("NOT_SIGNED_IN", "Please sign in.");
    const row = userById(session.userId);
    if (!row || !row.active) {
      session = null;
      throw new AppError("NOT_SIGNED_IN", "Please sign in.");
    }
    if (session.locked || now() - session.lastActivity > idleMs()) {
      session.locked = true;
      throw new AppError("LOCKED", "The app is locked. Enter your password to continue.");
    }
    if (permission && !can(row.role, permission)) {
      throw new AppError("FORBIDDEN", "Your account is not allowed to do this. Ask an administrator.");
    }
    session.lastActivity = now();
    return publicUser(row);
  }

  return {
    requirePermission,

    status() {
      const needsSetup = db.get("SELECT COUNT(*) AS n FROM users").n === 0;
      if (!session) return { needsSetup, user: null, locked: false };
      const row = userById(session.userId);
      if (!row || !row.active) {
        session = null;
        return { needsSetup, user: null, locked: false };
      }
      if (now() - session.lastActivity > idleMs()) session.locked = true;
      return { needsSetup, user: { ...publicUser(row), permissions: permissionsFor(row.role) }, locked: session.locked };
    },

    /** First run only: create the administrator account. */
    async setupAdmin({ username, displayName, password }) {
      if (db.get("SELECT COUNT(*) AS n FROM users").n > 0) throw new AppError("FORBIDDEN", "Setup is already done.");
      const u = checkUsername(username);
      const name = v.text(displayName, "Your name", { required: true, max: 80 });
      const hash = await bcrypt.hash(checkPassword(password), BCRYPT_ROUNDS);
      const userId = db.transaction(() => {
        const { id } = db.run(
          "INSERT INTO users (username, display_name, password_hash, role, active, created_at, last_login_at) VALUES (?, ?, ?, 'admin', 1, ?, ?)",
          [u, name, hash, iso(), iso()]
        );
        audit.write(id, "setup.admin_created", u);
        return id;
      });
      session = { userId, lastActivity: now(), locked: false };
      return this.status();
    },

    async login({ username, password }) {
      const key = String(username || "").toLowerCase();
      const row = userByName(key);
      checkLocked(key, row);
      const ok = row && row.active && (await verify(row, password));
      if (!ok) {
        db.transaction(() => audit.write(row ? row.id : null, "login.failed", key.slice(0, 32)));
        if (recordFailure(key, row && row.active ? row : null)) throw new AppError("ACCOUNT_LOCKED", lockedMessage(userById(row.id).locked_until));
        throw new AppError("SIGN_IN_FAILED", SIGN_IN_FAILED);
      }
      db.transaction(() => {
        clearFailures(key, row);
        db.run("UPDATE users SET last_login_at = ? WHERE id = ?", [iso(), row.id]);
        audit.write(row.id, "login.success");
      });
      session = { userId: row.id, lastActivity: now(), locked: false };
      return this.status();
    },

    logout() {
      if (session) db.transaction(() => audit.write(session.userId, "logout"));
      session = null;
      return this.status();
    },

    lock() {
      if (session) session.locked = true;
      return this.status();
    },

    async unlock(password) {
      if (!session) throw new AppError("NOT_SIGNED_IN", "Please sign in.");
      const row = userById(session.userId);
      const key = row ? row.username.toLowerCase() : "";
      checkLocked(key, row);
      if (!row || !row.active || !(await verify(row, password))) {
        if (row && recordFailure(key, row)) {
          session = null;
          throw new AppError("ACCOUNT_LOCKED", lockedMessage(userById(row.id).locked_until));
        }
        throw new AppError("SIGN_IN_FAILED", "Wrong password.");
      }
      db.transaction(() => clearFailures(key, row));
      session.locked = false;
      session.lastActivity = now();
      return this.status();
    },

    /** Called while the person is using the window, so the idle timer starts again. */
    touch() {
      if (session && !session.locked && now() - session.lastActivity <= idleMs()) session.lastActivity = now();
      return true;
    },

    /** Used after a restore: the old account may no longer exist. */
    endSession() {
      session = null;
    },

    listUsers() {
      return db.all("SELECT * FROM users ORDER BY active DESC, username").map((r) => ({
        ...publicUser(r),
        lastLoginAt: r.last_login_at,
        lockedUntil: r.locked_until && Date.parse(r.locked_until) > now() ? r.locked_until : "",
      }));
    },

    async createUser(actorId, { username, displayName, password, role }) {
      const u = checkUsername(username);
      if (userByName(u)) throw invalid("That username is already taken.");
      const name = v.text(displayName, "Name", { required: true, max: 80 });
      const r = checkRole(role);
      const hash = await bcrypt.hash(checkPassword(password), BCRYPT_ROUNDS);
      return db.transaction(() => {
        const { id } = db.run(
          "INSERT INTO users (username, display_name, password_hash, role, active, created_at) VALUES (?, ?, ?, ?, 1, ?)",
          [u, name, hash, r, iso()]
        );
        audit.write(actorId, "user.created", `${u} (${ROLE_NAMES[r]})`, {
          entityType: "user",
          entityId: id,
          changes: [{ field: "Username", from: "", to: u }, { field: "Name", from: "", to: name }, { field: "Role", from: "", to: ROLE_NAMES[r] }],
        });
        return publicUser(userById(id));
      });
    },

    setUserActive(actorId, userId, active) {
      const target = userById(v.id(userId, "User"));
      if (!target) throw new AppError("NOT_FOUND", "User not found.");
      if (target.id === actorId) throw invalid("You cannot turn off your own account.");
      if (!active && target.role === "admin") {
        const admins = db.get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1").n;
        if (admins <= 1) throw invalid("There must always be at least one active administrator.");
      }
      db.transaction(() => {
        db.run("UPDATE users SET active = ?, failed_logins = 0, locked_until = '' WHERE id = ?", [active ? 1 : 0, target.id]);
        audit.write(actorId, active ? "user.activated" : "user.deactivated", target.username, {
          entityType: "user",
          entityId: target.id,
          changes: [{ field: "Status", from: target.active ? "Active" : "Turned off", to: active ? "Active" : "Turned off" }],
        });
      });
      return true;
    },

    /**
     * Only an Admin changes passwords (their own or someone else's), and must type their own current password.
     * Wrong tries count towards the lock-out. A new password also unlocks a locked account.
     */
    async changePassword(actorId, { userId, adminPassword, newPassword } = {}) {
      const actor = userById(actorId);
      const target = userById(v.id(userId, "User"));
      if (!target) throw new AppError("NOT_FOUND", "User not found.");
      checkPassword(newPassword);
      const key = actor.username.toLowerCase();
      checkLocked(key, actor);
      if (!(await verify(actor, adminPassword))) {
        db.transaction(() => audit.write(actorId, "password.change_refused", `wrong Admin password (for ${target.username})`, { entityType: "user", entityId: target.id }));
        if (recordFailure(key, actor)) {
          session = null;
          throw new AppError("ACCOUNT_LOCKED", lockedMessage(userById(actor.id).locked_until));
        }
        throw invalid("Your Admin password is not correct.");
      }
      const hash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
      db.transaction(() => {
        clearFailures(key, actor);
        db.run("UPDATE users SET password_hash = ?, failed_logins = 0, locked_until = '' WHERE id = ?", [hash, target.id]);
        audit.write(actorId, "password.changed", target.id === actorId ? "own password" : `for ${target.username}`, { entityType: "user", entityId: target.id });
      });
      return true;
    },
  };
}

module.exports = { createAuth };
