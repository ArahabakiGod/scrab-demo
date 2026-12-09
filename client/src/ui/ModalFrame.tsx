import { Children, isValidElement, useEffect, type FormEventHandler, type ReactNode, type Ref } from "react";
import { paperUnfold } from "../game/sfx";
import { CloseButton } from "./CloseButton";
import { PaperSheet } from "./PaperSheet";

interface Props {
  onClose?: () => void;
  corner?: ReactNode;
  onSubmit?: FormEventHandler<HTMLFormElement>;
  frameClass?: string;
  className?: string;
  background?: ReactNode;
  frameRef?: Ref<HTMLDivElement>;
  role?: string;
  label?: string;
  children: ReactNode;
}

export function ModalFrame({ onClose, corner, onSubmit, frameClass, className, background, frameRef, role, label, children }: Props) {
  const cls = className ? `modal ${className}` : "modal";
  const content = Children.toArray(children);
  const toolbar = !!onClose || !!corner;
  const first = content[0];
  const title = toolbar && isValidElement(first) && first.type === "h2" ? content.shift() : null;
  useEffect(() => paperUnfold(), []);
  return (
    <div ref={frameRef} className={frameClass ? `modal-frame ${frameClass}` : "modal-frame"} onClick={(e) => e.stopPropagation()}>
      {background ?? <PaperSheet />}
      {toolbar && (
        <div className="modal-toolbar">
          {corner && <span className="modal-toolbar-corner">{corner}</span>}
          <div className="modal-toolbar-title">{title}</div>
          {onClose && <CloseButton onClick={onClose} />}
        </div>
      )}
      {onSubmit ? (
        <form className={cls} onSubmit={onSubmit}>
          {content}
        </form>
      ) : (
        <div className={cls} role={role} aria-label={label}>
          {content}
        </div>
      )}
    </div>
  );
}
