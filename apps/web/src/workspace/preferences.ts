export type GroupPreference = {
  favourite?: boolean;
  archived?: boolean;
  pinned?: boolean;
  deletedAt?: string;
  seenAt?: string;
};
export type Preferences = Record<string, GroupPreference>;

export function parsePreferences(raw: string | null): Preferences {
  try {
    const value: unknown = JSON.parse(raw ?? '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(
      Object.entries(value).flatMap(([id, entry]) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return [];
        const pref = entry as Record<string, unknown>;
        return [
          [
            id,
            {
              favourite: pref.favourite === true,
              archived: pref.archived === true,
              ...(pref.pinned === true ? { pinned: true } : {}),
              ...(typeof pref.deletedAt === 'string' && Number.isFinite(Date.parse(pref.deletedAt))
                ? { deletedAt: pref.deletedAt }
                : {}),
              ...(typeof pref.seenAt === 'string' && Number.isFinite(Date.parse(pref.seenAt))
                ? { seenAt: pref.seenAt }
                : {}),
            },
          ],
        ];
      }),
    );
  } catch {
    return {};
  }
}

export function updatePreference(
  current: Preferences,
  id: string,
  patch: GroupPreference,
): Preferences {
  const previous = current[id] ?? {};
  // A delayed history request must never move a group's read position backwards.
  const seenAt =
    patch.seenAt && previous.seenAt && patch.seenAt < previous.seenAt
      ? previous.seenAt
      : patch.seenAt;
  return { ...current, [id]: { ...previous, ...patch, ...(seenAt ? { seenAt } : {}) } };
}
