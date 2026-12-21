# Contracts needed from the team

These requests describe remaining gaps. They do not change another member's service or the shared proto contracts.

| Owner     | Needed decision or data                                                       | Why Expense needs it                                                                        |
| --------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| M2        | Group state, including disbanded_at, through an agreed Group RPC              | Block new expense writes in disbanded groups while allowing remaining settlements           |
| M2        | Historical membership or an agreed authorization response for a former member | Permit restricted financial history without granting current group access                   |
| M1 and M2 | A service-authentication mechanism for background Group RPCs                  | Deliver pending notifications after Expense restarts without retaining users' bearer tokens |
| M2        | An optional notification deduplication identifier                             | Prevent repeated notifications after a crash between RPC delivery and the local sent marker |
| M1        | Final Identity proto and auth/rules package interfaces                        | Replace the consumer snapshots and local adapters without changing semantics                |
| M2        | Final Group proto and shared RPC error mapping package                        | Verify wire compatibility and share error conventions                                       |

Expense already supports JWT verification against Identity JWKS, forwards bearer tokens in gRPC metadata, and uses IsMember, ListMembers, NotifyMembers and GetEffectiveRules from the PDF. Integration can begin with those methods.

Current-member access remains enforced until historical/group-state contracts are agreed. Public-key cache warming and persistence, settlement calculations and in-process retry scheduling do not require new methods.
