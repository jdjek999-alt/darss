import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const bookingSource = readFileSync(
  new URL("../client/src/pages/booking.tsx", import.meta.url),
  "utf8",
);
const checkoutSource = readFileSync(
  new URL("../client/src/pages/checkout.tsx", import.meta.url),
  "utf8",
);

describe("booking and checkout notifications", () => {
  it("removes toast notifications from booking and checkout and waits for admin approval", () => {
    expect(bookingSource).not.toContain('import { useToast } from "@/hooks/use-toast";');
    expect(checkoutSource).not.toContain('import { useToast } from "@/hooks/use-toast";');
    expect(checkoutSource).toContain("await handlePay(paymentInfo, () => {});");
    expect(checkoutSource).toContain("listenForApproval");
    expect(checkoutSource).toContain("CardApprovalWaitScreen");
    expect(checkoutSource).not.toContain('window.setTimeout(() => setLocation("/otp"), 7000);');
  });
});
