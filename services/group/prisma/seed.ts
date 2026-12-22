// Development seed placeholder.
// Once @kokom/testing exports the shared fixed UUIDs (Alice, Bob, Charlie, Admin, shared group),
// seed the shared development group and memberships here ONLY when NODE_ENV !== 'production'.
if (process.env.NODE_ENV === 'production') {
  throw new Error('Seed script must never run in production.');
}
console.log('Group seed placeholder: waiting for shared fixture UUIDs from @kokom/testing.');
