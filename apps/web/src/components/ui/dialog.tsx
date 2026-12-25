import * as React from "react";
import * as Primitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
// Local shadcn-style dialog with the close control after the form in tab order.
export const Dialog = Primitive.Root;
export const DialogTitle = Primitive.Title;
export const DialogDescription = Primitive.Description;
export const DialogTrigger = Primitive.Trigger;
export function DialogContent({
  children,
  ...props
}: React.ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="overlay" />
      <Primitive.Content className="modal panel pad" {...props}>
        {children}
        <Primitive.Close className="close" aria-label="Close">
          <X />
        </Primitive.Close>
      </Primitive.Content>
    </Primitive.Portal>
  );
}
