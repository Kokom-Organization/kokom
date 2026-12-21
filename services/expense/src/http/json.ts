export function jsonValue(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, item) => {
      if (typeof item !== 'bigint') return item;
      const number = Number(item);
      if (!Number.isSafeInteger(number)) throw new Error('Unsafe monetary value');
      return number;
    }),
  );
}
