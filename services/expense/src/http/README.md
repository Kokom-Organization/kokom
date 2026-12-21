# Expense creation route

POST /api/groups/:id/expenses is registered by createApp. The working request body has paidBy, description and the top-level fields from SplitInput. For EQUAL, use splitMode, totalCents and participantIds. AMOUNT uses shares. PERCENTAGE uses participants. These field choices need to be carried into the shared OpenAPI contract before frontend integration.

createApp accepts authenticate, authorize and save implementations. Authentication must verify a bearer token using M1's keys and return the verified user ID. Authorization must enforce the expense feature flag, current group state, caller membership, payer and participant eligibility through agreed contracts. Save can call the Prisma createExpense function. None of these production adapters are wired in server.ts yet. HTTP tests inject test implementations.

Until configured, this route returns 503 with code INTERNAL and a request ID. This is a proposed service-unavailable status extension to the PDF's error mapping. Other routes remain available.

The route returns the saved object with integer BigInt values converted to safe JSON numbers. Final public response fields should be fixed in OpenAPI before other services or frontend code depend on them. Validation and persistence failures propagate to the shared error handler. Database failures currently produce a generic 500.
