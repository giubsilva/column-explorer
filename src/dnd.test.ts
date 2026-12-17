import type { DragEvent } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canDropInto, dropTarget, endDrag, setDropHandler, startDrag } from "./dnd";

const dragStart = () =>
  ({
    dataTransfer: { effectAllowed: "", setData: vi.fn(), setDragImage: vi.fn() },
  }) as unknown as DragEvent;

const dragOver = (ctrlKey = false) => {
  const el = document.createElement("div");
  const preventDefault = vi.fn();
  return {
    el,
    preventDefault,
    event: {
      ctrlKey,
      currentTarget: el,
      preventDefault,
      stopPropagation: vi.fn(),
      dataTransfer: { dropEffect: "" },
    } as unknown as DragEvent,
  };
};

afterEach(() => endDrag());

describe("canDropInto", () => {
  it("is false when nothing is being dragged", () => {
    expect(canDropInto("C:\\Users")).toBe(false);
  });

  it("refuses the dragged folder and anything inside it", () => {
    startDrag(dragStart(), ["C:\\Projects\\App"]);
    expect(canDropInto("c:\\projects\\app")).toBe(false);
    expect(canDropInto("C:\\Projects\\App\\src")).toBe(false);
    expect(canDropInto("C:\\Projects")).toBe(true);
    // Same start of the name, but a different folder.
    expect(canDropInto("C:\\Projects\\App2")).toBe(true);
  });
});

describe("startDrag", () => {
  it("offers copy and move, with the paths as text", () => {
    const setData = vi.fn();
    const e = { dataTransfer: { effectAllowed: "", setData, setDragImage: vi.fn() } } as unknown as DragEvent;
    startDrag(e, ["C:\\a.txt", "C:\\b.txt"]);
    expect(e.dataTransfer.effectAllowed).toBe("copyMove");
    expect(setData).toHaveBeenCalledWith("text/plain", "C:\\a.txt\nC:\\b.txt");
  });
});

describe("dropTarget", () => {
  it("does nothing for no folder or the Apps list", () => {
    expect(dropTarget(null)).toEqual({});
    expect(dropTarget("apps:")).toEqual({});
  });

  it("shows a move, or a copy with Ctrl", () => {
    startDrag(dragStart(), ["C:\\a.txt"]);
    const move = dragOver();
    dropTarget("D:\\Backup").onDragOver!(move.event);
    expect(move.event.dataTransfer.dropEffect).toBe("move");
    expect(move.el.classList.contains("drop-target")).toBe(true);
    const copy = dragOver(true);
    dropTarget("D:\\Backup").onDragOver!(copy.event);
    expect(copy.event.dataTransfer.dropEffect).toBe("copy");
  });

  it("gives the drop to the app's handler and ends the drag", () => {
    const handler = vi.fn();
    setDropHandler(handler);
    startDrag(dragStart(), ["C:\\a.txt"]);
    const drop = dragOver(true);
    dropTarget("D:\\Backup").onDrop!(drop.event);
    expect(handler).toHaveBeenCalledWith(["C:\\a.txt"], "D:\\Backup", true);
    expect(drop.preventDefault).toHaveBeenCalled();
    expect(canDropInto("D:\\Backup")).toBe(false);
  });

  it("ignores a drop onto the dragged folder itself", () => {
    const handler = vi.fn();
    setDropHandler(handler);
    startDrag(dragStart(), ["C:\\Projects"]);
    const drop = dragOver();
    dropTarget("C:\\Projects\\Old").onDrop!(drop.event);
    expect(handler).not.toHaveBeenCalled();
    expect(drop.preventDefault).not.toHaveBeenCalled();
  });
});

describe("endDrag", () => {
  it("clears every drop highlight", () => {
    const el = document.createElement("div");
    el.className = "drop-target";
    document.body.appendChild(el);
    endDrag();
    expect(el.classList.contains("drop-target")).toBe(false);
    el.remove();
  });
});
