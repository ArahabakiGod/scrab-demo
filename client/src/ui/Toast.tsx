import { useEffect, useState } from "react";
import { EventBus, GameEvents } from "../game/EventBus";

export function Toast() {
  const [text, setText] = useState<string | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (msg: string) => {
      setText(msg);
      clearTimeout(timer);
      timer = setTimeout(() => setText(null), 2200);
    };
    EventBus.on(GameEvents.Toast, show);
    return () => {
      EventBus.off(GameEvents.Toast, show);
      clearTimeout(timer);
    };
  }, []);

  return text ? <div className="toast">{text}</div> : null;
}
