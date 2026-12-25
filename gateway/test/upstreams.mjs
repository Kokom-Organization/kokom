// Isolated HTTP/Socket.IO backends. No real accounts, credentials or databases.
import { createServer } from 'node:http';
import { Server } from 'socket.io';

const names = ['identity', 'location', 'group', 'event', 'expense', 'call'];
const servers = [];
const sockets = [];
for (const [index, name] of names.entries()) {
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const status = Number(new URL(request.url, 'http://fixture').searchParams.get('status') || 200);
    const requestId = request.headers['x-request-id'];
    response.writeHead(status, {
      'Content-Type': 'application/json',
      'X-Fixture-Service': name,
      'X-Request-Id': requestId ?? '',
      // These must be replaced by the gateway's stricter CORS policy.
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Credentials': 'false',
      ...(status === 429 ? { 'Retry-After': '7' } : {}),
    });
    response.end(
      JSON.stringify(
        status >= 400
          ? {
              error: { code: 'RULE_VIOLATION', message: 'Fixture application error', requestId },
            }
          : {
              service: name,
              replica: process.env.HOSTNAME,
              method: request.method,
              path: request.url,
              authorization: request.headers.authorization,
              requestId,
              idempotencyKey: request.headers['idempotency-key'],
              forwardedFor: request.headers['x-forwarded-for'],
              forwardedProto: request.headers['x-forwarded-proto'],
              body: Buffer.concat(chunks).toString(),
            },
      ),
    );
  });
  if (name === 'identity' || name === 'location') {
    const io = new Server(server, { path: name === 'identity' ? '/ws/rules' : '/ws/location' });
    io.on('connection', (socket) => {
      socket.on('echo', (value, acknowledge) =>
        acknowledge({
          service: name,
          replica: process.env.HOSTNAME,
          value,
          authorization: socket.handshake.headers.authorization,
          groupId: socket.handshake.query.groupId,
          accessToken: socket.handshake.auth.accessToken,
          requestId: socket.handshake.headers['x-request-id'],
        }),
      );
    });
    sockets.push(io);
  }
  await new Promise((resolve) => server.listen(4001 + index, '0.0.0.0', resolve));
  servers.push(server);
}
console.log('Gateway test backends listening');
process.once('SIGTERM', () => {
  for (const io of sockets) io.close();
  for (const server of servers) server.close();
});
