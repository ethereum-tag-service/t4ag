import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startPolling } from "../lib/poll";

/** A stand-in for `document`: `hidden` plus visibilitychange events. */
class FakeDocument extends EventTarget {
  hidden = false;
  setHidden(hidden: boolean) {
    this.hidden = hidden;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("startPolling", () => {
  it("loads at once, then every interval while visible", () => {
    const doc = new FakeDocument();
    const load = vi.fn();
    startPolling(load, 60_000, doc);
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(120_000);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("sends nothing while hidden", () => {
    const doc = new FakeDocument();
    const load = vi.fn();
    startPolling(load, 60_000, doc);
    doc.setHidden(true);
    vi.advanceTimersByTime(600_000);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("on becoming visible, loads at once if the last load is an interval or more ago, then resumes", () => {
    const doc = new FakeDocument();
    const load = vi.fn();
    startPolling(load, 60_000, doc);
    doc.setHidden(true);
    vi.advanceTimersByTime(90_000);
    doc.setHidden(false);
    expect(load).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(60_000);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("on becoming visible within the interval, waits a full interval", () => {
    const doc = new FakeDocument();
    const load = vi.fn();
    startPolling(load, 60_000, doc);
    vi.advanceTimersByTime(10_000);
    doc.setHidden(true);
    doc.setHidden(false);
    expect(load).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(60_000);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("started in a hidden tab, loads first when the tab becomes visible", () => {
    const doc = new FakeDocument();
    doc.hidden = true;
    const load = vi.fn();
    startPolling(load, 60_000, doc);
    vi.advanceTimersByTime(300_000);
    expect(load).not.toHaveBeenCalled();
    doc.setHidden(false);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("interval 0 loads once and does not poll", () => {
    const doc = new FakeDocument();
    const load = vi.fn();
    startPolling(load, 0, doc);
    doc.setHidden(true);
    doc.setHidden(false);
    vi.advanceTimersByTime(600_000);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("stop ends polling and stops listening", () => {
    const doc = new FakeDocument();
    const load = vi.fn();
    const stop = startPolling(load, 60_000, doc);
    stop();
    vi.advanceTimersByTime(600_000);
    doc.setHidden(true);
    doc.setHidden(false);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("without a document (server render), loads at once and polls", () => {
    const load = vi.fn();
    const stop = startPolling(load, 60_000, undefined);
    vi.advanceTimersByTime(60_000);
    expect(load).toHaveBeenCalledTimes(2);
    stop();
  });
});
