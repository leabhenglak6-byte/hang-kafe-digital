"use client";

import { createContext, useContext, type ReactNode } from "react";

const CashierTheme = createContext("#68459f");

export function CashierThemeProvider({ color, children }: { color: string; children: ReactNode }) {
  return <CashierTheme.Provider value={color}>{children}</CashierTheme.Provider>;
}

export function useCashierTheme() {
  return useContext(CashierTheme);
}
