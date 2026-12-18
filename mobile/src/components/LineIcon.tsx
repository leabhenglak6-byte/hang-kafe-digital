import Svg, { Circle, Path, Rect } from "react-native-svg";

type IconName = "mail" | "lock" | "coffee" | "eye" | "eye-off";

export function LineIcon({ name, size = 20, color = "#482719" }: { name: IconName; size?: number; color?: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
      {name === "mail" && <><Rect x="3" y="5" width="18" height="14" rx="3" /><Path d="m4 7 8 6 8-6" /></>}
      {name === "lock" && <><Rect x="5" y="10" width="14" height="11" rx="2" /><Path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" /></>}
      {name === "coffee" && <><Path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Zm13 1h2a2 2 0 0 1 0 4h-2M3 21h16M8 6c-2-2 2-3 0-5m5 5c-2-2 2-3 0-5" /></>}
      {(name === "eye" || name === "eye-off") && <><Path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" /><Circle cx="12" cy="12" r="3" />{name === "eye-off" && <Path d="m3 3 18 18" />}</>}
    </Svg>
  );
}
