import type { RouteLocationRaw } from 'vue-router'

import type { RootsDiscoverOutput } from '@/apps/drive/client/generated'

export type RootedDestination = 'personal' | 'organization' | 'trash'

/**
 * @param roots The caller's discovered roots. A Suite Guest has no Organization
 *   files, and My files only when an Admin gave them one. Unknown roots (`null`)
 *   never redirect.
 * @returns Where to send someone who opens a place whose root they do not have,
 *   or null to stay. With no root at all, Trash has nothing to list either, so
 *   they land on Shared with me.
 */
export function missingRootRedirect(
  destination: RootedDestination,
  roots: RootsDiscoverOutput | null,
  trashTab?: unknown,
): RouteLocationRaw | null {
  if (!roots) return null
  const fallback = roots.personal
    ? { name: 'files' }
    : roots.organization
      ? { name: 'files-organization' }
      : { name: 'files-shared-with-me' }
  if (destination === 'personal' && !roots.personal) return fallback
  if (destination === 'organization' && !roots.organization) return fallback
  if (destination !== 'trash') return null
  if (!roots.personal && !roots.organization) return fallback
  if (trashTab === 'organization' && !roots.organization) return { name: 'files-trash' }
  return null
}
