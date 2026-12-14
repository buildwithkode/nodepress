import * as React from "react"

import { cn } from "@/lib/utils"

/** Inputs whose browser picker (calendar, clock) only opens from its small icon unless asked. */
const PICKER_TYPES = new Set(["date", "datetime-local", "time", "month", "week"])

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, onClick, onMouseDown, ...props }, ref) => {
    const hasPicker = !!type && PICKER_TYPES.has(type)
    // Was the field already active when this click began? Then the click is for typing, not the picker.
    const wasFocused = React.useRef(false)
    return (
      <input
        ref={ref}
        type={type}
        data-slot="input"
        onMouseDown={(e) => {
          wasFocused.current = document.activeElement === e.currentTarget
          onMouseDown?.(e)
        }}
        onClick={(e) => {
          onClick?.(e)
          // The first click into a date or time field opens its picker, anywhere in the field
          // (not only the icon). Clicking again in the active field, or typing after Escape,
          // edits the date with the keyboard; tabbing in never opens it.
          if (hasPicker && !wasFocused.current && !e.defaultPrevented && !e.currentTarget.readOnly) {
            try { e.currentTarget.showPicker?.() } catch { /* not allowed here (e.g. cross-origin frame) */ }
          }
        }}
        className={cn(
          hasPicker && "cursor-pointer",
          "flex h-9 w-full min-w-0 items-center rounded-md border border-input bg-background px-3 text-sm shadow-sm transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-[3px] aria-invalid:ring-destructive/20 dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40",
          className
        )}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
