import type { MiddlewareHandler } from "hono";

export function clusterAuthMiddleware(
  expectedSecret: string,
): MiddlewareHandler {
  return async (c, next) => {
    const authHeader = c.req.header("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return c.json(
        { error: "Unauthorized: missing cluster bearer token" },
        401,
      );
    }

    const token = authHeader.slice(7);
    if (token !== expectedSecret) {
      return c.json({ error: "Unauthorized: invalid cluster token" }, 403);
    }

    await next();
  };
}
