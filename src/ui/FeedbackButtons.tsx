// "Send feedback" buttons (#6), in Settings and the keyboard shortcuts panel.
// Each opens a GitHub page in the browser; the app itself sends nothing.
import { useState } from "react";
import { Bug, Lightbulb, MessageCircleQuestionMark, type LucideIcon } from "lucide-react";
import { api } from "../lib/api";
import type { FeedbackKind } from "../lib/types";

const BUTTONS: Record<FeedbackKind, { label: string; icon: LucideIcon }> = {
  bug: { label: "Report a problem", icon: Bug },
  idea: { label: "Suggest an idea", icon: Lightbulb },
  question: { label: "Ask a question", icon: MessageCircleQuestionMark },
};

export function FeedbackButtons({ kinds = ["bug", "idea", "question"] }: { kinds?: FeedbackKind[] }) {
  const [error, setError] = useState<string | null>(null);
  const open = (kind: FeedbackKind) => {
    setError(null);
    api.openFeedback(kind).catch((e: unknown) => setError(String(e)));
  };
  return (
    <div className="feedback-buttons">
      {kinds.map((kind) => {
        const { label, icon: Icon } = BUTTONS[kind];
        return (
          <button key={kind} className="tool-btn" onClick={() => open(kind)}>
            <Icon size={14} aria-hidden />
            <span>{label}</span>
          </button>
        );
      })}
      {error && (
        <p role="alert" className="feedback-error">
          {error}
        </p>
      )}
    </div>
  );
}
