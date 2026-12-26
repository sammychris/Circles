import { createContext, useContext } from 'react';

// The room you're in right now, so lists say "Open" instead of "Join" for it, and cards about it step
// aside. Null when you aren't in one.
const Here = createContext<string | null>(null);
export const HereProvider = Here.Provider;
export const useHere = () => useContext(Here);
