"use client";

import { useState } from "react";

/**
 * Drag-and-drop ordering for a list (modules, or one module's lessons), with the HTML drag and
 * drop API. Only the handle is draggable, so text in the item's fields can still be selected.
 * The handle also moves its item with the up and down arrow keys, and the Move up / Move down
 * buttons stay for anyone who can't drag.
 *
 * `type` keeps lists apart: a lesson dragged over a module, or into another module, is ignored.
 */
export function useDragReorder({
  type,
  ids,
  onMove,
}: {
  /** A lower-case MIME-like name, e.g. "application/x-tli-module". */
  type: string;
  ids: string[];
  /** Move the item at `from` to `to`. */
  onMove: (from: number, to: number) => void;
}) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  const accepts = (event: React.DragEvent) =>
    draggingId !== null && event.dataTransfer.types.includes(type);

  function reset() {
    setDraggingId(null);
    setOverId(null);
  }

  /** Props for the element an item can be dropped on (the whole card). */
  function itemProps(id: string) {
    return {
      "data-drag-item": type,
      onDragOver: (event: React.DragEvent) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        if (overId !== id) setOverId(id);
      },
      onDrop: (event: React.DragEvent) => {
        if (!accepts(event)) return;
        event.preventDefault();
        event.stopPropagation();
        const from = ids.indexOf(draggingId ?? "");
        const to = ids.indexOf(id);
        reset();
        if (from >= 0 && to >= 0 && from !== to) onMove(from, to);
      },
    };
  }

  /** Props for the drag handle of the item at `index`. */
  function handleProps(id: string, index: number) {
    return {
      draggable: true,
      onDragStart: (event: React.DragEvent<HTMLElement>) => {
        event.stopPropagation();
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData(type, id);
        // Show the whole card being dragged, not just the handle.
        const card = event.currentTarget.closest(`[data-drag-item="${type}"]`);
        if (card instanceof HTMLElement) event.dataTransfer.setDragImage(card, 24, 24);
        setDraggingId(id);
      },
      onDragEnd: reset,
      onKeyDown: (event: React.KeyboardEvent) => {
        if (event.key === "ArrowUp" && index > 0) {
          event.preventDefault();
          onMove(index, index - 1);
        } else if (event.key === "ArrowDown" && index < ids.length - 1) {
          event.preventDefault();
          onMove(index, index + 1);
        }
      },
    };
  }

  /** Classes for an item while something is dragged: the dragged one fades, the target glows. */
  function itemClass(id: string): string {
    if (draggingId === id) return "opacity-50";
    if (overId === id && draggingId) return "ring-2 ring-primary";
    return "";
  }

  return { itemProps, handleProps, itemClass };
}
