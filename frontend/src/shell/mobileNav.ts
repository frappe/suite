import { owningAreaId, type AreaDefinition } from '@/platform/contracts'

export interface MobileNavItemDefinition {
  id: string
  label: string
  icon: AreaDefinition['icon']
  to: string
  active: boolean
  opensSidebar: boolean
}

export function deriveMobileNav(
  areas: readonly AreaDefinition[],
  activeArea: string | undefined,
  hasSidebar: (area: string) => boolean,
): MobileNavItemDefinition[] {
  const owner = owningAreaId(areas, activeArea)
  return areas.flatMap((area) => {
    if ((area.placement ?? 'rail') !== 'rail' || area.phonePlacement) return []
    const { id, label, icon, to } = area
    return [
      {
        id,
        label: label(),
        icon,
        to,
        active: id === owner,
        opensSidebar: id === activeArea && hasSidebar(id),
      },
    ]
  })
}
