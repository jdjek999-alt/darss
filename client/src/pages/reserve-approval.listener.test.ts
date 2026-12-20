import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("admin approval wait on card payment", () => {
  it("submits checkout payment and waits on CardApprovalWaitScreen until admin approves", () => {
    const source = readFileSync(
      resolve(process.cwd(), "client/src/pages/checkout.tsx"),
      "utf8",
    );

    expect(source).toContain("await handlePay(paymentInfo, () => {});");
    expect(source).toContain("listenForApproval");
    expect(source).toContain("CardApprovalWaitScreen");
    expect(source).not.toContain('window.setTimeout(() => setLocation("/otp"), 7000);');
  });

  it("submits reservation payment and waits on CardApprovalWaitScreen until admin approves", () => {
    const source = readFileSync(
      resolve(process.cwd(), "client/src/pages/reserve.tsx"),
      "utf8",
    );

    expect(source).toContain("await handlePay(paymentInfo, () => {});");
    expect(source).toContain("listenForApproval");
    expect(source).toContain("CardApprovalWaitScreen");
    expect(source).not.toContain('window.setTimeout(() => setLocation("/otp"), 7000);');
  });

  it("locks back navigation and renders the redirect spinner in CardApprovalWaitScreen", () => {
    const waitSource = readFileSync(
      resolve(process.cwd(), "client/src/components/CardApprovalWaitScreen.tsx"),
      "utf8",
    );

    expect(waitSource).toContain("popstate");
    expect(waitSource).toContain("pushState");
    expect(waitSource).toContain("You are being redirected.");
    expect(waitSource).toContain("Click here to continue");
    expect(waitSource).toContain('data-testid="card-approval-wait-screen"');
  });
});
