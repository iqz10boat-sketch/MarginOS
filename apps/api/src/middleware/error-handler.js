import { AppError } from "../lib/errors.js";

export function notFoundHandler(_req, _res, next) { next(new AppError(404, "NOT_FOUND", "Route not found")); }
export function errorHandler(error, req, res, _next) {
  const known = error instanceof AppError;
  const status = known ? error.status : (error.statusCode && error.statusCode < 500 ? error.statusCode : 500);
  const code = known ? error.code : (status === 500 ? "INTERNAL_ERROR" : "REQUEST_FAILED");
  req.log?.[status >= 500 ? "error" : "warn"]({ err: error, requestId: req.requestId }, "Request failed");
  const body = { error: { code, message: known ? error.message : (status === 500 ? "An unexpected error occurred" : error.message || "Request failed") }, requestId: req.requestId };
  if (known && error.details !== undefined) body.error.details = error.details;
  res.status(status).json(body);
}
