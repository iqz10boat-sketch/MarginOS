import { randomUUID } from "node:crypto";

export function requestContext(req, res, next) {
  req.requestId = req.get("x-request-id")?.slice(0, 100) || randomUUID();
  res.locals.requestId = req.requestId;
  next();
}
export function ok(res, data, status = 200) {
  return res.status(status).json({ data, requestId: res.locals.requestId });
}
export function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}
export function pagination(query) {
  const limit = Math.min(Math.max(Number.parseInt(query.limit ?? "25", 10) || 25, 1), 100);
  const page = Math.max(Number.parseInt(query.page ?? "1", 10) || 1, 1);
  return { limit, offset: (page - 1) * limit, page };
}
