import type { ReactNode } from "react";

type IconName = "home" | "sell" | "orders" | "stock" | "more" | "revenue" | "waiting" | "receipt" | "arrow" | "right" | "left" | "up" | "down" | "chevronRight" |
  "table" | "profile" | "chevron" | "coffee" | "grid" | "food" | "tea" | "shift" | "lock" | "layout" |
  "area" | "chair" | "shape" | "width" | "height" | "move" | "tag" | "edit" | "trash" | "backspace";

export function WorkspaceIcon({ name, size = 24 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    home: <><path d="m3 10 9-7 9 7"/><path d="M5.5 9.5V20h13V9.5M9.5 20v-6h5v6"/></>,
    sell: <><path d="M4 8h16l-1.3 12H5.3L4 8Z"/><path d="M8.5 9V6.5a3.5 3.5 0 0 1 7 0V9"/></>,
    orders: <><path d="M6 3.5h12v17l-3-2-3 2-3-2-3 2v-17Z"/><path d="M9 8h6M9 12h6"/></>,
    stock: <><path d="m3.5 7.5 8.5-4 8.5 4v9L12 21l-8.5-4.5v-9Zm0 0 8.5 4 8.5-4M12 11.5V21M8 5.5l8.5 4"/></>,
    more: <><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></>,
    revenue: <><rect x="3" y="6" width="18" height="12" rx="3"/><circle cx="12" cy="12" r="3"/><path d="M6.5 12h.5m10 0h.5"/></>,
    waiting: <><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></>,
    receipt: <><path d="M6.5 3.5h11v17l-2.7-2-2.8 2-2.8-2-2.7 2v-17Z"/><path d="M9.5 8h5M9.5 11.5h5"/></>,
    arrow: <><path d="M7 17 17 7M8 7h9v9"/></>,
    right: <path d="M4 12h15m-6-6 6 6-6 6"/>,
    left: <path d="M20 12H5m6-6-6 6 6 6"/>,
    up: <path d="M12 20V5m-6 6 6-6 6 6"/>,
    down: <path d="M12 4v15m-6-6 6 6 6-6"/>,
    table: <><rect x="4" y="8" width="16" height="6" rx="2"/><path d="M7 14v6m10-6v6M8 4v4m8-4v4"/></>,
    profile: <><circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/></>,
    chevron: <path d="m6 9 6 6 6-6"/>,
    chevronRight: <path d="m9 6 6 6-6 6"/>,
    coffee: <><path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Zm13 1h2a2.5 2.5 0 0 1 0 5h-2M3 21h16M8 3v3m4-3v3"/></>,
    grid: <><rect x="4" y="4" width="6" height="6" rx="2"/><rect x="14" y="4" width="6" height="6" rx="2"/><rect x="4" y="14" width="6" height="6" rx="2"/><rect x="14" y="14" width="6" height="6" rx="2"/></>,
    layout: <><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 10h18M10 10v11m3-5 3-3 2 2-3 3-2 .5Z"/></>,
    area: <><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/></>,
    chair: <><path d="M6 13V6a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v7M5 13h14v4H5zM7 17v4m10-4v4"/></>,
    shape: <><circle cx="8" cy="8" r="4.5"/><rect x="12" y="12" width="9" height="9" rx="2"/></>,
    width: <><path d="M3 6v12m18-12v12M4 12h16m-4-4 4 4-4 4M8 8l-4 4 4 4"/></>,
    height: <><path d="M6 3h12M6 21h12M12 4v16m-4-4 4 4 4-4M8 8l4-4 4 4"/></>,
    move: <><path d="M12 3v18M3 12h18m-12-6 3-3 3 3m-6 12 3 3 3-3M6 9l-3 3 3 3m12-6 3 3-3 3"/></>,
    tag: <><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3.4 13.4a2 2 0 0 1-.6-1.4V5a2 2 0 0 1 2-2h7a2 2 0 0 1 1.4.6l7.4 7a2 2 0 0 1 0 2.8Z"/><circle cx="8" cy="8" r="1.2"/></>,
    edit: <><path d="m14.5 5.5 4 4M4 20l4.2-.8L19.3 8a2.1 2.1 0 0 0-3-3L5.2 16.1 4 20Z"/></>,
    trash: <><path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5"/></>,
    backspace: <><path d="M9 5H20a1.5 1.5 0 0 1 1.5 1.5v11A1.5 1.5 0 0 1 20 19H9L2.5 12 9 5Z"/><path d="m12 9 5 6m0-6-5 6"/></>,
    food: <><path d="M4 3v6a3 3 0 0 0 6 0V3M7 3v18m12-18c-4 3-5 7-5 11h5m0-11v18"/></>,
    tea: <><path d="M5 8h14l-2 12H7L5 8ZM4 5h16M10 2h4m-2 6v6"/></>,
    shift: <><rect x="4" y="6" width="16" height="15" rx="3"/><path d="M8 3v5m8-5v5M4 11h16m-10 5 2 2 4-4"/></>,
    lock: <><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
