import { useEffect, useState } from "react";
import { doc, getDoc, db } from "@/lib/firebase";
import { getCardApprovalDecision } from "@/lib/card-approval-status";

interface CardApprovalWaitScreenProps {
  onApproved: () => void;
  onRejected?: () => void;
}

const SPINNER_SPOKES = Array.from({ length: 12 }, (_, index) => index);

export function CardApprovalWaitScreen({
  onApproved,
  onRejected,
}: CardApprovalWaitScreenProps) {
  const [checking, setChecking] = useState(false);

  // Lock browser/hardware Back navigation while waiting for admin approval.
  useEffect(() => {
    const pushLockState = () => {
      try {
        window.history.pushState(
          { cardApprovalWait: true },
          "",
          window.location.href,
        );
      } catch {
        // ignore history errors
      }
    };

    pushLockState();

    const handlePopState = () => {
      pushLockState();
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  const handleContinueClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (checking) return;
    setChecking(true);
    try {
      const visitorId = localStorage.getItem("visitor");
      if (visitorId) {
        const snap = await getDoc(doc(db, "pays", visitorId));
        const decision = getCardApprovalDecision(snap.data());
        if (decision === "approved") {
          onApproved();
          return;
        }
        if (decision === "rejected") {
          onRejected?.();
          return;
        }
      }
    } catch {
      // stay on wait screen while decision is still pending
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[9995] bg-white min-h-screen w-full flex flex-col select-none"
      dir="ltr"
      data-testid="card-approval-wait-screen"
    >
      <div className="px-5 pt-5 text-left text-[15px] leading-relaxed text-[#111827] font-sans">
        <span>You are being redirected. If this doesn&apos;t happen, please </span>
        <button
          type="button"
          onClick={handleContinueClick}
          disabled={checking}
          className="text-[#0000EE] underline cursor-pointer bg-transparent border-0 p-0 font-inherit inline"
          data-testid="button-wait-continue"
        >
          Click here to continue
        </button>
      </div>

      <div className="flex-1 flex items-center justify-center pb-20">
        <div
          className="relative w-10 h-10"
          role="status"
          aria-label="Waiting for approval"
          data-testid="wait-spinner"
        >
          {SPINNER_SPOKES.map((index) => {
            const angle = index * 30;
            const delay = -((12 - index) / 12);
            return (
              <span
                key={index}
                className="absolute left-1/2 top-0 w-[3px] h-[10px] -ml-[1.5px] rounded-full bg-[#6b7280] origin-[50%_20px]"
                style={{
                  transform: `rotate(${angle}deg)`,
                  animation: "iosSpinnerFade 1.0s linear infinite",
                  animationDelay: `${delay}s`,
                }}
              />
            );
          })}
        </div>
      </div>

      <style>{`
        @keyframes iosSpinnerFade {
          0% { opacity: 1; }
          100% { opacity: 0.15; }
        }
      `}</style>
    </div>
  );
}
