"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";

export type OtpCodeStatus = "idle" | "verifying" | "verified" | "error";

export interface OtpCodeProps {
  length?: number;
  destination?: string;
  expectedCode?: string;
  defaultValue?: string;
  value?: string;
  onValueChange?: (value: string) => void;
  status?: OtpCodeStatus;
  autoVerify?: boolean;
  verifiedLabel?: string;
  prompt?: string;
  helperText?: string;
  verifyingLabel?: string;
  errorLabel?: string;
  resetLabel?: string;
  onComplete?: (code: string) => boolean | Promise<boolean | void> | void;
  onVerify?: (code: string) => void;
  onError?: (code: string) => void;
  theme?: "light" | "dark";
  className?: string;
}

const PALETTES = {
  dark: {
    promptMuted: "#9898a3",
    promptStrong: "#f4f4f5",
    slotBg: "#212125",
    slotFilledBg: "#27272c",
    slotBorder: "rgba(255, 255, 255, 0.1)",
    slotActiveBorder: "rgba(255, 255, 255, 0.44)",
    slotActiveRing: "rgba(255, 255, 255, 0.14)",
    slotErrorBorder: "#f87171",
    slotInk: "#f4f4f5",
    verifiedBg: "#22c55e",
    verifiedInk: "#052e16",
    resetInk: "#9898a3",
    resetHoverInk: "#f4f4f5",
    errorInk: "#fca5a5",
  },
  light: {
    promptMuted: "#52525b",
    promptStrong: "#111827",
    slotBg: "#f4f4f5",
    slotFilledBg: "#ffffff",
    slotBorder: "rgba(15, 23, 42, 0.14)",
    slotActiveBorder: "#18181b",
    slotActiveRing: "rgba(24, 24, 27, 0.12)",
    slotErrorBorder: "#ef4444",
    slotInk: "#111827",
    verifiedBg: "#22c55e",
    verifiedInk: "#052e16",
    resetInk: "#52525b",
    resetHoverInk: "#111827",
    errorInk: "#dc2626",
  },
} as const;

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function useStableReducedMotion(): boolean {
  const prefersReduced = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  return mounted ? (prefersReduced ?? false) : false;
}

function buildDigits(value: string, length: number): string[] {
  const clean = value.replace(/\D/g, "").slice(0, length);
  return Array.from({ length }, (_, idx) => clean[idx] ?? "");
}

export function OtpCode({
  length = 6,
  destination = "you@mail.com",
  expectedCode,
  defaultValue = "",
  value: controlledValue,
  onValueChange,
  status: controlledStatus,
  autoVerify,
  verifiedLabel = "Verified",
  prompt,
  helperText,
  verifyingLabel = "Verifying code…",
  errorLabel = "Incorrect code. Try again.",
  resetLabel = "Enter a different code",
  onComplete,
  onVerify,
  onError,
  theme = "dark",
  className,
}: OtpCodeProps) {
  const reduced = useStableReducedMotion();
  const clampedLength = Math.max(4, Math.min(8, length));
  const isControlled = controlledValue !== undefined;
  const shouldAutoVerify =
    autoVerify ?? (controlledStatus === undefined && !onComplete);

  const [slotDigits, setSlotDigits] = useState<string[]>(() =>
    buildDigits(controlledValue ?? defaultValue, clampedLength),
  );
  const normalizedControlledValue = isControlled
    ? buildDigits(controlledValue, clampedLength).join("")
    : undefined;
  const digits = isControlled
    ? slotDigits.length === clampedLength &&
      slotDigits.join("") === normalizedControlledValue
      ? slotDigits
      : buildDigits(controlledValue, clampedLength)
    : slotDigits;

  const [activeIndex, setActiveIndex] = useState<number>(() => {
    const initial = buildDigits(controlledValue ?? defaultValue, clampedLength);
    const firstEmpty = initial.findIndex((d) => !d);
    return firstEmpty === -1 ? clampedLength - 1 : firstEmpty;
  });
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const focusedIndexRef = useRef<number | null>(null);
  const [internalStatus, setInternalStatus] = useState<OtpCodeStatus>(() => {
    const initial = buildDigits(controlledValue ?? defaultValue, clampedLength);
    if (!initial.every(Boolean)) return "idle";
    if (expectedCode !== undefined) {
      return initial.join("") === expectedCode ? "verified" : "idle";
    }
    return shouldAutoVerify ? "verified" : "idle";
  });
  const [resetHover, setResetHover] = useState(false);

  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const errorTimerRef = useRef<number | null>(null);
  const attemptSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const slotDigitsRef = useRef(digits);
  const onValueChangeRef = useRef(onValueChange);
  const palette = PALETTES[theme];

  const status = controlledStatus ?? internalStatus;

  const clearPendingErrorReset = () => {
    if (errorTimerRef.current !== null) {
      window.clearTimeout(errorTimerRef.current);
      errorTimerRef.current = null;
    }
  };

  const updateDigits = (nextDigits: string[]) => {
    slotDigitsRef.current = nextDigits;
    setSlotDigits(nextDigits);
    onValueChangeRef.current?.(nextDigits.join(""));
  };

  useIsomorphicLayoutEffect(() => {
    slotDigitsRef.current = digits;
    onValueChangeRef.current = onValueChange;
  });

  useIsomorphicLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearPendingErrorReset();
    };
  }, []);

  const focusSlot = (index: number) => {
    const clamped = Math.max(0, Math.min(clampedLength - 1, index));
    setActiveIndex(clamped);
    const el = inputRefs.current[clamped];
    el?.focus();
    el?.select();
  };

  const triggerErrorState = (code: string, seq: number) => {
    setInternalStatus("error");
    onError?.(code);
    clearPendingErrorReset();
    errorTimerRef.current = window.setTimeout(() => {
      errorTimerRef.current = null;
      if (!mountedRef.current || attemptSeqRef.current !== seq) return;
      updateDigits(Array.from({ length: clampedLength }, () => ""));
      setInternalStatus("idle");
      if (focusedIndexRef.current !== null) {
        focusSlot(0);
      } else {
        setActiveIndex(0);
      }
    }, 640);
  };

  const evaluateCompletion = (nextDigits: string[]) => {
    attemptSeqRef.current += 1;
    const seq = attemptSeqRef.current;
    clearPendingErrorReset();

    if (!nextDigits.every(Boolean)) {
      setInternalStatus("idle");
      return;
    }

    const code = nextDigits.join("");

    if (expectedCode !== undefined) {
      void onComplete?.(code);
      if (code !== expectedCode) {
        triggerErrorState(code, seq);
        return;
      }
      setInternalStatus("verified");
      onVerify?.(code);
      return;
    }

    if (onComplete) {
      const result = onComplete(code);
      if (controlledStatus !== undefined) return;
      if (typeof result === "boolean") {
        if (result) {
          setInternalStatus("verified");
          onVerify?.(code);
        } else {
          triggerErrorState(code, seq);
        }
        return;
      }
      if (result && typeof (result as Promise<boolean | void>).then === "function") {
        setInternalStatus("verifying");
        (result as Promise<boolean | void>)
          .then((outcome) => {
            if (!mountedRef.current || attemptSeqRef.current !== seq) return;
            if (outcome === true) {
              setInternalStatus("verified");
              onVerify?.(code);
            } else if (outcome === false) {
              triggerErrorState(code, seq);
            } else {
              setInternalStatus("idle");
            }
          })
          .catch(() => {
            if (!mountedRef.current || attemptSeqRef.current !== seq) return;
            triggerErrorState(code, seq);
          });
        return;
      }
      if (shouldAutoVerify) {
        setInternalStatus("verified");
        onVerify?.(code);
      } else {
        setInternalStatus("idle");
      }
      return;
    }

    if (shouldAutoVerify) {
      setInternalStatus("verified");
      onVerify?.(code);
    } else {
      setInternalStatus("idle");
    }
  };

  const evaluateCompletionRef = useRef(evaluateCompletion);
  useIsomorphicLayoutEffect(() => {
    evaluateCompletionRef.current = evaluateCompletion;
  });

  // Reconcile entry & status in a single effect when challenge or controlled value changes
  const prevSyncRef = useRef({
    clampedLength,
    expectedCode,
    isControlled,
    normalizedControlledValue,
  });
  useEffect(() => {
    const prev = prevSyncRef.current;
    const challengeChanged =
      prev.clampedLength !== clampedLength ||
      prev.expectedCode !== expectedCode;
    const valueChanged =
      isControlled &&
      (prev.isControlled !== isControlled ||
        prev.normalizedControlledValue !== normalizedControlledValue);

    prevSyncRef.current = {
      clampedLength,
      expectedCode,
      isControlled,
      normalizedControlledValue,
    };

    if (!challengeChanged && !valueChanged) return;

    attemptSeqRef.current += 1;
    clearPendingErrorReset();

    if (!isControlled) {
      const hadDigits = slotDigitsRef.current.some(Boolean);
      const empty = Array.from({ length: clampedLength }, () => "");
      slotDigitsRef.current = empty;
      setSlotDigits(empty);
      setActiveIndex(0);
      setInternalStatus("idle");
      if (hadDigits) {
        onValueChangeRef.current?.("");
      }
      return;
    }

    const preserveCurrentSlots =
      !challengeChanged &&
      slotDigitsRef.current.length === clampedLength &&
      slotDigitsRef.current.join("") === normalizedControlledValue;
    const nextDigits = preserveCurrentSlots
      ? slotDigitsRef.current
      : buildDigits(normalizedControlledValue ?? "", clampedLength);

    if (!preserveCurrentSlots) {
      slotDigitsRef.current = nextDigits;
      setSlotDigits(nextDigits);
    }

    if (focusedIndexRef.current === null || challengeChanged) {
      const firstEmpty = nextDigits.findIndex((d) => !d);
      setActiveIndex(firstEmpty === -1 ? clampedLength - 1 : firstEmpty);
    }

    if (!nextDigits.every(Boolean)) {
      setInternalStatus("idle");
      return;
    }

    evaluateCompletionRef.current(nextDigits);
  }, [clampedLength, expectedCode, isControlled, normalizedControlledValue]);

  const handleDigitChange = (index: number, raw: string) => {
    if (status === "verified" || status === "verifying") return;
    clearPendingErrorReset();
    const numeric = raw.replace(/\D/g, "");
    if (!numeric) {
      const next = [...digits];
      next[index] = "";
      updateDigits(next);
      if (!isControlled) setInternalStatus("idle");
      return;
    }

    const prevDigit = digits[index];
    // Handle single-character replacement when cursor was next to an existing digit
    if (numeric.length === 2 && prevDigit && numeric.includes(prevDigit)) {
      const replacement =
        numeric[0] === prevDigit ? numeric[1] : numeric[0];
      const next = [...digits];
      next[index] = replacement;
      updateDigits(next);
      if (index < clampedLength - 1) focusSlot(index + 1);
      if (!isControlled) evaluateCompletion(next);
      return;
    }

    const next = [...digits];
    if (numeric.length > 1) {
      const start = numeric.length >= clampedLength ? 0 : index;
      const chars = numeric.slice(0, clampedLength - start).split("");
      chars.forEach((char, offset) => {
        next[start + offset] = char;
      });
      updateDigits(next);
      const nextFocus = Math.min(clampedLength - 1, start + chars.length);
      focusSlot(nextFocus);
      if (!isControlled) evaluateCompletion(next);
      return;
    }

    next[index] = numeric;
    updateDigits(next);
    if (index < clampedLength - 1) {
      focusSlot(index + 1);
    }
    if (!isControlled) evaluateCompletion(next);
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (status === "verified" || status === "verifying") return;
    if (event.key === "Backspace") {
      event.preventDefault();
      attemptSeqRef.current += 1;
      clearPendingErrorReset();
      const next = [...digits];
      if (next[index]) {
        next[index] = "";
        updateDigits(next);
        if (!isControlled) setInternalStatus("idle");
      } else if (index > 0) {
        next[index - 1] = "";
        updateDigits(next);
        if (!isControlled) setInternalStatus("idle");
        focusSlot(index - 1);
      }
    } else if (event.key === "ArrowLeft" && index > 0) {
      event.preventDefault();
      focusSlot(index - 1);
    } else if (event.key === "ArrowRight" && index < clampedLength - 1) {
      event.preventDefault();
      focusSlot(index + 1);
    }
  };

  const handlePaste = (index: number, event: ClipboardEvent<HTMLInputElement>) => {
    if (status === "verified" || status === "verifying") return;
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "");
    if (!pasted) return;
    event.preventDefault();
    clearPendingErrorReset();

    const next =
      pasted.length >= clampedLength
        ? Array.from({ length: clampedLength }, (_, idx) => pasted[idx] ?? "")
        : [...digits];

    if (pasted.length < clampedLength) {
      const chars = pasted.slice(0, clampedLength - index).split("");
      chars.forEach((char, offset) => {
        next[index + offset] = char;
      });
      updateDigits(next);
      focusSlot(Math.min(clampedLength - 1, index + chars.length));
    } else {
      updateDigits(next);
      focusSlot(clampedLength - 1);
    }
    if (!isControlled) evaluateCompletion(next);
  };

  const handleReset = () => {
    attemptSeqRef.current += 1;
    clearPendingErrorReset();
    updateDigits(Array.from({ length: clampedLength }, () => ""));
    if (!isControlled) {
      setInternalStatus("idle");
    }
    window.requestAnimationFrame(() => focusSlot(0));
  };

  return (
    <div
      className={className}
      style={{
        width: "100%",
        maxWidth: 312,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 14,
        fontFamily:
          'ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
      }}
    >
      <p
        style={{
          margin: 0,
          fontSize: 13,
          color: palette.promptMuted,
          textAlign: "center",
        }}
      >
        {prompt || (
          <>
            Enter the code we sent to{" "}
            <strong style={{ color: palette.promptStrong, fontWeight: 600 }}>
              {destination}
            </strong>
          </>
        )}
      </p>

      <motion.div
        animate={
          status === "error" && !reduced
            ? { x: [0, -7, 7, -5, 5, -2, 0] }
            : { x: 0 }
        }
        transition={{ duration: 0.36 }}
        style={{
          position: "relative",
          width: "100%",
          height: 54,
          display: "grid",
          gridTemplateColumns: `repeat(${clampedLength}, minmax(0, 1fr))`,
          gap: 8,
        }}
      >
        {digits.map((digit, index) => {
          const isFocused = focusedIndex === index && status !== "verified";
          const isCurrent = activeIndex === index && status === "idle";
          const isError = status === "error";

          return (
            <div
              key={index}
              style={{
                position: "relative",
                height: 54,
                borderRadius: 12,
                background: digit ? palette.slotFilledBg : palette.slotBg,
                border: `1.5px solid ${
                  isError
                    ? palette.slotErrorBorder
                    : isFocused || isCurrent
                      ? palette.slotActiveBorder
                      : palette.slotBorder
                }`,
                boxShadow: isFocused
                  ? `0 0 0 3px ${palette.slotActiveRing}`
                  : "none",
                outline: isFocused ? "2px solid transparent" : "none",
                outlineOffset: 2,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                overflow: "hidden",
                transition: reduced
                  ? "none"
                  : "border-color 150ms ease, background-color 150ms ease, box-shadow 150ms ease",
                boxSizing: "border-box",
              }}
            >
              <input
                ref={(el) => {
                  inputRefs.current[index] = el;
                }}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete={index === 0 ? "one-time-code" : "off"}
                aria-label={`Digit ${index + 1} of ${clampedLength}`}
                disabled={status === "verified" || status === "verifying"}
                value={digit}
                onChange={(e) => handleDigitChange(index, e.target.value)}
                onKeyDown={(e) => handleKeyDown(index, e)}
                onPaste={(e) => handlePaste(index, e)}
                onFocus={(e) => {
                  setActiveIndex(index);
                  focusedIndexRef.current = index;
                  setFocusedIndex(index);
                  e.currentTarget.select();
                }}
                onBlur={() => {
                  if (focusedIndexRef.current === index) focusedIndexRef.current = null;
                  setFocusedIndex((prev) => (prev === index ? null : prev));
                }}
                style={{
                  position: "absolute",
                  inset: 0,
                  width: "100%",
                  height: "100%",
                  border: "none",
                  outline: "none",
                  background: "transparent",
                  color: "transparent",
                  caretColor: palette.slotInk,
                  textAlign: "center",
                  fontSize: 20,
                  fontWeight: 600,
                  cursor: status === "verified" ? "default" : "text",
                }}
              />
              <AnimatePresence mode="popLayout" initial={false}>
                {digit ? (
                  <motion.span
                    key={`${index}-${digit}`}
                    aria-hidden="true"
                    initial={reduced ? { opacity: 1 } : { opacity: 0, scale: 0.65, y: 6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.75, y: -4 }}
                    transition={
                      reduced
                        ? { duration: 0.01 }
                        : { type: "spring", stiffness: 560, damping: 30 }
                    }
                    style={{
                      fontSize: 20,
                      fontWeight: 600,
                      fontVariantNumeric: "tabular-nums",
                      color: palette.slotInk,
                      pointerEvents: "none",
                    }}
                  >
                    {digit}
                  </motion.span>
                ) : null}
              </AnimatePresence>
            </div>
          );
        })}

        <AnimatePresence>
          {status === "verified" ? (
            <motion.div
              role="status"
              aria-live="polite"
              initial={
                reduced
                  ? { opacity: 0 }
                  : { opacity: 0, scaleX: 0.86, scaleY: 0.94, borderRadius: 12 }
              }
              animate={{ opacity: 1, scaleX: 1, scaleY: 1, borderRadius: 13 }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
              transition={
                reduced
                  ? { duration: 0.01 }
                  : { type: "spring", stiffness: 420, damping: 30 }
              }
              style={{
                position: "absolute",
                inset: 0,
                background: palette.verifiedBg,
                color: palette.verifiedInk,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                fontSize: 15,
                fontWeight: 650,
                letterSpacing: "-0.01em",
                boxShadow: "0 10px 26px -10px rgba(34, 197, 94, 0.55)",
              }}
            >
              <svg
                width="17"
                height="17"
                viewBox="0 0 18 18"
                fill="none"
                aria-hidden="true"
              >
                <motion.path
                  d="M3.5 9.5L7.2 13.1L14.6 5.3"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={reduced ? { pathLength: 1 } : { pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={
                    reduced
                      ? { duration: 0.01 }
                      : { duration: 0.28, delay: 0.08, ease: [0.22, 1, 0.36, 1] }
                  }
                />
              </svg>
              <span>{verifiedLabel}</span>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </motion.div>

      <div
        aria-live="polite"
        style={{
          minHeight: 22,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {status === "error" ? (
          <span style={{ fontSize: 12, color: palette.errorInk, fontWeight: 500 }}>
            {errorLabel}
          </span>
        ) : status === "verifying" ? (
          <span style={{ fontSize: 12, color: palette.promptMuted }}>
            {verifyingLabel}
          </span>
        ) : status === "verified" && controlledStatus === undefined ? (
          <button
            type="button"
            onClick={handleReset}
            onMouseEnter={() => setResetHover(true)}
            onMouseLeave={() => setResetHover(false)}
            style={{
              border: "none",
              background: "transparent",
              padding: "2px 6px",
              fontSize: 12,
              fontWeight: 500,
              color: resetHover ? palette.resetHoverInk : palette.resetInk,
              cursor: "pointer",
              textDecoration: "underline",
              textUnderlineOffset: 3,
              transition: reduced ? "none" : "color 140ms ease",
            }}
          >
            {resetLabel}
          </button>
        ) : (
          <span style={{ fontSize: 12, color: palette.promptMuted }}>
            {helperText || `Enter your ${clampedLength}-digit verification code`}
          </span>
        )}
      </div>
    </div>
  );
}
