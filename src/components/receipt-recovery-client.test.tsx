import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.doUnmock("react");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

async function fixture(hash: string) {
  let effect: (() => (() => void) | undefined) | undefined;
  let frame: FrameRequestCallback | undefined;
  let state = "form";
  const replaceState = vi.fn();
  const cancelFrame = vi.fn();
  const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 400 });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("window", {
    location: { hash, pathname: "/donations/recover" },
    history: { replaceState },
    requestAnimationFrame(callback: FrameRequestCallback) { frame = callback; return 1; },
    cancelAnimationFrame: cancelFrame,
  });
  vi.doMock("react", async importOriginal => ({
    ...await importOriginal<typeof import("react")>(),
    useEffect(callback: () => (() => void) | undefined) { effect = callback; },
    useState() { return [state, (next: string) => { state = next; }] as const; },
  }));
  const { ReceiptRecoveryClient } = await import("./receipt-recovery-client");
  ReceiptRecoveryClient();
  if (!effect) throw new Error("Expected recovery effect");
  const dispose = effect();
  return {
    fetchMock, replaceState, cancelFrame, dispose,
    state: () => state,
    fire() { if (!frame) throw new Error("Expected recovery animation frame"); frame(0); },
    render() { return renderToStaticMarkup(ReceiptRecoveryClient()); },
  };
}

it.each(["%", "%E0%A4", "%ZZ"])("recovers from malformed encoded reference %s without a request or a stuck progress state", async reference => {
  const view = await fixture(`#r=${reference}.synthetic-code`);
  expect(() => view.fire()).not.toThrow();
  await vi.waitFor(() => expect(view.state()).toBe("error"));
  expect(view.fetchMock).not.toHaveBeenCalled();
  expect(view.replaceState).toHaveBeenCalledWith(null, "", "/donations/recover");
  const html = view.render();
  expect(html).toContain('role="alert"');
  expect(html).toContain("Something went wrong");
  expect(html).toContain("Email me a new link");
  expect(html).not.toContain("One moment");
  view.dispose?.();
});

it("preserves decoded request fields and the existing invalid-response recovery", async () => {
  const view = await fixture("#r=AFD%2DSYNTHETIC%2DREFERENCE.synthetic-code");
  view.fire();
  await vi.waitFor(() => expect(view.state()).toBe("invalid"));
  expect(view.fetchMock).toHaveBeenCalledOnce();
  const [url, options] = view.fetchMock.mock.calls[0]!;
  expect(url).toBe("/api/donations/receipt-recovery/redeem");
  expect(options.method).toBe("POST");
  expect(JSON.parse(options.body)).toEqual({ reference: "AFD-SYNTHETIC-REFERENCE", code: "synthetic-code" });
  expect(options.signal.aborted).toBe(false);
  view.dispose?.();
  expect(options.signal.aborted).toBe(true);
  expect(view.cancelFrame).toHaveBeenCalledWith(1);
});

it("leaves the ordinary request form unchanged when there is no recovery fragment", async () => {
  const view = await fixture("");
  expect(view.state()).toBe("form");
  expect(view.fetchMock).not.toHaveBeenCalled();
  expect(view.replaceState).not.toHaveBeenCalled();
  expect(view.dispose).toBeUndefined();
});
