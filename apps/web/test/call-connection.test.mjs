import assert from 'node:assert/strict';
import test from 'node:test';
import { callServerProblem, callErrorMessage } from '../src/features/calls/connection.ts';
test('shared call links reject insecure/private servers while local and cloud calls remain supported', () => {
  assert.match(
    callServerProblem('ws://127.0.0.1:7880', 'https://team.ngrok-free.dev/groups'),
    /Remote calls are not configured/,
  );
  assert.match(
    callServerProblem('wss://192.168.1.1', 'https://team.ngrok-free.dev'),
    /private server/,
  );
  assert.equal(callServerProblem('ws://127.0.0.1:27880', 'http://127.0.0.1:5174'), null);
  assert.equal(
    callServerProblem('wss://project.livekit.cloud', 'https://team.ngrok-free.dev'),
    null,
  );
  assert.match(callServerProblem('invalid', 'https://team.ngrok-free.dev'), /invalid/);
  const error = new Error('permission');
  error.name = 'NotAllowedError';
  assert.match(callErrorMessage(error), /site permissions/);
});
