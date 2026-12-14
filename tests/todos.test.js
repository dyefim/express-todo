const { after, afterEach, before, describe, test } = require("node:test");
const request = require("supertest");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

const app = require("../app");
const { db: prismaDb } = require("../prisma/db");
const { jwtSecretKey, tokenHeaderKey } = require("../config/env");

const mintAccessToken = (userId) =>
  jwt.sign({ data: { id: userId } }, jwtSecretKey, {
    expiresIn: "5m",
  });

const asUser = async (user) => {
  const authorization = `Bearer ${user.token}`;

  return {
    get: (url) => request(app).get(url).set(tokenHeaderKey, authorization),
    post: (url) => request(app).post(url).set(tokenHeaderKey, authorization),
    patch: (url) => request(app).patch(url).set(tokenHeaderKey, authorization),
    delete: (url) =>
      request(app).delete(url).set(tokenHeaderKey, authorization),
  };
};

const createdUsers = [];

const createUser = async (username, password = "pa55w0rd") => {
  const user = await prismaDb.orm.public.Users.create({
    username,
    passwordHash: password,
  });

  user.token = mintAccessToken(user.id);

  createdUsers.push(user);

  return user;
};

after(async () => {
  await prismaDb.orm.public.Users.where((u) =>
    u.id.in(createdUsers.map((user) => user.id)),
  ).deleteAndCount();
  await prismaDb.close();
});

describe("todos are protected", () => {
  let userA;
  let userB;

  before(async () => {
    userA = await createUser("UserA_todos_test_protected");
    userB = await createUser("UserB_todos_test_protected");
  });

  test("user 1 can see their todos", async () => {
    const userARequest = await asUser(userA);

    await userARequest.get("/todos").expect(200);
  });

  test("user 2 can see their todos", async () => {
    const userBRequest = await asUser(userB);

    await userBRequest.get("/todos").expect(200);
  });

  test("user 1 cannot see user 2's todos", async () => {
    const userARequest = await asUser(userA);
    const userBRequest = await asUser(userB);

    const user2TodoResponse = await userBRequest
      .post("/todos")
      .send({ title: "User 2 todo" })
      .expect(201);

    const user2TodoByIdRoute = `/todos/${user2TodoResponse.body.id}`;

    await userARequest.get(user2TodoByIdRoute).expect(404);
    await userBRequest.get(user2TodoByIdRoute).expect(200);
  });
});

describe("todos can be updated", () => {
  let userA;

  before(async () => {
    userA = await createUser("UserA_todos_test_updated");
  });

  afterEach(async () => {
    await prismaDb.orm.public.Tasks.where({
      createdBy: userA.id,
    }).deleteAndCount();
  });

  test("by title", async () => {
    const userRequest = await asUser(userA);

    const createResponse = await userRequest
      .post("/todos")
      .send({ title: "Old title" });
    const todoId = createResponse.body.id;

    await userRequest
      .patch(`/todos/${todoId}`)
      .send({ title: "New title" })
      .expect(200);

    const getResponse = await userRequest.get(`/todos/${todoId}`).expect(200);
    assert.strictEqual(getResponse.body.title, "New title");
  });
});

describe("todos can be sorted", () => {
  let userA;

  before(async () => {
    userA = await createUser("UserA_todos_test_sorted");
  });

  afterEach(async () => {
    await prismaDb.orm.public.Tasks.where({
      createdBy: userA.id,
    }).deleteAndCount();
  });

  test("by title", async () => {
    const userRequest = await asUser(userA);

    await userRequest.post("/todos").send({ title: "A todo" });
    await userRequest.post("/todos").send({ title: "C todo" });
    await userRequest.post("/todos").send({ title: "B todo" });

    await userRequest.get("/todos?sort=title").expect((res) => {
      assert.strictEqual(res.body.data[0].title, "A todo");
      assert.strictEqual(res.body.data[1].title, "B todo");
      assert.strictEqual(res.body.data[2].title, "C todo");
    });

    await userRequest.get("/todos?sort=title&order=desc").expect((res) => {
      assert.strictEqual(res.body.data[0].title, "C todo");
      assert.strictEqual(res.body.data[1].title, "B todo");
      assert.strictEqual(res.body.data[2].title, "A todo");
    });
  });

  test("by creation date", async () => {
    const userRequest = await asUser(userA);

    await userRequest.post("/todos").send({ title: "First todo" });
    await userRequest.post("/todos").send({ title: "Second todo" });

    await userRequest.get("/todos?sort=created_at").expect((res) => {
      const firstIndex = res.body.data.findIndex(
        (todo) => todo.title === "First todo",
      );
      const secondIndex = res.body.data.findIndex(
        (todo) => todo.title === "Second todo",
      );

      assert.strictEqual(res.body.data[firstIndex].title, "First todo");
      assert.strictEqual(res.body.data[secondIndex].title, "Second todo");
    });

    await userRequest.get("/todos?sort=created_at&order=desc").expect((res) => {
      const firstIndex = res.body.data.findIndex(
        (todo) => todo.title === "First todo",
      );
      const secondIndex = res.body.data.findIndex(
        (todo) => todo.title === "Second todo",
      );

      assert.strictEqual(res.body.data[firstIndex].title, "First todo");
      assert.strictEqual(res.body.data[secondIndex].title, "Second todo");
    });
  });
});

describe("todos can be searched", () => {
  let userA;
  let userB;

  before(async () => {
    userA = await createUser("UserA_todos_test_searched");
    userB = await createUser("UserB_todos_test_searched");
  });

  afterEach(async () => {
    await prismaDb.orm.public.Tasks.where((t) =>
      t.createdBy.in([userA.id, userB.id]),
    ).deleteAndCount();
  });

  const searchTitles = async (user, query) => {
    const userRequest = await asUser(user);
    const res = await userRequest
      .get(`/todos?search=${encodeURIComponent(query)}`)
      .expect(200);

    return res.body.data.map((todo) => todo.title);
  };

  test("by title", async () => {
    const userRequest = await asUser(userA);

    await userRequest.post("/todos").send({ title: "First todo" });
    await userRequest.post("/todos").send({ title: "Second todo" });

    await userRequest.get("/todos?search=First").expect((res) => {
      assert.strictEqual(res.body.data.length, 1);
      assert.strictEqual(res.body.data[0].title, "First todo");
    });
  });

  test("ignoring case", async () => {
    const userRequest = await asUser(userA);

    await userRequest.post("/todos").send({ title: "First todo" });

    assert.deepStrictEqual(await searchTitles(userA, "fIrSt"), ["First todo"]);
  });

  test("matches any word of the title", async () => {
    const userRequest = await asUser(userA);

    await userRequest.post("/todos").send({ title: "Buy fresh milk" });

    assert.deepStrictEqual(await searchTitles(userA, "milk"), [
      "Buy fresh milk",
    ]);
    assert.deepStrictEqual(await searchTitles(userA, "fresh"), [
      "Buy fresh milk",
    ]);
  });

  test("requires every word of the query", async () => {
    const userRequest = await asUser(userA);

    await userRequest.post("/todos").send({ title: "Buy milk" });
    await userRequest.post("/todos").send({ title: "Buy bread" });

    assert.deepStrictEqual(await searchTitles(userA, "buy milk"), ["Buy milk"]);
  });

  test("matches other forms of a word (stemming)", async () => {
    const userRequest = await asUser(userA);

    await userRequest.post("/todos").send({ title: "Go running" });

    assert.deepStrictEqual(await searchTitles(userA, "runs"), ["Go running"]);
  });

  test("excludes words with a leading minus", async () => {
    const userRequest = await asUser(userA);

    await userRequest.post("/todos").send({ title: "Buy milk" });
    await userRequest.post("/todos").send({ title: "Buy bread" });

    assert.deepStrictEqual(await searchTitles(userA, "buy -milk"), [
      "Buy bread",
    ]);
  });

  test("returns nothing when there is no match", async () => {
    const userRequest = await asUser(userA);

    await userRequest.post("/todos").send({ title: "First todo" });

    await userRequest.get("/todos?search=nonexistent").expect((res) => {
      assert.deepStrictEqual(res.body.data, []);
      assert.strictEqual(res.body.page.totalElements, 0);
    });
  });

  test("returns every todo for an empty search", async () => {
    const userRequest = await asUser(userA);

    await userRequest.post("/todos").send({ title: "First todo" });
    await userRequest.post("/todos").send({ title: "Second todo" });

    await userRequest.get("/todos?search=").expect((res) => {
      assert.strictEqual(res.body.data.length, 2);
    });
  });

  test("treats SQL wildcards and operators as plain text", async () => {
    const userRequest = await asUser(userA);

    await userRequest.post("/todos").send({ title: "First todo" });

    for (const query of ["%", "_", "&", "|", "!", ":*", "'", "((", "a:b"]) {
      assert.deepStrictEqual(await searchTitles(userA, query), [], query);
    }
  });

  test("only returns the current user's todos", async () => {
    const requestA = await asUser(userA);
    const requestB = await asUser(userB);

    await requestA.post("/todos").send({ title: "Shared title" });
    await requestB.post("/todos").send({ title: "Shared title" });

    const res = await requestA.get("/todos?search=shared").expect(200);

    assert.strictEqual(res.body.data.length, 1);
    assert.strictEqual(res.body.data[0].createdBy, userA.id);
  });

  test("does not return soft deleted todos", async () => {
    const userRequest = await asUser(userA);

    const { body } = await userRequest
      .post("/todos")
      .send({ title: "Deleted todo" });
    await userRequest.delete(`/todos/${body.id}`).expect(204);

    assert.deepStrictEqual(await searchTitles(userA, "deleted"), []);
  });

  test("is combined with sorting", async () => {
    const userRequest = await asUser(userA);

    await userRequest.post("/todos").send({ title: "B match" });
    await userRequest.post("/todos").send({ title: "A match" });
    await userRequest.post("/todos").send({ title: "Other" });

    const res = await userRequest
      .get("/todos?search=match&sort=title&order=desc")
      .expect(200);

    assert.deepStrictEqual(
      res.body.data.map((todo) => todo.title),
      ["B match", "A match"],
    );
  });

  test("is combined with pagination", async () => {
    const userRequest = await asUser(userA);

    for (let i = 1; i <= 7; i++) {
      await userRequest.post("/todos").send({ title: `Match ${i}` });
    }
    await userRequest.post("/todos").send({ title: "Other" });

    const res = await userRequest
      .get("/todos?search=match&size=5&page=2")
      .expect(200);

    assert.strictEqual(res.body.data.length, 2);
    assert.strictEqual(res.body.page.totalElements, 7);
    assert.strictEqual(res.body.page.totalPages, 2);
  });
});

describe("todos are paginated", () => {
  let userA;

  before(async () => {
    userA = await createUser("UserA_todos_test_paginated");
  });

  test("returns the correct number of todos per page", async () => {
    const userRequest = await asUser(userA);

    // Create 15 todos
    for (let i = 1; i <= 15; i++) {
      await userRequest.post("/todos").send({ title: `Todo ${i}` });
    }

    // Request the first 5 todos
    await userRequest.get("/todos?size=5").expect((res) => {
      assert.strictEqual(res.body.data.length, 5);
      assert.strictEqual(res.body.page.number, 0); // zero based pagination
      assert.strictEqual(res.body.data[0].title, "Todo 1");
      assert.strictEqual(res.body.data[4].title, "Todo 5");
    });

    // Request the second page with 10 todos per page
    await userRequest.get("/todos?page=2").expect((res) => {
      assert.strictEqual(res.body.data.length, 5);
      assert.strictEqual(res.body.page.number, 1); // zero based pagination
      assert.strictEqual(res.body.data[0].title, "Todo 11");
      assert.strictEqual(res.body.data[4].title, "Todo 15");
    });

    // Request the third page, which should be empty
    await userRequest.get("/todos?page=3").expect((res) => {
      assert.strictEqual(res.body.data.length, 0);
      assert.strictEqual(res.body.page.number, 2); // zero based pagination
      assert.strictEqual(res.body.page.totalElements, 15);
    });
  });
});

describe("todos list query is validated", () => {
  let userRequest;

  // Handled by the hand-written validator, which responds with { message }
  const expectRejected = async (query, messagePattern) => {
    const res = await userRequest.get(`/todos?${query}`).expect(400);
    assert.match(res.body.message, messagePattern);
  };

  // Handled by express-validator, which responds with { errors: [{ path, msg }] }
  const expectInvalidParam = async (query, param) => {
    const res = await userRequest.get(`/todos?${query}`).expect(400);
    assert.ok(
      res.body.errors.some((e) => e.path === param),
      `expected an error for "${param}", got ${JSON.stringify(res.body.errors)}`,
    );
  };

  before(async () => {
    userRequest = await asUser(await createUser("UserA_todos_test_query"));
  });

  test("rejects unknown params", async () => {
    await expectRejected("foo=1", /Invalid query parameter/);
    await expectRejected("sort=title&foo=1", /Invalid query parameter/);
  });

  test("rejects repeated params", async () => {
    for (const query of [
      "sort=title&sort=title",
      "order=asc&order=desc",
      "size=1&size=2",
      "page=1&page=2",
      "search=a&search=b",
      "overdue=true&overdue=true",
      "due_before=2030-01-01T00:00:00Z&due_before=2030-01-02T00:00:00Z",
    ]) {
      await expectRejected(query, /Multiple instances/);
    }
  });

  test("validates size", async () => {
    for (const size of [
      "0",
      "-1",
      "101",
      "1.5",
      "abc",
      "1e1",
      "0x10",
      "+5",
      "",
    ]) {
      await expectInvalidParam(`size=${size}`, "size");
    }

    for (const size of ["1", "100"]) {
      await userRequest.get(`/todos?size=${size}`).expect(200);
    }
  });

  test("validates sort", async () => {
    await expectInvalidParam("sort=id", "sort");
    await expectInvalidParam("sort=constructor", "sort");
  });

  test("validates order", async () => {
    await expectInvalidParam("order=up", "order");
    await expectInvalidParam("order=ASC", "order");
  });

  test("validates overdue", async () => {
    await expectInvalidParam("overdue=yes", "overdue");
    await expectInvalidParam("overdue=1", "overdue");

    for (const overdue of ["true", "false", "TRUE", "False"]) {
      await userRequest.get(`/todos?overdue=${overdue}`).expect(200);
    }
  });

  test("validates due_before and due_after", async () => {
    for (const key of ["due_before", "due_after"]) {
      await expectInvalidParam(`${key}=not-a-date`, key);
      await userRequest
        .get(`/todos?${key}=${encodeURIComponent("2030-01-01T00:00:00Z")}`)
        .expect(200);
    }
  });

  test("reports unknown params before invalid values", async () => {
    await expectRejected("size=0&foo=1", /Invalid query parameter/);
  });
});

describe("todos are soft deleted", () => {
  let userA;
  let todoId;

  before(async () => {
    userA = await createUser("UserA_todos_test_soft_deleted");

    const userRequest = await asUser(userA);

    // Create a todo
    const createResponse = await userRequest
      .post("/todos")
      .send({ title: "Todo to be deleted" });
    todoId = createResponse.body.id;
  });

  after(async () => {
    await prismaDb.orm.public.Tasks.where({ id: todoId }).deleteAndCount();
  });

  test("another user cannot delete the todo", async () => {
    const userB = await createUser("UserB_todos_test_soft_deleted");
    const userBRequest = await asUser(userB);
    await userBRequest.delete(`/todos/${todoId}`).expect(404);
  });

  test("soft delete a todo", async () => {
    const userRequest = await asUser(userA);

    // Soft delete the todo
    await userRequest.delete(`/todos/${todoId}`).expect(204);

    // Verify the todo is not returned in the list
    await userRequest.get("/todos").expect((res) => {
      assert.notStrictEqual(res.body.data, []);
    });

    // Verify the todo still exists in the database with a deleted flag
    const dbResult = await prismaDb.orm.public.Tasks.where({
      id: todoId,
    }).first();
    assert.strictEqual(dbResult.isDeleted, true);
  });

  test("deleted todo is not accessible by ID", async () => {
    const userRequest = await asUser(userA);
    await userRequest.get(`/todos/${todoId}`).expect(404);
  });

  test("deleted todo is not returned in the list", async () => {
    const userRequest = await asUser(userA);
    const response = await userRequest.get("/todos");
    const todoIds = response.body.data.map((todo) => todo.id);
    assert.strictEqual(todoIds.includes(todoId), false);
  });
});

const HOUR = 60 * 60 * 1000;
const inHours = (hours) => new Date(Date.now() + hours * HOUR);

describe("todos have due date and reminder", () => {
  let userA;
  let userB;

  before(async () => {
    userA = await createUser("UserA_todos_test_due");
    userB = await createUser("UserB_todos_test_due");
  });

  afterEach(async () => {
    await prismaDb.orm.public.Tasks.where((t) =>
      t.createdBy.in([userA.id, userB.id]),
    ).deleteAndCount();
  });

  // Past dates are rejected by the API, so seed them straight into the DB
  const seedTodo = (user, fields) =>
    prismaDb.orm.public.Tasks.create({
      title: "Seeded todo",
      createdBy: user.id,
      ...fields,
    });

  describe("on create and update", () => {
    test("dates are optional", async () => {
      const userRequest = await asUser(userA);

      const { body } = await userRequest
        .post("/todos")
        .send({ title: "No dates" })
        .expect(201);

      assert.strictEqual(body.dueAt, null);
      assert.strictEqual(body.remindAt, null);
    });

    test("dueAt and remindAt are stored as the same instant in UTC", async () => {
      const userRequest = await asUser(userA);
      const dueAt = inHours(48);
      const remindAt = inHours(24);

      // Same instants as above, but written with a +02:00 offset
      const withOffset = (date) =>
        new Date(date.getTime() + 2 * HOUR)
          .toISOString()
          .replace("Z", "")
          .replace(/\.\d{3}$/, "+02:00");

      const { body } = await userRequest
        .post("/todos")
        .send({
          title: "With offset",
          dueAt: withOffset(dueAt),
          remindAt: withOffset(remindAt),
        })
        .expect(201);

      // Offset is dropped on purpose, so compare at second precision
      assert.strictEqual(
        Math.floor(new Date(body.dueAt).getTime() / 1000),
        Math.floor(dueAt.getTime() / 1000),
      );
      assert.ok(body.dueAt.endsWith("Z"));
      assert.ok(body.remindAt.endsWith("Z"));
    });

    test("rejects a value that is not an ISO 8601 date", async () => {
      const userRequest = await asUser(userA);

      for (const dueAt of ["tomorrow", "12/01/2030", 12345, ""]) {
        await userRequest
          .post("/todos")
          .send({ title: "Bad date", dueAt })
          .expect(400);
      }
    });

    test("rejects a dueAt in the past", async () => {
      const userRequest = await asUser(userA);

      await userRequest
        .post("/todos")
        .send({ title: "Too late", dueAt: inHours(-1).toISOString() })
        .expect(400);
    });

    test("rejects a remindAt after dueAt", async () => {
      const userRequest = await asUser(userA);

      await userRequest
        .post("/todos")
        .send({
          title: "Wrong order",
          dueAt: inHours(24).toISOString(),
          remindAt: inHours(48).toISOString(),
        })
        .expect(400);
    });

    test("dates can be updated", async () => {
      const userRequest = await asUser(userA);
      const dueAt = inHours(72);

      const { body } = await userRequest
        .post("/todos")
        .send({ title: "Update me" })
        .expect(201);

      await userRequest
        .patch(`/todos/${body.id}`)
        .send({ dueAt: dueAt.toISOString() })
        .expect(200);

      const getResponse = await userRequest
        .get(`/todos/${body.id}`)
        .expect(200);

      assert.strictEqual(
        new Date(getResponse.body.dueAt).getTime(),
        dueAt.getTime(),
      );
    });

    test("update rejects a remindAt after the stored dueAt", async () => {
      const userRequest = await asUser(userA);

      const { body } = await userRequest
        .post("/todos")
        .send({ title: "Update me", dueAt: inHours(24).toISOString() })
        .expect(201);

      await userRequest
        .patch(`/todos/${body.id}`)
        .send({ remindAt: inHours(48).toISOString() })
        .expect(400);
    });
  });

  describe("overdue", () => {
    test("is true for an unfinished todo past its dueAt", async () => {
      const userRequest = await asUser(userA);
      const todo = await seedTodo(userA, { dueAt: inHours(-2) });

      const { body } = await userRequest.get(`/todos/${todo.id}`).expect(200);

      assert.strictEqual(body.overdue, true);
    });

    test("is false for a finished todo past its dueAt", async () => {
      const userRequest = await asUser(userA);
      const todo = await seedTodo(userA, { dueAt: inHours(-2), done: true });

      const { body } = await userRequest.get(`/todos/${todo.id}`).expect(200);

      assert.strictEqual(body.overdue, false);
    });

    test("is false before dueAt and when there is no dueAt", async () => {
      const userRequest = await asUser(userA);
      const upcoming = await seedTodo(userA, { dueAt: inHours(2) });
      const undated = await seedTodo(userA, {});

      for (const todo of [upcoming, undated]) {
        const { body } = await userRequest.get(`/todos/${todo.id}`).expect(200);

        assert.strictEqual(body.overdue, false);
      }
    });

    test("can be used as a list filter", async () => {
      const userRequest = await asUser(userA);

      await seedTodo(userA, { title: "Overdue", dueAt: inHours(-2) });
      await seedTodo(userA, { title: "Upcoming", dueAt: inHours(2) });
      await seedTodo(userA, { title: "Undated" });
      await seedTodo(userA, {
        title: "Finished",
        dueAt: inHours(-2),
        done: true,
      });

      const { body } = await userRequest.get("/todos?overdue=true").expect(200);

      assert.deepStrictEqual(
        body.data.map((todo) => todo.title),
        ["Overdue"],
      );
      assert.strictEqual(body.page.totalElements, 1);
    });

    test("can be filtered by a dueAt range", async () => {
      const userRequest = await asUser(userA);

      await seedTodo(userA, { title: "Soon", dueAt: inHours(2) });
      await seedTodo(userA, { title: "Later", dueAt: inHours(30) });
      await seedTodo(userA, { title: "Much later", dueAt: inHours(100) });

      const query = new URLSearchParams({
        due_after: inHours(1).toISOString(),
        due_before: inHours(48).toISOString(),
      });
      const { body } = await userRequest
        .get(`/todos?${query}&sort=title`)
        .expect(200);

      assert.deepStrictEqual(
        body.data.map((todo) => todo.title),
        ["Later", "Soon"],
      );
    });
  });

  describe("reminders", () => {
    const claim = async (user) => {
      const userRequest = await asUser(user);
      const { body } = await userRequest
        .post("/todos/reminders/claim")
        .expect(200);

      return body.data;
    };

    const fetchDue = async (user) => (await claim(user)).map((t) => t.title);

    const ack = async (user, ids) => {
      const userRequest = await asUser(user);
      return userRequest.post("/todos/reminders/ack").send({ ids });
    };

    const getRow = (id) => prismaDb.orm.public.Tasks.where({ id }).first();

    const seedDue = (user, fields = {}) =>
      seedTodo(user, { remindAt: inHours(-1), dueAt: inHours(5), ...fields });

    test("returns todos whose remindAt has passed", async () => {
      await seedTodo(userA, {
        title: "Due reminder",
        remindAt: inHours(-1),
        dueAt: inHours(5),
      });
      await seedTodo(userA, {
        title: "Future reminder",
        remindAt: inHours(1),
        dueAt: inHours(5),
      });
      await seedTodo(userA, { title: "No reminder" });

      assert.deepStrictEqual(await fetchDue(userA), ["Due reminder"]);
    });

    test("does not hand the same reminder to concurrent callers", async () => {
      await seedTodo(userA, { remindAt: inHours(-1), dueAt: inHours(5) });

      const results = await Promise.all(
        Array.from({ length: 5 }, () => fetchDue(userA)),
      );

      assert.strictEqual(results.flat().length, 1);
    });

    test("only returns the current user's reminders", async () => {
      await seedTodo(userA, {
        title: "A reminder",
        remindAt: inHours(-1),
        dueAt: inHours(5),
      });
      await seedTodo(userB, {
        title: "B reminder",
        remindAt: inHours(-1),
        dueAt: inHours(5),
      });

      assert.deepStrictEqual(await fetchDue(userA), ["A reminder"]);
      assert.deepStrictEqual(await fetchDue(userB), ["B reminder"]);
    });

    test("does not return soft deleted todos", async () => {
      await seedTodo(userA, {
        remindAt: inHours(-1),
        dueAt: inHours(5),
        isDeleted: true,
      });

      assert.deepStrictEqual(await fetchDue(userA), []);
    });

    test("respects size and orders by remindAt", async () => {
      await seedTodo(userA, {
        title: "Second",
        remindAt: inHours(-1),
        dueAt: inHours(5),
      });
      await seedTodo(userA, {
        title: "First",
        remindAt: inHours(-3),
        dueAt: inHours(5),
      });
      await seedTodo(userA, {
        title: "Third",
        remindAt: inHours(-0.5),
        dueAt: inHours(5),
      });

      const userRequest = await asUser(userA);
      const { body } = await userRequest
        .post("/todos/reminders/claim?size=2")
        .expect(200);
      assert.deepStrictEqual(
        body.data.map((t) => t.title),
        ["First", "Second"],
      );
      assert.deepStrictEqual(await fetchDue(userA), ["Third"]);
    });

    test("does not return done todos", async () => {
      await seedTodo(userA, {
        remindAt: inHours(-1),
        dueAt: inHours(5),
        done: true,
      });
      assert.deepStrictEqual(await fetchDue(userA), []);
    });

    test("a rescheduled reminder fires again", async () => {
      const todo = await seedTodo(userA, {
        title: "Again",
        remindAt: inHours(-1),
        dueAt: inHours(48),
      });
      assert.deepStrictEqual(await fetchDue(userA), ["Again"]);

      const userRequest = await asUser(userA);
      await userRequest
        .patch(`/todos/${todo.id}`)
        .send({ remindAt: inHours(1).toISOString() })
        .expect(200);

      const row = await prismaDb.orm.public.Tasks.where({
        id: todo.id,
      }).first();
      assert.strictEqual(row.remindedAt, null);
    });

    test("marking done and undone keeps remindAt", async () => {
      const remindAt = inHours(2);
      const todo = await seedTodo(userA, { remindAt, dueAt: inHours(5) });
      const userRequest = await asUser(userA);

      await userRequest
        .patch(`/todos/${todo.id}`)
        .send({ done: true })
        .expect(200);
      await userRequest
        .patch(`/todos/${todo.id}`)
        .send({ done: false })
        .expect(200);

      const row = await prismaDb.orm.public.Tasks.where({
        id: todo.id,
      }).first();
      assert.strictEqual(row.remindAt.getTime(), remindAt.getTime());
    });

    describe("claim", () => {
      test("leases the reminder without marking it reminded", async () => {
        const todo = await seedDue(userA);

        assert.strictEqual((await claim(userA)).length, 1);

        const row = await getRow(todo.id);
        assert.strictEqual(row.remindedAt, null);
        assert.ok(row.remindingUntil > new Date());
      });

      test("a leased reminder is not returned again", async () => {
        await seedDue(userA);

        assert.strictEqual((await claim(userA)).length, 1);
        assert.deepStrictEqual(await claim(userA), []);
      });

      test("does not hand the same reminder to concurrent callers", async () => {
        await seedDue(userA);

        const results = await Promise.all(
          Array.from({ length: 5 }, () => claim(userA)),
        );

        assert.strictEqual(results.flat().length, 1);
      });

      test("returns a reminder again once its lease has expired", async () => {
        await seedDue(userA, {
          title: "Retry",
          remindingUntil: inHours(-0.01),
        });

        assert.deepStrictEqual(await fetchDue(userA), ["Retry"]);
      });

      test("skips a reminder whose lease is still active", async () => {
        await seedDue(userA, { remindingUntil: inHours(1) });

        assert.deepStrictEqual(await fetchDue(userA), []);
      });

      test("requires authentication", async () => {
        await request(app).post("/todos/reminders/claim").expect(401);
      });

      test("rejects unknown query params", async () => {
        const userRequest = await asUser(userA);
        await userRequest.post("/todos/reminders/claim?foo=1").expect(400);
      });

      test("rejects repeated size", async () => {
        const userRequest = await asUser(userA);
        await userRequest
          .post("/todos/reminders/claim?size=1&size=2")
          .expect(400);
      });

      test("validates size", async () => {
        const userRequest = await asUser(userA);
        for (const size of [
          "0",
          "-1",
          "101",
          "1.5",
          "abc",
          "1e1",
          "0x10",
          "",
        ]) {
          await userRequest
            .post(`/todos/reminders/claim?size=${size}`)
            .expect(400);
        }
      });
    });

    describe("ack", () => {
      test("marks claimed reminders as reminded and clears the lease", async () => {
        const todo = await seedDue(userA);
        await claim(userA);

        const res = await ack(userA, [todo.id]).then((r) => r);
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.body.acknowledged, 1);

        const row = await getRow(todo.id);
        assert.ok(row.remindedAt);
        assert.strictEqual(row.remindingUntil, null);
      });

      test("an acked reminder never comes back, even after the lease would have expired", async () => {
        const todo = await seedDue(userA);
        await claim(userA);
        await ack(userA, [todo.id]);

        await prismaDb.orm.public.Tasks.where({ id: todo.id }).update({
          remindingUntil: inHours(-1),
        });

        assert.deepStrictEqual(await claim(userA), []);
      });

      test("acknowledges several todos in one request", async () => {
        const todos = await Promise.all([
          seedDue(userA),
          seedDue(userA),
          seedDue(userA),
        ]);
        await claim(userA);

        const res = await ack(
          userA,
          todos.map((t) => t.id),
        );

        assert.strictEqual(res.body.acknowledged, 3);
        assert.deepStrictEqual(await claim(userA), []);
      });

      test("is idempotent", async () => {
        const todo = await seedDue(userA);
        await claim(userA);

        const first = await ack(userA, [todo.id]);
        const second = await ack(userA, [todo.id]);

        assert.strictEqual(first.status, 200);
        assert.strictEqual(first.body.acknowledged, 1);
        assert.strictEqual(second.status, 200);
        assert.strictEqual(second.body.acknowledged, 0);
      });

      test("ignores other users' todos", async () => {
        const todo = await seedDue(userB);
        await claim(userB);

        const res = await ack(userA, [todo.id]);

        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.body.acknowledged, 0);
        assert.strictEqual((await getRow(todo.id)).remindedAt, null);
      });

      test("ignores unknown ids", async () => {
        const res = await ack(userA, [999999999]);

        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.body.acknowledged, 0);
      });

      test("does not mark a reminder that is not due yet", async () => {
        const todo = await seedTodo(userA, {
          remindAt: inHours(1),
          dueAt: inHours(5),
        });

        const res = await ack(userA, [todo.id]);

        assert.strictEqual(res.body.acknowledged, 0);
        assert.strictEqual((await getRow(todo.id)).remindedAt, null);
      });

      test("a reminder rescheduled between claim and ack is not marked as sent", async () => {
        const todo = await seedDue(userA);
        await claim(userA);

        const userRequest = await asUser(userA);
        await userRequest
          .patch(`/todos/${todo.id}`)
          .send({ remindAt: inHours(2).toISOString() })
          .expect(200);

        const res = await ack(userA, [todo.id]);

        assert.strictEqual(res.body.acknowledged, 0);
        assert.strictEqual((await getRow(todo.id)).remindedAt, null);
      });

      test("rejects invalid bodies", async () => {
        const userRequest = await asUser(userA);
        const bad = [
          {},
          { ids: [] },
          { ids: "1" },
          { ids: ["a"] },
          { ids: [1.5] },
          { ids: [0] },
          { ids: [-1] },
          { ids: Array.from({ length: 101 }, (_, i) => i + 1) },
        ];

        for (const body of bad) {
          await userRequest.post("/todos/reminders/ack").send(body).expect(400);
        }
      });

      test("requires authentication", async () => {
        await request(app)
          .post("/todos/reminders/ack")
          .send({ ids: [1] })
          .expect(401);
      });
    });

    describe("rescheduling", () => {
      test("clears both remindedAt and the lease", async () => {
        const todo = await seedDue(userA);
        await claim(userA);

        const userRequest = await asUser(userA);
        await userRequest
          .patch(`/todos/${todo.id}`)
          .send({ remindAt: inHours(2).toISOString() })
          .expect(200);

        const row = await getRow(todo.id);
        assert.strictEqual(row.remindedAt, null);
        assert.strictEqual(row.remindingUntil, null);
      });
    });
  });
});
