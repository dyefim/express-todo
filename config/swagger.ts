import swaggerJSDoc from "swagger-jsdoc";

const swaggerSpec = swaggerJSDoc({
  definition: {
    openapi: "3.0.0",
    info: {
      title: "Express todo API",
      version: "1.0.0",
    },
    tags: [{ name: "auth" }, { name: "categories" }, { name: "todos" }],
    components: {
      schemas: {
        User: {
          type: "object",
          properties: {
            id: { type: "integer" },
            username: { type: "string" },
          },
        },
        Category: {
          type: "object",
          properties: {
            id: { type: "integer" },
            name: { type: "string" },
            createdAt: { type: "string", format: "date-time" },
            createdBy: { type: "integer" },
          },
        },
        Todo: {
          type: "object",
          properties: {
            id: { type: "integer" },
            title: { type: "string" },
            done: { type: "boolean" },
            dueAt: { type: "string", format: "date-time", nullable: true },
            remindAt: { type: "string", format: "date-time", nullable: true },
            remindedAt: {
              type: "string",
              format: "date-time",
              nullable: true,
              description:
                "Set when the reminder is acknowledged via POST /todos/reminders/ack; reset to null when remindAt changes.",
            },
            remindingUntil: {
              type: "string",
              format: "date-time",
              nullable: true,
              description:
                "Lease expiry while a claimed reminder awaits acknowledgement.",
            },
            overdue: {
              type: "boolean",
              description:
                "True when the todo is not done and dueAt is in the past.",
            },
            createdAt: { type: "string", format: "date-time" },
            createdBy: { type: "integer" },
            isDeleted: { type: "boolean" },
            categories: {
              type: "array",
              items: { type: "string" },
            },
          },
        },
        SignUpRequest: {
          type: "object",
          required: ["username", "password"],
          properties: {
            username: {
              type: "string",
              minLength: 3,
              maxLength: 30,
              pattern: "^[a-zA-Z0-9_]{3,30}$",
            },
            password: { type: "string", minLength: 6 },
          },
        },
      },
      responses: {
        BadRequest: { description: "Missing or invalid request data." },
        Conflict: { description: "Resource already exists." },
        Unauthorized: { description: "Missing or invalid credentials." },
      },
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
        },
      },
      security: [
        {
          bearerAuth: [],
        },
      ],
    },
  },
  // resolved relative to process.cwd(), so this works regardless of which file requires it
  apis: ["./routes/*.js", "./docs/paths/*.yaml"],
});

export default swaggerSpec;
