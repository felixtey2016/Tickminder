"use client"
import * as React from "react"
import { useAdminAction } from "@/app/admin-permission-context"
import type { AdminGrantKey } from "@/lib/admin-permissions"
import { cva, type VariantProps } from "class-variance-authority"
import { LoaderCircle } from "lucide-react"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-md text-sm font-medium whitespace-normal text-center leading-snug transition-colors duration-[var(--ui-fast)] ease-[var(--ui-ease)] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-[var(--ui-hover)]",
        destructive:
          "bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:bg-destructive/60 dark:focus-visible:ring-destructive/40",
        outline:
          "border bg-background hover:bg-accent hover:text-accent-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost:
          "hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "min-h-[var(--ui-control)] px-4 py-2 has-[>svg]:px-3",
        xs: "min-h-[var(--ui-dense)] gap-1 rounded-md px-2 text-xs has-[>svg]:px-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "min-h-[var(--ui-compact)] gap-1.5 rounded-md px-3 has-[>svg]:px-2.5",
        lg: "min-h-[var(--ui-touch)] rounded-md px-6 has-[>svg]:px-4",
        icon: "size-[var(--ui-control)]",
        "icon-xs": "size-[var(--ui-dense)] rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm": "size-[var(--ui-compact)]",
        "icon-lg": "size-[var(--ui-touch)]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  adminGrant,
  loading = false,
  children,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean
    /** For native actions. Slotted links keep their own navigation semantics. */
    loading?: boolean
    adminGrant?: AdminGrantKey
  }) {
  const can = useAdminAction()
  if (adminGrant && !can(adminGrant)) return null
  const pending = loading && !asChild
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
      disabled={pending || props.disabled}
      aria-busy={pending || props["aria-busy"]}
    >
      {pending ? <><LoaderCircle className="ui-busy-icon" aria-hidden="true" />{children}</> : children}
    </Comp>
  )
}

export { Button, buttonVariants }
