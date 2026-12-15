/**
 * The rights statements an image may carry, as the forms offer
 * them: the listed statements by their labels, after an empty choice.
 */

import { IMAGE_RIGHTS, rightsStatement, type ImageRightsInForce } from '@varians/core';
import type { SelectOption } from '$lib/components/ui';
import { pageStrings as t } from '$lib/strings/pages';

export function rightsOptions(empty: string): SelectOption[] {
  return [
    { value: '', label: empty },
    ...IMAGE_RIGHTS.map((r) => ({ value: r.uri, label: r.label })),
  ];
}

/** The label of a listed statement, or null. */
export function rightsLabel(uri: string | null | undefined): string | null {
  return rightsStatement(uri)?.label ?? null;
}

/** Whether an image under the statement is copied into archives and downloads; true while none is chosen. */
export function rightsCopyable(uri: string | null | undefined): boolean {
  const statement = rightsStatement(uri);
  return statement ? statement.copyable : true;
}

/**
 * The empty choice of an image's own statement: that it goes by the
 * witness's, and what that is (the witness's statement, the installation's
 * licence for an upload where the witness has none, or nothing).
 */
export function inheritedChoice(inherited: ImageRightsInForce | null): string {
  const label = rightsLabel(inherited?.rights);
  if (!label) return t.properties.inheritedNone;
  return t.properties.inherited(
    inherited?.from === 'licence' ? t.properties.licence(label) : label,
  );
}
