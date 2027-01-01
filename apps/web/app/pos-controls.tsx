"use client";
import * as Checkbox from "@radix-ui/react-checkbox";
import * as Select from "@radix-ui/react-select";
import { WorkspaceIcon } from "./workspace-icon";

export function PosCheck({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return <Checkbox.Root className="posCheck" checked={checked} onCheckedChange={v => onChange(v === true)} aria-label={label}>
    <Checkbox.Indicator>✓</Checkbox.Indicator>
  </Checkbox.Root>;
}

export function PosSelect({ value, onChange, options, placeholder, label, disabled }: {
  value: string; onChange: (v: string) => void; options: Array<{ value: string; label: string }>;
  placeholder: string; label: string; disabled?: boolean;
}) {
  return <Select.Root value={value || undefined} onValueChange={onChange} disabled={disabled}>
    <Select.Trigger className="posSelectTrigger" aria-label={label}>
      <span className="posSelectValue"><Select.Value placeholder={placeholder}/></span>
      <Select.Icon className="posSelectChevron" aria-hidden="true"><WorkspaceIcon name="chevron" size={16}/></Select.Icon>
    </Select.Trigger>
    <Select.Portal><Select.Content className="posSelectContent" position="popper" sideOffset={6} collisionPadding={10}>
      <Select.Viewport className="posSelectViewport">{options.map(o =>
        <Select.Item className="posSelectItem" value={o.value} key={o.value}>
          <Select.ItemText>{o.label}</Select.ItemText><Select.ItemIndicator className="posSelectMark">✓</Select.ItemIndicator>
        </Select.Item>)}</Select.Viewport>
    </Select.Content></Select.Portal>
  </Select.Root>;
}
