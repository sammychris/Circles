import { useEffect } from 'react';

// A page with several steps (the host application) goes back one step at a time with the phone's or the
// browser's Back button, instead of closing and losing what was typed.
let step: (() => boolean) | null = null;

// `back` returns true when it went back a step, false when the page itself should close.
export function useBackStep(back: () => boolean) {
  useEffect(() => {
    step = back;
    return () => {
      if (step === back) step = null;
    };
  }, [back]);
}

export const stepBack = (): boolean => step?.() ?? false;
