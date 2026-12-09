"use strict";
// Roles and what each role may do. To add a role later, add an entry here;
// every command in ipc.js names the permission it needs.
// "Documents" means invoices and quotations.

const PERMISSIONS = {
  DOCS_READ: "docs.read", // see invoices and quotations, download PDFs, see one record's history
  DOCS_CREATE: "docs.create", // make new invoices/quotations, duplicate, convert a quotation, record a payment
  DOCS_EDIT: "docs.edit", // change saved invoices/quotations, cancel them, cancel a payment
  CUSTOMERS_READ: "customers.read",
  CUSTOMERS_CREATE: "customers.create",
  CUSTOMERS_EDIT: "customers.edit", // change or delete saved customers
  SETTINGS_READ: "settings.read",
  SETTINGS_WRITE: "settings.write",
  USERS_MANAGE: "users.manage", // add users, turn accounts on/off, change passwords
  BACKUP: "backup.manage",
  AUDIT_READ: "audit.read", // the full Activity Log
};

const ROLES = {
  admin: {
    label: "Admin",
    permissions: Object.values(PERMISSIONS),
  },
  staff: {
    label: "Staff",
    permissions: [
      PERMISSIONS.DOCS_READ,
      PERMISSIONS.DOCS_CREATE,
      PERMISSIONS.CUSTOMERS_READ,
      PERMISSIONS.CUSTOMERS_CREATE,
      PERMISSIONS.SETTINGS_READ,
    ],
  },
};

function can(role, permission) {
  const r = ROLES[role];
  return !!r && r.permissions.includes(permission);
}

function permissionsFor(role) {
  return ROLES[role] ? [...ROLES[role].permissions] : [];
}

const roleList = () => Object.entries(ROLES).map(([value, r]) => ({ value, label: r.label }));

module.exports = { PERMISSIONS, ROLES, can, permissionsFor, roleList };
