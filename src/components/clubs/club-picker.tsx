"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  areaName,
  CLUB_QUERY_MAX_LENGTH,
  CLUB_QUERY_MIN_LENGTH,
  type Club,
  isClubNumberQuery,
} from "@/lib/clubs";
import { cn } from "@/lib/utils";

/**
 * A club as the picker hands it to the form. `clubName` is null for a number typed by hand while
 * club search was unavailable (or one saved that way before): the server checks it when saved.
 */
export type PickedClub = {
  clubNumber: string;
  clubName: string | null;
  district: string | null;
  division: string | null;
  area: string | null;
  status?: string | null;
};

type ClubPickerProps = {
  id: string;
  value: PickedClub | null;
  onChange: (value: PickedClub | null) => void;
  /**
   * Called with true while there is search text but no club picked, so the form can stop someone
   * submitting a club they typed but never chose.
   */
  onUnpickedTextChange?: (hasText: boolean) => void;
  label?: string;
  /** Under the label; says whether the club may be left empty. */
  hint?: string;
  disabled?: boolean;
};

type SearchState =
  | { kind: "idle" }
  | { kind: "loading"; clubs: Club[] }
  | { kind: "done"; clubs: Club[] }
  | { kind: "error"; message: string };

const DEBOUNCE_MS = 300;

function placeLine(club: Pick<PickedClub, "district" | "division" | "area">): string {
  return [
    club.district ? `District ${club.district}` : null,
    club.division ? `Division ${club.division}` : null,
    // "Area C02", as everywhere else (backlog 9.1).
    areaName(club),
  ]
    .filter(Boolean)
    .join(" · ");
}

function isInactive(status: string | null | undefined): boolean {
  return !!status && status.toLowerCase() !== "active";
}

function canSearch(query: string): boolean {
  const trimmed = query.trim();
  return trimmed.length >= CLUB_QUERY_MIN_LENGTH || (!!trimmed && isClubNumberQuery(trimmed));
}

export function ClubPicker({
  id,
  value,
  onChange,
  onUnpickedTextChange,
  label = "Club (optional)",
  hint = "Search by club name or number. Leave it empty if you don't belong to a club.",
  disabled = false,
}: ClubPickerProps) {
  const listboxId = useId();
  const hintId = useId();
  const statusId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const changeRef = useRef<HTMLButtonElement>(null);
  const focusAfterRender = useRef<"input" | "change" | null>(null);

  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<SearchState>({ kind: "idle" });
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  // Club search answered 503 or couldn't be reached: the club number is typed by hand instead.
  const [manual, setManual] = useState(false);

  // While a new search runs, the previous results stay visible rather than flickering away.
  const clubs = search.kind === "done" || search.kind === "loading" ? search.clubs : [];
  const expanded = open && clubs.length > 0;

  useEffect(() => {
    onUnpickedTextChange?.(!manual && !value && query.trim().length > 0);
  }, [manual, value, query, onUnpickedTextChange]);

  useEffect(() => {
    if (focusAfterRender.current === "input") inputRef.current?.focus();
    if (focusAfterRender.current === "change") changeRef.current?.focus();
    focusAfterRender.current = null;
  });

  useEffect(() => {
    if (manual || value || !canSearch(query)) {
      setSearch({ kind: "idle" });
      return;
    }
    const controller = new AbortController();
    setSearch((current) => ({
      kind: "loading",
      clubs: current.kind === "done" || current.kind === "loading" ? current.clubs : [],
    }));
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/clubs?${new URLSearchParams({ q: query.trim() })}`, {
          signal: controller.signal,
        });
        const data = await response.json().catch(() => ({}));
        if (response.status === 503) {
          setManual(true);
          return;
        }
        if (!response.ok) {
          setSearch({ kind: "error", message: data.error ?? "Club search failed." });
          return;
        }
        setSearch({ kind: "done", clubs: Array.isArray(data.clubs) ? data.clubs : [] });
        setActiveIndex(-1);
        setOpen(true);
      } catch (error) {
        if (controller.signal.aborted) return;
        // Offline or the request never got an answer: treat it like an outage.
        console.warn("Club search failed:", error);
        setManual(true);
      }
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, manual, value]);

  function choose(club: Club) {
    onChange({ ...club });
    setOpen(false);
    setQuery("");
    focusAfterRender.current = "change";
  }

  function clear() {
    onChange(null);
    setQuery("");
    setSearch({ kind: "idle" });
    focusAfterRender.current = "input";
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    switch (event.key) {
      case "ArrowDown":
        if (clubs.length === 0) return;
        event.preventDefault();
        setOpen(true);
        setActiveIndex((index) => (index + 1) % clubs.length);
        break;
      case "ArrowUp":
        if (clubs.length === 0) return;
        event.preventDefault();
        setOpen(true);
        setActiveIndex((index) => (index <= 0 ? clubs.length - 1 : index - 1));
        break;
      case "Enter": {
        const club = expanded ? clubs[activeIndex] : undefined;
        if (club) {
          event.preventDefault();
          choose(club);
        } else if (query.trim()) {
          // Don't submit the form with a club typed but not chosen.
          event.preventDefault();
          setOpen(true);
        }
        break;
      }
      case "Escape":
        if (expanded) {
          event.preventDefault();
          setOpen(false);
        } else if (query) {
          event.preventDefault();
          setQuery("");
        }
        break;
    }
  }

  // --- Club search unavailable: type the number by hand ---------------------------------------
  if (manual) {
    const manualValue = value ?? {
      clubNumber: "",
      clubName: null,
      district: null,
      division: null,
      area: null,
    };
    const update = (patch: Partial<PickedClub>) => {
      const next = { ...manualValue, ...patch, clubName: null, division: null, area: null };
      onChange(next.clubNumber.trim() || next.district?.trim() ? next : null);
    };
    return (
      <fieldset className="space-y-3 rounded-lg border p-3" disabled={disabled}>
        <legend className="px-1 text-sm font-medium">{label}</legend>
        <p className="text-sm text-muted-foreground" role="status">
          Club search isn't available right now. Type your club number and district instead; it will
          be checked against Toastmasters records later.
        </p>
        <div className="space-y-2">
          <Label htmlFor={id}>Club number</Label>
          <Input
            id={id}
            inputMode="numeric"
            autoComplete="off"
            maxLength={20}
            value={manualValue.clubNumber}
            onChange={(event) => update({ clubNumber: event.target.value })}
            placeholder="e.g. 9682"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-district`}>District</Label>
          <Input
            id={`${id}-district`}
            autoComplete="off"
            maxLength={10}
            value={manualValue.district ?? ""}
            onChange={(event) => update({ district: event.target.value || null })}
            placeholder="e.g. 74"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          className="min-h-11 w-full"
          onClick={() => {
            onChange(null);
            setManual(false);
            setQuery(value?.clubNumber ?? "");
            focusAfterRender.current = "input";
          }}
        >
          Try club search again
        </Button>
      </fieldset>
    );
  }

  // --- A club is chosen -----------------------------------------------------------------------
  if (value) {
    const place = placeLine(value);
    return (
      <div className="space-y-2">
        <Label htmlFor={`${id}-change`}>{label}</Label>
        <div className="space-y-2 rounded-lg border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">{value.clubName ?? `Club ${value.clubNumber}`}</span>
            {isInactive(value.status) ? <Badge variant="destructive">{value.status}</Badge> : null}
          </div>
          <p className="text-sm text-muted-foreground">
            Club #{value.clubNumber}
            {place ? ` · ${place}` : ""}
          </p>
          {value.clubName === null ? (
            <p className="text-sm text-muted-foreground">
              Not yet checked against Toastmasters records.
            </p>
          ) : null}
          <Button
            ref={changeRef}
            id={`${id}-change`}
            type="button"
            variant="outline"
            className="min-h-11 w-full"
            disabled={disabled}
            onClick={clear}
          >
            Choose a different club
          </Button>
        </div>
      </div>
    );
  }

  // --- Searching ------------------------------------------------------------------------------
  const activeId = expanded && activeIndex >= 0 ? `${listboxId}-${activeIndex}` : undefined;
  const trimmed = query.trim();
  let statusText = "";
  if (search.kind === "loading") statusText = "Searching…";
  else if (search.kind === "error") statusText = search.message;
  else if (search.kind === "done") {
    statusText =
      clubs.length === 0
        ? isClubNumberQuery(trimmed)
          ? `No club has number ${trimmed}.`
          : "No clubs match. Try another part of the name, or the club number."
        : `${clubs.length} ${clubs.length === 1 ? "club" : "clubs"} found. Use the arrow keys or tap to choose.`;
  } else if (trimmed) statusText = `Enter at least ${CLUB_QUERY_MIN_LENGTH} characters.`;

  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <p id={hintId} className="text-sm text-muted-foreground">
        {hint}
      </p>
      <div className="relative">
        <Input
          ref={inputRef}
          id={id}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={listboxId}
          aria-activedescendant={activeId}
          aria-describedby={`${hintId} ${statusId}`}
          autoComplete="off"
          enterKeyHint="search"
          maxLength={CLUB_QUERY_MAX_LENGTH}
          disabled={disabled}
          value={query}
          placeholder="e.g. Durban or 2122"
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(-1);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={handleKeyDown}
        />
        <div
          id={listboxId}
          role="listbox"
          aria-label="Clubs"
          className={cn(
            "absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-lg border bg-popover p-1 text-popover-foreground shadow-md",
            !expanded && "hidden",
          )}
        >
          {clubs.map((club, index) => {
            const place = placeLine(club);
            return (
              // Keyboard selection happens on the combobox input (aria-activedescendant).
              // biome-ignore lint/a11y/useKeyWithClickEvents: see above
              <div
                key={club.clubNumber}
                id={`${listboxId}-${index}`}
                role="option"
                tabIndex={-1}
                aria-selected={index === activeIndex}
                className={cn(
                  "cursor-pointer rounded-md px-3 py-2",
                  index === activeIndex ? "bg-accent text-accent-foreground" : "hover:bg-muted",
                )}
                // Keep focus in the input so blur doesn't close the list before the click lands.
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => setActiveIndex(index)}
                onClick={() => choose(club)}
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{club.clubName}</span>
                  {isInactive(club.status) ? (
                    <Badge variant="destructive">{club.status}</Badge>
                  ) : null}
                </span>
                <span className="block text-sm text-muted-foreground">
                  #{club.clubNumber}
                  {place ? ` · ${place}` : ""}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <p id={statusId} className="min-h-5 text-sm text-muted-foreground" aria-live="polite">
        {statusText}
      </p>
    </div>
  );
}
