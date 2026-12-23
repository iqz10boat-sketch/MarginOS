import { forbidden } from "../lib/errors.js";

const rolePermissions = {
  platform_admin: ["*"],
  tenant_owner: ["*"],
  finance_admin: ["spend.read", "spend.write", "spend.review", "cost.read", "cost.write", "growth.read", "growth.write", "ops.read", "scenario.read", "scenario.write", "audit.read", "users.manage"],
  finance_reviewer: ["spend.read", "spend.review", "cost.read", "growth.read", "ops.read", "scenario.read"],
  operations_manager: ["spend.read", "cost.read", "cost.write", "ops.read", "ops.write", "scenario.read", "scenario.write"],
  analyst: ["spend.read", "cost.read", "growth.read", "ops.read", "scenario.read"],
  auditor: ["spend.read", "cost.read", "growth.read", "ops.read", "scenario.read", "audit.read"],
  viewer: ["spend.read", "cost.read", "growth.read", "ops.read", "scenario.read"]
};
export function hasPermission(role, permission) {
  const permissions = rolePermissions[role] ?? [];
  return permissions.includes("*") || permissions.includes(permission);
}
export function requirePermission(permission) {
  return (req, _res, next) => {
    if (!req.auth || !hasPermission(req.auth.role, permission)) return next(forbidden());
    next();
  };
}
export { rolePermissions };
