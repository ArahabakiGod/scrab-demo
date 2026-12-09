import { create } from "zustand";
import type { DailyClaimResponse, MailClaimResponse, RouletteSpinResponse, ShopResponse } from "@scrab/shared/api";
import { hasMail } from "@scrab/shared/mail";
import { api } from "../net/api";
import { useGame, type Outcome } from "./store";

interface DailyUi {
  calendar: boolean;
  mail: boolean;
  roulette: boolean;
  autoShown: string | null;
  openCalendar(): void;
  closeCalendar(): void;
  setMail(open: boolean): void;
  setRoulette(open: boolean): void;
  markAutoShown(day: string): void;
}

export const useDaily = create<DailyUi>((set) => ({
  calendar: false,
  mail: false,
  roulette: false,
  autoShown: null,
  openCalendar: () => set({ calendar: true }),
  closeCalendar() {
    const save = useGame.getState().save;
    set({ calendar: false, mail: !!save && hasMail(save) });
  },
  setMail: (open) => set({ mail: open }),
  setRoulette: (open) => set({ roulette: open }),
  markAutoShown: (day) => set({ autoShown: day }),
}));

const call = <T extends DailyClaimResponse | MailClaimResponse | RouletteSpinResponse | ShopResponse>(fn: () => Promise<T>): Promise<T | Outcome> =>
  useGame.getState().serverCall(fn);

export const claimDaily = () => call(() => api.dailyClaim());
export const spinRouletteFree = () => call(() => api.rouletteSpin());
export const claimMail = (id?: string, pick?: string) => call(() => api.mailClaim({ ...(id ? { id } : {}), ...(pick ? { pick } : {}) }));
export const buySeasonItem = (itemId: string) => call(() => api.seasonBuy({ itemId }));

if (import.meta.env.DEV && typeof window !== "undefined") (window as unknown as { __scrabDaily: typeof useDaily }).__scrabDaily = useDaily;
