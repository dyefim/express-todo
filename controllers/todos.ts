import { and, or } from "@prisma/orm-postgres/orm-client";
import { websearchToTsquery } from "@prisma/orm-postgres/target/full-text";
import type { RequestHandler } from "express";
import { db } from "../prisma/db";

import {
  parseBooleanParam,
  parseIntParam,
  parseStringParam,
} from "../utils/parse";

const sortFields = {
  created_at: "createdAt",
  title: "title",
} as const;

const REMINDER_LEASE_MS = 60_000;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

// Matches the old `INSERT ... SELECT id FROM categories WHERE id = ANY(...)`: duplicates and unknown IDs are skipped.
const linkCategories = async (
  tx: Tx,
  taskId: number,
  categoryIds: number[],
) => {
  if (categoryIds.length === 0) return;

  const existing = await tx.orm.public.Categories.where((c) =>
    c.id.in(categoryIds),
  )
    .select("id")
    .all();

  if (existing.length === 0) return;

  await tx.orm.public.TaskCategories.createAll(
    existing.map((category) => ({ taskId, categoryId: category.id })),
  );
};

const withOverdue = <T extends { done: boolean | null; dueAt: Date | null }>(
  t: T,
  now = new Date(),
) => ({
  ...t,
  overdue: !t.done && t.dueAt != null && t.dueAt < now,
});

export const getTodos: RequestHandler = async (req, res, next) => {
  try {
    const { order } = req.query;

    const page = parseIntParam(req.query.page, 0);
    const size = parseIntParam(req.query.size, 10);
    const sort = parseStringParam(req.query.sort, undefined);
    const search = parseStringParam(req.query.search, undefined);
    const overdue = parseBooleanParam(req.query.overdue, undefined);
    const dueBefore = parseStringParam(req.query.due_before, undefined);
    const dueAfter = parseStringParam(req.query.due_after, undefined);

    const sortField =
      sort && Object.hasOwn(sortFields, sort)
        ? sortFields[sort as keyof typeof sortFields]
        : "createdAt";
    const direction = order === "desc" ? "desc" : "asc";

    const zeroBasedPage = Math.max(0, page - 1);

    const now = new Date();

    const tasks = db.orm.public.Tasks.where({
      createdBy: req.user?.id,
      isDeleted: false,
    });

    let byDue = tasks;
    if (dueBefore) {
      byDue = byDue.where((t) => t.dueAt.lt(new Date(dueBefore)));
    }
    if (dueAfter) {
      byDue = byDue.where((t) => t.dueAt.gt(new Date(dueAfter)));
    }

    const byOverdue =
      overdue === undefined
        ? byDue // overdue is not specified
        : overdue
          ? byDue.where((t) =>
              // overdue is true
              and(or(t.done.eq(false), t.done.isNull()), t.dueAt.lt(now)),
            )
          : byDue.where((t) =>
              // overdue is false
              or(t.done.eq(true), t.dueAt.isNull(), t.dueAt.gte(now)),
            );

    const filtered = search
      ? byOverdue.where((t) =>
          t.title.fullTextMatches(websearchToTsquery(search)),
        )
      : byOverdue;

    const [{ total }, todos] = await Promise.all([
      filtered.aggregate((t) => ({ total: t.count() })),
      filtered
        .orderBy([(t) => t[sortField][direction](), (t) => t.id.asc()])
        .limit(size)
        .offset(zeroBasedPage * size)
        .all(),
    ]);

    return res.json({
      data: todos.map((t) => withOverdue(t, now)),
      page: {
        size,
        totalElements: total,
        totalPages: Math.ceil(total / size),
        number: zeroBasedPage,
      },
    });
  } catch (error) {
    next(error);
  }
};

export const claimTodoReminders: RequestHandler = async (req, res, next) => {
  try {
    const size = parseIntParam(req.query.size, 10);

    const now = new Date();

    const todos = await db.transaction(async (tx) => {
      const due = await tx.orm.public.Tasks.where({
        createdBy: req.user?.id,
        isDeleted: false,
        done: false,
      })
        .where((t) =>
          and(
            t.remindedAt.eq(null),
            t.remindAt.lte(now),
            or(t.remindingUntil.eq(null), t.remindingUntil.lt(now)),
          ),
        )
        .orderBy([(t) => t.remindAt.asc(), (t) => t.id.asc()])
        .limit(size)
        .forUpdate({ skipLocked: true })
        .all();

      if (due.length === 0) return [];

      const leaseUntil = new Date(now.getTime() + REMINDER_LEASE_MS);

      // mark todos as being reminded until the lease expires
      await tx.orm.public.Tasks.where((t) =>
        t.id.in(due.map((d) => d.id)),
      ).updateAndCount({ remindingUntil: leaseUntil });

      return due.map((d) => ({ ...d, remindingUntil: leaseUntil }));
    });

    return res.json({
      data: todos.map((t) => withOverdue(t, now)),
    });
  } catch (error) {
    next(error);
  }
};

export const getTodoById: RequestHandler = async (req, res, next) => {
  const { id } = req.params;

  try {
    const task = await db.orm.public.Tasks.where({
      id: Number(id),
      createdBy: req.user?.id,
      isDeleted: false,
    })
      .include("taskCategories", (tc) =>
        tc
          .include("category", (c) => c.select("id", "name"))
          .orderBy((c) => c.createdAt.desc()),
      )
      .first();

    if (task) {
      res.json({
        ...withOverdue(task),
        categories: task.taskCategories.map((tc) => tc.category?.name),
      });
    } else {
      res.status(404).send({ message: "Todo not found" });
    }
  } catch (error) {
    next(error);
  }
};

export const createTodo: RequestHandler = async (req, res, next) => {
  const { title, done, categories } = req.body;

  try {
    const todo = await db.transaction(async (tx) => {
      const todoResult = await tx.orm.public.Tasks.create({
        title,
        done: done === true,
        dueAt: req.body.dueAt ? new Date(req.body.dueAt) : undefined,
        remindAt: req.body.remindAt ? new Date(req.body.remindAt) : undefined,
        createdBy: req.user?.id,
      });

      if (Array.isArray(categories)) {
        await linkCategories(tx, todoResult.id, categories);
      }

      return todoResult;
    });

    const todoWithCategories = await db.orm.public.Tasks.where({
      id: todo.id,
      createdBy: req.user?.id,
      isDeleted: false,
    })
      .include("taskCategories", (tc) =>
        tc
          .include("category", (c) => c.select("id", "name"))
          .orderBy((c) => c.createdAt.desc()),
      )
      .first();

    if (!todoWithCategories) {
      return res.status(404).json({ message: "Todo not found" });
    }

    const { taskCategories, ...task } = todoWithCategories;

    res.status(201).json({
      ...withOverdue(task),
      categories: taskCategories.map((tc) => tc.category?.name),
    });
  } catch (error) {
    next(error);
  }
};

export const updateTodo: RequestHandler = async (req, res, next) => {
  const { id } = req.params;
  const { title, done, categories } = req.body;

  const parseDate = (v: unknown) =>
    v === undefined ? undefined : v === null ? null : new Date(v as string);

  const dueAt = parseDate(req.body.dueAt);
  const remindAt = parseDate(req.body.remindAt);

  try {
    const result = await db.transaction(async (tx) => {
      const where = { id: +id, createdBy: req.user?.id, isDeleted: false };

      const current = await tx.orm.public.Tasks.where(where).first();

      if (!current) return "not_found" as const;

      // in the transaction: `??` would treat null as "absent", so use a helper
      const effectiveDue = dueAt === undefined ? current.dueAt : dueAt;
      const effectiveRemind =
        remindAt === undefined ? current.remindAt : remindAt;

      if (effectiveDue && effectiveRemind && effectiveRemind > effectiveDue) {
        return "invalid_dates" as const;
      }

      const hasRemindAtChanged =
        remindAt !== undefined &&
        remindAt?.getTime() !== current.remindAt?.getTime();

      await tx.orm.public.Tasks.where(where).update({
        title: title ?? undefined,
        done: done ?? undefined,
        dueAt: effectiveDue,
        remindAt: effectiveRemind,
        ...(hasRemindAtChanged && { remindedAt: null, remindingUntil: null }),
      });

      if (Array.isArray(categories)) {
        await tx.orm.public.TaskCategories.where({
          taskId: +id,
        }).deleteAndCount();

        await linkCategories(tx, +id, categories);
      }

      return "ok" as const;
    });

    if (result === "not_found") {
      return res.status(404).json({ message: "Todo not found" });
    }
    if (result === "invalid_dates") {
      return res
        .status(400)
        .json({ message: "Remind date cannot be after due date" });
    }

    res.status(200).json({ message: "Todo updated successfully" });
  } catch (error) {
    next(error);
  }
};

export const deleteTodo: RequestHandler = async (req, res, next) => {
  const { id } = req.params;

  try {
    const result = await db.orm.public.Tasks.where({
      id: +id,
      createdBy: req.user?.id,
    }).update({
      isDeleted: true,
    });

    if (!result) {
      return res.status(404).send({ message: "Todo not found" });
    }

    res.status(204).send();
  } catch (error) {
    next(error);
  }
};

export const ackTodoReminders: RequestHandler = async (req, res, next) => {
  try {
    const now = new Date();
    const ids: number[] = req.body.ids;

    const acknowledged = await db.orm.public.Tasks.where({
      createdBy: req.user?.id,
      isDeleted: false,
    })
      .where((t) =>
        and(t.id.in(ids), t.remindedAt.eq(null), t.remindAt.lte(now)),
      )
      .updateAndCount({ remindedAt: now, remindingUntil: null });

    return res.json({ acknowledged });
  } catch (error) {
    next(error);
  }
};
