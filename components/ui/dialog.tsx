"use client"

import * as React from "react"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { t } from "@/lib/i18n"
import { Button } from "@/components/ui/button"
import { ModalLayer, useModalLayer } from "@/components/ui/modal-layer"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <ModalLayer><DialogPrimitive.Root data-slot="dialog" {...props} /></ModalLayer>
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  style,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  const layer = useModalLayer()
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      style={{ ...style, zIndex: layer }}
      className={cn(
        "fixed inset-0 z-50 bg-[var(--ui-scrim)] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0",
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  style,
  overlayClassName,
  children,
  showCloseButton = true,
  closeDisabled = false,
  layout = "default",
  placement = "center",
  onScroll,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  closeDisabled?: boolean
  layout?: "default" | "framed"
  placement?: "center" | "bottom"
  overlayClassName?: string
}) {
  const layer = useModalLayer()
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay className={overlayClassName} />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        style={{ ...style, zIndex: layer }}
        data-layout={layout}
        onScroll={event => {
          event.currentTarget.style.setProperty("--dialog-scroll-top", event.currentTarget.scrollTop + "px")
          onScroll?.(event)
        }}
        className={cn(
          placement === "bottom" ? "inset-x-0 bottom-0 mx-auto" : "top-[50%] left-[50%] translate-x-[-50%] translate-y-[-50%]",
          "fixed z-50 grid w-full max-w-[calc(100%-2rem)] gap-4 rounded-[var(--ui-panel-radius)] border bg-background p-4 shadow-[var(--ui-elevation)] sm:p-6 duration-[var(--ui-fast)] outline-none data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 sm:max-w-lg",
          className
        )}
        {...props}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            data-pinned-close
            disabled={closeDisabled}
            aria-label={t("关闭")}
            style={{ top: "calc(var(--dialog-scroll-top, 0px) + 8px)", right: 8, width: 44, height: 44, zIndex: 20 }}
            className="absolute top-4 right-4 rounded-xs opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:ring-2 focus:ring-ring focus:ring-offset-2 focus:outline-hidden disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"
          >
            <XIcon style={{width:22,height:22}} aria-hidden="true"/>
            <span className="sr-only">{t("关闭")}</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

// The keyboard can reduce the visual viewport without resizing the layout
// viewport. One observer per open framed dialog keeps its title and actions
// reachable. Pinch zoom remains under browser control.
function useDialogViewport(body: React.RefObject<HTMLDivElement | null>) {
  React.useEffect(() => {
    const scroller = body.current
    const panel = scroller?.closest<HTMLElement>('[data-slot="dialog-content"][data-layout="framed"]')
    const visual = window.visualViewport
    if (!visual || !panel || !scroller) return

    let frame = 0
    const clear = () => {
      panel.style.removeProperty("--dialog-visible-height")
      panel.style.removeProperty("--dialog-visible-center")
    }
    const update = () => {
      frame = 0
      const active = document.activeElement
      if (Math.abs(visual.scale - 1) > 0.01 || window.innerWidth > 1023 ||
          visual.height >= window.innerHeight - 1 || visual.height < 1) {
        clear()
        return
      }
      panel.style.setProperty("--dialog-visible-height", visual.height + "px")
      panel.style.setProperty("--dialog-visible-center", (visual.offsetTop + visual.height / 2) + "px")
      if (!(active instanceof HTMLElement) || !scroller.contains(active) || active === scroller) return
      const field = active.getBoundingClientRect()
      const space = scroller.getBoundingClientRect()
      const label = active.closest("label")?.getBoundingClientRect()
      const bounds = label && label.height + 16 <= space.height ? label : field
      if (bounds.top < space.top + 8 || bounds.height + 16 > space.height) {
        scroller.scrollTop += bounds.top - space.top - 8
      } else if (bounds.bottom > space.bottom - 8) {
        scroller.scrollTop += bounds.bottom - space.bottom + 8
      }
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update) }
    schedule()
    scroller.addEventListener("focusin", schedule)
    visual.addEventListener("resize", schedule)
    visual.addEventListener("scroll", schedule)
    window.addEventListener("resize", schedule)
    return () => {
      cancelAnimationFrame(frame)
      scroller.removeEventListener("focusin", schedule)
      visual.removeEventListener("resize", schedule)
      visual.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
      clear()
    }
  }, [body])
}

function DialogBody({ className, ...props }: React.ComponentProps<"div">) {
  const body = React.useRef<HTMLDivElement>(null)
  useDialogViewport(body)
  return <div ref={body} data-slot="dialog-body" tabIndex={0} className={cn("dialog-scroll-body", className)} {...props}/>
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2 text-center sm:text-left", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">{t("关闭")}</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-lg leading-none font-semibold", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
