import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import { existingRequestState, type InternalRequestState } from "./request-state.js";

/** The state of an /internal call (request id, route), set by the service-key middleware. */
export const InternalCall = createParamDecorator(
  (_data: unknown, context: ExecutionContext): InternalRequestState => {
    const state = existingRequestState(context.switchToHttp().getRequest<object>());
    if (!state?.authenticated) throw new Error("internal call without a checked service key");
    return state;
  },
);
