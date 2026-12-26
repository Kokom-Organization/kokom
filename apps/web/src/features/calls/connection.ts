export function callServerProblem(serverUrl: string, pageUrl: string): string | null {
  let server: URL, page: URL;
  try {
    server = new URL(serverUrl);
    page = new URL(pageUrl);
  } catch {
    return 'The call server address is invalid. Ask the host to check the call setup.';
  }
  if (!['ws:', 'wss:', 'http:', 'https:'].includes(server.protocol))
    return 'The call server address is unsupported.';
  if (page.protocol === 'https:' && ['ws:', 'http:'].includes(server.protocol))
    return 'Remote calls are not configured yet. This shared link needs a secure, publicly reachable call server. Ask the host to finish the LiveKit Cloud setup.';
  const local = (host: string) =>
    /^(localhost|127\.|0\.0\.0\.0$|\[::1\]$|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(
      host,
    ) || host.endsWith('.local');
  if (!local(page.hostname) && local(server.hostname))
    return 'This call points to a private server that teammates cannot reach. Ask the host to finish the remote call setup.';
  return null;
}
export function callErrorMessage(error: unknown) {
  const name = error instanceof Error ? error.name : '';
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError')
    return 'Microphone or camera access was blocked. Allow it in your browser’s site permissions, then try again.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError')
    return 'No microphone or camera was found. Connect a device and try again.';
  if (name === 'NotReadableError')
    return 'Your device is busy or unavailable. Close other apps using the microphone or camera and try again.';
  if (error instanceof Error) return error.message;
  return 'Could not complete the call action. Please try again.';
}
