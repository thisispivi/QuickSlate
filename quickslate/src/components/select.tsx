import { useCallback, useState } from 'react';
import type { ReactNode } from 'react';
import * as Radix from '@radix-ui/react-select';
import { CaretDownIcon, CheckIcon } from '@phosphor-icons/react';

export interface SelectOption {
  value: string;
  label: string;
  icon?: ReactNode;
  depth?: number;
}

const empty = '\u0000';

/**
 * Themed single-choice dropdown. Renders its menu inside the nearest modal dialog so it
 * stays in the top layer, and accepts an empty string as an ordinary option value.
 */
export function Select({
  value,
  options,
  onChange,
  label,
  disabled,
  className,
}: {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const trigger = useCallback((node: HTMLButtonElement | null) => {
    setContainer(node?.closest('dialog') ?? null);
  }, []);
  return (
    <Radix.Root
      value={value || empty}
      onValueChange={(next) => onChange(next === empty ? '' : next)}
      disabled={disabled}
    >
      <Radix.Trigger
        ref={trigger}
        className={`select-trigger ${className ?? ''}`}
        aria-label={label}
      >
        <Radix.Value />
        <Radix.Icon className="select-caret">
          <CaretDownIcon />
        </Radix.Icon>
      </Radix.Trigger>
      <Radix.Portal container={container}>
        <Radix.Content className="select-content" position="popper" sideOffset={4}>
          <Radix.Viewport>
            {options.map((option) => (
              <Radix.Item
                key={option.value}
                value={option.value || empty}
                className="select-item"
                style={option.depth ? { paddingLeft: 10 + option.depth * 16 } : undefined}
              >
                <Radix.ItemText>
                  <span className="select-item-text">
                    {option.icon}
                    <span className="select-label">{option.label}</span>
                  </span>
                </Radix.ItemText>
                <Radix.ItemIndicator className="select-check">
                  <CheckIcon />
                </Radix.ItemIndicator>
              </Radix.Item>
            ))}
          </Radix.Viewport>
        </Radix.Content>
      </Radix.Portal>
    </Radix.Root>
  );
}
