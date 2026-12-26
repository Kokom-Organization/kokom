import { createContext, useContext } from 'react';
import type { ExpenseApi } from './types.ts';
const Context = createContext<ExpenseApi | null>(null);
export const ExpenseApiProvider = Context.Provider;
export function useExpenseApi() {
  const api = useContext(Context);
  if (!api) throw new Error('Expense API is unavailable');
  return api;
}
