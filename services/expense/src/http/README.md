# Expense creation route

The running service now mounts expense-api.ts, which connects Prisma and the real Access adapter. create-expense-route.ts remains a small dependency-injection example with its own tests. See ../../openapi.json and ../../REVIEW.md for the current API and integration gaps.

POST /api/groups/:id/expenses is registered by createApp. The working request body has paidBy, description and the top-level fields from SplitInput. For EQUAL, use splitMode, totalCents and participantIds. AMOUNT uses shares. PERCENTAGE uses participants. These field choices need to be carried into the shared OpenAPI contract before frontend integration.

server.ts wires the full router to Prisma and the Access adapter. Authentication verifies bearer tokens using Identity's JWKS. Group gRPC checks membership and participant eligibility, and Identity gRPC supplies the expense feature rule. Group-state and historical-membership contracts remain absent, as described in REVIEW.md.

The small prototype router returns 503 when its injected dependencies are absent. The full running router returns 503 for unavailable gRPC dependencies. This is a proposed service-unavailable status extension to the PDF's error mapping.

The route returns the saved object with integer BigInt values converted to safe JSON numbers. Final public response fields should be fixed in OpenAPI before other services or frontend code depend on them. Validation and persistence failures propagate to the shared error handler. Database failures currently produce a generic 500.
