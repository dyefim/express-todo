import express from "express";
import rateLimit from "express-rate-limit";
import env from "../config/env";
import { verifyToken } from "../controllers/auth";
import {
  ackTodoReminders,
  claimTodoReminders,
  createTodo,
  deleteTodo,
  getTodoById,
  getTodos,
  updateTodo,
} from "../controllers/todos";
import validate from "../middleware/validate";
import {
  validateCategories,
  validateDone,
  validateDueAt,
  validateDueDates,
  validateOrder,
  validateOverdue,
  validatePage,
  validateRemindAt,
  validateReminderAck,
  validateSize,
  validateSort,
  validateTaskName,
  validateTodoRemindersQuery,
  validateTodosQuery,
} from "../validation/todos";

const router = express.Router();

const limiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  limit: 100,
  skip: () => env.nodeEnv === "test",
});

router.use(limiter);

router.use(verifyToken);

router.get(
  "/",
  // Validation middleware
  validateTodosQuery,
  validateOverdue,
  validateDueDates,
  validateOrder,
  validateSort,
  validateSize,
  validatePage,
  validate,
  // Route handler
  getTodos,
);

router.post(
  "/reminders/claim",
  // Validation middleware
  validateTodoRemindersQuery,
  validateSize,
  validate,
  // Route handler
  claimTodoReminders,
);
router.post("/reminders/ack", validateReminderAck, validate, ackTodoReminders);

router.get("/:id", getTodoById);

router.post(
  "/",
  // Validation middleware
  validateTaskName({ required: true }),
  validateCategories,
  validateDone,
  validateDueAt,
  validateRemindAt,
  validate,
  // Route handler
  createTodo,
);

router.patch(
  "/:id",
  // Validation middleware
  validateTaskName(),
  validateCategories,
  validateDone,
  validateDueAt,
  validateRemindAt,
  validate,
  // Route handler
  updateTodo,
);

router.delete("/:id", deleteTodo);

export default router;
