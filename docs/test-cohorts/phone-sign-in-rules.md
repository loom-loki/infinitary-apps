# The two rules of a phone's sign-ins

`tests/phone-sign-in-rules.bounded.test.ts` runs every order of two sign-ins' events through the real code, in memory.
Its case with both sign-ins on the home tries 519,780 orders and has a budget of 460 s: its fastest Mac run was 92 s, and a run on a loaded Mac took 226 s.
Each case with a sign-in on a work computer has 65 s, from a fastest Mac run of 12.7 s.
None is measured on Linux yet.
