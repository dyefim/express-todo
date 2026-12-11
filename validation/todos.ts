import type { RequestHandler } from "express";
import { body } from "express-validator";
import { parseStringParam } from "../utils/parse";

export const validateDone = body("done")
  .optional()
  .isBoolean()
  .withMessage("Done must be a boolean");

export const validateTaskName = ({ required }: { required?: boolean } = {}) => {
  const chain = body("title").isString().escape();

  return required
    ? chain.notEmpty().withMessage("Task name is required")
    : chain.optional().withMessage("Task name must be a string");
};

export const validateCategories = body("categories")
  .optional()
  .isArray()
  .withMessage("Categories must be an array of IDs")
  .bail()
  .custom((categories) => categories.every((c: unknown) => Number.isInteger(c)))
  .withMessage("Each category must be an integer ID");

export const validateDueAt = body("dueAt")
  .optional({
    nullable: true,
  })
  .isISO8601({ strict: true })
  .matches(/(Z|[+-]\d{2}:?\d{2})$/)
  .withMessage("Date must include a timezone offset (e.g. Z or +02:00)")
  .bail()
  .custom((dueAt) => {
    // no past dates
    if (dueAt && new Date(dueAt) < new Date()) {
      throw new Error("Due date must be in the future");
    }

    return true;
  });

export const validateRemindAt = body(["remindAt"])
  .optional({
    nullable: true,
  })
  .isISO8601({ strict: true })
  .matches(/(Z|[+-]\d{2}:?\d{2})$/)
  .withMessage("Date must include a timezone offset (e.g. Z or +02:00)")
  .bail()
  .custom((remindAt, { req }) => {
    const { dueAt } = req.body;

    // no past dates
    if (remindAt && new Date(remindAt) < new Date()) {
      throw new Error("Remind date must be in the future");
    }

    // remindAt cannot be after dueAt
    if (remindAt && dueAt && new Date(remindAt) > new Date(dueAt)) {
      throw new Error("Remind date cannot be after due date");
    }

    return true;
  });

const ALLOWED_QUERY_PARAMS = new Set([
  "overdue",
  "due_before",
  "due_after",
  "sort",
  "order",
  "search",
  "page",
  "size",
]);
const SORT_FIELDS = new Set(["title", "created_at"]);
const ORDER_VALUES = new Set(["asc", "desc"]);
const BOOLEAN_VALUES = new Set(["true", "false"]);

const getUnexpectedParamsError = (
  query: Record<string, unknown>,
  allowed: ReadonlySet<string>,
) => {
  if (Object.keys(query).some((key) => !allowed.has(key))) {
    return `Invalid query parameter. Allowed query parameters are: ${Array.from(allowed).join(", ")}`;
  }

  if (Object.values(query).some(Array.isArray)) {
    return "Multiple instances of the same query parameter are not allowed";
  }
};

const getSizeParamError = (size: unknown) => {
  if (size === undefined) return;

  if (
    !/^\d+$/.test(String(size)) || // disallow non-integer notations
    Number(size) < 1 ||
    Number(size) > 100
  ) {
    return "Invalid size parameter. Must be a positive integer between 1 and 100";
  }
};

const getQueryError = (query: Record<string, unknown>) => {
  const unexpectedParamsError = getUnexpectedParamsError(
    query,
    ALLOWED_QUERY_PARAMS,
  );

  if (unexpectedParamsError) {
    return unexpectedParamsError;
  }

  const sizeParamError = getSizeParamError(query.size);

  if (sizeParamError) {
    return sizeParamError;
  }

  const sort = parseStringParam(query.sort, undefined);

  if (sort && !SORT_FIELDS.has(sort)) {
    return `Invalid sort parameter. Allowed sort fields are: ${Array.from(SORT_FIELDS).join(", ")}`;
  }

  const order = parseStringParam(query.order, undefined);

  if (order && !ORDER_VALUES.has(order)) {
    return `Invalid order parameter. Allowed order values are: ${Array.from(ORDER_VALUES).join(", ")}`;
  }

  const overdue = parseStringParam(query.overdue, undefined);

  if (overdue && !BOOLEAN_VALUES.has(overdue.toLowerCase())) {
    return "Invalid overdue parameter. Allowed values are: true, false";
  }

  for (const key of ["due_before", "due_after"]) {
    const value = parseStringParam(query[key], undefined);

    if (value && Number.isNaN(Date.parse(value))) {
      return `Invalid ${key} parameter. Must be an ISO 8601 date`;
    }
  }
};

export const validateTodosQuery: RequestHandler = (req, res, next) => {
  const error = getQueryError(req.query);

  if (error) {
    return res.status(400).send({ message: error });
  }

  next();
};

const ALLOWED_REMINDERS_QUERY_PARAMS = new Set(["size"]);

export const validateTodoRemindersQuery: RequestHandler = (req, res, next) => {
  const unexpectedParamsError = getUnexpectedParamsError(
    req.query,
    ALLOWED_REMINDERS_QUERY_PARAMS,
  );

  if (unexpectedParamsError) {
    return res.status(400).send({ message: unexpectedParamsError });
  }

  const sizeParamError = getSizeParamError(req.query.size);

  if (sizeParamError) {
    return res.status(400).send({ message: sizeParamError });
  }

  next();
};

const MAX_ACK_IDS = 100;
const MAX_INT4 = 2_147_483_647;

export const validateReminderAck = body("ids")
  .isArray({ min: 1, max: MAX_ACK_IDS })
  .withMessage(`ids must be an array of 1 to ${MAX_ACK_IDS} todo IDs`)
  .bail()
  .custom((ids: unknown[]) =>
    ids.every(
      (id) =>
        Number.isInteger(id) &&
        (id as number) > 0 &&
        (id as number) <= MAX_INT4,
    ),
  )
  .withMessage("Each id must be a positive integer");
