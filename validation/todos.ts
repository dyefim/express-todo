import type { RequestHandler } from "express";
import { body, query } from "express-validator";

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

const SORT_FIELDS = ["title", "created_at"] as const;
const ORDER_VALUES = ["asc", "desc"] as const;

export const validateOverdue = query("overdue")
  .optional()
  .matches(/^(true|false)$/i)
  .withMessage("overdue must be either true or false");

export const validateDueDates = query(["due_before", "due_after"])
  .optional()
  .isISO8601({ strict: true })
  .withMessage("due_before and due_after must be ISO 8601 dates");

export const validateSort = query("sort")
  .optional()
  .isIn(SORT_FIELDS)
  .withMessage(`sort must be one of: ${SORT_FIELDS.join(", ")}`);

export const validateOrder = query("order")
  .optional()
  .isIn(ORDER_VALUES)
  .withMessage(`order must be one of: ${ORDER_VALUES.join(", ")}`);

const positiveInt = (name: string, { max }: { max?: number } = {}) => {
  const message = `${name} must be a positive integer${max ? ` up to ${max}` : ""}`;

  return query(name)
    .optional()
    .matches(/^\d+$/)
    .withMessage(message)
    .bail()
    .isInt({ min: 1, max })
    .withMessage(message);
};

export const validateSize = positiveInt("size", { max: 100 });
export const validatePage = positiveInt("page", {
  max: Number.MAX_SAFE_INTEGER,
});

const getUnexpectedParamsError = (
  query: Record<string, unknown>,
  allowed: ReadonlySet<string>,
) => {
  const disallowedKey = Object.keys(query).find((key) => !allowed.has(key));

  if (disallowedKey) {
    return {
      message: "Invalid input",
      errors: [
        {
          type: "field",
          value: disallowedKey,
          msg: `Allowed query parameters are: ${Array.from(allowed).join(", ")}`,
          path: disallowedKey,
          location: "query",
        },
      ],
    };
  }

  const duplicatedKey = Object.keys(query).find((key) =>
    Array.isArray(query[key]),
  );

  if (duplicatedKey) {
    return {
      message: "Invalid input",
      errors: [
        {
          type: "field",
          value: duplicatedKey,
          msg: "Multiple instances of the same query parameter are not allowed",
          path: duplicatedKey,
          location: "query",
        },
      ],
    };
  }
};

const getQueryParamValidator = (
  allowed: ReadonlySet<string>,
): RequestHandler => {
  return (req, res, next) => {
    const unexpectedParamsError = getUnexpectedParamsError(req.query, allowed);

    if (unexpectedParamsError) {
      return res.status(400).send(unexpectedParamsError);
    }

    next();
  };
};

export const validateTodosQuery = getQueryParamValidator(
  new Set([
    "overdue",
    "due_before",
    "due_after",
    "sort",
    "order",
    "search",
    "page",
    "size",
  ]),
);

export const validateTodoRemindersQuery = getQueryParamValidator(
  new Set(["size"]),
);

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
