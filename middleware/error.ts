import type { NextFunction, Request, Response } from "express";

const errorHandler = (
  err: Error,
  _req: Request,
  res: Response,
  _next: NextFunction,
) => {
  console.error(process.env.NODE_ENV === "test" ? err.message : err);

  if ("sqlState" in err && err.sqlState === "23505") {
    return res.status(409).json({ message: "Duplicate entry" });
  }

  return res.status(500).json({ message: "Internal Server Error" });
};

export default errorHandler;
