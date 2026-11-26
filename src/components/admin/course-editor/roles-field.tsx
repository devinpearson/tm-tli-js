"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { OFFICER_ROLES } from "@/lib/constants";
import { formatTargetRoles, normalizeTargetRoles } from "@/lib/recommendations";

import { Hint } from "./fields";

/**
 * Who the course is for: "Everyone", or one or more officer roles. Each tick saves straight away
 * (`onChange` gets the new list). Learners in those roles see the course under "Recommended for
 * your role"; everyone else can still open it.
 */
export function RolesField({
  value,
  onChange,
  audienceText,
}: {
  value: string[];
  onChange: (roles: string[]) => void;
  /** "X of Y learners in its target roles have completed it", once loaded. */
  audienceText?: string | null;
}) {
  const everyone = value.length === 0;

  function toggle(role: string, checked: boolean) {
    const next = checked ? [...value, role] : value.filter((item) => item !== role);
    onChange(normalizeTargetRoles(next) ?? value);
  }

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Recommended for</legend>
      <Hint>
        Every published course is open to all learners. Learners whose profile role is ticked here
        see it first, under "Recommended for your role", and its completion figures are counted
        against learners in these roles. Now: {formatTargetRoles(value)}.
      </Hint>
      <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
          <Checkbox
            checked={everyone}
            disabled={everyone}
            onCheckedChange={(checked) => {
              if (checked === true) onChange([]);
            }}
          />
          Everyone
        </label>
        {OFFICER_ROLES.map((role) => (
          <label key={role} className="flex min-h-11 items-center gap-3 text-sm">
            <Checkbox
              checked={value.includes(role)}
              onCheckedChange={(checked) => toggle(role, checked === true)}
            />
            {role}
          </label>
        ))}
      </div>
      {audienceText ? <Hint>{audienceText}</Hint> : null}
    </fieldset>
  );
}
