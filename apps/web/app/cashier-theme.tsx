"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

const CashierTheme = createContext<{ color: string; setColor: (value: string) => void }>({ color: "#68459f", setColor: () => undefined });

export function CashierThemeProvider({ color, children }: { color: string; children: ReactNode }) {
  const [currentColor, setCurrentColor] = useState(color);
  return <CashierTheme.Provider value={{ color: currentColor, setColor: setCurrentColor }}>{children}</CashierTheme.Provider>;
}

export function useCashierTheme() {
  return useContext(CashierTheme).color;
}

export function useSetCashierTheme() {
  return useContext(CashierTheme).setColor;
}
