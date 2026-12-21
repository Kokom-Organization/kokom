import { createApp } from "./app.ts";

const server = createApp().listen(4005, () => {
  console.log("Expense HTTP server listening on port 4005");
});

function shutdown() {
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
server.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
