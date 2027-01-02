import { useQuery } from '@tanstack/react-query';
import { useGroupApi } from '../groups/context.tsx';
import { useSecureApi } from '../secure/api.tsx';
import { ErrorBanner } from '../groups/components/ErrorBanner.tsx';
import { callAttendees } from './summary.ts';
import type { Call } from './types.ts';

const time = (value: string) =>
  new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function CallAttendance({ call, direct = false }: { call: Call; direct?: boolean }) {
  const groups = useGroupApi();
  const secure = useSecureApi();
  const user = groups.getCurrentUser();
  const people = callAttendees(call);
  const missingNames = people.some((person) => !person.name?.trim());
  const roster = useQuery({
    queryKey: ['call-participant-names', call.groupId, user.id, direct],
    enabled: missingNames,
    staleTime: 60000,
    queryFn: async () => {
      if (direct)
        return (await secure.audience(call.groupId)).map((person) => ({
          userId: person.userId,
          name: person.name,
        }));
      const people: Array<{ userId: string; name?: string | null }> = [];
      let cursor: string | undefined;
      do {
        const page = await groups.listMembers(call.groupId, cursor, 100);
        people.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return people;
    },
  });
  return (
    <section className="ws-call-attendance" aria-label="People who joined">
      <h3>
        Who joined <span>{people.length}</span>
      </h3>
      {!people.length && <p className="ws-call-attendance-empty">No one joined this call.</p>}
      <ErrorBanner error={roster.error} />
      {roster.isError && (
        <button className="kg-btn kg-btn-secondary" onClick={() => void roster.refetch()}>
          Retry participant names
        </button>
      )}
      <ul>
        {people.map((person) => {
          const cached = groups.getUserName(person.userId);
          const name =
            person.name?.trim() ||
            roster.data?.find((member) => member.userId === person.userId)?.name?.trim() ||
            (cached !== 'Group member' ? cached : undefined) ||
            (roster.isPending ? 'Loading name…' : 'Name unavailable');
          return (
            <li key={person.userId}>
              <span className="ws-call-person-avatar" aria-hidden="true">
                {name.charAt(0).toUpperCase()}
              </span>
              <div>
                <strong>{name}</strong>
                {person.userId === user.id && <span className="ws-call-you">You</span>}
                <p>
                  Joined {time(person.joinedAt)}
                  {person.present
                    ? ' · In call'
                    : person.leftAt
                      ? ` · Left ${time(person.leftAt)}`
                      : ' · Call ended'}
                  {person.sessions > 1 ? ` · ${person.sessions} joins` : ''}
                </p>
              </div>
              {person.present && (
                <span className="ws-call-present" aria-label="Currently in the call" />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
