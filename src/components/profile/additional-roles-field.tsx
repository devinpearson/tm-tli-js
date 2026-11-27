"use client";

import { useId, useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { additionalRoleChoices, MAX_ADDITIONAL_OFFICER_ROLES } from "@/lib/officer-roles";

/**
 * "Also hold another role?": checkboxes for further officer roles next to the main one (small
 * clubs double up). Hidden until a main role is chosen; the main role isn't offered. Used on the
 * register form, the profile and the admin person editor. The server checks the same rules
 * (validateAdditionalOfficerRoles).
 */
export function AdditionalRolesField({
  mainRole,
  value,
  onChange,
  who = "you",
}: {
  mainRole: string;
  value: string[];
  onChange: (roles: string[]) => void;
  /** "you" on forms people fill in for themselves, "they" on the admin's editor. */
  who?: "you" | "they";
}) {
  const id = useId();
  // Open at first when roles are already chosen; afterwards the person opens and closes it.
  const [initiallyOpen] = useState(value.length > 0);
  if (!mainRole) return null;
  const choices = additionalRoleChoices(mainRole);
  const selected = value.filter((role) => choices.includes(role));
  const full = selected.length >= MAX_ADDITIONAL_OFFICER_ROLES;

  function toggle(role: string, checked: boolean) {
    const next = checked ? [...selected, role] : selected.filter((item) => item !== role);
    onChange(choices.filter((item) => next.includes(item)));
  }

  return (
    <details className="rounded-lg border px-3 py-2" open={initiallyOpen}>
      <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">
        {who === "you" ? "Also hold another role?" : "Also holds another role?"}
        {selected.length > 0 ? (
          <span className="font-normal text-muted-foreground"> ({selected.join(", ")})</span>
        ) : null}
      </summary>
      <fieldset className="space-y-2 pb-2" aria-describedby={`${id}-hint`}>
        <legend className="sr-only">Additional officer roles</legend>
        <p id={`${id}-hint`} className="text-sm text-muted-foreground">
          Small clubs often double up. Officer training counts for each role{" "}
          {who === "you" ? "you hold" : "they hold"}. Choose up to {MAX_ADDITIONAL_OFFICER_ROLES}.
        </p>
        <div className="grid gap-1 sm:grid-cols-2">
          {choices.map((role, index) => {
            const checked = selected.includes(role);
            const inputId = `${id}-role-${index}`;
            return (
              <div key={role} className="flex min-h-9 items-center gap-2">
                <Checkbox
                  id={inputId}
                  checked={checked}
                  disabled={!checked && full}
                  onCheckedChange={(next) => toggle(role, next === true)}
                />
                <Label htmlFor={inputId} className="text-sm font-normal">
                  {role}
                </Label>
              </div>
            );
          })}
        </div>
      </fieldset>
    </details>
  );
}
