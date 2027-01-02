import type { Instrumentation } from "next";
import { captureServerException } from "./lib/observability/error-capture";

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  const digest = typeof err === "object" && err !== null && "digest" in err ? String(err.digest) : undefined;
  await captureServerException(err, {
    route: context.routePath || request.path,
    action: `${context.routerKind}:${context.routeType}`,
    digest,
    meta: {
      method: request.method,
      path: request.path,
    },
  });
};
